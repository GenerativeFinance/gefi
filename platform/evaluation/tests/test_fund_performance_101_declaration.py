"""fund-performance-1.0.1 declaration: string rate contract, pinned bytes and named owner (#1247)."""
import copy
from decimal import Decimal, localcontext
import datetime
import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.fund_performance import fund_performance as legacy
from gefi_quant.fund_performance_101 import fund_performance

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
VERSION = "fund-performance-1.0.1"


def series(basis, flows, nav="0"):
    return {"basis": basis, "residualValueMinor": nav, "markDate": "2027-01-01", "flows": [
        {"id": f"f{i}", "date": when, "contributionMinor": str(paid), "distributionMinor": str(received), "currency": "USD"}
        for i, (when, paid, received) in enumerate(flows)]}


def config(*flows):
    return {"currency": "USD", "minorDigits": 2, "asOfDate": "2027-01-01", "maxMarkAgeDays": 0, "stalePolicy": "block",
            "markPolicy": "carry_mark_to_asof_with_age",
            "gross": series("portfolio_before_fund_fees_expenses_carry", flows),
            "net": series("investor_after_all_fees_expenses_carry", flows)}


class FundPerformance101DeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((QUANT / f"declarations/{VERSION}.json").read_bytes())
        cls.example = json.loads((QUANT / f"declarations/{VERSION}-example.json").read_bytes())
        cls.cases = json.loads((QUANT / "tests/fund-performance-fixtures.json").read_bytes())["cases"]
        cls.inputs = Draft202012Validator(cls.declaration["inputSchema"])
        cls.outputs = Draft202012Validator(cls.declaration["outputSchema"])

    def run_valid(self, request):
        self.inputs.validate(request)
        result = json.loads(json.dumps(fund_performance(copy.deepcopy(request))))
        self.outputs.validate(result)
        return result

    def test_schemas_pins_and_owner(self):
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(self.declaration[key])
        for pin in [self.declaration["producer"], *self.declaration["producer"]["dependencies"]]:
            self.assertEqual(hashlib.sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"], pin["path"])
        self.assertEqual((self.declaration["owner"], self.declaration["dataRequirement"]), ("Founder", "none"))

    def test_example_and_every_retained_case_meet_the_schemas(self):
        self.assertEqual(self.run_valid(self.example["input"]), self.example["output"])
        for case in self.cases:
            with self.subTest(case=case["id"]):
                self.run_valid(case["input"])

    def test_every_rate_state_the_search_can_return_is_declared(self):
        states = {
            "unique": config(("2026-01-01", 100, 0), ("2027-01-01", 0, 110)),
            "undefined": config(("2026-01-01", 100, 0)),
            "unavailable": config(("2025-01-01", 100, 0), ("2026-01-01", 0, 230), ("2027-01-01", 132, 0)),
            "inconclusive": config(("2026-12-31", 1, 0), ("2027-01-01", 0, 2)),
        }
        for status, request in states.items():
            with self.subTest(status=status):
                irr = self.run_valid(request)["gross"]["irr"]
                self.assertEqual(irr["status"], status)
                self.assertEqual(irr["annualRate"] is None, status != "unique")
        self.assertEqual(self.run_valid(config())["gross"]["irr"]["reason"], "identically_zero_cashflows")

    def test_declared_rate_is_a_string_that_reproduces_its_residual(self):
        result = self.run_valid(self.example["input"])
        for name in ("gross", "net"):
            irr = result[name]["irr"]
            cash = [(datetime.date.fromisoformat(r["date"]), int(r["netAmountMinor"])) for r in result[name]["cashDates"]
                    if r["netAmountMinor"] != "0"]
            with localcontext() as context:
                context.prec = 90
                rate = Decimal(irr["annualRate"])
                npv = sum(amount / (1 + rate) ** (Decimal((when - cash[0][0]).days) / 365) for when, amount in cash)
                self.assertLessEqual(abs(npv), Decimal(irr["npvAbsoluteToleranceMinor"]))
                self.assertLessEqual(abs(npv - Decimal(irr["npvResidualMinor"])), Decimal("1e-30"))
        # The float export of 1.0.0 is not this contract.
        self.assertFalse(self.outputs.is_valid({**result, "gross": {**result["gross"], "irr": legacy(self.example["input"])["gross"]["irr"]}}))

    def test_schema_refuses_undeclared_input(self):
        request = self.example["input"]
        for change in ({"extra": 1}, {"asOfDate": None}, {"stalePolicy": "ignore"}, {"minorDigits": 7}):
            self.assertFalse(self.inputs.is_valid({**request, **change}), change)


if __name__ == "__main__":
    unittest.main()
