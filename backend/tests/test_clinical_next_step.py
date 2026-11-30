import unittest
from clinical.next_step import evaluate_probable_next_step
from assistant.conversation import route_question, case_fact_answer


class ClinicalNextStepTests(unittest.TestCase):
    def setUp(self):
        self.base_scores = [
            {"label": "NV", "score": 0.65},
            {"label": "MEL", "score": 0.15},
            {"label": "BKL", "score": 0.10},
            {"label": "BCC", "score": 0.05},
            {"label": "SCCKA", "score": 0.02},
            {"label": "AKIEC", "score": 0.01},
            {"label": "DF", "score": 0.01},
            {"label": "VASC", "score": 0.005},
            {"label": "INF", "score": 0.003},
            {"label": "BEN_OTH", "score": 0.001},
            {"label": "MAL_OTH", "score": 0.001},
        ]

    def test_iqa_blur_defect_triggers_recapture(self):
        res = evaluate_probable_next_step(
            leading_class="NV",
            scores=self.base_scores,
            image_quality={"status": "failed", "blur_detected": True},
        )
        self.assertEqual(res["primary_action"], "recapture_image")
        self.assertEqual(res["triage_urgency"], "Technical Re-acquisition")
        self.assertIn("severe blur", res["clinical_rationale"][0].lower())

    def test_unable_to_assess_triggers_in_person_review(self):
        res = evaluate_probable_next_step(
            leading_class="NV",
            scores=self.base_scores,
            rejection={"status": "unable_to_assess", "reasons": ["HIGH_UNCERTAINTY"]},
        )
        self.assertEqual(res["primary_action"], "specialist_in_person_evaluation")
        self.assertEqual(res["triage_urgency"], "Priority")

    def test_malignant_safety_first_escalates_benign_nv(self):
        # Leading class is NV, but malignant guardrail is active
        res = evaluate_probable_next_step(
            leading_class="NV",
            scores=self.base_scores,
            rejection={
                "status": "assessed",
                "malignant_risk_flag": True,
                "malignant_metrics": {"total_malignant_score": 0.28},
            },
        )
        self.assertEqual(res["primary_action"], "urgent_dermatology_referral")
        self.assertEqual(res["triage_urgency"], "Urgent (2-Week Wait)")
        self.assertIn("safety-first", res["clinical_rationale"][-1].lower())

    def test_conformal_set_with_mel_escalates_benign_nv(self):
        # Leading class is NV, but 95% conformal differential set includes MEL
        res = evaluate_probable_next_step(
            leading_class="NV",
            scores=self.base_scores,
            conformal_prediction={"prediction_set": ["NV", "MEL"], "set_size": 2},
        )
        self.assertEqual(res["primary_action"], "urgent_dermatology_referral")
        self.assertEqual(res["triage_urgency"], "Urgent (2-Week Wait)")

    def test_leading_mel_triggers_urgent_referral(self):
        mel_scores = [dict(s) for s in self.base_scores]
        mel_scores[0], mel_scores[1] = mel_scores[1], mel_scores[0]
        res = evaluate_probable_next_step(
            leading_class="MEL",
            scores=mel_scores,
        )
        self.assertEqual(res["primary_action"], "urgent_dermatology_referral")
        self.assertEqual(res["triage_urgency"], "Urgent (2-Week Wait)")
        self.assertIn("Melanoma", res["action_label"])

    def test_bcc_anatomical_site_triage(self):
        # Standard site -> Priority
        res_standard = evaluate_probable_next_step(
            leading_class="BCC",
            scores=self.base_scores,
            metadata={"site": "trunk"},
        )
        self.assertEqual(res_standard["triage_urgency"], "Priority")

        # High-risk facial site -> Urgent (2-Week Wait)
        res_facial = evaluate_probable_next_step(
            leading_class="BCC",
            scores=self.base_scores,
            metadata={"site": "face / nose"},
        )
        self.assertEqual(res_facial["triage_urgency"], "Urgent (2-Week Wait)")

    def test_akiec_triggers_field_assessment(self):
        res = evaluate_probable_next_step(
            leading_class="AKIEC",
            scores=self.base_scores,
        )
        self.assertEqual(res["primary_action"], "additional_assessment")
        self.assertEqual(res["triage_urgency"], "Priority")

    def test_routine_benign_monitoring(self):
        res = evaluate_probable_next_step(
            leading_class="NV",
            scores=self.base_scores,
            uncertainty={"normalized_entropy": 0.15, "top_two_margin": 0.50},
        )
        self.assertEqual(res["primary_action"], "routine_follow_up")
        self.assertEqual(res["triage_urgency"], "Routine")

    def test_conversation_routing_and_answer(self):
        context = {
            "leading_class": "MEL",
            "scores": self.base_scores,
            "probable_next_step": {
                "action_label": "Urgent Dermatology Referral",
                "triage_urgency": "Urgent (2-Week Wait)",
                "clinical_rationale": ["Leading class is Melanoma."],
                "guideline_citation": "NICE NG12",
            },
        }
        routed = route_question("What is the next step for this patient?", context)
        self.assertEqual(routed["intent"], "next_step")

        ans_en = case_fact_answer("next_step", context, lang="en")
        self.assertEqual(ans_en["status"], "answered")
        self.assertIn("Urgent Dermatology Referral", ans_en["answer"])

        ans_bn = case_fact_answer("next_step", context, lang="bn")
        self.assertEqual(ans_bn["status"], "answered")
        self.assertIn("সম্ভাব্য পরবর্তী পদক্ষেপ", ans_bn["answer"])


if __name__ == "__main__":
    unittest.main()
