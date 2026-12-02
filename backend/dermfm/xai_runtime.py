"""Shared serialized member-XAI context; never mutates checkpoint files."""
from .cancellation import check_cancellation
from contextlib import contextmanager
import time
import torch
from .multiscale_explain import EnsembleObjective, input_digest, png, signed_png, patch_attribution


@contextmanager
def member_context(service, image, age, sex, site, target_class, method, seconds=360):
    p = service.predictor
    if p.device.type != 'cpu' and not (p.device.type == 'cuda' and getattr(service,'offline_cuda_experiment',False)):
        raise ValueError('This adapter is verified on CPU float32 only.')
    if not p.lock.acquire(blocking=False):
        raise ValueError('Another model operation is running. Please retry shortly.')
    model = p.model
    saved = None
    flags = {}
    training = model.training
    started = time.monotonic()
    try:
        flags = {n:v.requires_grad for n,v in model.named_parameters()}
        saved = {n:v.detach().clone() for n,v in model.state_dict().items() if n in p.adapters[0]}
        model.load_state_dict(p.adapters[0], strict=False)
        model.requires_grad_(False); model.eval()
        from visual_runtime import metadata_vector
        x = p.transform(image.convert('RGB')).unsqueeze(0).to(p.device)
        m = torch.tensor(metadata_vector(age,sex,site,p.vocab),device=p.device).unsqueeze(0)
        objective = EnsembleObjective(p,m,0)
        with torch.no_grad():
            logits = objective.forward(x,m).detach()
        target = int(logits.argmax()) if target_class is None else p.classes.index(target_class)
        deadline = started + seconds
        def check_time():
            check_cancellation()
            if time.monotonic() >= deadline:
                raise TimeoutError('Explanation time budget reached; no partial map was released.')
        common = dict(method=method, status='ok', scope='member', fold=0, tta='none',
            target_class=p.classes[target], target_class_index=target, model_version=service.version,
            input_hash=input_digest(p,image,age,sex,site), input_policy='single_dermoscopic_duplicated',
            member_leading_class=p.classes[int(logits.argmax())], experimental=True)
        yield dict(p=p, model=model, x=x, meta=m, target=target, logits=logits,
                   objective=objective, common=common, started=started, check_time=check_time)
    finally:
        try:
            if saved is not None:model.load_state_dict(saved,strict=False)
            for n,v in model.named_parameters():
                if n in flags:v.requires_grad_(flags[n])
            model.train(training)
        finally:p.lock.release()


def signed_result(context, values, **extra):
    import numpy as np
    values = np.asarray(values,dtype=np.float32)
    encoded, scale = signed_png(values)
    x = context['x']
    original = ((x[0].permute(1,2,0).detach().cpu().numpy()+1)*127.5).clip(0,255)
    patch = patch_attribution(values) if values.shape[0]%16==0 and values.shape[1]%16==0 else None
    return dict(context['common'], map_semantics='signed_relevance', score='fold_logit',
        image_map=dict(encoding='png_base64',width=values.shape[1],height=values.shape[0],data=encoded,
                       original=png(original),color_scale=scale,signed=values.tolist(),abs=np.abs(values).tolist(),patch_view=patch),
        elapsed_ms=round((time.monotonic()-context['started'])*1000), **extra)


def relative_result(context,values,**extra):
    import numpy as np
    values=torch.as_tensor(values).detach().float().cpu()
    if not torch.isfinite(values).all():raise ValueError('Non-finite relative relevance')
    span=float(values.max()-values.min())
    if span<1e-10:raise ValueError('No measurable spatial contrast')
    normalized=((values-values.min())/span).numpy()
    color=np.stack([np.ones_like(normalized),1-normalized,1-normalized],-1)
    x=context['x']
    original=((x[0].detach().permute(1,2,0).cpu().numpy()+1)*127.5).clip(0,255)
    return dict(context['common'],map_semantics='relative_relevance',
        image_map=dict(encoding='png_base64',width=values.shape[1],height=values.shape[0],data=png(color*255),original=png(original),values=values.numpy().tolist()),
        elapsed_ms=round((time.monotonic()-context['started'])*1000),**extra)
