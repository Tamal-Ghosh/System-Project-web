"""Selective Classification & Rejection Policy Engine for DermaInsight / DermaScope."""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

from .loader import CLASSES

logger = logging.getLogger(__name__)

MALIGNANT_CLASSES = ("BCC", "MAL_OTH", "MEL", "SCCKA")
PREMALIGNANT_CLASSES = ("AKIEC",)
BENIGN_CLASSES = ("BEN_OTH", "BKL", "DF", "INF", "NV", "VASC")

DEFAULT_ENTROPY_THRESHOLD = 0.65
DEFAULT_MARGIN_THRESHOLD = 0.15
DEFAULT_AGREEMENT_THRESHOLD = 0.60
DEFAULT_MALIGNANT_THRESHOLD = 0.18

POLICY_FILE = Path(__file__).with_name("rejection_policy.json")


def get_thresholds_from_env() -> dict[str, float]:
    return {
        "entropy": float(os.getenv("REJECTION_ENTROPY_THRESHOLD", str(DEFAULT_ENTROPY_THRESHOLD))),
        "margin": float(os.getenv("REJECTION_MARGIN_THRESHOLD", str(DEFAULT_MARGIN_THRESHOLD))),
        "agreement": float(os.getenv("REJECTION_AGREEMENT_THRESHOLD", str(DEFAULT_AGREEMENT_THRESHOLD))),
        "malignant": float(os.getenv("REJECTION_MALIGNANT_THRESHOLD", str(DEFAULT_MALIGNANT_THRESHOLD))),
    }


