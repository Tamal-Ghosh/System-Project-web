"""Prediction Stability & Diagnostic Stress-Testing Engine.

Evaluates model invariance across controlled photographic and patient-metadata
perturbations sequentially under torch.inference_mode() to prevent OOM on CPU.
"""
from __future__ import annotations

import threading
import time
from typing import Any, Dict, List

import numpy as np
import torch
from PIL import Image, ImageEnhance, ImageFilter

from dermfm.loader import CLASSES

PERTURBATION_METADATA: Dict[str, Dict[str, str]] = {
    "rotate_pos_10": {
        "label": "Clockwise Tilt (+10°)",
        "category": "geometric",
        "description": "Simulates a 10° clockwise camera or dermatoscope rotation.",
    },
    "rotate_neg_10": {
        "label": "Counter-Clockwise Tilt (-10°)",
        "category": "geometric",
        "description": "Simulates a 10° counter-clockwise camera or dermatoscope rotation.",
    },
    "brightness_low": {
        "label": "Slightly Darker Room (-12% Brightness)",
        "category": "photometric",
        "description": "Simulates lesion photography under dimmer ambient lighting.",
    },
    "brightness_high": {
        "label": "Slight Over-Exposure (+12% Brightness)",
        "category": "photometric",
        "description": "Simulates stronger illumination or dermatoscope flash.",
    },
    "contrast_high": {
        "label": "High Contrast (+15%)",
        "category": "photometric",
        "description": "Simulates tonal contrast variation across camera sensors.",
    },
    "gaussian_blur": {
        "label": "Minor Focus Blur (Radius 1.2)",
        "category": "noise",
        "description": "Simulates slight hand-tremor motion or soft optical focus.",
    },
    "sensor_noise": {
        "label": "Low-Light Sensor Grain",
        "category": "noise",
        "description": "Simulates mild camera sensor noise (Gaussian sigma=6).",
    },
    "age_plus_5": {
        "label": "Age Context (+5 Years)",
        "category": "metadata",
        "description": "Tests sensitivity to a +5 year shift in patient age metadata.",
    },
    "age_minus_5": {
        "label": "Age Context (-5 Years)",
        "category": "metadata",
        "description": "Tests sensitivity to a -5 year shift in patient age metadata.",
    },
    "site_variation": {
        "label": "Anatomical Site Context",
        "category": "metadata",
        "description": "Tests whether the visual prediction holds when site metadata changes.",
    },
}


def _add_gaussian_noise(image: Image.Image, std: float = 6.0) -> Image.Image:
    arr = np.asarray(image.convert("RGB"), dtype=np.float32)
    rng = np.random.default_rng(seed=42)
    noise = rng.normal(0.0, std, size=arr.shape).astype(np.float32)
    noisy = np.clip(arr + noise, 0.0, 255.0).astype(np.uint8)
    return Image.fromarray(noisy, mode="RGB")


def generate_perturbations(
    image: Image.Image, age: float, sex: str, site: str
) -> List[Dict[str, Any]]:
    """Generates 10 controlled clinical photography and metadata perturbations."""
    rgb = image.convert("RGB")
    tests: List[Dict[str, Any]] = []

    tests.append({
        "id": "rotate_pos_10",
        "image": rgb.rotate(-10, resample=Image.Resampling.BILINEAR),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "rotate_neg_10",
        "image": rgb.rotate(10, resample=Image.Resampling.BILINEAR),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "brightness_low",
        "image": ImageEnhance.Brightness(rgb).enhance(0.88),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "brightness_high",
        "image": ImageEnhance.Brightness(rgb).enhance(1.12),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "contrast_high",
        "image": ImageEnhance.Contrast(rgb).enhance(1.15),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "gaussian_blur",
        "image": rgb.filter(ImageFilter.GaussianBlur(radius=1.2)),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "sensor_noise",
        "image": _add_gaussian_noise(rgb, std=6.0),
        "age": age, "sex": sex, "site": site,
    })
    tests.append({
        "id": "age_plus_5",
        "image": rgb,
        "age": min(100.0, age + 5.0), "sex": sex, "site": site,
    })
    tests.append({
        "id": "age_minus_5",
        "image": rgb,
        "age": max(0.0, age - 5.0), "sex": sex, "site": site,
    })
    alt_site = "unknown" if site not in ("unknown", "", None) else "trunk"
    tests.append({
        "id": "site_variation",
        "image": rgb,
        "age": age, "sex": sex, "site": alt_site,
    })

    return tests


