"""GF-M12 (#125): every claim-image output stays labelled as a provisional, diagnostic research result.

test_claim_anomaly pins `decisionAuthority: human_investigator` for slice-1 screening only. These tests pin the
diagnostic labels on all six GF-M12 entry points across the three slices, including the split-leakage block that
withholds metrics. Every output must keep computationStatus `computed_provisional`, experimentStatus `not_run`,
non-empty limitations and a notClaimed statement that rules out a fraud determination. screen_claims,
evaluate_claim_scores (also when blocked) and evaluate_localisation name a human investigator as the decision
authority. evaluate_screening, check_split_leakage and evaluate_hash_robustness carry no decisionAuthority field;
that is pinned as observed, so a field cannot be added or removed silently, and is reported to the #125 owner.
Labels only: no producer, declaration or study is changed, and the authored fixtures are reused from the slice tests.
"""
import copy
import unittest

import test_claim_anomaly as slice1
import test_claim_image_eval as slice3
import test_claim_score_eval as slice2
from gefi_quant.claim_anomaly import check_split_leakage, evaluate_screening, screen_claims
from gefi_quant.claim_image_eval import evaluate_hash_robustness, evaluate_localisation
from gefi_quant.claim_score_eval import evaluate_claim_scores


def leakage_input():
    return {"images": [{"id": "A", "claimantId": "P1", "deviceId": "D1", "perceptualHash": slice1.FULL, "partition": "train"},
                       {"id": "B", "claimantId": "P2", "deviceId": "D2", "perceptualHash": "fffffffffffffff0",
                        "partition": "test"}],
            "hashBits": 64, "nearDuplicateThreshold": 4, "requestedAssurance": "none"}


def screening_input():
    case = {"id": "K1", "input": slice1.config(),
            "claimLabels": {"C1": True, "C2": True, "C3": False, "C4": True, "C5": True, "C6": False},
            "reusePairs": [["I1", "I2"]]}
    return {"cases": [case], "requestedAssurance": "none"}


def blocked_scores_input():
    c = slice2.config()
    slice2.by_id(c, "R1")["claimantId"] = "PX1"  # train R1 shares a claimant with test X1
    return c


# entry point -> (callable, input builder, expected decisionAuthority; None = key absent)
ENTRY_POINTS = {
    "screen_claims": (screen_claims, slice1.config, "human_investigator"),
    "evaluate_screening": (evaluate_screening, screening_input, None),
    "check_split_leakage": (check_split_leakage, leakage_input, None),
    "evaluate_claim_scores": (evaluate_claim_scores, slice2.config, "human_investigator"),
    "evaluate_claim_scores[blocked_split_leakage]": (evaluate_claim_scores, blocked_scores_input, "human_investigator"),
    "evaluate_localisation": (evaluate_localisation, slice3.loc, "human_investigator"),
    "evaluate_hash_robustness": (evaluate_hash_robustness, slice3.rob, None),
}


class Gfm12DiagnosticLabels(unittest.TestCase):
    def test_every_entry_point_is_provisional_unrun_and_disclaims_a_finding(self):
        for name, (fn, build, authority) in ENTRY_POINTS.items():
            with self.subTest(name):
                out = fn(copy.deepcopy(build()))
                self.assertEqual((out["model"], out["computationStatus"], out["experimentStatus"]),
                                 ("GF-M12", "computed_provisional", "not_run"))
                self.assertTrue(out["limitations"])
                self.assertIn("no fraud determination", out["notClaimed"])
                self.assertTrue(out["notClaimed"].endswith("experiment GF-M12 is not_run"))
                if authority is None:
                    self.assertNotIn("decisionAuthority", out)
                else:
                    self.assertEqual(out["decisionAuthority"], authority)

    def test_a_split_leakage_block_withholds_metrics_but_keeps_the_labels(self):
        out = evaluate_claim_scores(blocked_scores_input())
        self.assertEqual((out["evaluationStatus"], out["splitVerified"], out["metrics"]), ("blocked_split_leakage", False, None))
        clean = evaluate_claim_scores(slice2.config())
        self.assertEqual(clean["evaluationStatus"], "evaluated")
        for key in ("computationStatus", "decisionAuthority", "experimentStatus", "limitations", "notClaimed"):
            self.assertEqual(out[key], clean[key], key)

    def test_proof_required_is_blocked_on_every_entry_point(self):
        for name, (fn, build, _) in ENTRY_POINTS.items():
            with self.subTest(name):
                out = fn({**copy.deepcopy(build()), "requestedAssurance": "proof_required"})
                self.assertEqual((out["computationStatus"], out["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
