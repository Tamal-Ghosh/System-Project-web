"""Adapter for the supplied, checksum-verified E55 paired-image deployment bundle."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import time
import uuid
from .loader import CLASSES, SITES
from .metrics import summarize
from .calibration import load_temperature_calibration
from .preprocessing import assess_image_quality
from .rejection import evaluate_rejection_policy
from .conformal import evaluate_conformal_prediction
try:
    from clinical.next_step import evaluate_probable_next_step
except ImportError:
    evaluate_probable_next_step = None


class E55Service:
    def __init__(self, root):
        root = Path(root).resolve()
        manifest = json.loads((root/'manifest.json').read_text())
        if manifest.get('experiment') != 'E55_multiscale_regions_Kaggle' or manifest.get('variant') != 'multiscale_regions':
            raise ValueError('Expected the E55 multiscale deployment bundle')
        if manifest.get('sha256') != 'c769f025f83f3f0fb74ebe2580d3f45b250e5a98a0c5e3385b57b9b7d13669ec':
            raise ValueError('Unexpected E55 checkpoint provenance')
        # The supplied runtime verifies checkpoint size/hash and embedded source hashes.
        sys.path.insert(0, str(root))
        try:
            spec = importlib.util.spec_from_file_location('e55_bundle_inference', root/'web_inference.py')
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            self.predictor = module.Predictor(root, device=os.getenv('DERMFM_DEVICE', 'cpu'))
        finally:
            sys.path.remove(str(root))
        if tuple(self.predictor.classes) != CLASSES or tuple(self.predictor.vocab) != SITES:
            raise ValueError('E55 classes or metadata order mismatch')
        self.version = 'e55-multiscale-' + manifest['sha256'][:16]
        self.requires_clinical = True
        calibration_path = os.getenv('DERMFM_CALIBRATION') or None
        self.calibration = load_temperature_calibration(calibration_path, self.version, 'single_dermoscopic_duplicated')

    def predict(self, image, age, sex, site='unknown', clinical=None):
        duplicated = clinical is None
        if duplicated:
            clinical = image
        started = time.perf_counter()
        raw = self.predictor.predict(image, clinical, age, sex, site)
        raw_scores = [float(raw['raw_probabilities'][label]) for label in CLASSES]
        calibration = getattr(self, 'calibration', None)
        if calibration is not None and calibration.input_policy != ('single_dermoscopic_duplicated' if duplicated else 'paired_dermoscopic_clinical'):
            raise ValueError('Calibrated input policy does not match this request')
        scores = calibration.apply(raw_scores).tolist() if calibration else raw_scores
        entropy, margin = summarize(scores)
        scores_list = [dict(label=label,score=value) for label,value in zip(CLASSES,scores)]
        quality = assess_image_quality(image)
        rejection = evaluate_rejection_policy(
            scores=scores_list,
            entropy=entropy,
            margin=margin,
            agreement=None,
            image_quality=quality,
        )
        from .multiscale_explain import input_digest
        input_hash = input_digest(self.predictor, image, age, sex, site, clinical)
        input_policy = 'single_dermoscopic_duplicated' if duplicated else 'paired_dermoscopic_clinical'
        conformal = evaluate_conformal_prediction(scores_list, coverage=0.95, input_policy=input_policy)
        winner = max(range(len(scores)), key=scores.__getitem__)
        next_step = (
            evaluate_probable_next_step(
                leading_class=CLASSES[winner],
                scores=scores_list,
                rejection=rejection,
                conformal_prediction=conformal,
                image_quality=quality,
                uncertainty=dict(normalized_entropy=entropy, top_two_margin=margin),
                metadata=dict(age=age, sex=sex, site=site or 'unknown'),
            )
            if evaluate_probable_next_step is not None
            else None
        )
        return dict(analysis_id=str(uuid.uuid4()), model_version=self.version,
            classes=list(CLASSES), leading_class=CLASSES[winner],
            scores=scores_list,
            conformal_prediction=conformal,
            assessment_status=rejection["status"], rejection=rejection,
            image_quality=quality,
            probable_next_step=next_step,
            clinical_next_step=next_step,
            decision_scores=raw['decision_scores'], positive_categories=raw['positive_categories'],
            uncertainty=dict(normalized_entropy=entropy, top_two_margin=margin),
            calibration=(calibration.public_summary() if calibration else dict(applied=False, temperature=None, reason='No validated temperature artifact is configured for this exact model and input policy.')),
            uncalibrated_scores=([dict(label=label, score=float(value)) for label,value in zip(CLASSES,raw_scores)] if calibration else None),
            decision_scores_basis='uncalibrated_probabilities',
            ensemble=dict(member_count=5,agreement=None), metadata=dict(age=age,sex=sex,site=site),
            input_policy='single_dermoscopic_duplicated' if duplicated else 'paired_dermoscopic_clinical', tta=True, input_hash=input_hash,
            elapsed_ms=round((time.perf_counter()-started)*1000), persistence='not_saved',
            capabilities=dict(xai=['attnlrp', 'vit_cx'] if duplicated and calibration is None and self.predictor.device.type == 'cpu' else [],grad_cam='not_implemented',shap='not_implemented',attention='not_validated',clinical_next_step='active'),
            unavailable=['ensemble_agreement','ood'],
            limitations=(['Single-image duplication is an unvalidated adaptation of paired-image training.'] if duplicated else []) + ['Research model; clinical validity has not been established.',
                ('Temperature scaling does not establish clinical validity.' if calibration else 'Raw class scores are not calibrated clinical disease risks.'),
                'Threshold-mapped decision scores are not probabilities.',
                'Image attribution is available via AttnLRP and ViT-CX for single dermoscopic images.'])