def _compute_metrics(p_orig: np.ndarray, p_pert: np.ndarray) -> Dict[str, Any]:
    """Computes distribution-level divergence, cosine similarity, and JSD."""
    norm_orig = np.linalg.norm(p_orig)
    norm_pert = np.linalg.norm(p_pert)
    cos_sim = float(np.dot(p_orig, p_pert) / (norm_orig * norm_pert + 1e-12))
    cos_sim = max(-1.0, min(1.0, cos_sim))

    m = 0.5 * (p_orig + p_pert)
    kl1 = np.sum(p_orig * np.log(np.maximum(p_orig, 1e-15) / np.maximum(m, 1e-15)))
    kl2 = np.sum(p_pert * np.log(np.maximum(p_pert, 1e-15) / np.maximum(m, 1e-15)))
    jsd = max(0.0, float(0.5 * (kl1 + kl2) / np.log(2)))
    js_distance = float(np.sqrt(np.clip(jsd, 0.0, 1.0)))

    top_orig = int(np.argmax(p_orig))
    top_pert = int(np.argmax(p_pert))
    flipped = bool(top_orig != top_pert)

    base_stab = max(0.0, 1.0 - js_distance)
    score = base_stab * (0.6 if flipped else 1.0)

    return {
        "cosine_similarity": round(cos_sim, 4),
        "js_distance": round(js_distance, 4),
        "stability_score": round(score, 4),
        "is_flipped": flipped,
        "top_class_orig": CLASSES[top_orig],
        "top_class_pert": CLASSES[top_pert],
        "top_prob_pert": round(float(p_pert[top_pert]), 4),
        "orig_class_score_orig": round(float(p_orig[top_orig]), 4),
        "orig_class_score_pert": round(float(p_pert[top_orig]), 4),
        "confidence_shift": round(float(p_pert[top_orig] - p_orig[top_orig]), 4),
    }


def _run_forward(service, img: Image.Image, a: float, s: str, loc: str) -> np.ndarray:
    """Invokes inference service cleanly across E38 and E55 implementations."""
    res = service.predict(img, a, s, loc)
    scores_dict = {item["label"]: float(item["score"]) for item in res["scores"]}
    return np.array([scores_dict.get(c, 0.0) for c in CLASSES], dtype=np.float64)


def analyze_stability(
    service,
    image: Image.Image,
    age: float,
    sex: str,
    site: str = "unknown",
    mode: str = "fast",
) -> Dict[str, Any]:
    """Runs on-demand stability analysis against controlled perturbations."""
    start_time = time.perf_counter()
    torch.set_num_threads(4)
    lock = getattr(service, "lock", threading.Lock())

    with lock, torch.inference_mode():
        p_baseline = _run_forward(service, image, age, sex, site)

    top_baseline_idx = int(np.argmax(p_baseline))
    leading_class = CLASSES[top_baseline_idx]
    baseline_confidence = float(p_baseline[top_baseline_idx])

    perturbations = generate_perturbations(image, age, sex, site)
    test_results: List[Dict[str, Any]] = []

    with lock, torch.inference_mode():
        for test in perturbations:
            t_id = test["id"]
            meta_info = PERTURBATION_METADATA.get(
                t_id, {"label": t_id, "category": "general", "description": ""}
            )
            p_t = _run_forward(service, test["image"], test["age"], test["sex"], test["site"])

            metrics = _compute_metrics(p_baseline, p_t)
            test_results.append({
                "id": t_id,
                "label": meta_info["label"],
                "category": meta_info["category"],
                "description": meta_info["description"],
                **metrics,
                "scores": [{"label": lbl, "score": round(float(s), 4)} for lbl, s in zip(CLASSES, p_t)],
            })

    categories = ["geometric", "photometric", "noise", "metadata"]
    category_breakdown: Dict[str, Any] = {}

    for cat in categories:
        cat_items = [t for t in test_results if t["category"] == cat]
        if cat_items:
            cat_mean_score = float(np.mean([t["stability_score"] for t in cat_items]))
            cat_flips = sum(1 for t in cat_items if t["is_flipped"])
            category_breakdown[cat] = {
                "score_pct": round(cat_mean_score * 100, 1),
                "flip_count": cat_flips,
                "total_tests": len(cat_items),
                "is_robust": cat_flips == 0 and cat_mean_score >= 0.80,
            }

    total_tests = len(test_results)
    total_flips = sum(1 for t in test_results if t["is_flipped"])
    overall_mean = float(np.mean([t["stability_score"] for t in test_results])) if test_results else 1.0
    overall_score_pct = round(overall_mean * 100, 1)

    if total_flips == 0 and overall_score_pct >= 85.0:
        status_tag = "robust"
        verdict = "Robust"
        summary = (
            f"Prediction '{leading_class}' remained completely unchanged across all {total_tests} "
            "controlled image and demographic variations."
        )
    elif total_flips == 0 and overall_score_pct >= 70.0:
        status_tag = "moderate"
        verdict = "Moderate Sensitivity"
        summary = (
            f"Top diagnosis '{leading_class}' held across all {total_tests} tests, though confidence "
            "fluctuated under lighting, blur, or angle changes."
        )
    else:
        status_tag = "fragile"
        verdict = "Fragile"
        summary = (
            f"Top diagnosis shifted in {total_flips} of {total_tests} perturbation tests. "
            "Clinical correlation and physical dermoscopy are strongly advised."
        )

    elapsed_ms = int((time.perf_counter() - start_time) * 1000)

    return {
        "status": "ok",
        "leading_class": leading_class,
        "baseline_confidence": round(baseline_confidence, 4),
        "mode": mode,
        "overall_stability_score": overall_score_pct,
        "verdict": verdict,
        "status_tag": status_tag,
        "summary": summary,
        "total_tests": total_tests,
        "total_flips": total_flips,
        "category_breakdown": category_breakdown,
        "perturbation_details": test_results,
        "elapsed_ms": elapsed_ms,
        "limitations": [
            "Stability testing measures computational consistency across synthetic variations; it does not validate clinical ground truth."
        ],
    }
