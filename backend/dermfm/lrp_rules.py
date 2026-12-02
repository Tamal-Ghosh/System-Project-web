"""Explicit relevance rules for a fixed forward model (not ordinary gradients).

Mathematical rules follow Achtibat et al., ICML 2024, Sections 3 and Appendix B.5.
This independent custom-fusion adapter is experimental, not the paper benchmark.
Relevance is seeded with the selected raw logit. Parameters receive no relevance.
"""
import torch
from torch.nn import functional as F

EPS=1e-6

def stable(x):
    return x+torch.where(x>=0,EPS,-EPS)

def reduce_like(value,source):
    return value.sum_to_size(source.shape)

class Linear(torch.autograd.Function):
    @staticmethod
    def forward(ctx,x,w,b,gamma):
        ctx.save_for_backward(x,w,b if b is not None else x.new_empty(0))
        ctx.gamma=gamma
        return F.linear(x,w,b)
    @staticmethod
    def backward(ctx,r):
        x,w,b=ctx.saved_tensors
        z=F.linear(x,w,None if not b.numel() else b)
        if not ctx.gamma:
            return x*((r/stable(z))@w),None,None,None
        # Generalized gamma (paper Eq.24): enhance contributions by their
        # sign, not by the weight sign alone (inputs can be negative).
        xp,xn=x.clamp_min(0),x.clamp_max(0)
        wp,wn=w.clamp_min(0),w.clamp_max(0)
        positive=F.linear(xp,wp)+F.linear(xn,wn)
        negative=F.linear(xp,wn)+F.linear(xn,wp)
        if b.numel():
            positive=positive+b.clamp_min(0);negative=negative+b.clamp_max(0)
        rp=torch.where(z>0,r/stable(z+ctx.gamma*positive),0.)
        rn=torch.where(z<=0,r/stable(z+ctx.gamma*negative),0.)
        base=x*((rp+rn)@w)
        enhanced=xp*(rp@wp+rn@wn)+xn*(rp@wn+rn@wp)
        return base+ctx.gamma*enhanced,None,None,None

def linear(x,module,gamma=.05,bias=None):
    return Linear.apply(x,module.weight,module.bias if bias is None else bias,gamma)

class Conv(torch.autograd.Function):
    @staticmethod
    def forward(ctx,x,w,b,stride,padding,dilation,groups,gamma):
        ctx.save_for_backward(x,w,b if b is not None else x.new_empty(0))
        ctx.options=(stride,padding,dilation,groups);ctx.gamma=gamma
        return F.conv2d(x,w,b,stride,padding,dilation,groups)
    @staticmethod
    def backward(ctx,r):
        x,w,b=ctx.saved_tensors;s,p,d,g=ctx.options
        xp,xn=x.clamp_min(0),x.clamp_max(0)
        wp,wn=w.clamp_min(0),w.clamp_max(0)
        def forward(v,weight):return F.conv2d(v,weight,None,s,p,d,g)
        z=forward(x,w)
        if b.numel():z=z+b[None,:,None,None]
        positive=forward(xp,wp)+forward(xn,wn)
        negative=forward(xp,wn)+forward(xn,wp)
        if b.numel():
            positive=positive+b.clamp_min(0)[None,:,None,None]
            negative=negative+b.clamp_max(0)[None,:,None,None]
        rp=torch.where(z>0,r/stable(z+ctx.gamma*positive),0.)
        rn=torch.where(z<=0,r/stable(z+ctx.gamma*negative),0.)
        def backward(v,weight):return torch.nn.grad.conv2d_input(x.shape,weight,v,s,p,d,g)
        relevance=x*backward(rp+rn,w)+ctx.gamma*(xp*(backward(rp,wp)+backward(rn,wn))+xn*(backward(rp,wn)+backward(rn,wp)))
        return relevance,None,None,None,None,None,None,None

def conv(x,module):
    return Conv.apply(x,module.weight,module.bias,module.stride,module.padding,module.dilation,module.groups,.25)

class Add(torch.autograd.Function):
    @staticmethod
    def forward(ctx,a,b):
        ctx.save_for_backward(a,b);return a+b
    @staticmethod
    def backward(ctx,r):
        a,b=ctx.saved_tensors;ratio=r/stable(a+b)
        return reduce_like(ratio*a,a) if ctx.needs_input_grad[0] else None,reduce_like(ratio*b,b) if ctx.needs_input_grad[1] else None

def add(a,b):return Add.apply(a,torch.as_tensor(b,device=a.device,dtype=a.dtype))

