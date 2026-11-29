"""
Out-of-Distribution (OOD) Detection Module for DermaInsight / DermaScope.

Evaluates whether incoming dermoscopic examination inputs (image + model responses + metadata)
fall within the calibrated clinical training distribution (In-Distribution) or represent
anomalies, non-dermoscopic photos, artifactual inputs, or unrepresented pathologies (Out-of-Distribution).
"""
from __future__ import annotations

import logging
import os
from typing import Any, Sequence
import numpy as np
from PIL import Image

from .loader import SITES

logger = logging.getLogger(__name__)

# Default OOD thresholds (can be tuned via environment variables)
DEFAULT_OOD_THRESHOLD = 0.58
DEFAULT_BORDERLINE_THRESHOLD = 0.35
DEFAULT_MIN_MSP_THRESHOLD = 0.22  # Maximum softmax probability minimum anchor
DEFAULT_MAX_ENERGY_THRESHOLD = -0.50  # Energy threshold in logit space


def evaluate_image_domain_profile(image: Image.Image) -> dict[str, Any]:
    """
    Analyzes physical and chromatic characteristics of the uploaded image to ensure
    it belongs to the dermatoscopy optical domain (human skin chromophores, melanin,
    hemoglobin, non-monochromatic, adequate dynamic range).
    """
    rgb = np.array(image.convert("RGB"), dtype=np.float64)
    if rgb.shape[0] < 8 or rgb.shape[1] < 8:
        return {
            "status": "fail",
            "domain_score": 1.0,
            "color_divergence": 1.0,
            "reasons": ["IMAGE_RESOLUTION_TOO_LOW"],
            "details": "Image resolution too low for clinical dermatoscopy analysis.",
        }

    norm_rgb = rgb / 255.0
    r = norm_rgb[:, :, 0]
    g = norm_rgb[:, :, 1]
    b = norm_rgb[:, :, 2]

    # 1. Monochromatic / Grayscale check
    rg_diff = np.abs(r - g).mean()
    gb_diff = np.abs(g - b).mean()
    chroma_dispersion = float(rg_diff + gb_diff)
    is_monochrome = chroma_dispersion < 0.025

    # 2. Extreme exposure / blank / washed-out check
    luminance = 0.299 * r + 0.587 * g + 0.114 * b
    mean_lum = float(luminance.mean())
    std_lum = float(luminance.std())
    is_overexposed = mean_lum > 0.96 or (mean_lum > 0.90 and std_lum < 0.02)
    is_underexposed = mean_lum < 0.04 or (mean_lum < 0.08 and std_lum < 0.02)
    is_blank = std_lum < 0.008

    # 3. Unnatural chromaticity, skin-domain coverage, & hyper-saturation
    mean_r = float(r.mean())
    mean_g = float(g.mean())
    mean_b = float(b.mean())

    skin_mask = (r > g * 0.82) & (r >= b * 0.92) & ((r - b) > 0.015)
    skin_ratio = float(skin_mask.mean())
    cool_mask = (b > r + 0.05) | (g > r + 0.06)
    cool_ratio = float(cool_mask.mean())

    mx = norm_rgb.max(axis=2)
    mn = norm_rgb.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0.0)
    mean_sat = float(sat.mean())
    high_sat_ratio = float((sat > 0.65).mean())
    hyper_saturated = high_sat_ratio > 0.25 or mean_sat > 0.62

    unnatural_color = False
    if mean_b > (mean_r + 0.18) or (mean_g > (mean_r + 0.22)):
        unnatural_color = True

    low_skin_coverage = skin_ratio < 0.45 or cool_ratio > 0.22
    borderline_skin_coverage = (not low_skin_coverage) and (skin_ratio < 0.65 or cool_ratio > 0.10)

    domain_reasons = []
    if is_monochrome:
        domain_reasons.append("MONOCHROMATIC_NON_DERMOSCOPIC_IMAGE")
    if is_overexposed:
        domain_reasons.append("OVEREXPOSED_OR_WASHED_OUT_IMAGE")
    if is_underexposed:
        domain_reasons.append("UNDEREXPOSED_OR_DARK_FRAME")
    if is_blank:
        domain_reasons.append("UNIFORM_BLANK_CANVAS")
    if unnatural_color or low_skin_coverage or hyper_saturated:
        domain_reasons.append("NON_BIOLOGICAL_COLOR_SPECTRUM")

    domain_penalty = 0.0
    if is_monochrome:
        domain_penalty += 0.65
    if is_overexposed or is_underexposed or is_blank:
        domain_penalty += 0.80
    if unnatural_color:
        domain_penalty += 0.70
    if low_skin_coverage:
        domain_penalty += 0.65
    elif borderline_skin_coverage:
        domain_penalty += 0.28
    if hyper_saturated:
        domain_penalty += 0.65

    domain_penalty = min(1.0, domain_penalty)
    status = "fail" if domain_penalty >= 0.50 else "warn" if domain_penalty > 0.15 else "pass"

    return {
        "status": status,
        "domain_score": round(float(domain_penalty), 4),
        "chroma_dispersion": round(float(chroma_dispersion), 4),
        "skin_ratio": round(float(skin_ratio), 4),
        "cool_ratio": round(float(cool_ratio), 4),
        "mean_luminance": round(float(mean_lum), 4),
        "luminance_std": round(float(std_lum), 4),
        "is_monochrome": is_monochrome,
        "is_extreme_exposure": is_overexposed or is_underexposed or is_blank,
        "unnatural_color": unnatural_color or low_skin_coverage or hyper_saturated,
        "reasons": domain_reasons,
        "details": (
            "Non-dermoscopic visual profile detected."
            if domain_reasons
            else "Visual color spectrum and optical contrast conform to clinical skin dermoscopy."
        ),
    }


