"""Bounded, signed IG for the deployed duplicated-image ensemble score.

This is numerical model attribution, not lesion segmentation or clinical evidence.
All adapter mutation is protected by the predictor's own inference lock.
"""
from .cancellation import check_cancellation
import base64
import hashlib
import io
import json
import os
import time

import numpy as np
from PIL import Image
import torch
from torchvision.transforms.functional import gaussian_blur


def input_digest(predictor, image, age, sex, site, clinical=None):
    digest = hashlib.sha256()
    for value in (image, image if clinical is None else clinical):
        digest.update(predictor.transform(value.convert('RGB')).contiguous().numpy().tobytes())
    digest.update(json.dumps(dict(age=age, sex=sex, site=site), sort_keys=True).encode())
    return digest.hexdigest()


def png(array):
    out = io.BytesIO()
    Image.fromarray(np.asarray(array, dtype=np.uint8)).save(out, format='PNG')
    return base64.b64encode(out.getvalue()).decode('ascii')


def signed_png(values):
    """Red supports, blue opposes, white is zero; no spatial gradient or smoothing."""
    values = np.asarray(values, dtype=np.float32)
    if not np.isfinite(values).all():
        raise ValueError('Non-finite attribution')
    scale = float(np.percentile(np.abs(values), 99))
    if scale < 1e-12:
        scale = float(np.abs(values).max())
    if scale < 1e-12:
        raise ValueError('Attribution is numerically empty')
    v = np.clip(values / scale, -1, 1)
    rgb = np.ones((*v.shape, 3), dtype=np.float32)
    rgb[..., 0] -= np.maximum(-v, 0)
    rgb[..., 1] -= np.abs(v)
    rgb[..., 2] -= np.maximum(v, 0)
    return png(np.round(rgb * 255)), scale


