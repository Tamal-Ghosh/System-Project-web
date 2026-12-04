"""AttnLRP-based explicit adapter for the checksum-verified DermFM architecture.

Forward weights/scores stay fixed. Custom relation, pooling and L2-normalization
rules extend the original transformer scope and are labelled experimental.
"""
import math
import torch
from torch.nn import functional as F
from . import lrp_rules as R
from .xai_runtime import member_context,signed_result


def visual_relevance(model,image,check_time=lambda:None):
    t=model.backbone.trunk
    if t.rel_pos_bias is not None:raise ValueError('Relative position bias is not supported by this adapter')
    x=R.conv(image,t.patch_embed.proj).flatten(2).transpose(1,2)
    x=torch.cat([t.cls_token.expand(len(x),-1,-1),x],1)
    if t.pos_embed is not None:
        if t.pos_embed.shape[1]!=x.shape[1]:raise ValueError('Unexpected token geometry')
        x=R.add(x,t.pos_embed)
    for block in t.blocks:
        check_time()
        a=block.attn
        if a.relative_position_bias_table is not None:raise ValueError('Unsupported attention bias')
        inp=R.norm(x,block.norm1)
        bias=torch.cat([a.q_bias,torch.zeros_like(a.v_bias),a.v_bias]) if a.q_bias is not None else None
        # The LoRA qkv.weight property yields the exact effective weight.
        qkv=R.Linear.apply(inp,a.qkv.weight,bias,0.)
        q,k,v=qkv.reshape(len(x),x.shape[1],3,a.num_heads,-1).permute(2,0,3,1,4).unbind(0)
        attention=R.softmax(R.mm(R.mul(q,a.scale),k.transpose(-2,-1)))
        value=R.mm(attention,v).transpose(1,2).reshape(len(x),x.shape[1],-1)
        value=R.linear(value,a.proj,gamma=0.)
        if block.gamma_1 is not None:value=R.mul(value,block.gamma_1)
        x=R.add(x,value)
        value=R.norm(x,block.norm2)
        value=R.linear(R.gelu(R.linear(value,block.mlp.fc1)),block.mlp.fc2)
        if block.gamma_2 is not None:value=R.mul(value,block.gamma_2)
        x=R.add(x,value)
    patches=x[:,1:]
    pooled=R.norm(R.mean(patches,1),t.norm) if t.norm is not None else x[:,0]
    return R.normalize(R.linear(pooled,t.head)),R.normalize(R.linear(patches,t.head))


def pool_regions(module,patches):
    h=R.sequential(patches,module.project);b,n,w=h.shape;side=math.isqrt(n)
    axis=torch.linspace(-1,1,side,device=h.device,dtype=h.dtype)
    y,x=torch.meshgrid(axis,axis,indexing='ij');radius=torch.sqrt(x*x+y*y)/math.sqrt(2)
    pos=torch.stack([x,y,radius],-1).reshape(1,n,3).expand(b,-1,-1)
    def pool(values,coordinates,radial):
        scores=R.sequential(torch.cat([values,coordinates],-1),module.assign)
        prior=torch.stack([-radial,-4*(radial-.55).square(),radial],-1)
        weights=R.softmax(R.add(scores,.25*prior)).transpose(1,2)
        return R.identity(weights,lambda a:a/a.sum(-1,keepdim=True).clamp_min(1e-6))
    fine=pool(h,pos,pos[0,:,2])
    coarse=max(1,side//2)
    matrix=F.adaptive_avg_pool2d(torch.eye(n,device=h.device,dtype=h.dtype).reshape(n,1,side,side),(coarse,coarse)).reshape(n,-1).T
    coarse_h=R.mm(matrix[None],h);coarse_pos=matrix[None]@pos
    coarse_attention=R.mm(pool(coarse_h,coarse_pos,coarse_pos[0,:,2]),matrix)
    attention=torch.cat([fine,coarse_attention],1)
    return R.mm(attention,h)


def forward_relevance(model,image,metadata,check_time=lambda:None):
    d,patches=visual_relevance(model,image,check_time)
    # Identical input policy: one visual graph, distinct branch heads.
    c=d;dp=cp=patches
    m=R.sequential(metadata,model.meta)
    dr=pool_regions(model.derm_regions,dp);cr=pool_regions(model.clinical_regions,cp)
    def relations(a,b):
        aa=a[:,:,None,:].expand(-1,-1,b.shape[1],-1)
        bb=b[:,None,:,:].expand(-1,a.shape[1],-1,-1)
        difference=R.identity(R.add(aa,R.mul(bb,-1)),torch.abs)
        return R.sequential(torch.cat([aa,bb,difference,R.mul(aa,bb)],-1),model.relation).flatten(1,2)
    tokens=torch.cat([relations(dr,dr),relations(cr,cr),relations(dr,cr)],1)
    context=R.sequential(torch.cat([d,c,m],-1),model.context)
    queries=R.add(model.class_queries[None],R.linear(m,model.metadata_queries).reshape(-1,11,128))
    attention=R.softmax(R.mul(R.mm(queries,tokens.transpose(1,2)),1/math.sqrt(128)))
    evidence=R.mm(attention,tokens)
    regional=R.add(R.sum_(R.mul(evidence,model.evidence.weight[None]),-1),model.evidence.bias)
    return R.add(regional,R.linear(context,model.global_head))


def explain_attnlrp(service,image,age,sex,site,target_class=None,progress=None):
    try:
        with member_context(service,image,age,sex,site,target_class,'attnlrp',seconds=120) as c:
            if progress:progress('Propagating relevance through backbone and fusion head')
            point=c['x'].detach().requires_grad_(True)
            meta=c['meta'].detach().requires_grad_(True)
            with torch.enable_grad():
                logits=forward_relevance(c['model'],point,meta,c['check_time'])
                parity=float((logits.detach()-c['logits']).abs().max())
                if parity>1e-4:raise ValueError(f'Relevance adapter score mismatch ({parity:.5g}); no map was released.')
                seed=torch.zeros_like(logits);seed[0,c['target']]=logits[0,c['target']].detach()
                image_r,metadata_r=torch.autograd.grad(logits,(point,meta),grad_outputs=seed)
            c['check_time']()
            if not torch.isfinite(image_r).all() or not torch.isfinite(metadata_r).all():raise ValueError('Non-finite relevance; no map was released.')
            value=float(logits[0,c['target']].detach())
            total=float(image_r.sum()+metadata_r.sum())
            return signed_result(c,image_r.sum(1)[0].detach().cpu().numpy(),member_score=value,
                baseline='relevance_propagation',
                diagnostics=dict(forward_max_error=parity,image_relevance_sum=float(image_r.sum()),
                                 metadata_relevance_sum=float(metadata_r.sum()),unallocated_relevance=value-total,
                                 visual_gamma_linear=.05,visual_gamma_conv=.25,attention_rule='softmax_local_taylor_zplus_and_bilinear_split',
                                 extension_rules='Identity for pointwise activations/L2/pool-weight normalization; epsilon residual addition, uniform bilinear products.'),
                limitations='Experimental AttnLRP adaptation for member 0, no TTA. Includes the nonlinear fusion head. Red/blue are positive/negative allocated relevance, not IG or a lesion boundary. Biases, constants, normalization and softmax rules may leave unallocated relevance; a matching forward score is not a clinical validation.')
    except (ValueError,TimeoutError) as exc:
        return dict(status='unavailable',method='attnlrp',reason=str(exc))
