"""GF-M59 coupon and conversion basis on one dated, synthetic convertible (Refs #171).

convertible-arb-1.0.0 takes coupon times in years. This test fixes the dated basis by hand: a synthetic 3-year
bond issued 2027-01-15 and valued 2027-03-01, paying 2.0 per 100 face on 15 January and 15 July (4% a year,
semiannual), with dates converted to years as actual days / 365 (ACT/365F), rounded half-even to the 12 decimals
the producer accepts (exact Decimal arithmetic, so no platform float formatting). The reference values below are
computed here with closed-form continuous discounting, not with the producer. Synthetic inputs only.
"""
import copy
import math
import unittest
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal

from gefi_quant.convertible_arb import convertible_arb

VALUATION = date(2027, 3, 1)
COUPON_DATES = [date(2027, 7, 15), date(2028, 1, 15), date(2028, 7, 15), date(2029, 1, 15), date(2029, 7, 15),
                date(2030, 1, 15)]
MATURITY = date(2030, 1, 15)
FACE, COUPON, RATIO, SPOT = 100.0, 2.0, 1.25, 64.0
RATE, SPREAD = 0.03, 0.02


def years_text(d):
    return str((Decimal((d - VALUATION).days) / Decimal(365)).quantize(Decimal('1e-12'), rounding=ROUND_HALF_EVEN))


def years(d):
    return float(years_text(d))


def config(ratio=RATIO, scenarios=None):
    return {'bond': {'face': str(FACE), 'conversionRatio': str(ratio),
                     'coupons': [{'timeYears': years_text(d), 'amount': str(COUPON)} for d in COUPON_DATES],
                     'maturityYears': years_text(MATURITY), 'call': None, 'put': None},
            'market': {'spot': str(SPOT), 'volatility': '0.3', 'riskFreeRate': str(RATE), 'creditSpread': str(SPREAD),
                       'dividendYield': '0', 'marketPrice': None},
            'model': {'steps': 200, 'finiteDifferenceBump': '0.05'},
            'hedge': {'stockCostBps': '0', 'convertibleCostBps': '0'},
            'tolerances': {'deltaRelative': '0.05', 'gammaRelative': '0.2', 'continuitySlack': '0.02'},
            'scenarios': scenarios or [{'id': 'none', 'stockMove': '0', 'spreadShiftBps': '0', 'elapsedYears': '0'}],
            'requestedAssurance': 'none'}


def straight(elapsed):
    """Remaining coupons and face, discounted continuously at r + spread from the scenario date."""
    y = RATE + SPREAD
    left = [years(d) - elapsed for d in COUPON_DATES if years(d) - elapsed > 1e-12]
    return sum(COUPON * math.exp(-y * t) for t in left) + FACE * math.exp(-y * (years(MATURITY) - elapsed))


def scenario(elapsed, sid):
    return {'id': sid, 'stockMove': '0', 'spreadShiftBps': '0', 'elapsedYears': elapsed}


class DatedCouponScheduleTests(unittest.TestCase):
    def test_dates_map_to_act_365_fixed_years(self):
        self.assertEqual([(d - VALUATION).days for d in COUPON_DATES], [136, 320, 502, 686, 867, 1051])
        self.assertEqual(years_text(COUPON_DATES[0]), '0.372602739726')
        self.assertEqual(years_text(MATURITY), '2.879452054795')
        self.assertLessEqual(abs(years(MATURITY) - 1051 / 365), 5e-13)
        self.assertEqual(sum(COUPON for _ in COUPON_DATES), 12.0)

    def test_conversion_basis_is_ratio_times_spot(self):
        r = convertible_arb(config())
        # 1.25 shares per 100 face is a conversion price of 80; at 64 the parity is 80.
        self.assertEqual(FACE / RATIO, 80.0)
        self.assertEqual(r['checks']['parity'], 80.0)
        self.assertAlmostEqual(r['hedgeRatioShares'], r['checks']['treeDelta'] / RATIO, places=15)
        self.assertGreaterEqual(r['value'], r['checks']['parity'])
        self.assertGreaterEqual(r['value'], r['checks']['bondFloor'] - 1e-9)

    def test_dated_floor_matches_the_hand_schedule(self):
        r = convertible_arb(config())
        self.assertAlmostEqual(r['checks']['bondFloor'], straight(0.0), places=12)
        # With no conversion right the lattice value is the dated straight bond.
        z = convertible_arb(config(ratio=0))
        self.assertAlmostEqual(z['value'], straight(0.0), places=9)

    def test_a_coupon_is_counted_once_across_its_payment_date(self):
        d = COUPON_DATES[0]
        texts = [years_text(date.fromordinal(d.toordinal() + k)) for k in (-1, 0, 1)]
        before, on, after = (float(t) for t in texts)
        r = convertible_arb(config(ratio=0, scenarios=[scenario(texts[0], 'day_before'), scenario(texts[1], 'on_date'),
                                                         scenario(texts[2], 'day_after')]))
        got = {s['id']: s for s in r['scenarios']}
        for sid, el, paid in (('day_before', before, 0.0), ('on_date', on, COUPON), ('day_after', after, COUPON)):
            s = got[sid]
            # Remaining value excludes a paid coupon; with no move, hedged P&L - value change is the coupon received.
            self.assertAlmostEqual(s['convertibleValue'], straight(el), places=9, msg=sid)
            self.assertAlmostEqual(s['hedgedPnlBeforeCosts'] - (s['convertibleValue'] - r['value']), paid, places=12,
                                   msg=sid)
        # Across the date the holder's total (value + coupons received) moves by carry only, not by a coupon.
        jump = (got['on_date']['convertibleValue'] + COUPON) - got['day_before']['convertibleValue']
        self.assertAlmostEqual(jump, straight(on) + COUPON - straight(before), places=9)
        self.assertLess(abs(jump), 0.05)

    def test_inputs_are_not_mutated(self):
        c = config()
        frozen = copy.deepcopy(c)
        convertible_arb(c)
        self.assertEqual(c, frozen)


if __name__ == '__main__':
    unittest.main()
