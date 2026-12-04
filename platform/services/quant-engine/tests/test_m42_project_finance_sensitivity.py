"""GF-M42 sensitivity wrapper: hand references on the merged linked-debt fixture."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.project_finance import project_finance
from gefi_quant.project_finance_sensitivity import project_finance_sensitivity
from reference_study import execute

BASE = json.loads(Path(__file__).with_name("project-finance-fixtures.json").read_text())["cases"][0]["input"]


def config(shocks=(), delays=()):
    return {"base": deepcopy(BASE), "shocks": list(shocks), "delays": list(delays), "requestedAssurance": "none"}


def shock(i, driver, ppm, applies="operation"):
    return {"id": i, "driver": driver, "multiplierPpm": ppm, "appliesTo": applies}


def f(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("revenue-down-25pct", config([shock("rev-75", "revenue", 750_000)]),
        "Base: capex100 = equity30 + debt80 leaves cash10 (the reserve); CFADS60/service40 gives DSCR 3/2 in both operating years. "
        "Revenue x0.75 = 45: DSCR 45/40 = 9/8 < 1.2 breaches both years, trapping distributions (base pays cash30 - reserve10 = 20 in each operating year, 40 total).",
        ("base.minimumOperationDscr", f(3, 2)), ("scenarios.0.minimumOperationDscr", f(9, 8)),
        ("scenarios.0.breachDates", ["2028-01-01", "2028-12-31"]), ("scenarios.0.delta.minimumOperationDscr", f(-3, 8)),
        ("scenarios.0.sponsorDistributionsMinor", "0"), ("scenarios.0.delta.sponsorDistributionsMinor", "-40"),
        ("scenarios.0.cashResidualsZero", True))
    add("one-period-delay", config(delays=[{"id": "delay-1", "operationStartShiftPeriods": 1}]),
        "Year-1 operating revenue moves to year 2; year-2 driver drops past horizon. Year 1: reserve cash10 pays toward mandatory service40 => unpaid 30 plus reserve deficit 10 = kernel funding shortfall 40; "
        "10 paid reduces principal to 70 (zero-rate loan); kernel stops pending default terms with 70 outstanding.",
        ("scenarios.0.computationStatus", "blocked_default_terms_required"), ("scenarios.0.operatingDriversDroppedBeyondHorizon", 1),
        ("scenarios.0.totalFundingShortfallMinor", "40"), ("scenarios.0.periodsComputed", 2), ("scenarios.0.debtTailMinor", "70"))
    add("unit-multiplier-is-base", config([shock("same", "cashOperatingCost", 1_000_000, "all")]), "x1 reproduces base exactly.",
        ("scenarios.0.delta.minimumOperationDscr", f(0)), ("scenarios.0.delta.newBreachDates", []))
    add("capex-overrun", config([shock("capex-120", "constructionCapex", 1_200_000, "construction")]),
        "Capex 120 vs funding 110: construction closes at cash -10, so the kernel shortfall is 10 unfunded capex + 10 reserve deficit = 20. "
        "Year 1: -10+60-40 = 10 only refills the reserve (no distribution); year 2 distributes 20; total 20 vs base 40.",
        ("scenarios.0.totalFundingShortfallMinor", "20"), ("scenarios.0.delta.sponsorDistributionsMinor", "-20"), ("scenarios.0.trappedPeriods", 1))
    return rows


class SensitivityTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "project_finance_sensitivity", "entry": "project_finance_sensitivity", "cases": cases()})), 4)

    def test_base_equals_direct_kernel_and_input_untouched(self):
        c = config([shock("rev-75", "revenue", 750_000)])
        r = project_finance_sensitivity(c)
        direct = project_finance(deepcopy(BASE))
        self.assertEqual(r["base"]["minimumOperationDscr"], direct["minimumOperationDscr"])
        self.assertEqual(r["base"]["breachDates"], direct["breachDates"])
        self.assertEqual(c["base"], BASE)

    def test_attribution_orders_default_paths_first(self):
        r = project_finance_sensitivity(config([shock("rev-75", "revenue", 750_000), shock("rev-110", "revenue", 1_100_000)],
                                               [{"id": "delay-1", "operationStartShiftPeriods": 1}]))
        self.assertEqual(r["attributionOrder"], ["delay-1", "rev-75", "rev-110"])
        self.assertEqual(r["probabilityWeighting"], "none")

    def test_validation(self):
        for c, code in [(config([shock("x", "price", 1)]), "SHOCK_DOMAIN"), (config(), "SCENARIO_LIMIT"),
                        (config([shock("a", "revenue", 1), shock("a", "revenue", 2)]), "DUPLICATE_ID")]:
            with self.assertRaises(NumericalError) as ctx:
                project_finance_sensitivity(c)
            self.assertEqual(ctx.exception.code, code)
        c = config([shock("a", "revenue", 1)]); c["requestedAssurance"] = "proof_required"
        self.assertEqual(project_finance_sensitivity(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
