"""GF-M43 tariff escalation: indexed bounds, lag, no compounding of rounding, real/nominal, infrastructure integration."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.infrastructure import infrastructure
from gefi_quant.tariff_escalation import tariff_escalation
from reference_study import execute

INFRA = json.loads(Path(__file__).with_name("infrastructure-fixtures.json").read_text())["cases"][0]["input"]


def idx(values, source="cpi-synthetic"):
    return [{"offset": k, "value": v, "sourceId": source} for k, v in values]


def base():
    return {"currency": "USD", "minorDigits": 2, "periodCount": 4, "baseTariffMinorPerUnit": "100", "baseCapMinorPerUnit": "110",
            "capEscalation": "fixed_nominal",
            "escalation": {"type": "indexed", "lagPeriods": 1, "passThroughPpm": 1_000_000, "periodFloorPpm": 0, "periodCapPpm": 40_000, "indexId": "cpi"},
            "index": idx([(-1, "100"), (0, "102"), (1, "105.06"), (2, "110.313")]),
            "deflator": idx([(0, "102"), (1, "105.06"), (2, "110.313"), (3, "112.5")]),
            "discretionary": [{"periodIndex": 3, "adjustmentPpm": 50_000, "sourceId": "pricing-assumption-v1"}], "requestedAssurance": "none"}


def f(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("indexed-lag-cap-discretionary", base(),
        "Lag 1: t1 uses 102/100 => factor 1.02 => 102; t2 uses 105.06/102 = 1.03 => 1.0506 => 105.06 -> 105 (half-even once); "
        "t3 raw 110.313/105.06 = 1.05 capped at 4% => 1.092624 => 109 contractual. Discretionary +5%: 114.7255 -> 115, nominal cap 110 binds => applied 110. "
        "Real t3 = 110*102/112.5 = 1496/15.",
        ("periods.1.contractualTariffMinorPerUnit", "102"), ("periods.2.cumulativeContractualFactor", f(5253, 5000)),
        ("periods.2.contractualTariffMinorPerUnit", "105"), ("periods.3.rawIndexedGrowth", f(1, 20)), ("periods.3.growthBounded", True),
        ("periods.3.periodGrowth", f(1, 25)), ("periods.3.contractualTariffMinorPerUnit", "109"), ("periods.3.assumedTariffMinorPerUnit", "115"),
        ("periods.3.appliedTariffMinorPerUnit", "110"), ("periods.3.capBinding", True),
        ("periods.3.realAppliedTariffBasePeriodMinorPerUnit.numerator", "1496"), ("periods.3.realAppliedTariffBasePeriodMinorPerUnit.denominator", "15"))
    c = base(); c["escalation"]["periodFloorPpm"] = 0; c["index"] = idx([(-1, "100"), (0, "98"), (1, "99"), (2, "100")]); c["discretionary"] = []
    add("deflation-floor", c, "t1 raw -2% floored at 0 => 100; t2 +1.0204% => 101.0204 -> 101.", ("periods.1.contractualTariffMinorPerUnit", "100"),
        ("periods.1.growthBounded", True), ("periods.2.contractualTariffMinorPerUnit", "101"))
    c = base(); c["escalation"] = {"type": "fixed_rate", "ratePpmPerPeriod": 25_000}; c["index"] = None; c["capEscalation"] = "same_as_tariff"; c["discretionary"] = []
    c["baseTariffMinorPerUnit"] = "10"
    add("rounding-does-not-compound", c, "10*1.025^t = 10, 10.25, 10.50625, 10.76890625 -> 10, 10, 11, 11 (compounding posted values would give 10,10,10,10). Cap 110*factor.",
        ("periods.1.contractualTariffMinorPerUnit", "10"), ("periods.2.contractualTariffMinorPerUnit", "11"), ("periods.3.contractualTariffMinorPerUnit", "11"),
        ("periods.3.capMinorPerUnit", "118"))
    c = base(); c["index"] = c["index"][1:]
    add("missing-lagged-index", c, "t1 needs offset -1.", ("errorCode", "INDEX_UNAVAILABLE"))
    return rows


class TariffEscalationTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "tariff_escalation", "entry": "tariff_escalation", "cases": cases()})), 4)

    def test_feeds_infrastructure_unchanged(self):
        c = base(); c["periodCount"] = 3; c["discretionary"] = []; c["baseTariffMinorPerUnit"] = "3"; c["baseCapMinorPerUnit"] = "2"
        path = tariff_escalation(c)["infrastructureDriverTariffs"]
        config = deepcopy(INFRA)
        for driver, tariff in zip(config["operatingDrivers"], path):
            driver.update(tariff)
        # Base tariff 3 / cap 2 escalated 0% then 2% then 3% => 3,3,3 rounded; fixed cap 2 binds, so the fixture result is reproduced.
        self.assertEqual([d["tariffMinorPerUnit"] for d in path], ["3", "3", "3"])
        self.assertEqual(infrastructure(config), infrastructure(deepcopy(INFRA)))

    def test_contractual_separate_from_discretionary_and_validation(self):
        r = tariff_escalation(base())
        self.assertNotEqual(r["periods"][3]["contractualTariffMinorPerUnit"], r["periods"][3]["assumedTariffMinorPerUnit"])
        for mutate, code in [(lambda c: c["escalation"].update(periodFloorPpm=50_000), "ESCALATION_BOUNDS"),
                             (lambda c: c.update(baseCapMinorPerUnit=None, capEscalation="same_as_tariff"), "CAP_ESCALATION"),
                             (lambda c: c["discretionary"].append({"periodIndex": 3, "adjustmentPpm": 1, "sourceId": "x"}), "DUPLICATE_PERIOD"),
                             (lambda c: c.update(deflator=c["deflator"][:3]), "DEFLATOR_UNAVAILABLE")]:
            c = deepcopy(base()); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                tariff_escalation(c)
            self.assertEqual(ctx.exception.code, code)
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(tariff_escalation(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
