import unittest
import numpy as np
from PIL import Image
from fastapi.testclient import TestClient

from dermfm.ood import (
    evaluate_image_domain_profile,
    evaluate_ood,
)
from dermfm.rejection import evaluate_rejection_policy
from dermfm.service import InferenceService
from inference_app import create_app
from inference_fixtures import factory, image_bytes, setup_service_fixture


class OodDetectionTests(unittest.TestCase):
    def test_normal_skin_image_profile(self):
        base = np.zeros((64, 64, 3), dtype=np.float32)
        base[:, :, 0] = 180.0
        base[:, :, 1] = 130.0
        base[:, :, 2] = 100.0
        base[20:44, 20:44, :] *= 0.65
        noise = np.random.uniform(-8.0, 8.0, (64, 64, 3))
        arr = np.clip(base + noise, 0, 255).astype(np.uint8)
        img = Image.fromarray(arr, "RGB")

        profile = evaluate_image_domain_profile(img)
        self.assertEqual(profile["status"], "pass")
        self.assertFalse(profile["is_monochrome"])
        self.assertFalse(profile["is_extreme_exposure"])
        self.assertFalse(profile["unnatural_color"])
        self.assertLess(profile["domain_score"], 0.20)

    def test_monochrome_document_triggers_domain_fail(self):
        arr = np.ones((64, 64, 3), dtype=np.uint8) * 128
        img = Image.fromarray(arr, "RGB")

        profile = evaluate_image_domain_profile(img)
        self.assertTrue(profile["is_monochrome"])
        self.assertIn("MONOCHROMATIC_NON_DERMOSCOPIC_IMAGE", profile["reasons"])
        self.assertGreaterEqual(profile["domain_score"], 0.60)

    def test_overexposed_blank_canvas_triggers_domain_fail(self):
        arr = np.ones((64, 64, 3), dtype=np.uint8) * 255
        img = Image.fromarray(arr, "RGB")

        profile = evaluate_image_domain_profile(img)
        self.assertTrue(profile["is_extreme_exposure"])
        self.assertIn("OVEREXPOSED_OR_WASHED_OUT_IMAGE", profile["reasons"])

    def test_confident_in_distribution_case(self):
        probs = [0.85] + [0.015] * 10
        base = np.zeros((64, 64, 3), dtype=np.float32)
        base[:, :, 0] = 170.0
        base[:, :, 1] = 120.0
        base[:, :, 2] = 90.0
        base[20:44, 20:44, :] *= 0.65
        noise = np.random.uniform(-8.0, 8.0, (64, 64, 3))
        arr = np.clip(base + noise, 0, 255).astype(np.uint8)
        img = Image.fromarray(arr, "RGB")

        res = evaluate_ood(image=img, probabilities=probs)
        self.assertEqual(res["status"], "in_distribution")
        self.assertFalse(res["is_ood"])
        self.assertGreaterEqual(res["confidence_score"], 0.70)
        self.assertEqual(res["risk_level"], "low")
        self.assertIn("Dermoscopic In-Distribution", res["verdict_label"])
        self.assertEqual(len(res["badges"]), 4)

    def test_diffuse_probabilities_trigger_novelty_warning(self):
        probs = [1.0 / 11.0] * 11
        arr = np.zeros((64, 64, 3), dtype=np.float32)
        arr[:, :, 0] = 170.0
        arr[:, :, 1] = 120.0
        arr[:, :, 2] = 90.0
        arr[20:44, 20:44, :] *= 0.65
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")

        res = evaluate_ood(image=img, probabilities=probs)
        self.assertIn("DIFFUSE_CLASS_ANCHOR", res["reasons"])
        self.assertGreater(res["ood_score"], 0.30)

    def test_high_energy_with_ambiguous_margin_triggers_ood(self):
        probs = [0.358, 0.226, 0.12, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01, 0.006]
        base = np.zeros((64, 64, 3), dtype=np.float32)
        base[:, :, 0] = 170.0
        base[:, :, 1] = 120.0
        base[:, :, 2] = 90.0
        base[20:44, 20:44, :] *= 0.65
        noise = np.random.uniform(-8.0, 8.0, (64, 64, 3))
        img = Image.fromarray(np.clip(base + noise, 0, 255).astype(np.uint8), "RGB")

        res = evaluate_ood(image=img, probabilities=probs)
        self.assertEqual(res["status"], "out_of_distribution")
        self.assertTrue(res["is_ood"])
        self.assertIn("HIGH_FEATURE_ENERGY_NOVELTY", res["reasons"])

    def test_vivid_colorful_bird_overconfident_still_rejected_as_ood(self):
        probs = [0.596, 0.182, 0.078, 0.045, 0.036, 0.025, 0.019, 0.008, 0.004, 0.004, 0.003]
        arr = np.zeros((64, 64, 3), dtype=np.uint8)
        arr[:, :20, :] = [100, 180, 20]
        arr[:, 20:44, :] = [30, 70, 200]
        arr[:, 44:, :] = [240, 190, 10]
        img = Image.fromarray(arr, "RGB")

        res = evaluate_ood(image=img, probabilities=probs)
        self.assertEqual(res["status"], "out_of_distribution")
        self.assertTrue(res["is_ood"])
        self.assertIn("NON_BIOLOGICAL_COLOR_SPECTRUM", res["reasons"])

    def test_rejection_policy_triggers_on_critical_ood(self):
        probs = [{"label": f"C{i}", "score": 1.0 / 11.0} for i in range(11)]
        ood_res = {
            "status": "out_of_distribution",
            "is_ood": True,
            "ood_score": 0.85,
            "threshold": 0.58,
        }
        rejection = evaluate_rejection_policy(
            scores=probs,
            entropy=0.85,
            margin=0.01,
            ood_result=ood_res,
        )
        self.assertTrue(rejection["is_rejected"])
        self.assertEqual(rejection["status"], "unable_to_assess")
        self.assertIn("OUT_OF_DISTRIBUTION_ANOMALY", rejection["reasons"])
        self.assertTrue(rejection["criteria"]["ood"]["triggered"])


class OodApiIntegrationTests(unittest.TestCase):
    def setUp(self):
        setup_service_fixture(self)

    def test_analyses_endpoint_returns_ood_contract(self):
        service = InferenceService(self.settings, factory)
        with TestClient(create_app(lambda: service)) as client:
            res = client.post(
                "/api/v1/analyses",
                data={"age": "45", "sex": "male", "site": "trunk"},
                files={"image": ("test.png", image_bytes(), "image/png")},
            )
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertIn("ood", data)
            ood = data["ood"]
            self.assertIn("status", ood)
            self.assertIn("is_ood", ood)
            self.assertIn("confidence_score", ood)
            self.assertIn("ood_score", ood)
            self.assertIn("verdict_label", ood)
            self.assertIn("clinical_recommendation", ood)
            self.assertIn("badges", ood)
            self.assertIn("metrics", ood)
            self.assertIn("reasons", ood)

            evidence_res = client.get("/api/v1/model/ood")
            self.assertEqual(evidence_res.status_code, 200)
            evidence = evidence_res.json()
            self.assertEqual(evidence["method"], "Multi-Criteria Optical & Energy OOD Detection")
            self.assertEqual(len(evidence["components"]), 4)
