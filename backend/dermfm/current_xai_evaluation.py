"""Explicit, case-bound numerical evaluation of already completed XAI jobs."""
import copy
import csv
import json
from pathlib import Path
import time
import numpy as np
import torch
from torchvision.transforms.functional import gaussian_blur
from .cancellation import check_cancellation
from .xai_metrics import patch_values, ranking, patch_mask, curve_auc, similarity, global_infidelity
from .xai_runtime import member_context

SUPPORTED = ('attnlrp', 'vit_cx', 'member_integrated_gradients', 'chefer', 'rise')


def numerical(result):
    if result.get('status') != 'ok' or result.get('method') not in SUPPORTED:
        raise ValueError('A completed supported member explanation is required')
    if result.get('fold') != 0 or result.get('tta') != 'none':
        raise ValueError('Numerical comparison requires member 0 without TTA')
    if result['method'] == 'member_integrated_gradients' and not result.get('quality', {}).get('passed'):
        raise ValueError('IG must pass its numerical check')
    mapping = result['image_map']
    values = mapping.get('signed', mapping.get('values'))
    if values is None:
        raise ValueError('Numerical attribution is missing. Run XAI again; RGB maps cannot be evaluated.')
    patches = patch_values(values, additive='signed' in mapping)
    if patches.shape != (14, 14):
        raise ValueError('Expected the current 224-pixel model input')
    return patches


def rerun(service, context, original, variant, progress):
    method = original['method']
    if method == 'attnlrp':
        from .attnlrp import explain_attnlrp as fn
    elif method == 'vit_cx':
        from .vit_cx import explain_vit_cx as fn
    elif method == 'chefer':
        from .chefer import explain_chefer as fn
    elif method == 'rise':
        from .rise import explain_rise as fn
    elif method == 'member_integrated_gradients':
        from .multiscale_explain import explain_multiscale as fn
    else:
        raise ValueError(f'Unsupported evaluation method: {method}')
    transform = service.predictor.transform
    def changed(image):
        x = transform(image)
        if variant == 'brightness': return ((x + 1) * 1.02 - 1).clamp(-1, 1)
        if variant == 'noise':
            generator = torch.Generator().manual_seed(7103)
            return (x + torch.randn(x.shape, generator=generator) * (2 / 255)).clamp(-1, 1)
        return x
    kwargs = dict(progress=progress)
    if method == 'member_integrated_gradients':
        kwargs.update(member_preview=True, include_metadata=False, n_steps=16, baseline=original['baseline'])
    if method == 'rise': kwargs.update(samples=original['diagnostics']['samples'], seed=2027 if variant == 'repeat' else 2026)
    if method == 'vit_cx': kwargs['seed'] = 124 if variant == 'repeat' else 123
    # A private predictor view shares the locked model, but never changes the
    # transform used by other API threads while they validate input hashes.
    shadow = copy.copy(service)
    shadow.predictor = copy.copy(service.predictor)
    shadow.predictor.transform = changed
    answer = fn(shadow, context['image'], context['age'], context['sex'], context['site'], original['target_class'], **kwargs)
    with member_context(shadow, context['image'], context['age'], context['sex'], context['site'], original['target_class'], 'evaluation_score') as c:
        answer['target_probability'] = float(c['logits'].softmax(-1)[0, c['target']])
    return answer


def _load_e55_roar_kar():
    # Hidden until AttnLRP & ViT-CX ROAR/KAR results are ready from the remote GPU run.
    return None


