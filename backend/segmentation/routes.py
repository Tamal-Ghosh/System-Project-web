import hashlib
import logging
import os
from fastapi import APIRouter, File, HTTPException, UploadFile, Form, Header
from starlette.concurrency import run_in_threadpool
from dermfm.preprocessing import MAX_BYTES, decode_image
from .service import NnUNetService, SegmentationBusy, SegmentationUnavailable

logger = logging.getLogger(__name__)

def segmentation_router(service=None, case_sessions=None):
    if service is None:
        from .proxy import RemoteSegmentationService
        url = os.environ.get('SEGMENTATION_SERVICE_URL', '')
        provider = os.environ.get('SEGMENTATION_PROVIDER', 'segformer_b2')
        if url:
            service = RemoteSegmentationService(url)
        else:
            try:
                if provider == 'segformer_b2':
                    from .segformer_b2 import SegFormerB2Service
                    service = SegFormerB2Service()
                elif provider == 'grounded_sam2':
                    from .automatic import AutomaticSegmentationService
                    service = AutomaticSegmentationService()
                elif provider == 'sam2':
                    from .sam2_service import SAM2Service
                    service = SAM2Service()
                elif provider == 'nnunet':
                    service = NnUNetService()
                elif provider == 'segformer':
                    from .segformer import SegFormerService
                    service = SegFormerService()
                else:
                    raise ValueError('Unsupported segmentation provider')
            except Exception as exc:
                logger.warning("Segmentation service '%s' could not be loaded: %s", provider, exc)
                class _UnavailableService:
                    method = provider
                    requires_prompt = False
                    requires_image_type = False
                    allows_unspecified_type = True
                    def status(self):
                        return {'status': 'unavailable', 'reason': f'Segmentation service unavailable: {exc}'}
                    def predict(self, *args, **kwargs):
                        raise SegmentationUnavailable(f'Segmentation service unavailable: {exc}')
                service = _UnavailableService()
    router = APIRouter(prefix='/api/v1/segmentation', tags=['segmentation'])

    @router.get('/status')
    def status():
        return {'method': getattr(service, 'method', 'nnunetv2'), **service.status()}

    @router.post('')
    async def segment(image: UploadFile = File(...), box: str | None = Form(default=None), image_type: str | None = Form(default=None), site: str = Form(default='unknown'), analysis_id: str | None = Form(default=None), x_case_token: str = Header(default='')):
        contents = await image.read(MAX_BYTES + 1)
        try:
            decoded = await run_in_threadpool(decode_image, contents)
            options = {}
            if getattr(service, 'requires_prompt', False):
                from .prompt import validate_prompt
                options = validate_prompt(decoded, box, image_type, site)
            elif getattr(service, 'requires_image_type', False):
                from .prompt import validate_context
                if image_type is None and getattr(service,'allows_unspecified_type',False):image_type='unspecified'
                validate_context(image_type,site,allow_unspecified=getattr(service,'allows_unspecified_type',False))
                options = {'image_type':image_type,'site':site}
            result = await run_in_threadpool(service.predict, decoded, hashlib.sha256(contents).hexdigest(), **options)
            if case_sessions is not None and analysis_id and isinstance(result, dict) and result.get('status') == 'ok':
                w, h = int(result.get('width', 0)), int(result.get('height', 0))
                area = result.get('area_pixels')
                total = w * h
                seg_summary = {
                    'method': result.get('method', getattr(service, 'method', 'segformer_b2')),
                    'width': w,
                    'height': h,
                    'area_pixels': area,
                    'coverage_percent': round((area / total) * 100, 2) if isinstance(area, (int, float)) and total > 0 else None,
                    'notice': result.get('notice'),
                }
                try:
                    await run_in_threadpool(case_sessions.attach_fields, analysis_id, x_case_token, {'segmentation': seg_summary})
                except PermissionError:
                    pass
            return result
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except SegmentationBusy as exc:
            raise HTTPException(409, str(exc)) from exc
        except SegmentationUnavailable as exc:
            raise HTTPException(503, str(exc)) from exc
        except Exception as exc:
            logger.exception('Lesion segmentation failed')
            raise HTTPException(503, 'Segmentation failed. The classifier remains available.') from exc
        finally:
            await image.close()
    return router
