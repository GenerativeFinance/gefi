"""Verify the declaration of GF-M27's admitted version, recapitalization-1.0.0."""

from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.recapitalization import recapitalization

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/recapitalization-1.0.0.json").read_text())
REVISION = json.loads((ENGINE / "declarations/recapitalization-1.1.0.json").read_text())
ADMITTED = DECLARATION["evidence"]["admitted"]


class AdmittedRecapitalizationDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs, cls.outputs = (
            Draft202012Validator(DECLARATION[key], format_checker=FormatChecker())
            for key in ("inputSchema", "outputSchema")
        )
        cls.outputs.check_schema(cls.outputs.schema)

    def test_names_the_admitted_entry_and_pins_its_evidence(self):
        producer = DECLARATION["producer"]
        self.assertEqual(producer["entry"], f"{recapitalization.__module__}.{recapitalization.__name__}")
        self.assertEqual((producer["version"], producer["modelVersionId"]), ("recapitalization-1.0.0", "recapitalization-1_0_0"))
        # Same producer file and inputs as the revision; only the entry and the result contract differ.
        self.assertEqual(producer["sha256"], REVISION["producer"]["sha256"])
        self.assertEqual(DECLARATION["inputSchema"], REVISION["inputSchema"])
        for file in (producer, *producer["dependencies"], ADMITTED["protocol"], ADMITTED["inputs"], ADMITTED["observations"]):
            with self.subTest(path=file["path"]):
                self.assertEqual(sha256((PLATFORM / file["path"]).read_bytes()).hexdigest(), file["sha256"])

    def test_every_registered_case_satisfies_the_declared_contract(self):
        rows = replay(ADMITTED["profile"])
        self.assertEqual(len(rows), 6)
        statuses = set()
        for row in rows:
            with self.subTest(case=row["id"]):
                self.inputs.validate(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        recapitalization(row["input"])
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                    continue
                output = recapitalization(row["input"])
                self.assertEqual(output, row["observed"])
                self.outputs.validate(output)
                statuses.add(output["computationStatus"])
        self.assertIn("computed", statuses)

    def test_rejects_revision_fields_and_contradictory_statuses(self):
        row = next(r for r in replay(ADMITTED["profile"]) if r["observed"].get("computationStatus") == "computed")
        output = recapitalization(row["input"])
        for change in ({"modelVersion": "recapitalization-1.1.0"}, {"distributionWithheldForDebtFunding": False},
                       {"fundingGapMinor": "1"}, {"computationStatus": "blocked_debt_funding"},
                       {"distributionMinor": 1}):
            with self.subTest(change=change):
                self.assertFalse(self.outputs.is_valid({**output, **change}))


if __name__ == "__main__":
    unittest.main()
