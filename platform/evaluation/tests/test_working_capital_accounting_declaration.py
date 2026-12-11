"""GF-M49 working-capital-1.0.0 accounting declaration held to its producer, frozen evidence and hand money (#161).

Explicit-driver accounting on public synthetic fixtures only. The separate GF-M49-FA cash-gap forecast failed and is unchanged.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.working_capital import forecast_working_capital, working_capital_period

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "working-capital-accounting-1.0.0"


class WorkingCapitalAccountingDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        # The per-period kernel output contract, as declared under $defs.
        defs = cls.declaration["inputSchema"]["$defs"]
        cls.period_outputs = Draft202012Validator({"$defs": defs, "$ref": "#/$defs/periodOutput"}, format_checker=FormatChecker())
        cls.codes = set(cls.declaration["errors"]["modelCodes"]) | set(cls.declaration["errors"]["sharedCodes"])

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))

    def test_producer_protocol_studies_and_failed_forecast_evidence_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{forecast_working_capital.__module__}.{forecast_working_capital.__name__}")
        self.assertEqual(producer["periodKernel"], f"{working_capital_period.__module__}.{working_capital_period.__name__}")
        evidence = self.declaration["evidence"]
        registered, kernel = evidence["registered"], evidence["periodKernelReference"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"],
                     kernel["inputs"], kernel["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        self.assertEqual((plans[registered["profile"]]["unitBinding"]["algorithmVersion"], plans[registered["profile"]]["producer"]),
                         (producer["version"], producer["entry"]))
        self.assertEqual((plans[kernel["profile"]]["unitBinding"]["algorithmVersion"], plans[kernel["profile"]]["producer"]),
                         (producer["version"], producer["periodKernel"]))
        # The sibling schedule declaration keeps its failed GF-M49-FA outcome and the same engine bytes.
        sibling = json.loads((PLATFORM / evidence["separateDeclarations"][0]["path"]).read_text())
        self.assertEqual((sibling["experimentId"], sibling["evidence"]["status"]), ("GF-M49-FA", "failed"))
        self.assertEqual(sibling["producer"]["sha256"], producer["sha256"])
        attempt = json.loads((PLATFORM / sibling["evidence"]["finalAttempt"]).read_text())
        self.assertEqual(attempt["decision"]["status"], "failed")

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(PLATFORM / "services/quant-engine"),
                                 relative], check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_every_frozen_case_of_both_studies_conforms_or_is_a_declared_refusal(self):
        evidence = self.declaration["evidence"]
        for profile, entry, inputs, outputs, count in (
                (evidence["registered"]["profile"], forecast_working_capital, self.inputs, self.outputs, 6),
                (evidence["periodKernelReference"]["profile"], working_capital_period, None, self.period_outputs, 6)):
            rows = replay(profile)
            self.assertEqual(len(rows), count)
            for row in rows:
                with self.subTest(study=profile, case=row["id"]):
                    before = deepcopy(row["input"])
                    if "errorCode" in row["observed"]:
                        with self.assertRaises(NumericalError) as error:
                            entry(row["input"])
                        self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                        self.assertIn(error.exception.code, self.codes)
                    else:
                        if inputs is not None:
                            inputs.validate(row["input"])
                        outputs.validate(row["observed"])
                        self.assertEqual(entry(row["input"]), row["observed"])
                    self.assertEqual(row["input"], before)

    def test_hand_worked_example_reconciles_with_independent_integers(self):
        supplied = deepcopy(self.example["input"])
        self.inputs.validate(supplied)
        observed = forecast_working_capital(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed, self.example["output"])
        self.assertEqual(supplied, self.example["input"])
        april, may = observed["periods"]
        # April (30 days): AR 6000+9000-8400-300, inventory 4000+5000-4800-200, AP 3000+4000-3600.
        self.assertEqual(april["closing"], {"receivablesMinor": "6300", "inventoryMinor": "4000", "payablesMinor": "3400"})
        ratio = lambda r: Fraction(int(r["numerator"]), int(r["denominator"]))
        dso, dio, dpo = Fraction((6000 + 6300) * 30, 2 * 9000), Fraction((4000 + 4000) * 30, 2 * 4800), Fraction((3000 + 3400) * 30, 2 * 4000)
        self.assertEqual([ratio(april["ratios"][k]) for k in ("dso", "dio", "dpo", "cashConversionCycle")],
                         [dso, dio, dpo, dso + dio - dpo])
        # Cash: collections 8400 - supplier payments 3600 - cash purchases (5000-4000). Income: 9000-4800-300-200.
        self.assertEqual((april["cashGeneratedMinor"], april["operatingIncomeBeforeOtherExpensesMinor"]), ("3800", "3700"))
        self.assertEqual((april["changeWorkingCapitalMinor"], april["workingCapitalCashEffectMinor"]), ("-100", "100"))
        # May opens at April's closing (31 days). No credit sales, so DSO and the cycle are undefined, never zero.
        self.assertEqual(may["closing"], {"receivablesMinor": "4300", "inventoryMinor": "3500", "payablesMinor": "2000"})
        self.assertEqual((may["ratios"]["dso"]["status"], may["ratios"]["dso"]["reason"]), ("undefined", "zero_denominator"))
        self.assertEqual(may["ratios"]["cashConversionCycle"]["status"], "undefined")
        self.assertEqual(ratio(may["ratios"]["dio"]), Fraction((4000 + 3500) * 31, 2 * 1500))
        self.assertEqual(observed["closing"], may["closing"])
        # Cash - income + change in working capital is zero for every period.
        for period in observed["periods"]:
            self.assertEqual(int(period["cashGeneratedMinor"]) - int(period["operatingIncomeBeforeOtherExpensesMinor"])
                             + int(period["changeWorkingCapitalMinor"]), 0)
        forged = deepcopy(observed)
        forged["periods"][0]["reconciliationResidualMinor"] = "1"
        self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []
        for value in (None, 1, True, "1.5", "-0", "01", "-5", " 5"):
            supplied = deepcopy(base)
            supplied["periods"][0]["collectionsMinor"] = value
            cases.append((f"collections={value!r}", supplied))
        def change(label, mutate):
            supplied = deepcopy(base)
            mutate(supplied)
            cases.append((label, supplied))
        change("missing periods", lambda s: s.pop("periods"))
        change("no periods", lambda s: s.update(periods=[]))
        change("extra key", lambda s: s.update(extra="0"))
        change("null opening balance", lambda s: s["opening"].update(receivablesMinor=None))
        change("missing opening balance", lambda s: s["opening"].pop("payablesMinor"))
        change("extra period key", lambda s: s["periods"][0].update(otherMinor="0"))
        change("currency", lambda s: s.update(currency="eur"))
        change("invalid calendar date", lambda s: s["periods"][0].update(endExclusive="2026-04-31"))
        change("too many periods", lambda s: s.update(periods=[s["periods"][0]] * 121))
        for label, supplied in cases:
            with self.subTest(case=label):
                self.assertFalse(self.valid(self.inputs, supplied))
                with self.assertRaises(NumericalError) as error:
                    forecast_working_capital(supplied)
                self.assertIn(error.exception.code, self.codes)

    def test_producer_only_refusals_are_declared(self):
        def change(mutate):
            supplied = deepcopy(self.example["input"])
            mutate(supplied)
            return supplied
        cases = (
            ("gap between periods", change(lambda s: s["periods"][1].update(startDate="2026-05-02")), "NONCONTIGUOUS_PERIODS"),
            ("credit above total purchases", change(lambda s: s["periods"][0].update(creditPurchasesMinor="5001")),
             "CREDIT_PURCHASES_EXCEED_TOTAL"),
            ("overcollection", change(lambda s: s["periods"][1].update(collectionsMinor="6301")), "NEGATIVE_CLOSING_BALANCE"),
            ("end before start", change(lambda s: s["periods"][0].update(endExclusive="2026-04-01")), "INVALID_INTEGER"),
            ("int64 balance", change(lambda s: s["opening"].update(receivablesMinor=str(2**63 - 1))), "AMOUNT_RANGE"),
        )
        for label, supplied, code in cases:
            with self.subTest(case=label):
                self.inputs.validate(supplied)
                with self.assertRaises(NumericalError) as error:
                    forecast_working_capital(supplied)
                self.assertEqual(error.exception.code, code)
                self.assertIn(code, self.codes)


if __name__ == "__main__":
    unittest.main()
