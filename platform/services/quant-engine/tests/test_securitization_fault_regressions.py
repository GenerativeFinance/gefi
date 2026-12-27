"""GF-M50 regressions for recorded faults that the existing securitisation tests missed (#1236, #1243).

The faults are recorded in platform/ci/financial-faults/gfm50-securitization.json. Expected values are derived by hand
below, never taken from the producer.
"""
import unittest

from gefi_quant.securitization import model_securitization


def deal(pool, balance, coupon=0, trustee="0", triggers=()):
    return {
        "currency": "USD", "minorDigits": 2, "closingDate": "2025-01-01",
        "waterfallVersion": "sequential_pay_oc_ic_turbo_v1", "dayCountConvention": "actual_365_fixed",
        "fees": {"servicingFeePpmAnnual": 0, "trusteeFeeMinorPerPeriod": trustee},
        "reserve": {"openingMinor": "0", "targetMinor": "0"}, "triggers": list(triggers), "requestedAssurance": "none",
        "tranches": [{"id": "A", "priority": 1, "openingBalanceMinor": str(balance), "couponPpmAnnual": coupon}],
        "pool": pool}


def explicit(opening, *interest):
    dates = ("2026-01-01", "2027-01-01")  # 365 days each
    return {"kind": "explicit_schedule", "openingBalanceMinor": str(opening), "periods": [
        {"date": date, "interestMinor": str(value), "scheduledPrincipalMinor": "0", "prepaymentMinor": "0",
         "defaultMinor": "0", "recoveries": []} for date, value in zip(dates, interest)]}


class SecuritizationFaultRegressions(unittest.TestCase):
    def test_projection_order_rounding_and_recovery_lag(self):
        # Every rate is 10% per 365-day period except recovery, 50% after two periods.
        # Period 1, opening 1000: default 100; performing 900; interest 90; scheduled 90; prepaid 10% of 810 = 81; end 729.
        # Period 2, opening 729: default 72.9 -> 73; performing 656; interest and scheduled 65.6 -> 66;
        #   prepaid 10% of 590 = 59; end 531.
        # Period 3, opening 531: default 53.1 -> 53; performing 478; interest and scheduled 47.8 -> 48;
        #   prepaid 10% of 430 = 43; end 387. The period 1 recovery of 50 arrives here.
        # Still to come after the horizon: 36.5 -> 36 and 26.5 -> 26 (half even), 62 in total.
        pool = {"kind": "constant_rate_projection", "openingBalanceMinor": "1000", "periodCount": 3, "periodDays": 365,
                "couponPpmAnnual": 100_000, "scheduledAmortisationPpm": 100_000, "prepaymentPpm": 100_000,
                "defaultPpm": 100_000, "recoveryRatePpm": 500_000, "recoveryLagPeriods": 2}
        result = model_securitization(deal(pool, 100))
        keys = ("openingBalanceMinor", "defaultMinor", "interestMinor", "scheduledPrincipalMinor", "prepaymentMinor",
                "recoveryMinor", "endingBalanceMinor")
        self.assertEqual([tuple(int(p["pool"][k]) for k in keys) for p in result["periods"]],
                         [(1000, 100, 90, 90, 81, 0, 729), (729, 73, 66, 66, 59, 0, 531), (531, 53, 48, 48, 43, 50, 387)])
        self.assertEqual(result["poolSummary"]["recoveriesBeyondHorizonMinor"], "62")

    def test_an_unpaid_fee_carries_into_the_next_period(self):
        # Trustee fee 10. Period 1 collects 4, so 6 is carried. Period 2 owes 16 and collects 100.
        result = model_securitization(deal(explicit(1000, 4, 100), 100, trustee="10"))
        self.assertEqual([(p["feesDueMinor"], p["feesPaidMinor"], p["feeArrearsMinor"]) for p in result["periods"]],
                         [("10", "4", "6"), ("16", "16", "0")])

    def test_interest_coverage_is_measured_after_fees(self):
        # Interest 20 less fee 10 leaves 10 against 15 due on the note (100 at 15%), below 1.0x. Before fees it is 20/15.
        trigger = {"id": "IC", "kind": "interest_coverage", "trancheId": "A", "thresholdPpm": 1_000_000}
        result = model_securitization(deal(explicit(1000, 20), 100, coupon=150_000, trustee="10", triggers=[trigger]))
        test = result["periods"][0]["triggerTests"][0]
        self.assertEqual((test["numeratorMinor"], test["denominatorMinor"], test["state"]), ("10", "15", "failed"))


if __name__ == "__main__":
    unittest.main()
