"""#158: GF-M46 rent roll, NOI, cap rate and debt coverage rebuilt from the input, line by line.

Every retained re-underwriting-1.0.0 rent roll (unit fixtures, the 2026-12-04 study, the declaration example) has
one lease at whole-unit occupancy, and the producer's residual fields are computed from its own totals. These tests
check the property economics independently:
- each lease's occupied rent is rounded half-even on its own line, then summed (not rounded in aggregate);
- NOI = effective rent + other income - property opex, with no capex, interest, fees or principal in it;
- entry cap rate = year-one NOI / purchase price, and changing every financing term leaves NOI and cap rate alone
  while DSCR and cash-on-cash move;
- DSCR = NOI / (interest due + mandatory principal due); commitment fees are excluded from DSCR but are deducted in
  cash-on-cash; break-even occupancy = (opex + service - other + concessions) / gross potential rent;
- for comparables, every supplied record keeps its id, source and use in input order, included or not.
Arithmetic checks only. Rent-roll lines are not echoed per line in the 1.0.0 output; a per-line provenance block
would be a new version (owner decision).
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.real_estate import underwrite_acquisition
from gefi_quant.real_estate_comparables import underwrite_acquisition_comparables

HERE = Path(__file__).resolve().parent
STUDY = json.loads((HERE / "reference_studies/real-estate-2026-12-04-inputs.json").read_text())["cases"]
REFERENCE = STUDY[0]["input"]
assert STUDY[0]["id"] == "reference-levered-two-year-hold"


def retained():
    cases = [(c["id"], c["input"]) for c in json.loads((HERE / "real-estate-fixtures.json").read_text())["cases"]]
    cases += [("study:" + c["id"], c["input"]) for c in STUDY]
    cases.append(("declaration-example",
                  json.loads((HERE.parent / "declarations/re-underwriting-1.0.0-example.json").read_text())["input"]))
    return cases


def half_even(numerator, denominator):
    q, r = divmod(numerator, denominator)
    return q + (1 if 2 * r > denominator or (2 * r == denominator and q % 2) else 0)


def fr(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def multi_lease():
    """Hand case: four leases, two of them on a half-minor-unit boundary, financed at 10% with a 1% undrawn fee."""
    c = copy.deepcopy(REFERENCE)
    c.update(purchasePriceMinor="3500000", equityContributionMinor="1400000", exitNextYearNoiMinor="300000")
    loan = c["facilities"][0]
    loan.update(commitmentMinor="2500000", undrawnFeePpm=10_000)
    c["periods"][0].update(otherIncomeMinor="5000", propertyOperatingExpensesMinor="150000", rentRoll=[
        {"id": "A", "annualRentMinor": "100001", "occupancyPpm": 500_000, "concessionsMinor": "1000"},
        {"id": "B", "annualRentMinor": "100005", "occupancyPpm": 500_000, "concessionsMinor": "0"},
        {"id": "C", "annualRentMinor": "333333", "occupancyPpm": 1_000_000, "concessionsMinor": "333"},
        {"id": "D", "annualRentMinor": "50000", "occupancyPpm": 0, "concessionsMinor": "0"},
    ])
    c["periods"][0]["debtActions"][0]["drawMinor"] = "2100000"
    c["periods"][1].update(otherIncomeMinor="0", propertyOperatingExpensesMinor="100000", rentRoll=[
        {"id": "C", "annualRentMinor": "520000", "occupancyPpm": 1_000_000, "concessionsMinor": "0"}])
    return c


class RentRollReconciliation(unittest.TestCase):
    def test_every_retained_rent_roll_reconciles_line_by_line(self):
        checked = 0
        for name, inp in retained():
            try:
                out = underwrite_acquisition(copy.deepcopy(inp))
            except NumericalError:
                continue
            for p, row in zip(inp["periods"], out["periods"]):
                with self.subTest(case=name, period=p["startDate"]):
                    gross = sum(int(x["annualRentMinor"]) for x in p["rentRoll"])
                    occupied = sum(half_even(int(x["annualRentMinor"]) * x["occupancyPpm"], 1_000_000) for x in p["rentRoll"])
                    concessions = sum(int(x["concessionsMinor"]) for x in p["rentRoll"])
                    noi = occupied - concessions + int(p["otherIncomeMinor"]) - int(p["propertyOperatingExpensesMinor"])
                    self.assertEqual([row[k] for k in ("grossPotentialRentMinor", "occupiedGrossRentMinor", "concessionsMinor",
                                                       "effectiveRentMinor", "noiMinor")],
                                     [str(v) for v in (gross, occupied, concessions, occupied - concessions, noi)])
                    self.assertEqual(fr(row["noiOnPurchasePriceRatio"]), Fraction(noi, int(inp["purchasePriceMinor"])))
                    service = sum(int(f["interestDueMinor"]) + int(f["mandatoryPrincipalDueMinor"]) for f in row["debt"]["facilities"])
                    self.assertEqual(row["debtServiceDueMinor"], str(service))
                    if service:
                        self.assertEqual(fr(row["dscr"]), Fraction(noi, service))
                    checked += 1
            self.assertEqual(out["entryCapRate"], out["periods"][0]["noiOnPurchasePriceRatio"])
        self.assertGreaterEqual(checked, 10)

    def test_hand_multi_lease_rent_roll_noi_cap_rate_and_coverage(self):
        out = underwrite_acquisition(multi_lease())
        y1 = out["periods"][0]
        # A: 100001 x 0.5 = 50000.5 -> 50000; B: 100005 x 0.5 = 50002.5 -> 50002 (aggregate rounding would give 100003).
        self.assertEqual([y1[k] for k in ("grossPotentialRentMinor", "occupiedGrossRentMinor", "concessionsMinor", "effectiveRentMinor")],
                         ["583339", "433335", "1333", "432002"])
        self.assertEqual(y1["noiMinor"], "287002")                       # 432002 + 5000 - 150000
        self.assertEqual(fr(out["entryCapRate"]), Fraction(287002, 3500000))
        self.assertEqual(y1["debtServiceDueMinor"], "210000")             # 2.1m x 10% x 365/365, no principal due
        self.assertEqual(fr(y1["dscr"]), Fraction(287002, 210000))        # undrawn fee not in DSCR
        self.assertEqual(y1["debt"]["facilities"][0]["feesDueMinor"], "4000")  # 400,000 undrawn x 1%
        self.assertEqual(fr(y1["cashOnCash"]), Fraction(287002 - 210000 - 4000, 1400000))
        self.assertEqual(fr(y1["noiDebtServiceBreakEvenOccupancy"]), Fraction(150000 + 210000 - 5000 + 1333, 583339))
        self.assertEqual(y1["investorDistributionMinor"], "73002")
        self.assertEqual((out["periods"][1]["noiMinor"], out["computationStatus"]), ("420000", "funded_scenario"))
        for key in ("rentResidualMinor", "noiResidualMinor", "cashResidualMinor"):
            self.assertEqual({p[key] for p in out["periods"]}, {"0"}, key)

    def test_financing_terms_never_change_noi_or_cap_rate(self):
        base = multi_lease()
        variants = {"unlevered": lambda c: (c["facilities"][0].update(commitmentMinor="0", undrawnFeePpm=0),
                                            c["periods"][0]["debtActions"][0].update(drawMinor="0"),
                                            c.update(equityContributionMinor="3500000")),
                    "rate-plus-2pc": lambda c: c["facilities"][0].update(spreadPpm=20_000),
                    "fees": lambda c: (c["facilities"][0].update(undrawnFeePpm=50_000),
                                       c["periods"][0]["debtActions"][0].update(fixedFeeMinor="20000")),
                    "amortising": lambda c: c["periods"][1]["debtActions"][0].update(scheduledPrincipalMinor="100000"),
                    "capex": lambda c: c["periods"][0].update(capexMinor="50000")}
        reference = underwrite_acquisition(copy.deepcopy(base))
        for name, mutate in variants.items():
            c = copy.deepcopy(base)
            mutate(c)
            out = underwrite_acquisition(c)
            with self.subTest(name):
                self.assertEqual(out["computationStatus"], "funded_scenario")
                self.assertEqual([p["noiMinor"] for p in out["periods"]], [p["noiMinor"] for p in reference["periods"]])
                self.assertEqual(out["entryCapRate"], reference["entryCapRate"])
                self.assertNotEqual((out["periods"][0]["dscr"], out["periods"][0]["cashOnCash"], out["periods"][1]["dscr"]),
                                    (reference["periods"][0]["dscr"], reference["periods"][0]["cashOnCash"],
                                     reference["periods"][1]["dscr"]))
        unlevered = copy.deepcopy(base)
        variants["unlevered"](unlevered)
        self.assertEqual(underwrite_acquisition(unlevered)["periods"][0]["dscr"],
                         {"status": "undefined", "reason": "zero_debt_service"})

    def test_rent_roll_refusals(self):
        for mutate, code in [
            (lambda r: r.append(dict(r[0])), "DUPLICATE_RENT_LINE"),
            (lambda r: r[0].update(occupancyPpm=1_000_001), "occupancyPpm"),
            (lambda r: r[0].update(annualRentMinor="-1"), "annualRentMinor"),
            (lambda r: r[1].update(concessionsMinor="50003"), "CONCESSIONS_EXCEED_OCCUPIED_RENT"),
            (lambda r: r[3].update(concessionsMinor="1"), "CONCESSIONS_EXCEED_OCCUPIED_RENT"),
        ]:
            c = multi_lease()
            mutate(c["periods"][0]["rentRoll"])
            with self.subTest(code), self.assertRaisesRegex(NumericalError, code):
                underwrite_acquisition(c)
        # A concession equal to the line's rounded occupied rent is allowed.
        c = multi_lease()
        c["periods"][0]["rentRoll"][1]["concessionsMinor"] = "50002"
        self.assertEqual(underwrite_acquisition(c)["periods"][0]["effectiveRentMinor"], "382000")  # 433335 - 51335

    def test_comparable_disclosures_keep_every_source_in_input_order(self):
        comparables = [
            {"id": name, "sourceId": f"synthetic-{name}", "sourceUse": use, "submarketId": "sample-city",
             "assetClass": "industrial", "closingDate": "2025-11-20", "availableDate": available,
             "priceMinor": "1000", "forwardNoiMinor": noi}
            for name, use, available, noi in [
                ("A", "scenario_comparison_permitted", "2025-11-22", "80"),
                ("late", "scenario_comparison_permitted", "2026-01-01", "90"),
                ("B", "scenario_comparison_permitted", "2025-11-22", "100"),
                ("restricted", "not_permitted", "2025-11-22", "70"),
                ("C", "scenario_comparison_permitted", "2025-11-22", "125")]]
        out = underwrite_acquisition_comparables({"acquisition": copy.deepcopy(REFERENCE), "requestedAssurance": "none", "market": {
            "currency": "USD", "minorDigits": 2, "submarketId": "sample-city", "assetClass": "industrial",
            "informationCutoff": "2025-12-31", "maximumAgeDays": 90, "dataClass": "synthetic", "comparables": comparables}})
        rows = out["comparableCoverage"]["comparables"]
        self.assertEqual([(r["id"], r["sourceId"], r["sourceUse"]) for r in rows],
                         [(c["id"], c["sourceId"], c["sourceUse"]) for c in comparables])
        included = [r for r in rows if r["status"] == "included"]
        self.assertEqual(out["comparableCoverage"]["count"], len(included))
        self.assertEqual([fr(r["capitalizationRate"]) for r in included], [Fraction(2, 25), Fraction(1, 10), Fraction(1, 8)])
        self.assertTrue(all(r["capitalizationRate"] is None and r["reason"] for r in rows if r["status"] == "excluded"))


if __name__ == "__main__":
    unittest.main()