def patch_attribution(values, patch_size=16):
    """Sum signed pixel attribution per patch; preserve the attribution total."""
    values = np.asarray(values, dtype=np.float32)
    h, w = values.shape
    if h % patch_size or w % patch_size:
        raise ValueError('Attribution dimensions must be divisible by the patch size')
    grouped = values.reshape(h//patch_size,patch_size,w//patch_size,patch_size).sum((1,3))
    if float(np.abs(grouped).max()) < 1e-12:
        return None
    encoded, scale = signed_png(grouped)
    return dict(data=encoded, width=w//patch_size, height=h//patch_size,
                aggregation='sum_signed_pixels', patch_size=patch_size, color_scale=scale,
                total=float(grouped.sum()))


def adaptive_ig(value_and_gradient, x, baseline, start_steps=16, max_steps=64,
                relative_tolerance=.05, absolute_tolerance=1e-4, deadline=None, progress=None):
    """Gauss-Legendre integration; expose a map only after completeness passes.

    The 5% tolerance is a numerical policy, not a clinical accuracy guarantee.
    Near-zero score differences use an absolute tolerance to avoid division noise.
    """
    def check_time():
        check_cancellation()
        if deadline is not None and time.monotonic() >= deadline:
            raise TimeoutError('Explanation time budget reached; no map was released.')
    check_time()
    input_value, _ = value_and_gradient(x, False)
    baseline_value, _ = value_and_gradient(baseline, False)
    if not np.isfinite([input_value, baseline_value]).all():
        raise ValueError('Non-finite model score')
    difference = input_value - baseline_value
    steps = start_steps
    attempts = []
    while True:
        if progress:
            progress(f'Integrating {steps} points (maximum {max_steps})')
        total = torch.zeros_like(x)
        nodes, weights = np.polynomial.legendre.leggauss(steps)
        for node, weight in zip(nodes, weights):
            check_time()
            point = (baseline + (float(node) + 1) / 2 * (x - baseline)).detach()
            _, gradient = value_and_gradient(point, True)
            if not torch.isfinite(gradient).all():
                raise ValueError('Non-finite gradient')
            total += float(weight) / 2 * gradient.detach()
        attribution = (x - baseline) * total
        delta = abs(float(attribution.sum()) - difference)
        quality = dict(steps=steps, absolute_error=delta,
                       relative_error=delta / max(abs(difference), 1e-8),
                       tolerance=absolute_tolerance + relative_tolerance * abs(difference),
                       score_difference=difference, input_score=input_value,
                       baseline_score=baseline_value)
        attempts.append(quality)
        if delta <= quality['tolerance']:
            return attribution, dict(passed=True, attempts=attempts, **quality)
        if steps >= max_steps:
            return None, dict(passed=False, attempts=attempts, **quality)
        steps = min(max_steps, steps * 2)


class EnsembleObjective:
    """Exact VJP of mean_f softmax(mean_TTA logits_f)[target].

    Replay one view at a time to bound activation memory. Derivatives are taken
    with respect to the original input, so torch handles flip alignment.
    """
    def __init__(self, predictor, metadata, target, deadline=None):
        self.p = predictor
        self.model = predictor.model
        self.metadata = metadata
        self.target = target
        self.deadline = deadline

    def check_time(self):
        check_cancellation()
        if self.deadline is not None and time.monotonic() >= self.deadline:
            raise TimeoutError('Explanation time budget reached; no map was released.')

    def forward(self, x, meta):
        # Exact only for the current identical-image policy in eval mode.
        pooled, patches = self.model.backbone(x)
        encoded = (torch.nn.functional.normalize(pooled.float(), dim=-1),
                   torch.nn.functional.normalize(patches.float(), dim=-1))
        original = self.model.encode
        self.model.encode = lambda _: encoded
        try:
            return self.model(x, x, meta)
        finally:
            self.model.encode = original

    def __call__(self, x, need_gradient=True):
        gradient = torch.zeros_like(x) if need_gradient else None
        values = []
        model = self.model
        for state in self.p.adapters:
            self.check_time()
            model.load_state_dict(state, strict=False)
            with torch.no_grad():
                logits = [self.forward(view, self.metadata) for view in (x, x.flip(-1), x.flip(-2))]
                probability = torch.stack(logits).mean(0).softmax(-1)
                values.append(float(probability[0, self.target]))
                coefficient = -probability[0, self.target] * probability
                coefficient[0, self.target] += probability[0, self.target]
                coefficient /= len(self.p.adapters) * 3
            if need_gradient:
                for view_index in range(3):
                    self.check_time()
                    with torch.enable_grad():
                        point = x.detach().requires_grad_(True)
                        view = point if view_index == 0 else point.flip(-1 if view_index == 1 else -2)
                        score = (self.forward(view, self.metadata) * coefficient).sum()
                        gradient += torch.autograd.grad(score, point)[0].detach()
        return float(np.mean(values)), gradient


class MemberObjective(EnsembleObjective):
    """A fixed member's raw logit, both duplicate branches, no TTA."""
    def __call__(self, x, need_gradient=True):
        self.check_time()
        if not need_gradient:
            with torch.no_grad():
                return float(self.forward(x, self.metadata)[0,self.target]), None
        with torch.enable_grad():
            point = x.detach().requires_grad_(True)
            score = self.forward(point, self.metadata)[0,self.target]
            gradient = torch.autograd.grad(score, point)[0].detach()
        return float(score.detach()), gradient


def metadata_shapley(objective, x, observed):
    base = observed.clone()
    base[:, 0] = .5
    base[:, 1:] = 0
    groups = ((0,), (1, 2), tuple(range(3, observed.shape[1])))
    values = []
    original = objective.metadata
    try:
        for mask in range(8):
            row = base.clone()
            for i, group in enumerate(groups):
                if mask & (1 << i):
                    row[:, list(group)] = observed[:, list(group)]
            objective.metadata = row
            values.append(objective(x, False)[0])
    finally:
        objective.metadata = original
    weights = (1/3, 1/6, 1/3)
    phi = [sum(weights[mask.bit_count()] * (values[mask | (1 << i)] - values[mask])
               for mask in range(8) if not mask & (1 << i)) for i in range(3)]
    return dict(base_value=values[0], full_value=values[7],
                features=dict(zip(('age', 'sex', 'site'), phi)),
                note='Model sensitivity relative to age 50 and unknown gender/site; not causal.',
                efficiency_error=abs(sum(phi) - (values[7] - values[0])))


def explain_preview(service, image, age, sex, site, target_class=None, baseline='blur'):
    """49 actual regional score perturbations, one fixed member, no gradients/TTA.

    This is explicitly a coarse member preview, not full-ensemble attribution.
    Regions are displayed as measured blocks, never a smoothed lesion boundary.
    """
    p = service.predictor
    common = dict(method='occlusion', score='fold_logit', fold=0,
                  fold_selection='fixed_member_preview', tta='none', model_version=service.version,
                  input_hash=input_digest(p, image, age, sex, site), baseline=baseline,
                  input_policy='single_dermoscopic_duplicated', scope='preview')
    if baseline not in ('blur', 'zero'):
        raise ValueError('Unknown baseline')
    if p.device.type != 'cpu':
        return dict(common, status='unavailable', reason='Preview is verified for CPU float32 only.')
    if not p.lock.acquire(blocking=False):
        return dict(common, status='unavailable', reason='busy')
    started = time.monotonic()
    model = p.model
    saved = None
    training = model.training
    try:
        saved = {name: value.detach().clone() for name, value in model.state_dict().items() if name in p.adapters[0]}
        model.load_state_dict(p.adapters[0], strict=False)
        model.eval()
        from visual_runtime import metadata_vector
        x = p.transform(image.convert('RGB')).unsqueeze(0).to(p.device)
        m = torch.tensor(metadata_vector(age, sex, site, p.vocab), device=p.device).unsqueeze(0)
        base = torch.full_like(x, -1) if baseline == 'zero' else gaussian_blur(x, [51,51], [10.,10.])
        helper = EnsembleObjective(p, m, 0)
        with torch.inference_mode():
            original_logits = helper.forward(x, m)[0]
            target = int(original_logits.argmax()) if target_class is None else p.classes.index(target_class)
            original_score = float(original_logits[target])
            h, w = x.shape[-2:]
            ys = np.linspace(0, h, 8, dtype=int)
            xs = np.linspace(0, w, 8, dtype=int)
            regions = [(int(ys[y]), int(ys[y+1]), int(xs[z]), int(xs[z+1])) for y in range(7) for z in range(7)]
            deltas = []
            for start in range(0, len(regions), 4):
                if time.monotonic()-started > 180:
                    return dict(common, status='unavailable', reason='Preview time budget reached.')
                chunk = regions[start:start+4]
                batch = x.expand(len(chunk),-1,-1,-1).clone()
                for i,(y0,y1,x0,x1) in enumerate(chunk):
                    batch[i,:,y0:y1,x0:x1] = base[0,:,y0:y1,x0:x1]
                scores = helper.forward(batch, m.expand(len(chunk),-1))[:,target]
                deltas.extend((original_score-scores).cpu().tolist())
        signed = np.zeros((h,w), np.float32)
        for region, value in zip(regions, deltas):
            y0,y1,x0,x1 = region
            signed[y0:y1,x0:x1] = value
        if not np.isfinite(deltas).all():
            return dict(common, status='unavailable', reason='Non-finite preview score.')
        if np.max(np.abs(signed)) < 1e-12:
            return dict(common, status='unavailable', reason='No measurable regional score change.')
        encoded, scale = signed_png(signed)
        original = ((x[0].permute(1,2,0).cpu().numpy()+1)*127.5).clip(0,255)
        return dict(common, status='ok', target_class=p.classes[target], target_class_index=target,
                    member_score=original_score, region_grid=[7,7], region_score_changes=deltas,
                    image_map=dict(encoding='png_base64', width=w, height=h, data=encoded,
                                   original=png(original), color_scale=scale, signed=signed.tolist(), abs=np.abs(signed).tolist()),
                    elapsed_ms=round((time.monotonic()-started)*1000),
                    limitations='Regional sensitivity of member 0, without TTA. Red means replacing that region reduced the target logit; blue means it increased it. This is not the full ensemble explanation or a lesion boundary.')
    finally:
        try:
            if saved is not None:
                model.load_state_dict(saved, strict=False)
            model.train(training)
        finally:
            p.lock.release()


def explain_multiscale(service, image, age, sex, site, target_class=None,
                       fold=None, n_steps=16, baseline='blur', include_metadata=True,
                       member_preview=False, progress=None):
    if fold is not None:
        return dict(status='unavailable', reason='Single-fold attribution is disabled. Use the complete ensemble.')
    if baseline not in ('blur', 'zero') or n_steps not in (16, 32, 64):
        raise ValueError('Use blur/black baseline and 16, 32 or 64 integration points.')
    p = service.predictor
    if p.device.type != 'cpu':
        return dict(status='unavailable', reason='This attribution path is verified for CPU float32 only.')
    if not member_preview and getattr(service, 'calibration', None) is not None:
        return dict(status='unavailable', reason='This explainer targets raw ensemble scores; a scaled-score adapter is required.')
    from visual_runtime import metadata_vector
    x = p.transform(image.convert('RGB')).unsqueeze(0).to(p.device)
    meta = torch.tensor(metadata_vector(age, sex, site, p.vocab), device=p.device).unsqueeze(0)
    base = torch.full_like(x, -1) if baseline == 'zero' else gaussian_blur(x, [51, 51], [10., 10.])
    started = time.monotonic()
    deadline = started + (480 if member_preview else float(os.getenv('DERMFM_XAI_TIMEOUT_SECONDS', '1800')))
    common = dict(method='integrated_gradients', score='ensemble_probability',
                  model_version=service.version, tta='three_views', fold_selection='all_five_folds',
                  input_hash=input_digest(p, image, age, sex, site), baseline=baseline,
                  input_policy='single_dermoscopic_duplicated')
    if member_preview:
        common.update(method='member_integrated_gradients', score='fold_logit', fold=0,
                      tta='none', fold_selection='fixed_member_preview', scope='member')
    if not p.lock.acquire(blocking=False):
        return dict(status='unavailable', reason='busy', **common)
    model = p.model
    training = model.training
    flags = {}
    saved = None
    try:
        flags = {name: parameter.requires_grad for name, parameter in model.named_parameters()}
        keys = set(p.adapters[0])
        saved = {name: value.detach().clone() for name, value in model.state_dict().items() if name in keys}
        model.eval()
        if member_preview:
            model.load_state_dict(p.adapters[0], strict=False)
        if target_class is None:
            if member_preview:
                with torch.no_grad():
                    helper = MemberObjective(p, meta, 0)
                    target_class = p.classes[int(helper.forward(x,meta).argmax())]
            else:
                target_class = service.predict(image, age, sex, site)['leading_class']
        if target_class not in p.classes:
            raise ValueError('Unknown target class')
        model.requires_grad_(False)
        target = p.classes.index(target_class)
        objective = (MemberObjective if member_preview else EnsembleObjective)(p, meta, target, deadline)
        attribution, quality = adaptive_ig(objective, x, base, n_steps, 64, deadline=deadline, progress=progress)
        result = dict(common, target_class=target_class, target_class_index=target,
                      n_steps=quality['steps'], convergence_delta=quality['absolute_error'], quality=quality)
        if attribution is None:
            return dict(result, status='unavailable', reason='IG numerical convergence failed up to 64 points. No map was released. Regional occlusion remains available as a separate measured preview.')
        signed = attribution.sum(1)[0].cpu().numpy()
        if float(np.abs(signed).max()) < 1e-12:
            return dict(result, status='unavailable', reason='No measurable attribution relative to this baseline.')
        encoded, scale = signed_png(signed)
        original = ((x[0].permute(1, 2, 0).cpu().numpy() + 1) * 127.5).clip(0, 255)
        metadata = metadata_shapley(objective, x, meta) if include_metadata and not member_preview else None
        patch_map = patch_attribution(signed) if signed.shape[0] % 16 == 0 and signed.shape[1] % 16 == 0 else None
        return dict(result, status='ok',
                    image_map=dict(encoding='png_base64', width=x.shape[-1], height=x.shape[-2],
                                   data=encoded, original=png(original), color_scale=scale,
                                   signed=signed.tolist(), abs=np.abs(signed).tolist(), patch_view=patch_map),
                    metadata_attribution=metadata, elapsed_ms=round((time.monotonic()-started)*1000),
                    limitations=('Member 0 raw logit only, without TTA; this is not the full ensemble explanation. ' if member_preview else '') + 'Red supports and blue opposes the raw model score relative to the selected baseline. Numerical completeness does not prove visual or clinical correctness.')
    except TimeoutError as exc:
        return dict(common, status='unavailable', reason=str(exc))
    finally:
        try:
            if saved is not None:
                model.load_state_dict(saved, strict=False)
            for name, parameter in model.named_parameters():
                if name in flags:
                    parameter.requires_grad_(flags[name])
            model.train(training)
        finally:
            p.lock.release()
