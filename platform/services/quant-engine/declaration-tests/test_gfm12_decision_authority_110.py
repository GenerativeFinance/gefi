"""GF-M12 (#125): claim-anomaly-1.1.0 and claim-image-eval-1.1.0 state the decision authority on every output.

In 1.0.0, evaluate_screening, check_split_leakage and evaluate_hash_robustness carry no decisionAuthority
(pinned as observed by test_gfm12_diagnostic_labels). The 1.1.0 modules add decisionAuthority
human_investigator there. These tests hold that nothing else moves: every computed, blocked and refused
outcome on the slice fixtures equals 1.0.0's apart from modelVersion and that field, and the 1.0.0 modules
and their pinned bytes are untouched. Synthetic fixtures only; no fraud determination.
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

import build_claim_anomaly_110_declaration as build
import test_claim_anomaly as slice1
import test_claim_image_eval as slice3
from test_gfm12_diagnostic_labels import leakage_input, screening_input
from gefi_quant import claim_anomaly as a100, claim_anomaly_110 as a110
from gefi_quant import claim_image_eval as i100, claim_image_eval_110 as i110
from gefi_quant.cash import NumericalError

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
DECLARED_A100 = json.loads((ENGINE / "declarations/claim-anomaly-1.0.0.json").read_text())

# entry -> (1.0.0, 1.1.0, input builder, 1.1.0 version, decisionAuthority added by 1.1.0)
ENTRIES = {
    "screen_claims": (a100.screen_claims, a110.screen_claims, slice1.config, "claim-anomaly-1.1.0", False),
    "check_split_leakage": (a100.check_split_leakage, a110.check_split_leakage, leakage_input, "claim-anomaly-1.1.0", True),
    "evaluate_screening": (a100.evaluate_screening, a110.evaluate_screening, screening_input, "claim-anomaly-1.1.0", True),
    "evaluate_localisation": (i100.evaluate_localisation, i110.evaluate_localisation, slice3.loc, "claim-image-eval-1.1.0",
                              False),
    "evaluate_hash_robustness": (i100.evaluate_hash_robustness, i110.evaluate_hash_robustness, slice3.rob,
                                 "claim-image-eval-1.1.0", True),
}


def outcome(fn, c):
    try:
        return "computed", fn(copy.deepcopy(c))
    except NumericalError as error:
        return "refused", error.args


class Gfm12DecisionAuthority110Tests(unittest.TestCase):
    def test_historical_modules_are_untouched(self):
        self.assertEqual(sha256((ENGINE / "gefi_quant/claim_anomaly.py").read_bytes()).hexdigest(),
                         DECLARED_A100["producer"]["sha256"])
        for name, (old, _, build_input, _, added) in ENTRIES.items():
            with self.subTest(name):
                # 1.0.0 states the authority exactly where 1.1.0 does not need to add it.
                self.assertEqual("decisionAuthority" in old(copy.deepcopy(build_input())), not added)

    def test_every_output_states_the_authority_and_nothing_else_moves(self):
        for name, (old, new, build_input, version, added) in ENTRIES.items():
            with self.subTest(name):
                c = build_input()
                frozen = copy.deepcopy(c)
                a, b = old(copy.deepcopy(c)), new(c)
                self.assertEqual(c, frozen)  # no mutation
                self.assertEqual((b["modelVersion"], b["decisionAuthority"]), (version, "human_investigator"))
                self.assertEqual(b["configurationSha256"], a["configurationSha256"])
                expected = dict(a, modelVersion=version)
                if added:
                    expected["decisionAuthority"] = "human_investigator"
                self.assertEqual(b, expected)
                self.assertEqual((b["computationStatus"], b["experimentStatus"]), ("computed_provisional", "not_run"))
                self.assertIn("no fraud determination", b["notClaimed"])

    def test_blocked_outputs_carry_the_new_version_and_no_authority(self):
        for name, (old, new, build_input, version, _) in ENTRIES.items():
            with self.subTest(name):
                c = dict(build_input(), requestedAssurance="proof_required")
                a, b = old(copy.deepcopy(c)), new(copy.deepcopy(c))
                self.assertEqual(b, dict(a, modelVersion=version))
                self.assertEqual((b["computationStatus"], b["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
                self.assertNotIn("decisionAuthority", b)

    def test_refusals_are_1_0_0_s_in_the_same_order(self):
        for name, (old, new, build_input, _, _) in ENTRIES.items():
            c = build_input()
            bad_inputs = [{k: v for k, v in c.items() if k != "requestedAssurance"},  # INPUT_FIELDS before assurance
                          dict(c, requestedAssurance="maybe")]
            first = sorted(k for k in c if k != "requestedAssurance")[0]
            bad_inputs.append(dict(c, **{first: None}))
            for i, bad in enumerate(bad_inputs):
                with self.subTest(name, case=i):
                    old_kind, old_value = outcome(old, bad)
                    new_kind, new_value = outcome(new, bad)
                    self.assertEqual(old_kind, "refused")
                    self.assertEqual((new_kind, new_value), (old_kind, old_value))

    def test_claim_anomaly_declaration_is_rebuilt_and_describes_live_output(self):
        declared, example = build.declaration()
        stored = json.loads((ENGINE / "declarations/claim-anomaly-1.1.0.json").read_text())
        self.assertEqual(stored, json.loads(json.dumps(declared)))
        self.assertEqual(json.loads((ENGINE / "declarations/claim-anomaly-1.1.0-example.json").read_text()),
                         json.loads(json.dumps(example)))
        self.assertEqual((stored["producer"]["module"], stored["evidence"]["revised"]["experimentStatus"]),
                         ("gefi_quant.claim_anomaly_110", "not_run"))
        for pinned in [stored["producer"], *stored["producer"]["dependencies"]]:
            self.assertEqual(sha256((PLATFORM / pinned["path"]).read_bytes()).hexdigest(), pinned["sha256"])
        check = lambda schema, value: [e.message[:200] for e in  # noqa: E731
                                       Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(value)]
        for c in (example["input"], slice1.config()):
            self.assertEqual(check(stored["inputSchema"], c), [])
            self.assertEqual(check(stored["outputSchema"], a110.screen_claims(copy.deepcopy(c))), [])
        self.assertEqual(check(stored["outputSchema"],
                               a110.screen_claims(dict(slice1.config(), requestedAssurance="proof_required"))), [])
        self.assertEqual(check(stored["splitLeakageInputSchema"], leakage_input()), [])
        self.assertEqual(check(stored["evaluationInputSchema"], screening_input()), [])
        for entry in ("check_split_leakage", "evaluate_screening"):
            self.assertIn("decisionAuthority human_investigator", stored["entries"][entry])


if __name__ == "__main__":
    unittest.main()
