"""#162 (GF-M50): every reachable ``realisedYield`` state of securitization-1.1.0, why it is not the promised coupon,
and that each conforms to the declared output schema of ``securitization-waterfall-1.1.0``.

Hand-solvable synthetic deals. No producer, declaration or fixture change; GF-M50 stays ``not_run``.
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(ENGINE))

from gefi_quant.securitization import model_securitization  # noqa: E402

DECLARATION = json.loads((ENGINE / "declarations/securitization-waterfall-1.1.0.json").read_text())
i = int


def _priced(periods, tranches, prices, opening):
    return {"currency": "USD", "minorDigits": 2, "closingDate": "2027-01-01",
            "waterfallVersion": "sequential_pay_oc_ic_turbo_v1", "dayCountConvention": "actual_365_fixed",
            "fees": {"servicingFeePpmAnnual": 0, "trusteeFeeMinorPerPeriod": "0"},
            "reserve": {"openingMinor": "0", "targetMinor": "0"},
            "tranches": [{"id": t, "priority": n + 1, "openingBalanceMinor": str(b), "couponPpmAnnual": c}
                         for n, (t, b, c) in enumerate(tranches)],
            "triggers": [], "requestedAssurance": "none",
            "pool": {"kind": "explicit_schedule", "openingBalanceMinor": str(opening),
                     "periods": [{"date": d, "interestMinor": str(r), "scheduledPrincipalMinor": str(s), "prepaymentMinor": "0",
                                  "defaultMinor": str(x), "recoveries": []} for d, r, s, x in periods]},
            **({} if prices is None else {"investorPricing": {"settlementDate": "2027-01-01", "purchasePricesMinor": prices}})}


class RealisedYieldExplanation(unittest.TestCase):
    """Every reachable realisedYield state, why it is not the promised coupon, and that it matches the declaration."""

    def setUp(self):
        Draft202012Validator.check_schema(DECLARATION["outputSchema"])
        self.output = Draft202012Validator(DECLARATION["outputSchema"])

    def yields(self, config):
        out = model_securitization(config)
        self.output.validate(out)
        return {row["trancheId"]: (row, row["realisedYield"]) for row in out["tranches"]}

    def test_each_reachable_state_is_explained_and_declared(self):
        one_year = "2028-01-01"  # 365 days after closing
        # 1. No price supplied: unavailable, whatever the cash path; the coupon is never reported as a yield.
        rows = self.yields(_priced([(one_year, 100, 700, 300)], [("A", 700, 50_000), ("B", 300, 50_000)], None, 1000))
        for row, y in rows.values():
            self.assertEqual(y, {"status": "unavailable", "reason": "PRICE_AND_DATED_IRR_POLICY_REQUIRED"})
        # A tranche left unpriced in a priced deal keeps the same code although 1.1.0 has a dated-IRR policy: the code
        # means "no price for this tranche" here (pinned behaviour; see SECURITIZATION-HANDOFF.md).
        rows = self.yields(_priced([(one_year, 0, 1000, 0)], [("A", 700, 0), ("B", 300, 0)], {"A": "700"}, 1000))
        self.assertEqual(rows["B"][1]["reason"], "PRICE_AND_DATED_IRR_POLICY_REQUIRED")
        self.assertEqual(rows["A"][1]["status"], "unique")

        # 2. Priced but a claim is still outstanding at the horizon: no terminal cash, so no realised IRR.
        rows = self.yields(_priced([(one_year, 0, 400, 0)], [("A", 1000, 0)], {"A": "1000"}, 1000))
        self.assertEqual(rows["A"][1], {"status": "unavailable", "reason": "OUTSTANDING_CLAIM_AT_HORIZON",
                                        "purchasePriceMinor": "1000"})

        # 3. Promised 5% coupon, junior written down 300 of 300 but paid 15 interest: the realised yield is
        # 15/300 - 1 = -95% over one year, not +5%.
        rows = self.yields(_priced([(one_year, 100, 700, 300)], [("A", 700, 50_000), ("B", 300, 50_000)],
                                   {"A": "700", "B": "300"}, 1000))
        a_row, a = rows["A"]
        b_row, b = rows["B"]
        self.assertEqual((a["status"], b["status"]), ("unique", "unique"))
        self.assertEqual((b_row["interestPaidMinor"], b_row["writedownMinor"]), ("15", "300"))
        self.assertLessEqual(Fraction(b["lowerAnnualRate"]), Fraction(-95, 100))
        self.assertGreaterEqual(Fraction(b["upperAnnualRate"]), Fraction(-95, 100))
        self.assertLessEqual(Fraction(a["lowerAnnualRate"]), Fraction(5, 100))
        self.assertGreaterEqual(Fraction(a["upperAnnualRate"]), Fraction(5, 100))
        self.assertEqual(b["basis"], "realised_path_cash_not_promised_coupon")

        # 4. Total loss with no cash at all: the economic outcome is -100%, which has no finite root on the
        # log(1+r) scale; the producer reports `undefined / no_opposite_sign_cashflows`, never a coupon.
        rows = self.yields(_priced([(one_year, 0, 700, 300)], [("A", 700, 0), ("B", 300, 0)], {"A": "700", "B": "300"}, 1000))
        b_row, b = rows["B"]
        self.assertEqual((b_row["writedownMinor"], b_row["interestPaidMinor"]), ("300", "0"))
        self.assertEqual((b["status"], b["reason"], b["annualRate"]), ("undefined", "no_opposite_sign_cashflows", None))

        # 5. Near-total loss over one day: the root lies outside the declared log-rate bounds [-32, 32].
        big = 10**15
        rows = self.yields(_priced([("2027-01-02", 0, 1, big - 1)], [("A", big, 0)], {"A": str(big)}, big))
        self.assertEqual((rows["A"][1]["status"], rows["A"][1]["reason"]),
                         ("inconclusive", "root_outside_declared_log_rate_bounds"))

    def test_tranche_cash_has_one_sign_change_so_nonconventional_is_unreachable(self):
        # Tranche cash after settlement is never negative, so -price then receipts has at most one sign change. The
        # declared `nonconventional_cashflows_require_all_root_method` branch is defensive and unreachable today.
        config = _priced([("2028-01-01", 100, 600, 0), ("2029-01-01", 50, 400, 0)], [("A", 1000, 60_000)], {"A": "990"}, 1000)
        out = model_securitization(copy.deepcopy(config))
        self.assertEqual(out["tranches"][0]["realisedYield"]["status"], "unique")
        for p in out["periods"]:
            for t in p["tranches"]:
                for k in ("interestPaidMinor", "principalPaidMinor", "arrearsPaidMinor", "writedownReimbursedMinor"):
                    self.assertGreaterEqual(i(t[k]), 0)


if __name__ == "__main__":
    unittest.main()
