"""GF-M45 re-development-1.0.0 declaration held to its producer, frozen evidence and hand money (#157).

Arithmetic on public synthetic fixtures only: no absorption, price, cost or demand forecast is validated.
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
from gefi_quant.re_development import re_development

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "re-development-1.0.0"


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


class ReDevelopmentDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["debtCodes"]) | set(errors["sharedCodes"])

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{re_development.__module__}.{re_development.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        plan = plans[registered["profile"]]
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]), (producer["version"], producer["entry"]))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(PLATFORM / "services/quant-engine"),
                                 relative], check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_reused_contracts_are_the_declared_sources(self):
        # The IRR contract is mbo-1.1.0's reviewed sparse_dated_irrs schema, copied verbatim.
        mbo = json.loads((DECLARATIONS / "mbo-1.1.0.json").read_text())
        self.assertEqual(self.declaration["outputSchema"]["$defs"]["irr"], mbo["outputSchema"]["$defs"]["irr"])
        # The embedded debt contract is the debt-1.0.0 declaration (#160) when present on this tree.
        debt_path = DECLARATIONS / "debt-1.0.0.json"
        if debt_path.exists():
            debt = json.loads(debt_path.read_text())
            strip = lambda s: {k: v for k, v in s.items() if k != "$schema"}
            self.assertEqual(self.declaration["inputSchema"]["$defs"]["debtInput"], strip(debt["inputSchema"]))
            self.assertEqual(self.declaration["outputSchema"]["$defs"]["debtOutput"], strip(debt["outputSchema"]))

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        rows = replay(self.declaration["evidence"]["registered"]["profile"])
        self.assertEqual(len(rows), 7)
        realised = []
        for row in rows:
            with self.subTest(case=row["id"]):
                before = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        re_development(row["input"])
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                    self.assertIn(error.exception.code, self.codes)
                else:
                    self.inputs.validate(row["input"])
                    self.outputs.validate(row["observed"])
                    self.assertEqual(re_development(row["input"]), row["observed"])
                    realised.append(row["observed"]["realizationStatus"])
                self.assertEqual(row["input"], before)
        self.assertEqual(sorted(set(realised)), ["complete", "incomplete_no_inventory_or_receivable_mark_assumed"])

    def test_hand_worked_example_reconciles_with_independent_integers(self):
        supplied = deepcopy(self.example["input"])
        self.inputs.validate(supplied)
        observed = re_development(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed, self.example["output"])
        self.assertEqual(supplied, self.example["input"])
        # June (30 days): 400,000 drawn at 6% ACT/365F; July (31 days) until the loan matures on 1 August.
        june = half_even(Fraction(400_000 * 60_000, 1_000_000) * Fraction(30, 365))
        july = half_even(Fraction(400_000 * 60_000, 1_000_000) * Fraction(31, 365))
        self.assertEqual((june, july), (1973, 2038))
        self.assertEqual([f["accruedInterestMinor"] for p in observed["debtSchedule"]["periods"] for f in p["facilities"]],
                         [str(june), str(july)])
        # Costs 200,000 land + 10,000 other + 520,000 build, then 5,000 other; receipts 700,000 + 650,000.
        cost, receipts, equity = 200_000 + 10_000 + 520_000 + 5_000, 700_000 + 650_000, 400_000
        june_cash = equity + 400_000 - (200_000 + 10_000 + 520_000) - june
        distribution = june_cash + receipts - 5_000 - july - 400_000
        self.assertEqual(observed["finalDistributionMinor"], str(distribution))
        self.assertEqual(observed["developerProfitMinor"], str(receipts - cost - june - july))
        self.assertEqual(int(observed["developerProfitMinor"]), distribution - equity)
        self.assertEqual(observed["developerMoic"], {"numerator": str(distribution), "denominator": str(equity)})
        self.assertEqual(observed["peakEquityNeedAtScheduledServiceMinor"], str(equity - june_cash))
        self.assertEqual(observed["phaseBudgets"][0]["varianceMinor"], "20000")
        # Completion on 1 July counts at June's exclusive end; sales are only allowed from July, whose start it reaches.
        self.assertEqual([m["units"][0]["completedUnits"] for m in observed["months"]], ["2", "2"])
        self.assertEqual([m["units"][0]["contractedUnits"] for m in observed["months"]], ["0", "2"])
        self.assertEqual((observed["unsoldUnits"], observed["uncollectedContractMinor"], observed["debtTailMinor"]), ("0", "0", "0"))
        # IRR over 61 days ACT/365F: (distribution / equity) ** (365 / 61) - 1, inside the declared bracket.
        irr = observed["developerIrr"]
        expected = (distribution / equity) ** (365 / 61) - 1
        self.assertEqual(irr["status"], "unique")
        self.assertAlmostEqual(irr["annualRate"], expected, delta=1e-9 * expected)
        self.assertLessEqual(float(irr["lowerAnnualRate"]), irr["annualRate"])
        self.assertLessEqual(irr["annualRate"], float(irr["upperAnnualRate"]))

    def test_unsold_inventory_is_not_marked_and_funding_gaps_block(self):
        unsold = deepcopy(self.example["input"])
        unsold["months"][1]["contracts"].pop()
        unsold["months"][1]["receipts"].pop()
        self.inputs.validate(unsold)
        observed = re_development(unsold)
        self.outputs.validate(observed)
        self.assertEqual((observed["realizationStatus"], observed["unsoldUnits"]),
                         ("incomplete_no_inventory_or_receivable_mark_assumed", "1"))
        for key in ("developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr"):
            self.assertIsNone(observed[key], key)
        forged = deepcopy(observed)
        forged["developerProfitMinor"] = "0"
        self.assertFalse(self.valid(self.outputs, forged))
        short = deepcopy(self.example["input"])
        short["months"][0]["equityContributionMinor"] = "300000"
        self.inputs.validate(short)
        observed = re_development(short)
        self.outputs.validate(observed)
        # 300,000 + 400,000 - 730,000 leaves -30,000 before interest: a funding shortfall blocks the schedule.
        self.assertEqual((observed["computationStatus"], observed["equityNeedCoverage"], observed["realizationStatus"]),
                         ("blocked_funding", "partial_path_before_default", "incomplete_no_inventory_or_receivable_mark_assumed"))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []
        def change(label, mutate):
            supplied = deepcopy(base)
            mutate(supplied)
            cases.append((label, supplied))
        for value in (None, 1, "1.5", "-0", "01", "-5"):
            change(f"land={value!r}", lambda s, v=value: s["months"][0].update(landCostMinor=v))
        change("sales policy", lambda s: s.update(salesPolicy="presales_allowed"))
        change("extra key", lambda s: s.update(extra="0"))
        change("zero-unit phase", lambda s: s["phases"][0].update(units="0"))
        change("no phases", lambda s: s.update(phases=[]))
        change("opening cash", lambda s: s["debt"].update(openingCashMinor="1"))
        change("assumed principal", lambda s: s["debt"]["facilities"][0].update(openingPrincipalMinor="1"))
        change("supplied operating cash", lambda s: s["debt"]["periods"][0].update(operatingCashFlowMinor="5"))
        change("mid-month period", lambda s: s["debt"]["periods"][0].update(startDate="2026-06-02"))
        change("zero price", lambda s: s["months"][1]["contracts"][0].update(priceMinorPerUnit="0"))
        change("missing receipts", lambda s: s["months"][0].pop("receipts"))
        for label, supplied in cases:
            with self.subTest(case=label):
                self.assertFalse(self.valid(self.inputs, supplied))
                with self.assertRaises(NumericalError) as error:
                    re_development(supplied)
                self.assertIn(error.exception.code, self.codes)

    def test_producer_only_refusals_are_declared(self):
        def change(mutate):
            supplied = deepcopy(self.example["input"])
            mutate(supplied)
            return supplied
        cases = (
            ("sale before completion", change(lambda s: s["months"][0].update(contracts=[
                {"id": "u0", "phaseId": "p1", "units": "1", "priceMinorPerUnit": "1"}])), "SALE_BEFORE_AVAILABILITY_OR_OVERSELL"),
            ("oversell", change(lambda s: s["months"][1]["contracts"][1].update(units="2")), "SALE_BEFORE_AVAILABILITY_OR_OVERSELL"),
            ("over-collection", change(lambda s: s["months"][1]["receipts"][1].update(amountMinor="650001")), "OVER_COLLECTION"),
            ("unknown contract", change(lambda s: s["months"][1]["receipts"][1].update(contractId="u9")), "RECEIPT_ID_CONTRACT"),
            ("duplicate contract", change(lambda s: s["months"][1]["contracts"][1].update(id="u1")), "CONTRACT_ID_DOMAIN"),
            ("unknown phase cost", change(lambda s: s["months"][0]["phaseCosts"][0].update(phaseId="p9")), "PHASE_COST_ID"),
            ("month count", change(lambda s: s["months"].pop()), "DEVELOPMENT_LIMIT"),
            ("int64 cost", change(lambda s: s["months"][0].update(landCostMinor=str(2**63 - 1))), "AMOUNT_RANGE"),
        )
        for label, supplied, code in cases:
            with self.subTest(case=label):
                self.inputs.validate(supplied)
                with self.assertRaises(NumericalError) as error:
                    re_development(supplied)
                self.assertEqual(error.exception.code, code)
                self.assertIn(code, self.codes)


if __name__ == "__main__":
    unittest.main()
