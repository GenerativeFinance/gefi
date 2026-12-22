from fractions import Fraction as F
import unittest

from gefi_quant.irrbb import irrbb
from irrbb_two_curve_reference import Bullet, InterestRateResult, run_off_two_curve


BOOK = [
    Bullet("floating", "asset", 10000, 2, 40000, 10000),
    Bullet("fixed", "liability", 6000, 1, 20000),
]
BASE = dict(
    periods_per_year=1, nii_horizon_periods=2,
    discount_zeros_ppm=[20000, 20000], projection_zeros_ppm=[30000, 30000],
    discount_shock_bps=[0, 0], projection_shock_bps=[0, 0],
)


def value(row):
    return F(int(row["numerator"]), int(row["denominator"]))


class TwoCurveIrrbbTests(unittest.TestCase):
    def test_separately_discounted_pv_and_undiscounted_earnings(self):
        result = run_off_two_curve(BOOK, **BASE)
        d1, d2 = F(50, 51), F(2500, 2601)
        self.assertEqual(result["floating"], InterestRateResult(400 * d1 + 10400 * d2, F(800)))
        self.assertEqual(result["fixed"], InterestRateResult(-6120 * d1, F(-120)))
        self.assertEqual(result["portfolio"], InterestRateResult(-5720 * d1 + 10400 * d2, F(680)))

    def test_projection_bump_moves_the_future_reset_only(self):
        original = run_off_two_curve(BOOK, **BASE)
        bumped = run_off_two_curve(BOOK, **{**BASE, "projection_shock_bps": [100, 100]})
        self.assertEqual(bumped["fixed"], original["fixed"])
        self.assertEqual(bumped["portfolio"].eve - original["portfolio"].eve, F(250000, 2601))
        self.assertEqual(bumped["portfolio"].nii - original["portfolio"].nii, 100)
        one_period = run_off_two_curve(BOOK, **{**BASE, "nii_horizon_periods": 1,
                                               "projection_shock_bps": [100, 100]})
        self.assertEqual(one_period["portfolio"].nii, 280)
        self.assertEqual(one_period["portfolio"].eve, bumped["portfolio"].eve)

    def test_discount_bump_preserves_earnings(self):
        bumped = run_off_two_curve(BOOK, **{**BASE, "discount_shock_bps": [100, 100]})
        self.assertEqual(bumped["portfolio"], InterestRateResult(
            -5720 * F(100, 103) + 10400 * F(10000, 10609), F(680)))

    def test_single_curve_limit_matches_the_existing_producer(self):
        same_curve = [20000, 20000]
        base = {**BASE, "projection_zeros_ppm": same_curve}
        current = irrbb({
            "requestedAssurance": "none", "currency": "USD", "minorDigits": 2,
            "periodsPerYear": 1, "niiHorizonPeriods": 2, "balanceSheetTreatment": "run_off",
            "baseCurvePpm": same_curve, "floorPpm": None, "gapBucketsPeriods": [1, 2],
            "shocks": [{"id": "up", "kind": "tenor", "bps": [100, -50]}],
            "instruments": [
                {"id": leg.instrument_id, "side": leg.side,
                 "kind": "floating" if leg.floating_margin_ppm is not None else "fixed",
                 "notionalMinor": str(leg.notional_minor), "maturityPeriods": leg.maturity_periods,
                 "amortisation": "bullet", "couponPpm": leg.current_coupon_ppm,
                 "spreadPpm": leg.floating_margin_ppm, "replacementSpreadPpm": None, "nmd": None}
                for leg in BOOK
            ],
        })
        for row, shock in zip(current["results"], ([0, 0], [100, -50]), strict=True):
            benchmark = run_off_two_curve(
                BOOK, **{**base, "projection_shock_bps": shock, "discount_shock_bps": shock}
            )
            self.assertEqual(benchmark["portfolio"], InterestRateResult(value(row["eve"]), value(row["nii"])))

    def test_incomplete_tenors_and_float_shocks_are_refused(self):
        with self.assertRaisesRegex(ValueError, "same tenors"):
            run_off_two_curve(BOOK, **{**BASE, "projection_zeros_ppm": [30000]})
        with self.assertRaisesRegex(ValueError, "shock bps"):
            run_off_two_curve(BOOK, **{**BASE, "projection_shock_bps": [1.0, 0]})
