"""GF-M48 contract boundaries. All amounts are synthetic USD minor units."""
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.debt import debt_schedule


def loan():
    cases = json.loads(Path(__file__).with_name("debt-fixtures.json").read_text())["cases"]
    config = next(c["input"] for c in cases if c["id"] == "fixed-amortization")
    config.update(openingCashMinor="100", reserveCashMinor="0", sweepPpm=0)
    config["facilities"][0].update(
        openingPrincipalMinor="7200", commitmentMinor="7200", dayCount="ACT/360",
        ratePath=[{"effectiveDate": "2025-12-01", "referenceRatePpm": 0}],
    )
    config["periods"][0].update(startDate="2026-01-01", endExclusive="2026-01-02")
    config["periods"][0]["actions"][0]["scheduledPrincipalMinor"] = "0"
    return config


class DebtBoundaryTests(unittest.TestCase):
    def test_round_once_across_reset_and_apply_boundary_on_next_day(self):
        c = loan()
        c["periods"][0]["endExclusive"] = "2026-01-03"
        c["periods"].append(dict(deepcopy(c["periods"][0]), startDate="2026-01-03", endExclusive="2026-01-04"))
        c["facilities"][0]["ratePath"] = [
            {"effectiveDate": "2025-12-01", "referenceRatePpm": 25000},
            {"effectiveDate": "2026-01-02", "referenceRatePpm": 125000},
            {"effectiveDate": "2026-01-03", "referenceRatePpm": 200000},
        ]
        p, q = debt_schedule(c)["periods"]
        # 7200 * (2.5% + 12.5%) / 360 = 0.5 + 2.5 = 3. Rounding each segment gives 2.
        self.assertEqual(p["facilities"][0]["accruedInterestMinor"], "3")
        self.assertEqual(q["facilities"][0]["accruedInterestMinor"], "4")
        self.assertEqual(q["closingCashMinor"], "93")

    def test_opening_arrears_have_priority_but_do_not_inflate_period_cost(self):
        c = loan()
        c["facilities"][0].update(openingUnpaidFeesMinor="3", openingUnpaidInterestMinor="5", spreadPpm=100000)
        c["periods"][0]["actions"][0].update(fixedFeeMinor="1", scheduledPrincipalMinor="3")
        c.update(openingCashMinor="6", reserveCashMinor="2")
        p = debt_schedule(c)["periods"][0]
        row = p["facilities"][0]
        # Current interest 2, fee 1. Old fees 3 and interest 5. Only 6 available.
        self.assertEqual((row["feesPaidMinor"], row["interestPaidMinor"], row["mandatoryPrincipalPaidMinor"]),
                         ("4", "2", "0"))
        self.assertEqual((row["unpaidFeesMinor"], row["unpaidInterestMinor"]), ("0", "5"))
        self.assertEqual((p["unpaidMandatoryMinor"], p["fundingShortfallMinor"]), ("8", "10"))
        cost = row["annualizedAccrualCost"]
        self.assertEqual(Fraction(int(cost["numerator"]), int(cost["denominator"])), Fraction(3, 20))

    def test_sweep_skips_protected_loan_and_uses_one_half_even_budget(self):
        c = loan()
        c.update(reserveCashMinor="100", sweepPpm=500000)
        first = c["facilities"][0]
        first.update(prepayAllowed=False)
        c["facilities"].insert(0, dict(deepcopy(first), id="second", priority=1, prepayAllowed=True))
        action = c["periods"][0]["actions"][0]
        c["periods"][0]["actions"].append(dict(action, facilityId="second"))
        for initial, paid in ((101, 0), (103, 2), (105, 2), (107, 4)):
            with self.subTest(cash=initial):
                c.update(openingCashMinor=str(initial))
                p = debt_schedule(c)["periods"][0]
                self.assertEqual({f["facilityId"]: f["sweepPrincipalPaidMinor"] for f in p["facilities"]},
                                 {"loan": "0", "second": str(paid)})
                self.assertEqual(p["closingCashMinor"], str(initial - paid))
                self.assertEqual(p["remainingMaturityConcentrationMinor"], {"2030-01-01": str(14400 - paid)})

    def test_undrawn_fee_rounds_before_adding_fixed_fee(self):
        c = loan()
        c["periods"][0]["actions"][0].update(drawMinor="100", fixedFeeMinor="1")
        for undrawn, fee in ((1800, 1), (5400, 3)):
            with self.subTest(undrawn=undrawn):
                # Post-draw principal is 7300. Fee before rounding is 0.5 or 1.5.
                c["facilities"][0].update(drawPolicy="up_to_commitment", commitmentMinor=str(7300 + undrawn),
                                          undrawnFeePpm=100000)
                row = debt_schedule(c)["periods"][0]["facilities"][0]
                self.assertEqual(row["accruedFeesMinor"], str(fee))
                self.assertEqual(row["undrawnCapacityMinor"], str(undrawn))

    def test_just_matured_facility_stops_charging_unused_capacity(self):
        c = loan()
        c.update(openingCashMinor="8000")
        c["facilities"][0].update(maturityDate="2026-01-02", commitmentMinor="10800", undrawnFeePpm=100000)
        self.assertEqual(debt_schedule(c)["periods"][0]["cashPaidMinor"], "7201")
        c["periods"].append(dict(deepcopy(c["periods"][0]), startDate="2026-01-02", endExclusive="2026-01-03"))
        p, q = debt_schedule(c)["periods"]
        self.assertEqual((p["cashPaidMinor"], q["cashPaidMinor"]), ("7201", "0"))
        self.assertEqual([x["facilities"][0]["undrawnCapacityMinor"] for x in (p, q)], ["0", "0"])
        self.assertEqual(q["closingCashMinor"], "799")

    def test_draw_above_float_precision_keeps_minor_unit(self):
        c = loan()
        principal = 2 ** 53 + 1
        c["facilities"][0].update(openingPrincipalMinor="0", commitmentMinor=str(principal),
                                  drawPolicy="up_to_commitment", referenceFloorPpm=1000000)
        c["periods"][0]["actions"][0]["drawMinor"] = str(principal + 1)
        row = debt_schedule(c)["periods"][0]["facilities"][0]
        self.assertEqual((row["drawMinor"], row["deniedDrawMinor"]), (str(principal), "1"))
        self.assertEqual(row["accruedInterestMinor"], str(round(Fraction(principal, 360))))

    def test_floor_precedes_spread_under_negative_reference(self):
        c = loan()
        c["facilities"][0].update(referenceFloorPpm=-50000, spreadPpm=150000,
                                  ratePath=[{"effectiveDate": "2025-12-01", "referenceRatePpm": -100000}])
        # Floor at -5% and add 15% to get 10%. 7200 * 10% / 360 = 2.
        row = debt_schedule(c)["periods"][0]["facilities"][0]
        self.assertEqual(row["segments"][0]["effectiveRatePpm"], 100000)
        self.assertEqual(row["accruedInterestMinor"], "2")
