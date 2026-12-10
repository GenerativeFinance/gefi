"""GF-M27 recapitalization-equity-rounds-1.0.0 declaration held to its producer, the unchanged recapitalization-1.1.0
contract, the cap-table-1.0.0 ledger and a hand-derived two-round case (#140). Synthetic data only."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cap_table import cap_table
from gefi_quant.cash import NumericalError
from gefi_quant.recapitalization import recapitalization_funding_priority
from gefi_quant.recapitalization_equity_rounds import recapitalization_equity_rounds

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
STUDIES = QUANT / "tests/reference_studies"
NAME = "recapitalization-equity-rounds-1.0.0"


def embedded(schema):
    return {k: v for k, v in schema.items() if k not in ("$schema", "$defs")}


class RecapitalizationEquityRoundsDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.base = json.loads((DECLARATIONS / "recapitalization-1.1.0.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))
        self.assertEqual(self.declaration["evidence"]["revised"]["experimentStatus"], "not_run")
        self.assertEqual((self.declaration["experimentId"], self.declaration["modelDefinitionId"]),
                         (self.base["experimentId"], self.base["modelDefinitionId"]))

    def test_producer_and_historical_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"],
                         f"{recapitalization_equity_rounds.__module__}.{recapitalization_equity_rounds.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        self.assertNotEqual(producer["module"], self.base["producer"]["module"])
        historical = self.declaration["evidence"]["historical"]
        for item in (producer, *producer["dependencies"], historical["declaration"], historical["capTableObservations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])

    def test_dependencies_are_the_import_closure_and_pin_recapitalization_1_1_0(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), relative],
                                check=True, capture_output=True, text=True).stdout
        closure = json.loads(report)[relative]
        pins = {d["path"]: d["sha256"] for d in producer["dependencies"]}
        self.assertEqual(set(pins), {f"services/quant-engine/{p}" for p in closure})
        self.assertEqual(pins[self.base["producer"]["path"]], self.base["producer"]["sha256"])
        # Every literal refusal code reachable from the producer is declared.
        found = set()
        for path in closure + [relative]:
            found |= set(re.findall(r"""NumericalError\(\s*["']([A-Z][A-Z0-9_]+)["']""", (QUANT / path).read_text()))
        errors = self.declaration["errors"]
        self.assertEqual(found, set(errors["modelCodes"]) | set(errors["innerProducerCodes"]))

    def test_recapitalization_1_1_0_contract_is_embedded_verbatim(self):
        idefs, odefs = self.declaration["inputSchema"]["$defs"], self.declaration["outputSchema"]["$defs"]
        self.assertEqual(idefs["recapitalization110Input"], embedded(self.base["inputSchema"]))
        self.assertEqual(odefs["recapitalization110"], embedded(self.base["outputSchema"]))
        for key, schema in self.base["inputSchema"]["$defs"].items():
            self.assertEqual(idefs[key], schema, key)
        for key, schema in self.base["outputSchema"]["$defs"].items():
            self.assertEqual(odefs[key], schema, key)

    def test_cap_table_contract_accepts_the_frozen_ledger_cases_it_should(self):
        observed = json.loads((STUDIES / "cap-table-s04-2026-12-04-observed.json").read_text())
        ledger = Draft202012Validator({"$defs": self.declaration["inputSchema"]["$defs"], "$ref": "#/$defs/capTableInput"},
                                      format_checker=FormatChecker())
        for case in observed["cases"]:
            with self.subTest(case=case["id"]):
                refused = "errorCode" in case["observed"]
                policy_ok = case["input"]["securityPolicy"] == "single_common_class_whole_shares_no_treasury"
                if not refused or policy_ok:
                    self.assertTrue(self.valid(ledger, case["input"]), list(ledger.iter_errors(case["input"]))[:1])
                if not refused:
                    self.assertEqual(cap_table(deepcopy(case["input"])), case["observed"])

    def test_example_replays_and_reconciles(self):
        value, expected = self.example["input"], self.example["output"]
        self.assertTrue(self.valid(self.inputs, value))
        self.assertTrue(self.valid(self.outputs, expected), list(self.outputs.iter_errors(expected))[:1])
        self.assertEqual(recapitalization_equity_rounds(deepcopy(value)), expected)
        self.assertEqual(expected["recapitalization"],
                         recapitalization_funding_priority(deepcopy(value["recapitalization"])))
        closing = value["recapitalization"]["closingDate"]
        raised = sum(int(e["payload"]["investmentMinor"]) for e in value["capTable"]["events"]
                     if e["type"] == "round" and e["date"] == closing)
        self.assertEqual(str(raised), value["recapitalization"]["equityInjectionMinor"])
        # Independent share arithmetic for each round from its own terms.
        outstanding = sum(int(p["shares"]) for p in value["capTable"]["positions"])
        diluted = outstanding + int(value["capTable"]["unallocatedPoolShares"])
        for event, row in zip(value["capTable"]["events"], expected["rounds"]):
            p = event["payload"]
            topup = int(p["poolTopupShares"])
            price = Fraction(int(p["preMoneyMinor"]), diluted + (topup if p["poolTiming"] == "pre_money" else 0))
            new = Fraction(int(p["investmentMinor"])) / price
            self.assertEqual(new.denominator, 1)
            self.assertEqual((row["newShares"], row["outstandingSharesAfter"], row["knownFullyDilutedSharesAfter"]),
                             (str(new.numerator), str(outstanding + new.numerator),
                              str(diluted + topup + new.numerator)))
            self.assertEqual(row["atRecapitalizationClosing"], event["date"] == closing)
            outstanding, diluted = outstanding + new.numerator, diluted + topup + new.numerator
        self.assertEqual(expected["postTransaction"]["outstandingShares"], str(outstanding))

    def test_declared_refusals_and_blocked_state(self):
        for code, mutate in (
            ("EQUITY_ROUND_RECONCILIATION", lambda v: v["recapitalization"].update(equityInjectionMinor="99")),
            ("RECAP_CAP_TABLE_CONTEXT", lambda v: v["capTable"].update(currency="EUR")),
        ):
            with self.subTest(code=code):
                value = deepcopy(self.example["input"])
                mutate(value)
                self.assertTrue(self.valid(self.inputs, value))
                with self.assertRaises(NumericalError) as raised:
                    recapitalization_equity_rounds(value)
                self.assertEqual(raised.exception.code, code)
                self.assertIn(code, " ".join(self.declaration["limitations"]))
        value = deepcopy(self.example["input"])
        facility = value["recapitalization"]["proposedDebt"]["facilities"][0]
        facility["openingPrincipalMinor"] = facility["commitmentMinor"] = "0"
        value["recapitalization"]["equityInjectionMinor"] = "0"
        value["capTable"]["events"] = value["capTable"]["events"][1:]
        blocked = recapitalization_equity_rounds(value)
        self.assertEqual(blocked["compositionStatus"], "blocked_recapitalization")
        self.assertTrue(self.valid(self.outputs, blocked), list(self.outputs.iter_errors(blocked))[:1])


if __name__ == "__main__":
    unittest.main()