class Multiply(torch.autograd.Function):
    @staticmethod
    def forward(ctx,a,b):
        ctx.a_shape=a.shape;ctx.b_shape=b.shape
        return a*b
    @staticmethod
    def backward(ctx,r):
        count=sum(ctx.needs_input_grad)
        return (r/count).sum_to_size(ctx.a_shape) if ctx.needs_input_grad[0] else None,(r/count).sum_to_size(ctx.b_shape) if ctx.needs_input_grad[1] else None

def mul(a,b):return Multiply.apply(a,torch.as_tensor(b,device=a.device,dtype=a.dtype))

class Matmul(torch.autograd.Function):
    @staticmethod
    def forward(ctx,a,b):
        ctx.save_for_backward(a,b);return a@b
    @staticmethod
    def backward(ctx,r):
        a,b=ctx.saved_tensors
        count=sum(ctx.needs_input_grad)
        ratio=r/stable((a@b)*count)
        ra=reduce_like((ratio@b.transpose(-1,-2))*a,a) if ctx.needs_input_grad[0] else None
        rb=reduce_like((a.transpose(-1,-2)@ratio)*b,b) if ctx.needs_input_grad[1] else None
        return ra,rb

def mm(a,b):return Matmul.apply(a,b)

class Sum(torch.autograd.Function):
    @staticmethod
    def forward(ctx,x,dim,keepdim):
        ctx.save_for_backward(x);ctx.dim=dim;ctx.keepdim=keepdim
        return x.sum(dim,keepdim=keepdim)
    @staticmethod
    def backward(ctx,r):
        x,=ctx.saved_tensors
        if not ctx.keepdim:r=r.unsqueeze(ctx.dim)
        return x*r/stable(x.sum(ctx.dim,keepdim=True)),None,None

def sum_(x,dim,keepdim=False):return Sum.apply(x,dim,keepdim)
def mean(x,dim,keepdim=False):return mul(sum_(x,dim,keepdim),1/x.shape[dim])

class Softmax(torch.autograd.Function):
    @staticmethod
    def forward(ctx,x,dim):
        y=x.softmax(dim);ctx.save_for_backward(x,y);ctx.dim=dim;return y
    @staticmethod
    def backward(ctx,r):
        x,y=ctx.saved_tensors
        # ViT-specific z+ rule on the local softmax Taylor contributions
        # (paper Appendix A.2.3/B.5), rather than the unstable unnormalized DT
        # rule commonly used for LLMs. For output j, positive contributions are
        # max(x_j(1-p_j),0) on the diagonal and max(-x_i p_i,0) otherwise.
        off=(-x*y).clamp_min(0)
        diagonal=(x*(1-y)).clamp_min(0)
        bias=(1-x+(x*y).sum(ctx.dim,keepdim=True)).clamp_min(0)
        denominator=(off.sum(ctx.dim,keepdim=True)-off+diagonal+bias).clamp_min(EPS)
        ratio=r/denominator
        return off*(ratio.sum(ctx.dim,keepdim=True)-ratio)+diagonal*ratio,None

def softmax(x,dim=-1):return Softmax.apply(x,dim)

class IdentityRule(torch.autograd.Function):
    @staticmethod
    def forward(ctx,x,operation):return operation(x)
    @staticmethod
    def backward(ctx,r):return r,None

def identity(x,operation):return IdentityRule.apply(x,operation)
def normalize(x):return identity(x,lambda v:F.normalize(v.float(),dim=-1))
def gelu(x):return identity(x,F.gelu)

class LayerNorm(torch.autograd.Function):
    @staticmethod
    def forward(ctx,x,w,b,eps):
        ctx.save_for_backward(x,w,b);ctx.eps=eps
        return F.layer_norm(x,(x.shape[-1],),w,b,eps)
    @staticmethod
    def backward(ctx,r):
        original,w,b=ctx.saved_tensors
        with torch.enable_grad():
            x=original.detach().requires_grad_(True)
            center=x-x.mean(-1,keepdim=True)
            std=(center.square().mean(-1,keepdim=True)+ctx.eps).sqrt().detach()
            y=center/std*w+b
            gradient=torch.autograd.grad(y,x,r/stable(y))[0]
        return gradient*original,None,None,None

def norm(x,module):
    if isinstance(module,torch.nn.Identity):return x
    if not isinstance(module,torch.nn.LayerNorm):raise ValueError('Unsupported normalization module')
    return LayerNorm.apply(x,module.weight,module.bias,module.eps)

def sequential(x,module):
    for layer in module:
        if isinstance(layer,torch.nn.Linear):x=linear(x,layer)
        elif isinstance(layer,torch.nn.LayerNorm):x=norm(x,layer)
        elif isinstance(layer,torch.nn.GELU):x=gelu(x)
        elif isinstance(layer,torch.nn.Identity):pass
        else:raise ValueError(f'No relevance rule for {type(layer).__name__}')
    return x