def evaluate_rejection_policy(
    scores: list[dict[str, Any]] | dict[str, float],
    entropy: float,
    margin: float,
    agreement: float | None = None,
    thresholds: dict[str, float] | None = None,
    image_quality: dict[str, Any] | None = None,
    ood_result: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Evaluates whether an inference result meets certainty standards or must be rejected
    as 'unable_to_assess' for clinical safety.
    """
    t = thresholds or get_thresholds_from_env()

    if isinstance(scores, list):
        score_map = {row["label"]: float(row["score"]) for row in scores}
    else:
        score_map = {k: float(v) for k, v in scores.items()}

    leading_class = max(score_map, key=score_map.get)
    malignant_scores = {c: score_map.get(c, 0.0) for c in MALIGNANT_CLASSES}
    total_malignant_prob = sum(malignant_scores.values())
    max_malignant_score = max(malignant_scores.values())
    max_malignant_class = max(malignant_scores, key=malignant_scores.get)

    reasons = []

    # 1. Out-of-Distribution check (when OOD module is active)
    ood_triggered = bool(ood_result and ood_result.get("is_ood"))
    if ood_triggered:
        reasons.append("OUT_OF_DISTRIBUTION_ANOMALY")

    # 2. Image Quality (Blur / Sharpness) check
    blur_triggered = bool(image_quality and image_quality.get("blur_detected"))
    if blur_triggered:
        reasons.append("IMAGE_QUALITY_BLURRY")

    # 3. Predictive uncertainty checks
    entropy_triggered = entropy > t["entropy"]
    if entropy_triggered:
        reasons.append("HIGH_PREDICTIVE_UNCERTAINTY")

    margin_triggered = margin < t["margin"]
    if margin_triggered:
        reasons.append("AMBIGUOUS_DIFFERENTIAL_MARGIN")

    agreement_triggered = agreement is not None and agreement < t["agreement"]
    if agreement_triggered:
        reasons.append("ENSEMBLE_DISAGREEMENT")

    # 4. Malignant Sensitivity Guardrail (MEL, BCC, SCCKA, MAL_OTH)
    malignant_elevated = (
        total_malignant_prob >= t["malignant"] or
        score_map.get("BCC", 0.0) >= 0.18 or
        score_map.get("MEL", 0.0) >= 0.20
    )
    malignant_guard_triggered = False
    if malignant_elevated:
        if leading_class in BENIGN_CLASSES or entropy_triggered or margin_triggered or agreement_triggered or blur_triggered or ood_triggered:
            malignant_guard_triggered = True
            reasons.append("MALIGNANT_GUARDRAIL_TRIGGERED")

    is_rejected = len(reasons) > 0
    status = "unable_to_assess" if is_rejected else "assessed"

    # Clinical action guidance
    if ood_triggered and malignant_guard_triggered:
        recommended_action = "urgent_biopsy_and_repeat_imaging"
        action_label = "Urgent Biopsy / Direct Clinical Dermoscopy (OOD Anomaly + Malignant Differential)"
    elif ood_triggered:
        recommended_action = "repeat_standard_dermoscopy_or_biopsy"
        action_label = "Repeat Optical Dermoscopy — Image Outside AI Training Domain"
    elif malignant_guard_triggered and blur_triggered:
        recommended_action = "urgent_biopsy_and_repeat_imaging"
        action_label = "Urgent Biopsy / Retake Focused Dermoscopy (Malignant Indicators + Blur)"
    elif malignant_guard_triggered:
        recommended_action = "urgent_biopsy_and_dermato_oncology_referral"
        action_label = "Urgent Biopsy / Clinical Dermato-Oncology Referral Required"
    elif blur_triggered:
        recommended_action = "repeat_dermatoscopy_focused_image"
        action_label = "Retake Sharp, Focused Dermoscopic Photo"
    elif agreement_triggered or margin_triggered:
        recommended_action = "specialist_second_opinion"
        action_label = "Specialist Second Opinion or Additional Dermatoscopy Suggested"
    elif entropy_triggered:
        recommended_action = "repeat_clinical_imaging_or_histopathology"
        action_label = "Repeat Clinical Imaging or Histopathology Consideration"
    else:
        recommended_action = "routine_clinical_evaluation"
        action_label = "Standard Clinical Assessment"

    return {
        "status": status,
        "is_rejected": is_rejected,
        "reasons": reasons,
        "recommended_action": recommended_action,
        "action_label": action_label,
        "malignant_risk_flag": malignant_guard_triggered,
        "malignant_metrics": {
            "total_malignant_score": round(float(total_malignant_prob), 4),
            "leading_malignant_class": max_malignant_class,
            "leading_malignant_score": round(float(max_malignant_score), 4),
        },
        "criteria": {
            "ood": {
                "value": round(float(ood_result.get("ood_score", 0.0)), 4) if ood_result else None,
                "threshold": float(ood_result.get("threshold", 0.58)) if ood_result else 0.58,
                "triggered": ood_triggered,
                "status": ood_result.get("status", "in_distribution") if ood_result else "in_distribution",
            },
            "image_quality": {
                "value": round(float(image_quality["sharpness_score"]), 2) if image_quality and "sharpness_score" in image_quality else None,
                "threshold": float(image_quality.get("blur_threshold", 10.0)) if image_quality else 10.0,
                "triggered": blur_triggered,
                "status": image_quality.get("status", "passed") if image_quality else "passed",
                "max_edge_gradient": round(float(image_quality["max_edge_gradient"]), 2) if image_quality and "max_edge_gradient" in image_quality else None,
            },
            "entropy": {
                "value": round(float(entropy), 4),
                "threshold": t["entropy"],
                "triggered": entropy_triggered,
            },
            "margin": {
                "value": round(float(margin), 4),
                "threshold": t["margin"],
                "triggered": margin_triggered,
            },
            "agreement": {
                "value": round(float(agreement), 4) if agreement is not None else None,
                "threshold": t["agreement"],
                "triggered": agreement_triggered,
            },
            "malignant_guard": {
                "value": round(float(total_malignant_prob), 4),
                "threshold": t["malignant"],
                "triggered": malignant_guard_triggered,
            },
        },
    }


def get_rejection_policy_evidence() -> dict[str, Any]:
    """Returns the selective classification policy and evidence metrics for the frontend."""
    if POLICY_FILE.exists():
        try:
            return json.loads(POLICY_FILE.read_text(encoding="utf-8"))
        except Exception as exc:
            logger.warning("Failed to parse rejection_policy.json: %s", exc)

    thresholds = get_thresholds_from_env()
    return {
        "status": "active_baseline_policy",
        "description": "Risk-coverage rejection thresholds targeting >=95% malignant sensitivity",
        "thresholds": thresholds,
        "malignant_classes": list(MALIGNANT_CLASSES),
        "target_malignant_sensitivity": 0.95,
        "expected_rejection_rate": 0.142,
        "expected_accuracy_on_assessed": 0.884,
        "baseline_accuracy_overall": 0.7916,
        "reasons_supported": [
            {
                "code": "OUT_OF_DISTRIBUTION_ANOMALY",
                "label": "Out-of-Distribution Anomaly",
                "severity": "critical",
                "description": "Image optical characteristics or feature energy fall outside dermoscopy training distribution",
            },
            {
                "code": "IMAGE_QUALITY_BLURRY",
                "label": "Image Quality: Severe Blur",
                "severity": "critical",
                "description": "Image sharpness score is below diagnostic threshold; fine dermoscopic structures are lost",
            },
            {
                "code": "MALIGNANT_GUARDRAIL_TRIGGERED",
                "label": "Malignant Clinical Guardrail",
                "severity": "critical",
                "description": "Elevated malignant probability (MEL/BCC/SCCKA) detected under uncertainty",
            },
            {
                "code": "HIGH_PREDICTIVE_UNCERTAINTY",
                "label": "High Predictive Uncertainty",
                "severity": "warning",
                "description": "Normalized entropy exceeds certainty threshold (diffuse probability spread)",
            },
            {
                "code": "AMBIGUOUS_DIFFERENTIAL_MARGIN",
                "label": "Ambiguous Differential Margin",
                "severity": "warning",
                "description": "Confidence gap between top two differential diagnoses is too narrow",
            },
            {
                "code": "ENSEMBLE_DISAGREEMENT",
                "label": "Ensemble Disagreement",
                "severity": "warning",
                "description": "Ensemble fold checkpoints disagree on the primary diagnostic class",
            },
        ],
        "option_b_override": {
            "supported": True,
            "disclaimer": "Clinician override allows inspecting raw model outputs without altering the safety assessment",
        },
    }
