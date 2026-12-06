"""Check the fund cash dispersion declaration against retained model evidence."""

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.fund_cash_dispersion import VERSION, fund_cash_dispersion
from reference_study import replay


ROOT = Path(__file__).resolve().parents[1]
DECLARATION = json.loads((ROOT / "declarations" / f"{VERSION}.json").read_text())
INPUT = Draft202012Validator(DECLARATION["inputSchema"])
OUTPUT = Draft202012Validator(DECLARATION["outputSchema"])
STUDY = DECLARATION["referenceStudy"]


class FundCashDispersionDeclarationTests(unittest.TestCase):
    def test_binds_the_producers_and_all_retained_study_bytes(self):
        for binding in [*DECLARATION["implementation"], STUDY["inputs"], STUDY["observations"]]:
            with self.subTest(path=binding["path"]):
                self.assertEqual(sha256((ROOT / binding["path"]).read_bytes()).hexdigest(), binding["sha256"])
        for validator in (INPUT, OUTPUT):
            Draft202012Validator.check_schema(validator.schema)
        self.assertEqual(DECLARATION["experimentStatus"], "not_run")

    def test_archived_cases_replay_and_preserve_unavailability(self):
        cases = replay(STUDY["id"])
        self.assertEqual(len(cases), 8)
        for case in cases:
            with self.subTest(case=case["id"]):
                INPUT.validate(case["input"])
                observed = case["observed"]
                if case["id"] == "invalid-weights":
                    self.assertEqual(observed, {"errorCode": "WEIGHTS_SUM", "field": "investmentDelays"})
                else:
                    OUTPUT.validate(observed)
        unavailable = next(case["observed"] for case in cases if case["id"] == "all-infeasible-unavailable")
        self.assertIsNone(unavailable["periodDispersion"]["periods"])
        self.assertIsNone(unavailable["firstFundingGapDateDistribution"]["outcomes"])
        self.assertTrue(unavailable["callDateDistributions"])

    def test_seed_remains_exact_and_proof_requests_are_blocked(self):
        cases = json.loads((ROOT / STUDY["inputs"]["path"]).read_text())["cases"]
        request = deepcopy(cases[0]["input"])
        request["timing"]["seed"] = 2**63 - 1
        INPUT.validate(request)
        observed = fund_cash_dispersion(request)
        OUTPUT.validate(observed)
        self.assertEqual(observed["generator"]["seed"], 2**63 - 1)
        self.assertNotEqual(observed["configurationSha256"], fund_cash_dispersion(cases[0]["input"])["configurationSha256"])
        request["requestedAssurance"] = "proof_required"
        blocked = fund_cash_dispersion(request)
        OUTPUT.validate(blocked)
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