def compute_energy_score(probabilities: Sequence[float], temperature: float = 1.0) -> float:
    """Computes free energy score from class probabilities."""
    p = np.asarray(probabilities, dtype=np.float64)
    p = np.clip(p, 1e-12, 1.0)
    if abs(temperature - 1.0) < 1e-5:
        norm_entropy = -float((p * np.log(p)).sum() / np.log(len(p)))
        max_p = float(p.max())
        energy = (norm_entropy * 2.0) - (max_p * 2.0)
        return float(energy)
    powered = np.power(p, 1.0 / temperature)
    energy = -temperature * float(np.log(powered.sum() + 1e-12))
    return float(energy)


def compute_ensemble_divergence(members: list[Sequence[float]]) -> float:
    """Measures cross-fold disagreement across ensemble predictions in [0.0, 1.0]."""
    if not members or len(members) < 2:
        return 0.0

    arr = np.asarray(members, dtype=np.float64)
    divergence_sum = 0.0
    pairs = 0
    num_members = len(arr)
    for i in range(num_members):
        for j in range(i + 1, num_members):
            tv_dist = 0.5 * np.sum(np.abs(arr[i] - arr[j]))
            divergence_sum += tv_dist
            pairs += 1

    return float(divergence_sum / max(1, pairs))


def evaluate_ood(
    image: Image.Image | None,
    probabilities: Sequence[float],
    members: list[Sequence[float]] | None = None,
    metadata: dict[str, Any] | None = None,
    threshold: float | None = None,
) -> dict[str, Any]:
    """Comprehensive Out-of-Distribution (OOD) evaluator for DermaInsight E38 / E55."""
    ood_threshold = threshold or float(os.getenv("OOD_DETECTION_THRESHOLD", str(DEFAULT_OOD_THRESHOLD)))
    borderline_threshold = float(os.getenv("OOD_BORDERLINE_THRESHOLD", str(DEFAULT_BORDERLINE_THRESHOLD)))

    p = np.asarray(probabilities, dtype=np.float64)
    if len(p) != 11:
        raise ValueError(f"Expected 11 class probabilities, got {len(p)}")

    max_prob = float(p.max())
    sorted_p = np.sort(p)
    top_two_margin = float(sorted_p[-1] - sorted_p[-2])
    norm_entropy = float(-(p * np.log(np.maximum(p, 1e-15))).sum() / np.log(len(p)))

    domain_result = evaluate_image_domain_profile(image) if image is not None else {
        "status": "pass", "domain_score": 0.0, "reasons": [], "details": "Image domain check passed."
    }

    energy_score = compute_energy_score(p)
    divergence = compute_ensemble_divergence(members) if members else 0.0

    meta_reasons = []
    if metadata:
        age = metadata.get("age")
        if age is not None and (float(age) < 0 or float(age) > 120):
            meta_reasons.append("INVALID_PATIENT_AGE_DOMAIN")
        site = metadata.get("site")
        if site and site not in (*SITES, "unknown", "", None):
            meta_reasons.append("UNRECOGNIZED_ANATOMICAL_SITE")

    has_ensemble = bool(members and len(members) >= 2)
    if has_ensemble:
        domain_weight = 0.35
        energy_weight = 0.30
        anchor_weight = 0.20
        divergence_weight = 0.15
    else:
        domain_weight = 0.35
        energy_weight = 0.40
        anchor_weight = 0.25
        divergence_weight = 0.0

    msp_penalty = max(0.0, min(1.0, (DEFAULT_MIN_MSP_THRESHOLD * 2.0 - max_prob) / (DEFAULT_MIN_MSP_THRESHOLD * 2.0)))
    ambiguity_penalty = max(0.0, min(1.0, (norm_entropy - 0.35) / 0.55)) if (norm_entropy > 0.65 or top_two_margin < 0.15) else 0.0
    anchor_penalty = max(msp_penalty, ambiguity_penalty)

    energy_norm = max(0.0, min(1.0, (energy_score + 1.2) / 2.2))
    divergence_penalty = max(0.0, min(1.0, divergence / 0.40))

    ood_score = (
        domain_weight * domain_result["domain_score"]
        + energy_weight * energy_norm
        + anchor_weight * anchor_penalty
        + divergence_weight * divergence_penalty
    )

    if domain_result["domain_score"] >= 0.65:
        ood_score = max(ood_score, domain_result["domain_score"])

    if energy_norm > 0.75 and (norm_entropy > 0.65 or top_two_margin < 0.15):
        ood_score = max(ood_score, max(ood_threshold, 0.68))
    elif energy_norm > 0.75:
        ood_score = max(ood_score, borderline_threshold + 0.05)

    ood_score = round(float(np.clip(ood_score, 0.0, 1.0)), 4)
    confidence_in_distribution = round(float(1.0 - ood_score), 4)

    is_ood = bool(ood_score >= ood_threshold)
    is_borderline = bool(not is_ood and ood_score >= borderline_threshold)

    all_reasons = list(domain_result["reasons"]) + list(meta_reasons)
    if anchor_penalty > 0.70:
        all_reasons.append("DIFFUSE_CLASS_ANCHOR")
    if energy_norm > 0.75:
        all_reasons.append("HIGH_FEATURE_ENERGY_NOVELTY")
    if divergence_penalty > 0.70:
        all_reasons.append("HIGH_ENSEMBLE_DIVERGENCE")

    if is_ood:
        status = "out_of_distribution"
        risk_level = "critical" if ood_score >= 0.75 else "high"
        verdict_label = "Out-of-Distribution Rejected"
        summary = (
            "Input exhibits characteristics outside the dermatoscopy training distribution. "
            "Model predictions may be unreliable."
        )
        recommendation = (
            "Do NOT rely solely on automated classification. Re-examine the lesion directly, "
            "obtain a standard optical dermoscopic image, or perform histopathologic evaluation."
        )
    elif is_borderline:
        status = "borderline"
        risk_level = "moderate"
        verdict_label = "Borderline Input Distribution"
        summary = (
            "Input exhibits mild distribution variance or elevated predictive ambiguity. "
            "Model scores should be carefully correlated with physical examination."
        )
        recommendation = (
            "Verify image focus and standard dermoscopic illumination. Correlate with clinical history."
        )
    else:
        status = "in_distribution"
        risk_level = "low"
        verdict_label = "Dermoscopic In-Distribution (Verified)"
        summary = (
            "Input conforms to calibrated dermoscopic skin lesion distribution across optical profile "
            "and feature novelty metrics."
        )
        recommendation = (
            "Standard clinical review. Model outputs reflect familiar lesion patterns within training domain."
        )

    badges = [
        {
            "id": "domain",
            "label": "Dermoscopic Domain",
            "status": domain_result["status"],
            "detail": "Human skin chromophores & optical contrast",
            "description": domain_result["details"],
        },
        {
            "id": "energy",
            "label": "Model Familiarity",
            "status": "fail" if energy_norm > 0.75 else "warn" if energy_norm > 0.45 else "pass",
            "detail": f"Energy score {energy_score:.2f}",
            "description": "Latent space familiarity and logit-distribution density",
        },
        {
            "id": "anchor",
            "label": "Diagnostic Anchor",
            "status": "fail" if max_prob < DEFAULT_MIN_MSP_THRESHOLD else "warn" if max_prob < 0.35 else "pass",
            "detail": f"Leading class peak {(max_prob * 100):.1f}%",
            "description": "Presence of a distinct primary diagnosis category",
        },
        {
            "id": "ensemble",
            "label": "Ensemble Consensus",
            "status": "fail" if divergence > 0.35 else "warn" if divergence > 0.18 else "pass",
            "detail": f"Divergence {(divergence * 100):.1f}%" if members else "Single model active",
            "description": "Agreement across independently trained model checkpoints",
        },
    ]

    return {
        "status": status,
        "is_ood": is_ood,
        "is_borderline": is_borderline,
        "confidence_score": confidence_in_distribution,
        "ood_score": ood_score,
        "risk_level": risk_level,
        "verdict_label": verdict_label,
        "summary": summary,
        "clinical_recommendation": recommendation,
        "threshold": ood_threshold,
        "borderline_threshold": borderline_threshold,
        "badges": badges,
        "reasons": all_reasons,
        "metrics": {
            "energy_score": round(energy_score, 4),
            "max_softmax_prob": round(max_prob, 4),
            "top_two_margin": round(top_two_margin, 4),
            "normalized_entropy": round(norm_entropy, 4),
            "ensemble_divergence": round(divergence, 4),
            "domain_score": domain_result["domain_score"],
        },
    }
