import unittest
import numpy as np
from PIL import Image

from dermfm.loader import CLASSES
from dermfm.stability import _compute_metrics, analyze_stability, generate_perturbations


class _MockService:
    def __init__(self, scores_override=None):
        self.calls = 0
        self.scores_override = scores_override

    def predict(self, image, age, sex, site):
        self.calls += 1
        if self.scores_override is not None:
            probs = self.scores_override(self.calls, age, site)
        else:
            probs = [0.02] * len(CLASSES)
            probs[0] = 0.80
        total = sum(probs)
        return {
            "scores": [
                {"label": cls, "score": probs[i] / total}
                for i, cls in enumerate(CLASSES)
            ]
        }


class StabilityTests(unittest.TestCase):
    def test_generate_perturbations_count_and_ids(self):
        img = Image.new("RGB", (128, 128), color=(120, 90, 80))
        tests = generate_perturbations(img, 45.0, "female", "trunk")
        self.assertEqual(len(tests), 10)
        ids = {t["id"] for t in tests}
        self.assertIn("rotate_pos_10", ids)
        self.assertIn("brightness_low", ids)
        self.assertIn("gaussian_blur", ids)
        self.assertIn("site_variation", ids)

    def test_compute_metrics_identical_and_flipped(self):
        p = np.array([0.8, 0.1, 0.1])
        same = _compute_metrics(p, p)
        self.assertFalse(same["is_flipped"])
        self.assertAlmostEqual(same["cosine_similarity"], 1.0, places=4)
        self.assertAlmostEqual(same["stability_score"], 1.0, places=4)

        p_flip = np.array([0.1, 0.8, 0.1])
        flipped = _compute_metrics(p, p_flip)
        self.assertTrue(flipped["is_flipped"])
        self.assertLess(flipped["stability_score"], 0.6)

    def test_analyze_stability_robust_and_fragile(self):
        img = Image.new("RGB", (64, 64), color=(140, 100, 90))
        robust_res = analyze_stability(_MockService(), img, 45.0, "female", "trunk", mode="fast")
        self.assertEqual(robust_res["status"], "ok")
        self.assertEqual(robust_res["total_tests"], 10)
        self.assertEqual(robust_res["total_flips"], 0)
        self.assertEqual(robust_res["status_tag"], "robust")
        self.assertEqual(len(robust_res["category_breakdown"]), 4)

        def _flipping_scores(call_idx, age, site):
            probs = [0.02] * len(CLASSES)
            if call_idx <= 2:
                probs[0] = 0.80
            else:
                probs[1] = 0.80
            return probs

        fragile_res = analyze_stability(
            _MockService(_flipping_scores), img, 45.0, "female", "trunk", mode="fast"
        )
        self.assertGreater(fragile_res["total_flips"], 0)
        self.assertEqual(fragile_res["status_tag"], "fragile")


if __name__ == "__main__":
    unittest.main()
