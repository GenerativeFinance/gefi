"""Verify the treasury declaration against independent, retained reference cases."""

import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.lp_treasury import lp_treasury

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
DECLARATION = json.loads((ENGINE / "declarations/lp-treasury-1.0.0.json").read_text())
STUDY = ENGINE / "tests/reference_studies" / DECLARATION["evidence"]["referenceStudy"]


class TreasuryDeclarationTests(unittest.TestCase):
    def test_binds_source_protocol_and_retained_study(self):
        engine = DECLARATION["producer"]
        evidence = DECLARATION["evidence"]
        self.assertEqual(engine["entry"], f"{lp_treasury.__module__}.{lp_treasury.__name__}")
        for path, digest in (
            (PLATFORM / engine["path"], engine["sha256"]),
            (PLATFORM / evidence["protocol"], evidence["protocolSha256"]),
            (STUDY.with_name(STUDY.name + "-inputs.json"), evidence["referenceStudyInputSha256"]),
            (STUDY.with_name(STUDY.name + "-observed.json"), evidence["referenceStudyObservedSha256"]),
        ):
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), digest)

    def test_all_computed_and_blocked_archived_cases_fit_and_replay(self):
        checks = FormatChecker()
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(DECLARATION[key])
        inputs = Draft202012Validator(DECLARATION["inputSchema"], format_checker=checks)
        outputs = Draft202012Validator(DECLARATION["outputSchema"], format_checker=checks)
        cases = json.loads(STUDY.with_name(STUDY.name + "-observed.json").read_text())["cases"]
        valid = [case for case in cases if "errorCode" not in case["observed"]]
        self.assertEqual(len(valid), 16)
        for case in valid:
            with self.subTest(case=case["id"]):
                inputs.validate(case["input"])
                actual = lp_treasury(case["input"])
                outputs.validate(actual)
                self.assertEqual(actual, case["observed"])
