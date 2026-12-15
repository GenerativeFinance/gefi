import copy
from decimal import Decimal
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_performance import fund_performance
from record_model_evidence import assert_subset

CASES = json.loads(
    Path(__file__).with_name("fund-performance-fixtures.json").read_text()
)["cases"]


class FundPerformanceTests(unittest.TestCase):
    def test_hand_gross_net_ratios_irregular_dates_and_undefined(self):
        for case in CASES:
            result = fund_performance(case["input"])
            assert_subset(case["expected"], result, 1e-12)
            for name in ["gross", "net"]:
                residual = result[name]["tvpiIdentityResidual"]
                if residual is not None:
                    self.assertEqual(residual["numerator"], "0")
                irr = result[name]["irr"]
                if irr["status"] == "unique":
                    self.assertLessEqual(
                        abs(Decimal(irr["npvResidualMinor"])), Decimal("1e-8")
                    )
                    self.assertLessEqual(
                        Decimal(irr["upperAnnualRate"])
                        - Decimal(irr["lowerAnnualRate"]),
                        Decimal("1e-12"),
                    )

    def test_mark_freshness_cutoff_and_net_lineage(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["gross"]["markDate"] = "2026-12-01"
        with self.assertRaisesRegex(NumericalError, "STALE_MARK"):
            fund_performance(config)
        config["stalePolicy"] = "allow_with_warning"
        result = fund_performance(config)
        self.assertEqual(result["gross"]["markFreshness"]["status"], "stale")
        self.assertNotEqual(
            result["gross"]["paidInMinor"], result["net"]["paidInMinor"]
        )
        self.assertEqual(result["benchmark"]["status"], "unavailable")

    def test_missing_fx_duplicate_and_future_records(self):
        for mutate in [
            lambda c: c.pop("net"),
            lambda c: c["gross"]["flows"][0].update(currency="EUR"),
            lambda c: c["gross"]["flows"][0].update(date="2027-01-02"),
            lambda c: c["net"].update(basis="gross"),
            lambda c: c["net"]["flows"].append(copy.deepcopy(c["net"]["flows"][0])),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                fund_performance(config)


if __name__ == "__main__":
    unittest.main()


def _single_flow_config(contribution, distribution, days):
    """One contribution and one distribution on asOfDate, no residual: gross == net."""
    from datetime import date, timedelta

    asof = date(2027, 1, 1)
    start = asof - timedelta(days=days)

    def series(basis):
        return {
            "basis": basis,
            "residualValueMinor": "0",
            "markDate": asof.isoformat(),
            "flows": [
                {"id": "call", "date": start.isoformat(), "contributionMinor": str(contribution),
                 "distributionMinor": "0", "currency": "USD"},
                {"id": "exit", "date": asof.isoformat(), "contributionMinor": "0",
                 "distributionMinor": str(distribution), "currency": "USD"},
            ],
        }

    return {
        "currency": "USD", "minorDigits": 2, "asOfDate": asof.isoformat(), "maxMarkAgeDays": 0,
        "stalePolicy": "block", "markPolicy": "carry_mark_to_asof_with_age",
        "gross": series("portfolio_before_fund_fees_expenses_carry"),
        "net": series("investor_after_all_fees_expenses_carry"),
    }


class ExportedAnnualRateTests(unittest.TestCase):
    """#1247 part A: what the JSON-exported fund-performance-1.0.0 annualRate meets today.

    The solver's npvResidualMinor and bracket describe its 70-digit root, not the float it
    exports. Each case re-derives the NPV at Decimal(json.dumps(annualRate)) with 90-digit
    arithmetic and compares the rate with the closed form (out/in)^(365/days) - 1. Decimal
    arithmetic and decimal-to-float conversion are deterministic, so the bounds do not depend
    on the runner's math library. These record current behaviour; they are not acceptance of it.
    """

    # (label, contribution minor, distribution minor, days,
    #  meets 1e-8 residual, meets 1e-12 rate, JSON rate inside the reported bracket)
    CASES = [
        ("USD 100.00 -> 110.00, 365 days", 10_000, 11_000, 365, True, True, True),
        ("USD 300m -> 400m, 365 days", 30_000_000_000, 40_000_000_000, 365, False, True, False),
        ("USD 10,000 -> 11,000, 2 days", 1_000_000, 1_100_000, 2, True, False, False),
    ]

    def setUp(self):
        from gefi_quant import dated_returns, fund_performance as module
        import hashlib

        # Part A only documents fund-performance-1.0.0: its pinned producer bytes must be the ones measured.
        for mod, digest in [
            (dated_returns, "ed4222f26d63663e59233d06acee2043d3f18e55de2c1f6f855a6830db85e661"),
            (module, "2eee47c886329768bcdac977e013fc7247edfd988ff0cb28a0a2030c1634dd23"),
        ]:
            self.assertEqual(hashlib.sha256(Path(mod.__file__).read_bytes()).hexdigest(), digest, mod.__name__)

    def measure(self, contribution, distribution, days):
        from decimal import localcontext

        result = json.loads(json.dumps(fund_performance(_single_flow_config(contribution, distribution, days))))
        self.assertEqual(result["gross"]["irr"], result["net"]["irr"])
        irr = result["gross"]["irr"]
        self.assertEqual(irr["status"], "unique")
        self.assertEqual((irr["rateAbsoluteTolerance"], irr["npvAbsoluteToleranceMinor"]), ("1e-12", "1e-8"))
        with localcontext() as context:
            context.prec = 90
            rate = Decimal(json.dumps(irr["annualRate"]))
            years = Decimal(days) / 365
            residual = -contribution + Decimal(distribution) / (1 + rate) ** years
            closed = (Decimal(distribution) / Decimal(contribution)) ** (Decimal(365) / Decimal(days)) - 1
            inside = Decimal(irr["lowerAnnualRate"]) <= rate <= Decimal(irr["upperAnnualRate"])
            return irr, abs(residual), abs(rate - closed), inside

    def test_solver_fields_meet_their_own_tolerances(self):
        for label, contribution, distribution, days, *_ in self.CASES:
            with self.subTest(label):
                irr, *_ = self.measure(contribution, distribution, days)
                self.assertLessEqual(abs(Decimal(irr["npvResidualMinor"])), Decimal("1e-8"))
                self.assertLessEqual(
                    Decimal(irr["upperAnnualRate"]) - Decimal(irr["lowerAnnualRate"]), Decimal("1e-12")
                )

    def test_exported_float_against_independent_90_digit_checks(self):
        for label, contribution, distribution, days, meets_residual, meets_rate, inside in self.CASES:
            with self.subTest(label):
                _, residual, rate_error, is_inside = self.measure(contribution, distribution, days)
                self.assertEqual(residual <= Decimal("1e-8"), meets_residual, residual)
                self.assertEqual(rate_error <= Decimal("1e-12"), meets_rate, rate_error)
                self.assertEqual(is_inside, inside)

    def test_documented_gap_bounds(self):
        # Case 2: accurate rate, residual at the JSON rate 75x the stated limit (7.50e-7).
        _, residual, rate_error, _ = self.measure(30_000_000_000, 40_000_000_000, 365)
        self.assertTrue(Decimal("1e-8") < residual < Decimal("1e-6"), residual)
        self.assertLess(rate_error, Decimal("1e-12"))
        # Case 3: residual within limit, rate about 3.6e7 off the closed form by 3.8e-9.
        irr, residual, rate_error, _ = self.measure(1_000_000, 1_100_000, 2)
        self.assertGreater(irr["annualRate"], 2 ** 14)
        self.assertLessEqual(residual, Decimal("1e-8"))
        self.assertTrue(Decimal("1e-12") < rate_error < Decimal("1e-8"), rate_error)
