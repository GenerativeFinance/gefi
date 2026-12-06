"""Test the GF-M38 producer declaration against the registered numerical evidence."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import STUDIES, replay
from gefi_quant.cash import NumericalError
from gefi_quant.runway import plan_runway

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATION = PLATFORM / "services/quant-engine/declarations/runway-1.0.0.json"


class RunwayDeclarationTests(unittest.TestCase):
    def test_pins_the_producer_and_replays_all_frozen_cases(self):
        declaration = json.loads(DECLARATION.read_text())
        producer = declaration["producer"]
        self.assertEqual(producer["entry"], f"{plan_runway.__module__}.{plan_runway.__name__}")
        evidence = declaration["evidence"]
        reference = STUDIES / evidence["referenceStudy"]
        paths = [
            (PLATFORM / entry["path"], entry["sha256"])
            for entry in [producer, *producer["dependencies"]]
        ]
        paths.extend([
            (PLATFORM / evidence["protocol"], evidence["protocolSha256"]),
            (PLATFORM / evidence["admissionFixture"], evidence["admissionFixtureSha256"]),
            (reference.with_name(reference.name + "-inputs.json"), evidence["referenceStudyInputSha256"]),
            (reference.with_name(reference.name + "-observed.json"), evidence["referenceStudyObservedSha256"]),
        ])
        for file, expected in paths:
            self.assertEqual(sha256(file.read_bytes()).hexdigest(), expected)

        bundle = json.loads((PLATFORM / evidence["admissionFixture"]).read_text())
        self.assertEqual(bundle["producer"]["modelVersionId"], producer["modelVersionId"])
        self.assertEqual(bundle["producer"]["engine"]["sha256"], producer["sha256"])
        self.assertEqual(bundle["status"], "passed")

        inputs = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        outputs = Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker())
        Draft202012Validator.check_schema(inputs.schema)
        Draft202012Validator.check_schema(outputs.schema)
        rows = replay(evidence["referenceStudy"])
        self.assertEqual(len(rows), 7)
        for row in rows:
            with self.subTest(case=row["id"]):
                if row["id"] == "zero-funding-rejected":
                    with self.assertRaises(ValidationError):
                        inputs.validate(row["input"])
                    self.assertEqual(row["observed"]["errorCode"], "FUNDING_AMOUNT")
                else:
                    inputs.validate(row["input"])
                outputs.validate(row["observed"])

    def test_preserves_freshness_and_crossing_boundaries(self):
        declaration = json.loads(DECLARATION.read_text())
        rows = replay(declaration["evidence"]["referenceStudy"])
        case = next(row for row in rows if row["id"] == "collection-delay-15-days")
        result = case["observed"]
        self.assertEqual(result["hiringCostByPeriodMinor"], ["16000", "37200", "33800"])
        self.assertEqual(result["alertDeliveryStatus"], "not_measured")
        changed = deepcopy(case["input"])
        changed["sourceObservedOn"] = "2025-01-01"
        changed["stalePolicy"] = "block"
        with self.assertRaisesRegex(NumericalError, "STALE_INPUT"):
            plan_runway(changed)
        result["projection"]["zeroCashCrossing"] = {"status": "not_reached", "date": "2026-02-01", "pointIndex": None}
        with self.assertRaises(ValidationError):
            Draft202012Validator(declaration["outputSchema"]).validate(result)
