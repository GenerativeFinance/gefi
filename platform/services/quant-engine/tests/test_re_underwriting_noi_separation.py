"""#158: rent-roll, NOI and financing separation and corrected-comparable provenance for re-underwriting-comparables-1.1.0.

Independent of the producer's arithmetic, NOI is rebuilt from the rent roll (occupancy is rounded half-even per
lease, then concessions, plus other income, minus property operating expenses). Debt, capex and income tax stay out
of NOI, as the pinned ``noiDefinition`` says: changing the loan's rate or size leaves NOI, property cash flows
and the property IRR unchanged and moves only debt service and the investor's flows; capex moves property cash flows
but not NOI. On the pinned declaration example, the comparables used are exactly those available at the cutoff with
corrections applied, each superseded original is retained but unused, and the synthetic comparables are never
reported as held-out valuation accuracy.
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.real_estate_comparable_corrections import underwrite_acquisition_comparable_corrections as underwrite

EXAMPLE = json.loads((Path(__file__).resolve().parents[1] / "declarations/re-underwriting-comparables-1.1.0-example.json").read_text())


def half_even(value):
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


def rent_roll_case():
    """The example with a three-lease rent roll: partial occupancy with a half-way rounding tie, concessions, other income."""
    data = copy.deepcopy(EXAMPLE["input"])
    for p in data["acquisition"]["periods"]:
        p["rentRoll"] = [
            {"id": "a", "annualRentMinor": "120", "occupancyPpm": 1_000_000, "concessionsMinor": "5"},
            {"id": "b", "annualRentMinor": "85", "occupancyPpm": 500_000, "concessionsMinor": "0"},    # 42.5 -> 42
            {"id": "c", "annualRentMinor": "75", "occupancyPpm": 900_000, "concessionsMinor": "3"},     # 67.5 -> 68
        ]
        p["otherIncomeMinor"] = "11"
    return data


def independent_noi(period):
    occupied = sum(half_even(Fraction(int(l["annualRentMinor"]) * l["occupancyPpm"], 1_000_000)) for l in period["rentRoll"])
    concessions = sum(int(l["concessionsMinor"]) for l in period["rentRoll"])
    return {
        "grossPotentialRentMinor": str(sum(int(l["annualRentMinor"]) for l in period["rentRoll"])),
        "occupiedGrossRentMinor": str(occupied),
        "concessionsMinor": str(concessions),
        "effectiveRentMinor": str(occupied - concessions),
        "noiMinor": str(occupied - concessions + int(period["otherIncomeMinor"]) - int(period["propertyOperatingExpensesMinor"])),
    }


def acquisition(result):
    return result["comparables"]["acquisitionAtSuppliedRates"]


def set_rate(data, ppm):
    data["acquisition"]["facilities"][0]["ratePath"][0]["referenceRatePpm"] = ppm


class NoiSeparation(unittest.TestCase):
    def test_noi_is_rebuilt_from_the_rent_roll(self):
        data = rent_roll_case()
        result = acquisition(underwrite(copy.deepcopy(data)))
        for period, row in zip(data["acquisition"]["periods"], result["periods"]):
            expected = independent_noi(period)
            self.assertEqual({k: row[k] for k in expected}, expected)
            self.assertEqual(expected["noiMinor"], "133")  # hand: occupied 120+42+68, less concessions 8, plus other 11, less opex 100
            self.assertEqual((row["rentResidualMinor"], row["noiResidualMinor"], row["cashResidualMinor"]), ("0", "0", "0"))

    def test_financing_moves_investor_flows_but_never_noi_or_property_flows(self):
        base = underwrite(copy.deepcopy(EXAMPLE["input"]))
        cheaper = copy.deepcopy(EXAMPLE["input"])
        set_rate(cheaper, 50_000)
        varied = underwrite(cheaper)
        a, b = acquisition(base), acquisition(varied)
        self.assertEqual([p["noiMinor"] for p in a["periods"]], [p["noiMinor"] for p in b["periods"]])
        self.assertEqual(a["propertyCashFlows"], b["propertyCashFlows"])
        self.assertEqual(a["propertyIrr"], b["propertyIrr"])
        self.assertNotEqual([p["debtServiceDueMinor"] for p in a["periods"]], [p["debtServiceDueMinor"] for p in b["periods"]])
        self.assertNotEqual(a["investorCashFlows"], b["investorCashFlows"])
        # DSCR is NOI over the service actually due.
        for p in a["periods"] + b["periods"]:
            self.assertEqual(Fraction(int(p["dscr"]["numerator"]), int(p["dscr"]["denominator"])),
                             Fraction(int(p["noiMinor"]), int(p["debtServiceDueMinor"])))

    def test_capex_is_outside_noi_but_inside_property_cash_flow(self):
        base = acquisition(underwrite(copy.deepcopy(EXAMPLE["input"])))
        data = copy.deepcopy(EXAMPLE["input"])
        data["acquisition"]["periods"][0]["capexMinor"] = "30"
        varied = acquisition(underwrite(data))
        self.assertEqual([p["noiMinor"] for p in base["periods"]], [p["noiMinor"] for p in varied["periods"]])
        by_date = lambda flows: {f["date"]: int(f["amountMinor"]) for f in flows}
        first_end = data["acquisition"]["periods"][0]["endExclusive"]
        self.assertEqual(by_date(base["propertyCashFlows"])[first_end] - by_date(varied["propertyCashFlows"])[first_end], 30)

    def test_example_property_flows_are_noi_and_exit_only(self):
        out = EXAMPLE["output"]
        self.assertEqual(underwrite(copy.deepcopy(EXAMPLE["input"])), out)
        a = acquisition(out)
        inp = EXAMPLE["input"]["acquisition"]
        expected = [{"date": inp["acquisitionDate"], "amountMinor": str(-(int(inp["purchasePriceMinor"]) + int(inp["acquisitionCostsMinor"]) + int(inp["initialCapexMinor"])))}]
        for i, (period, row) in enumerate(zip(inp["periods"], a["periods"])):
            amount = int(row["noiMinor"]) - int(period["capexMinor"])
            if i == len(inp["periods"]) - 1:
                amount += int(a["exit"]["netSaleMinor"])
            expected.append({"date": period["endExclusive"], "amountMinor": str(amount)})
        self.assertEqual(a["propertyCashFlows"], expected)


class CorrectedComparableProvenance(unittest.TestCase):
    def test_used_comparables_are_exactly_those_available_at_the_cutoff_after_corrections(self):
        out = EXAMPLE["output"]
        market = EXAMPLE["input"]["market"]
        cutoff = market["informationCutoff"]
        rows = {r["id"]: r for r in market["comparables"]}
        applied = {c["supersedes"]: c["id"] for c in out["corrections"] if c["status"] == "applied"}
        for c in out["corrections"]:
            self.assertEqual(c["status"], "applied" if rows[c["id"]]["availableDate"] <= cutoff else "not_available_at_cutoff")
        listed = out["comparables"]["comparableCoverage"]["comparables"]
        self.assertEqual({r["id"] for r in listed}, set(rows) - set(applied))
        included = [r for r in listed if r["status"] == "included"]
        self.assertEqual(out["comparables"]["comparableCoverage"]["count"], len(included))
        for r in included:
            source = rows[r["id"]]
            self.assertLessEqual(source["availableDate"], cutoff)
            self.assertEqual(Fraction(int(r["capitalizationRate"]["numerator"]), int(r["capitalizationRate"]["denominator"])),
                             Fraction(int(source["forwardNoiMinor"]), int(source["priceMinor"])))
        retained = {r["id"]: r for r in out["supersededComparables"]}
        self.assertEqual(set(retained), set(applied))
        for old, new in applied.items():
            self.assertEqual(retained[old]["supersededBy"], new)
            self.assertEqual(retained[old]["original"], {k: v for k, v in rows[old].items() if k != "supersedes"})

    def test_synthetic_comparables_are_not_valuation_accuracy(self):
        out = EXAMPLE["output"]
        self.assertEqual(out["comparables"]["dataClass"], "synthetic")
        self.assertEqual(out["comparables"]["predictiveAccuracy"], {"status": "unavailable", "reason": "no_held_out_observed_transactions"})
        self.assertEqual((out["experimentStatus"], out["sourceIdentityStatus"]), ("not_run", "caller_declared_not_registry_verified"))


if __name__ == "__main__":
    unittest.main()
