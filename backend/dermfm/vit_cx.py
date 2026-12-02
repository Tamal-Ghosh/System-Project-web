"""CPU member adapter of ViT-CX (Xie et al., IJCAI 2023).

Independent implementation of feature-mask clustering, paired-noise score
correction and pixel-coverage correction. Custom paired branches are perturbed
jointly; metadata stays fixed. This is not the full ensemble or a clinical model.
Reference: https://arxiv.org/abs/2211.03064 (official revision a120d993).
"""
import base64
import time
import numpy as np
import torch
from torch.nn import functional as F
from .multiscale_explain import png
from .xai_runtime import member_context


def feature_masks(tokens, size, threshold=.1):
    from scipy.cluster.hierarchy import linkage, fcluster
    from scipy.spatial.distance import squareform
    # CLS is excluded; channels become masks, matching the original method.
    patches=tokens[0,1:].detach().float()
    side=int(patches.shape[0]**.5)
    if side*side!=patches.shape[0]:raise ValueError('Square patch grid required')
    maps=F.interpolate(patches.T.reshape(-1,1,side,side),size=size,mode='bilinear',align_corners=False)[:,0]
    flat=maps.flatten(1)
    low=flat.min(1,keepdim=True).values;span=flat.max(1,keepdim=True).values-low
    valid=span[:,0]>1e-8
    flat=(flat[valid]-low[valid])/span[valid]
    if not len(flat):raise ValueError('No nonconstant feature masks')
    if len(flat)==1:labels=np.ones(1,dtype=int)
    else:
        unit=F.normalize(flat,dim=1)
        distance=(1-unit@unit.T).clamp(0,2).cpu().numpy().astype(np.float64)
        distance=(distance+distance.T)/2;np.fill_diagonal(distance,0)
        labels=fcluster(linkage(squareform(distance,checks=False),method='complete'),t=threshold,criterion='distance')
    merged=[]
    for label in sorted(set(labels)):
        selected=flat[torch.as_tensor(labels==label,device=flat.device)].sum(0)
        span=selected.max()-selected.min()
        if float(span)>1e-8:merged.append(((selected-selected.min())/span).reshape(*size))
    if not merged:raise ValueError('No clustered masks')
    return torch.stack(merged),dict(feature_channels=int(len(valid)),valid_channels=int(valid.sum()),distance_threshold=threshold,linkage='complete',mask_count=len(merged))


def coverage_corrected_map(masks, weights):
    coverage=masks.sum(0)
    result=(masks*weights[:,None,None]).sum(0)/coverage.clamp_min(1e-12)
    return torch.where(coverage>1e-12,result,torch.zeros_like(result))


def explain_vit_cx(service,image,age,sex,site,target_class=None,progress=None,seed=123):
    try:
        with member_context(service,image,age,sex,site,target_class,'vit_cx',seconds=480) as c:
            model,x,m,target=c['model'],c['x'],c['meta'],c['target']
            captured=[]
            handle=model.backbone.trunk.blocks[-1].norm1.register_forward_hook(lambda module,args,out:captured.append(out.detach()))
            try:
                with torch.no_grad():c['objective'].forward(x,m)
            finally:handle.remove()
            if len(captured)!=1:raise ValueError('Feature hook did not match the current model')
            if progress:progress('Clustering patch-feature masks')
            masks,details=feature_masks(captured[0],x.shape[-2:])
            # No silent mask truncation: that would change the method.
            if len(masks)>192:raise ValueError(f'{len(masks)} masks exceed the CPU budget. No truncated map was produced.')
            original_probability=c['logits'].softmax(-1)[0,target]
            generator=torch.Generator(device=x.device).manual_seed(seed)
            weights=[]
            with torch.no_grad():
                for start in range(0,len(masks),2):
                    c['check_time']()
                    selected=masks[start:start+2,None]
                    noise=torch.randn((len(selected),*x.shape[1:]),generator=generator,device=x.device)*.1
                    outside=noise*(1-selected)
                    batch=torch.cat([x*selected+outside,x+outside],0)
                    scores=c['objective'].forward(batch,m.expand(len(batch),-1)).softmax(-1)[:,target]
                    # Same noise realization in each masked/unmasked pair.
                    weights.extend((scores[:len(selected)]-scores[len(selected):]+original_probability).cpu().tolist())
                    if progress:progress(f'ViT-CX masks {min(start+2,len(masks))}/{len(masks)}')
            c['check_time']()
            raw=coverage_corrected_map(masks,torch.tensor(weights,device=x.device))
            if not torch.isfinite(raw).all():raise ValueError('Non-finite ViT-CX relevance')
            span=float(raw.max()-raw.min())
            if span<1e-10:raise ValueError('ViT-CX produced no measurable spatial contrast')
            normalized=((raw-raw.min())/span).cpu().numpy()
            # Sequential colour scale: unlike signed IG/LRP, low is not opposition.
            color=np.stack([np.ones_like(normalized),1-normalized,1-normalized],-1)
            source=((x[0].permute(1,2,0).cpu().numpy()+1)*127.5).clip(0,255)
            return dict(c['common'],score='fold_probability',map_semantics='relative_relevance',
                member_score=float(original_probability),baseline='paired_noise_correction',
                image_map=dict(encoding='png_base64',width=x.shape[-1],height=x.shape[-2],data=png(color*255),original=png(source),values=raw.cpu().tolist()),
                diagnostics=dict(**details,seed=seed,noise_sigma=.1,pixel_coverage_corrected=True,raw_min=float(raw.min()),raw_max=float(raw.max())),
                elapsed_ms=round((time.monotonic()-c['started'])*1000),
                limitations='Experimental ViT-CX adapter, member 0 only, no TTA. Both duplicate image branches change together; metadata is fixed. Red is higher relative mask-based relevance, white is lower, not evidence of health or a lesion boundary.')
    except (ValueError,TimeoutError) as exc:
        return dict(status='unavailable',method='vit_cx',reason=str(exc))
