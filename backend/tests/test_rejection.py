import unittest
from unittest.mock import patch
import uuid
from fastapi.testclient import TestClient

from dermfm.loader import CLASSES
from dermfm.rejection import (
    evaluate_rejection_policy,
    get_rejection_policy_evidence,
)
from dermfm.service import InferenceService
from inference_app import create_app
from inference_fixtures import factory, image_bytes, setup_service_fixture


class RejectionPolicyTests(unittest.TestCase):
    def setUp(self):
        self.classes = list(CLASSES)

    def make_scores(self, leading="NV", leading_score=0.8, secondary="BKL", secondary_score=0.1):
        scores = {c: 0.01 for c in self.classes}
        scores[leading] = leading_score
        scores[secondary] = secondary_score
        total = sum(scores.values())
        return [{"label": c, "score": scores[c] / total} for c in self.classes]

    def test_confident_benign_assessment_passes(self):
        scores = self.make_scores("NV", 0.85, "BKL", 0.05)
        result = evaluate_rejection_policy(
            scores=scores,
            entropy=0.25,
            margin=0.80,
            agreement=1.0,
        )
        self.assertEqual(result["status"], "assessed")
        self.assertFalse(result["is_rejected"])
        self.assertEqual(len(result["reasons"]), 0)
        self.assertFalse(result["malignant_risk_flag"])

    def test_high_entropy_triggers_rejection(self):
        scores = self.make_scores("NV", 0.35, "BKL", 0.25)
        result = evaluate_rejection_policy(
            scores=scores,
            entropy=0.78,
            margin=0.20,
            agreement=0.80,
        )
        self.assertEqual(result["status"], "unable_to_assess")
        self.assertTrue(result["is_rejected"])
        self.assertIn("HIGH_PREDICTIVE_UNCERTAINTY", result["reasons"])

    def test_narrow_margin_triggers_rejection(self):
        scores = self.make_scores("NV", 0.40, "BKL", 0.38)
        result = evaluate_rejection_policy(
            scores=scores,
            entropy=0.50,
            margin=0.02,
            agreement=0.80,
        )
        self.assertEqual(result["status"], "unable_to_assess")
        self.assertTrue(result["is_rejected"])
        self.assertIn("AMBIGUOUS_DIFFERENTIAL_MARGIN", result["reasons"])

    def test_ensemble_disagreement_triggers_rejection(self):
        scores = self.make_scores("NV", 0.70, "BKL", 0.15)
        result = evaluate_rejection_policy(
            scores=scores,
            entropy=0.40,
            margin=0.55,
            agreement=0.40,
        )
        self.assertEqual(result["status"], "unable_to_assess")
        self.assertTrue(result["is_rejected"])
        self.assertIn("ENSEMBLE_DISAGREEMENT", result["reasons"])

    def test_malignant_guardrail_overrides_benign_argmax(self):
        scores = {c: 0.02 for c in self.classes}
        scores["NV"] = 0.38
        scores["MEL"] = 0.24
        scores_list = [{"label": c, "score": scores[c]} for c in self.classes]

        result = evaluate_rejection_policy(
            scores=scores_list,
            entropy=0.60,
            margin=0.14,
            agreement=0.60,
        )
        self.assertEqual(result["status"], "unable_to_assess")
        self.assertTrue(result["is_rejected"])
        self.assertTrue(result["malignant_risk_flag"])
        self.assertIn("MALIGNANT_GUARDRAIL_TRIGGERED", result["reasons"])
        self.assertEqual(result["recommended_action"], "urgent_biopsy_and_dermato_oncology_referral")

    def test_blur_image_quality_triggers_rejection(self):
        scores = self.make_scores("NV", 0.85, "BKL", 0.05)
        blurry_quality = {
            "status": "rejected",
            "sharpness_score": 1.44,
            "max_edge_gradient": 21.0,
            "blur_detected": True,
            "blur_threshold": 10.0,
            "details": "Severe blur detected.",
        }
        result = evaluate_rejection_policy(
            scores=scores,
            entropy=0.20,
            margin=0.80,
            agreement=1.0,
            image_quality=blurry_quality,
        )
        self.assertEqual(result["status"], "unable_to_assess")
        self.assertTrue(result["is_rejected"])
        self.assertIn("IMAGE_QUALITY_BLURRY", result["reasons"])
        self.assertEqual(result["recommended_action"], "repeat_dermatoscopy_focused_image")

    def test_rejection_evidence_metadata(self):
        evidence = get_rejection_policy_evidence()
        self.assertIn(evidence["status"], ("active_baseline_policy", "evaluated_policy"))
        self.assertEqual(evidence["target_malignant_sensitivity"], 0.95)
        self.assertTrue(evidence["option_b_override"]["supported"])


class RejectionApiIntegrationTests(unittest.TestCase):
    def setUp(self):
        setup_service_fixture(self)

    def test_analyses_endpoint_returns_rejection_contract(self):
        service = InferenceService(self.settings, factory)
        with TestClient(create_app(lambda: service)) as client:
            response = client.post(
                "/api/v1/analyses",
                data={"age": "45", "sex": "female", "site": "trunk"},
                files={"image": ("test.png", image_bytes(), "image/png")},
            )
            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertIn("assessment_status", data)
            self.assertIn("rejection", data)
            self.assertIn(data["assessment_status"], ("assessed", "unable_to_assess"))
            rejection = data["rejection"]
            self.assertIn("reasons", rejection)
            self.assertIn("recommended_action", rejection)
            self.assertIn("criteria", rejection)

            evidence_res = client.get("/api/v1/model/rejection")
            self.assertEqual(evidence_res.status_code, 200)
            self.assertEqual(evidence_res.json()["target_malignant_sensitivity"], 0.95)

    def test_assessment_endpoint_accepts_rejection_override(self):
        service = InferenceService(self.settings, factory)
        with TestClient(create_app(lambda: service)) as client:
            assessment_payload = {
                "patient_id": "PT12345",
                "patient_name": "Test Patient",
                "analysis_id": str(uuid.uuid4()),
                "model_version": "e38-control-test",
                "leading_class": "NV",
                "model_scores": [{"label": c, "score": 1 / 11} for c in CLASSES],
                "patient_metadata": {"age": 45, "sex": "female", "site": "trunk"},
                "uncertainty": {"normalized_entropy": 0.8, "top_two_margin": 0.05},
                "ensemble": {"member_count": 5, "agreement": 0.4},
                "input_policy": "single_dermoscopic_duplicated",
                "tta": True,
                "limitations": ["Test limitation"],
                "decision": "disagree",
                "confidence": 4,
                "suspected_diagnosis": "Melanoma suspected",
                "differential_diagnoses": ["Melanoma", "Dysplastic Nevus"],
                "clinical_note": "Clinician override due to malignant guardrail.",
                "next_action": "biopsy_consideration",
                "assessment_status": "unable_to_assess",
                "doctor_override": True,
                "rejection_reasons": ["MALIGNANT_GUARDRAIL_TRIGGERED"],
            }
            with patch("inference_app.create_doctor_assessment", return_value={"id": str(uuid.uuid4()), **assessment_payload}):
                res = client.post("/api/v1/assessments", json=assessment_payload)
                self.assertEqual(res.status_code, 201)
                self.assertEqual(res.json()["assessment_status"], "unable_to_assess")
                self.assertTrue(res.json()["doctor_override"])


if __name__ == "__main__":
    unittest.main()
