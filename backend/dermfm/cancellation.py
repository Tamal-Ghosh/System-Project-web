"""Cooperative cancellation at model module boundaries, never unsafe thread kills."""
import threading
import torch
from contextlib import contextmanager

active=threading.local()

def check_cancellation():
    event=getattr(active,'event',None)
    if event is not None and event.is_set():raise OperationCancelled('Operation cancelled')

class OperationCancelled(Exception):
    pass

@contextmanager
def cancellable_model(service, event):
    owner=threading.get_ident()
    handles=[]
    acquired=False
    saved=None
    previous=getattr(active,'event',None)
    active.event=event
    def check(*args):
        if threading.get_ident()==owner and event.is_set():
            raise OperationCancelled('Operation cancelled')
    predictor=getattr(service,'predictor',None)
    model=getattr(predictor,'model',None)
    lock=getattr(predictor,'lock',None)
    if not isinstance(model,torch.nn.Module):model=None;lock=None
    try:
        check()
        if lock is not None:
            while not lock.acquire(timeout=.1):check()
            acquired=True
            check()
            adapters=getattr(predictor,'adapters',None)
            if model is not None and adapters:
                keys=adapters[0]
                saved={name:value.detach().clone() for name,value in model.state_dict().items() if name in keys}
        if model is not None:
            # Hooks only inspect this worker thread; they cannot cancel another
            # user's operation. A running tensor kernel finishes before checking.
            handles=[module.register_forward_pre_hook(check) for module in model.modules()]
        yield
        check()
    finally:
        try:
            for handle in handles:handle.remove()
            if saved is not None and event.is_set():model.load_state_dict(saved,strict=False)
        finally:
            active.event=previous
            if acquired:lock.release()