def evaluate_current(service, context, sources, progress=lambda _: None):
    started = time.monotonic()
    reference = sources[0]
    identity = (service.version, reference['input_hash'], reference['target_class'])
    maps = {}
    for source in sources:
        if (source['model_version'], source['input_hash'], source['target_class']) != identity:
            raise ValueError('Do not mix images, metadata, models or targets in one evaluation')
        maps[source['method']] = numerical(source)
    fractions = (np.rint(np.linspace(0, 1, 11) * 196) / 196).tolist()
    roar_kar = _load_e55_roar_kar()
    result = dict(status='complete', model_version=identity[0], input_hash=identity[1], target_class=identity[2],
        scope='Current image and metadata; member 0, no TTA', methods={}, random_control={},
        settings=dict(fractions=fractions),
        roar_kar=roar_kar,
        unavailable={} if roar_kar else dict(ROAR='Requires dataset retraining', KAR='Requires dataset retraining'))
    by_method = {source['method']: source for source in sources}
    for method in maps:
        source = by_method[method]
        result['methods'][method] = dict(metrics={}, curves={}, stability_valid_trials=0,
            stability_expected_trials=2, stability_failed_trials=[], trials=[])
    def stat(value): return dict(mean=float(value) if value is not None else None, std=None, n=1 if value is not None else 0)
    with member_context(service, context['image'], context['age'], context['sex'], context['site'], identity[2], 'numerical_evaluation', seconds=10800) as c:
        x, meta = c['x'], c['meta']
        def score(batch):
            values = []
            with torch.inference_mode():
                for start in range(0, len(batch), 4):
                    check_cancellation(); c['check_time']()
                    selected = torch.cat(batch[start:start + 4])
                    logits = c['objective'].forward(selected, meta.expand(len(selected), -1))
                    values.extend(zip(logits.softmax(-1)[:, c['target']].tolist(), logits[:, c['target']].tolist()))
            return values
        original_probability, original_logit = score([x])[0]
        orders = {method: ranking(values) for method, values in maps.items()}
        generator = np.random.default_rng(3107)
        orders.update({f'random_{i}': generator.permutation(196) for i in range(3)})
        for baseline, base in [('blur', gaussian_blur(x, [51, 51], [10., 10.])), ('midgray', torch.zeros_like(x))]:
            random_curves = []
            for method, order in orders.items():
                progress(f'{baseline}: deletion/insertion for {method}')
                batch = []
                for fraction in fractions:
                    mask = torch.from_numpy(patch_mask(order, fraction)).to(x)[None, None]
                    batch.extend([x * (1 - mask) + base * mask, base * (1 - mask) + x * mask])
                values = score(batch)
                curves = dict(deletion=[v[0] for v in values[::2]], insertion=[v[0] for v in values[1::2]])
                if method in maps:
                    entry = result['methods'][method]; entry['curves'][baseline] = curves
                    for kind in ['deletion', 'insertion']:
                        entry['metrics'][f'{kind}_auc_{baseline}'] = stat(curve_auc(fractions, curves[kind]))
                else: random_curves.append(curves)
            for kind in ['deletion', 'insertion']:
                result['random_control'][f'{baseline}_{kind}'] = np.mean([v[kind] for v in random_curves], 0).tolist()
            ig = by_method.get('member_integrated_gradients')
            if baseline == 'blur' and ig and ig.get('baseline') == 'blur':
                progress('IG infidelity: 32 independent patch perturbations')
                masks = np.random.default_rng(2909).binomial(1, .2, (32, 196)).astype(np.float32)
                batch = []
                for row in masks:
                    mask = torch.from_numpy(row.reshape(14, 14).repeat(16, 0).repeat(16, 1)).to(x)[None, None]
                    batch.append(x * (1 - mask) + base * mask)
                deltas = original_logit - np.asarray([v[1] for v in score(batch)])
                infidelity = global_infidelity(maps['member_integrated_gradients'], masks, deltas)
                result['methods']['member_integrated_gradients']['metrics']['infidelity'] = stat(infidelity['value'])
                result['infidelity_trials'] = infidelity
    # The outer job holds the predictor's reentrant operation lock throughout.
    for method, source in by_method.items():
        entry = result['methods'][method]
        for variant in ['brightness', 'noise']:
            check_cancellation(); progress(f'{method}: {variant} stability')
            other = rerun(service, context, source, variant, lambda stage: progress(f'{method} {variant}: {stage}'))
            trial = dict(perturbation=variant, target_probability=other.get('target_probability'))
            if trial['target_probability'] is not None:
                trial['target_probability_change'] = trial['target_probability'] - original_probability
            try: trial.update(similarity(maps[method], numerical(other)))
            except ValueError:
                entry['stability_failed_trials'].append(dict(perturbation=variant, reason=other.get('reason', 'No valid numerical map')))
            entry['trials'].append(trial)
        valid = [t for t in entry['trials'] if t.get('spearman') is not None]
        entry['stability_valid_trials'] = len(valid)
        entry['metrics']['stability_spearman'] = stat(np.mean([t['spearman'] for t in valid]) if valid else None)
        entry['metrics']['runtime_seconds'] = stat(source.get('elapsed_ms', 0) / 1000)
        if source.get('quality'): entry['metrics']['ig_completeness_error'] = stat(source['quality']['relative_error'])
        if method in ('rise', 'vit_cx'):
            progress(f'{method}: second-seed repeatability')
            other = rerun(service, context, source, 'repeat', lambda stage: progress(f'{method} repeat: {stage}'))
            try: correlation = similarity(maps[method], numerical(other))['spearman']
            except ValueError: correlation = None
            entry['metrics']['repeatability_spearman'] = stat(correlation)
    result['elapsed_seconds'] = time.monotonic() - started
    return result
