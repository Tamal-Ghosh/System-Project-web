"""Deterministic, evidence-based Clinical Decision Support (CDS) for probable next steps.

Synthesizes:
1. Model classification & conformal prediction differential set
2. Selective rejection & unable-to-assess guardrails
3. Clinical image quality assessment (IQA)
4. Malignant safety-first risk flag
5. UK NICE NG12/NG14 and PCDS evidence-based guidelines
"""
from typing import Any, Dict, List, Optional

HIGH_RISK_MALIGNANCIES = {"MEL", "SCCKA"}
ALL_MALIGNANCIES = {"MEL", "SCCKA", "BCC", "MAL_OTH"}
HIGH_RISK_ANATOMICAL_SITES = {"face", "head/neck", "ear", "eyelid", "nose", "lip", "scalp"}


def evaluate_probable_next_step(
    leading_class: str,
    scores: List[Dict[str, Any]],
    rejection: Optional[Dict[str, Any]] = None,
    conformal_prediction: Optional[Dict[str, Any]] = None,
    image_quality: Optional[Dict[str, Any]] = None,
    uncertainty: Optional[Dict[str, Any]] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Evaluates the evidence-based probable next step for clinical decision support."""
    rejection = rejection or {}
    image_quality = image_quality or {}
    uncertainty = uncertainty or {}
    metadata = metadata or {}
    conformal = conformal_prediction or {}

    # Extract key signals
    assessment_status = rejection.get("status", "assessed")
    rejection_reasons = rejection.get("reasons", [])
    malignant_risk_flag = bool(rejection.get("malignant_risk_flag", False))
    malignant_metrics = rejection.get("malignant_metrics", {})
    total_malignant_score = float(malignant_metrics.get("total_malignant_score", 0.0))

    raw_prediction_set = conformal.get("prediction_set", [leading_class])
    prediction_set = [
        (item.get("class_code") or item.get("code") or item.get("label") or item.get("class") or item.get("name") or "")
        if isinstance(item, dict)
        else str(item)
        for item in raw_prediction_set
    ]
    conformal_has_high_risk = any(c in HIGH_RISK_MALIGNANCIES for c in prediction_set)
    conformal_has_any_malignant = any(c in ALL_MALIGNANCIES for c in prediction_set)

    site = str(metadata.get("site", "unknown")).lower().strip()
    is_high_risk_site = any(target in site for target in HIGH_RISK_ANATOMICAL_SITES)

    # Standard clinical history / ABCDE checklist items for clinician review
    checklist_items = [
        {
            "id": "abcde_evolution",
            "label": "Recent change in size, shape, color, or elevation (Evolving)",
            "risk_weight": "high",
        },
        {
            "id": "irregular_features",
            "label": "Marked asymmetry or irregular/notched border (A/B criteria)",
            "risk_weight": "high",
        },
        {
            "id": "bleeding_ulceration",
            "label": "Spontaneous bleeding, crusting, or persistent ulceration",
            "risk_weight": "high",
        },
        {
            "id": "itch_pain",
            "label": "Persistent pruritus (itching), tenderness, or pain",
            "risk_weight": "medium",
        },
        {
            "id": "personal_family_history",
            "label": "Personal or family history of melanoma or non-melanoma skin cancer",
            "risk_weight": "medium",
        },
    ]

    default_safety_net = (
        "Advised patient to monitor for ABCDE changes (asymmetry, border, color, diameter, evolution), "
        "bleeding, or ulceration and seek prompt clinical review."
    )

    # 1. Image Quality Defect Check (Precondition 1: IQA failure)
    blur_detected = bool(image_quality.get("blur_detected", False))
    iqa_status = image_quality.get("status", "passed")
    if iqa_status == "failed" or blur_detected or "IMAGE_QUALITY_BLUR_DEFECT" in rejection_reasons:
        return {
            "status": "ready",
            "primary_action": "recapture_image",
            "action_label": "Re-capture Dermoscopic Image",
            "triage_urgency": "Technical Re-acquisition",
            "clinical_rationale": [
                "Diagnostic image quality failed validation (severe blur or low sharpness score).",
                "Subsurface dermoscopic pigment networks cannot be reliably evaluated.",
                "Clinical next step requires an in-focus dermoscopic re-acquisition prior to decision.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "ISIC Dermoscopy Quality Standards & NICE NG14 (Dermoscopic Assessment)",
            "safety_net_advice": "Do not dismiss lesion based on degraded image; obtain clear dermoscopic image.",
            "prefill_mapping": {
                "next_action": "additional_assessment",
                "triage": "Priority",
            },
        }

    # 2. Unable to Assess / Rejection Guardrail Check (Precondition 2)
    if assessment_status == "unable_to_assess":
        rationale = ["Model uncertainty exceeds safety threshold (rejection guardrail active)."]
        if "HIGH_UNCERTAINTY" in rejection_reasons:
            rationale.append("High normalized entropy indicates ambiguous feature representation.")
        if "LOW_MARGIN" in rejection_reasons:
            rationale.append("Top-two class margin is narrow, indicating competitive differential diagnosis.")
        if "OUT_OF_DISTRIBUTION_ANOMALY" in rejection_reasons:
            rationale.append("Lesion optical features are out-of-distribution (OOD) relative to training domain.")
        if malignant_risk_flag:
            rationale.append(f"Malignant probability across differential is significant ({total_malignant_score * 100:.1f}%).")

        return {
            "status": "ready",
            "primary_action": "specialist_in_person_evaluation",
            "action_label": "In-Person Specialist Dermoscopy & Clinical Review",
            "triage_urgency": "Urgent (2-Week Wait)" if (malignant_risk_flag or conformal_has_high_risk) else "Priority",
            "clinical_rationale": rationale + [
                "Automated classification abstains from standalone decision. Qualified clinician review required.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "NICE NG14: Clinical dermoscopic examination by appropriately trained healthcare professional",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "dermatology_referral",
                "triage": "Urgent" if (malignant_risk_flag or conformal_has_high_risk) else "Priority",
            },
        }

    # 3. Malignant Safety-First Policy (Precondition 3: Malignant risk flag or MEL/SCCKA in conformal set)
    # Even if leading class is Benign (e.g. NV), if malignant risk cannot be ruled out:
    if leading_class not in ALL_MALIGNANCIES and (malignant_risk_flag or conformal_has_high_risk):
        high_risk_detected = [c for c in HIGH_RISK_MALIGNANCIES if c in prediction_set]
        rationale = [
            f"Leading classification is {leading_class}, but high-risk malignant features cannot be excluded.",
        ]
        if malignant_risk_flag:
            rationale.append(f"Malignant risk guardrail is active (total malignant probability: {total_malignant_score * 100:.1f}%).")
        if high_risk_detected:
            rationale.append(f"95% conformal differential set includes: {', '.join(high_risk_detected)}.")

        return {
            "status": "ready",
            "primary_action": "urgent_dermatology_referral",
            "action_label": "Urgent Dermatology Referral (Suspected Cancer Pathway)",
            "triage_urgency": "Urgent (2-Week Wait)",
            "clinical_rationale": rationale + [
                "Safety-first escalation applied to prevent delayed diagnosis of suspected melanoma or SCC.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "NICE NG12: Suspected cancer recognition and referral for pigmented/squamous lesions",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "dermatology_referral",
                "triage": "Urgent",
            },
        }

    # 4. Leading Class is Malignant (MEL, SCCKA, BCC, MAL_OTH)
    if leading_class in HIGH_RISK_MALIGNANCIES:
        is_mel = leading_class == "MEL"
        condition_name = "Melanoma" if is_mel else "Squamous Cell Carcinoma / Keratoacanthoma"
        return {
            "status": "ready",
            "primary_action": "urgent_dermatology_referral",
            "action_label": f"Urgent Dermatology Referral / Biopsy for Suspected {condition_name}",
            "triage_urgency": "Urgent (2-Week Wait)",
            "clinical_rationale": [
                f"Model predicts {condition_name} ({leading_class}) as primary diagnosis.",
                "Clinical guidelines mandate urgent secondary care specialist referral for histological confirmation.",
                "Complete elliptical excision with appropriate margins may be indicated upon specialist review.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "NICE NG12: Suspected cancer pathway referral (2-week wait)",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "dermatology_referral",
                "triage": "Urgent",
            },
        }

    if leading_class == "BCC":
        urgency = "Urgent (2-Week Wait)" if is_high_risk_site else "Priority"
        site_note = (
            f"Lesion located at high-risk anatomical site ({site}) with risk of local tissue invasion."
            if is_high_risk_site
            else "Standard anatomical site for non-melanoma basal cell carcinoma."
        )
        return {
            "status": "ready",
            "primary_action": "dermatology_referral",
            "action_label": "Dermatology Referral for Histological Confirmation & Management",
            "triage_urgency": urgency,
            "clinical_rationale": [
                "Suspected Basal Cell Carcinoma (BCC).",
                site_note,
                "Consider histological diagnosis (punch/shave biopsy or complete excision) based on lesion size and subtype.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "NICE NG12: Basal cell carcinoma referral pathways & BAD BCC Guidelines",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "dermatology_referral",
                "triage": urgency,
            },
        }

    if leading_class == "MAL_OTH":
        return {
            "status": "ready",
            "primary_action": "urgent_dermatology_referral",
            "action_label": "Specialist Dermatology Referral for Unspecified Malignant Proliferation",
            "triage_urgency": "Urgent (2-Week Wait)",
            "clinical_rationale": [
                "Classified as other malignant proliferation (MAL_OTH). Grouped label requires subtype resolution.",
                "Specialist secondary care investigation and tissue diagnosis indicated.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "NICE NG12: Suspected skin cancer referral",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "dermatology_referral",
                "triage": "Urgent",
            },
        }

    # 5. Premalignant (AKIEC - Actinic Keratosis / Bowen's Disease)
    if leading_class == "AKIEC":
        return {
            "status": "ready",
            "primary_action": "additional_assessment",
            "action_label": "Clinical Assessment for Field Cancerization & Targeted Therapy",
            "triage_urgency": "Priority",
            "clinical_rationale": [
                "Classified as Actinic Keratosis / Intraepidermal Carcinoma (Bowen's disease).",
                "Examine for induration, hyperkeratosis, or ulceration that could signify progression to invasive SCC.",
                "Consider field therapy (cryotherapy, topical 5-FU/Imiquimod) or biopsy if indurated.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "British Association of Dermatologists (BAD) Guidelines for Actinic Keratosis",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "additional_assessment",
                "triage": "Priority",
            },
        }

    # 6. Benign Lesions (NV, BKL, DF, VASC, BEN_OTH, INF)
    if leading_class == "NV":
        margin = float(uncertainty.get("top_two_margin", 1.0))
        entropy = float(uncertainty.get("normalized_entropy", 0.0))
        is_borderline = margin < 0.20 or entropy > 0.40

        if is_borderline:
            return {
                "status": "ready",
                "primary_action": "selected_monitoring_3mo",
                "action_label": "Selected 3-Month Monitoring with Baseline Photography",
                "triage_urgency": "Routine",
                "clinical_rationale": [
                    "Classified as Melanocytic Nevus (NV) with moderate differential variation.",
                    "No immediate malignant features detected, but borderline margin warrants objective tracking.",
                    "NICE NG14 recommends baseline dermoscopic photography and review at 3 months for clinically atypical nevus.",
                ],
                "required_clinical_checks": checklist_items,
                "guideline_citation": "NICE NG14: Baseline photography and 3-month review for atypical melanocytic lesions",
                "safety_net_advice": default_safety_net,
                "prefill_mapping": {
                    "next_action": "routine_follow_up",
                    "triage": "Routine",
                },
            }

        return {
            "status": "ready",
            "primary_action": "routine_follow_up",
            "action_label": "Reassurance & Routine Monitoring",
            "triage_urgency": "Routine",
            "clinical_rationale": [
                "High confidence benign melanocytic nevus (common mole).",
                "No features of dysplasia or malignancy identified by model.",
                "Reassure patient with safety-net education on monitoring for ABCDE changes.",
            ],
            "required_clinical_checks": checklist_items,
            "guideline_citation": "NICE NG14: Assessment of pigmented lesions",
            "safety_net_advice": default_safety_net,
            "prefill_mapping": {
                "next_action": "routine_follow_up",
                "triage": "Routine",
            },
        }

    # Other benign proliferations and inflammatory conditions (BKL, DF, VASC, BEN_OTH, INF)
    return {
        "status": "ready",
        "primary_action": "routine_follow_up",
        "action_label": "Reassurance & Symptomatic Primary Care Management",
        "triage_urgency": "Routine",
        "clinical_rationale": [
            f"Classified as benign or non-neoplastic condition ({leading_class}).",
            "Low clinical suspicion of malignancy. Manage symptomatically in primary care.",
            "Instruct patient on signs requiring re-evaluation.",
        ],
        "required_clinical_checks": checklist_items,
        "guideline_citation": "Primary Care Dermatology Society (PCDS) Diagnostic & Management Pathways",
        "safety_net_advice": default_safety_net,
        "prefill_mapping": {
            "next_action": "routine_follow_up",
            "triage": "Routine",
        },
    }
