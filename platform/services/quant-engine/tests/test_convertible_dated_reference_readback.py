"""GF-M59 dated reference readback across every coupon date, conversion basis and quote/credit/hedge limits (Refs #171).

Extends tests/test_convertible_dated_schedule.py (one coupon date, one ratio/spot) against the unchanged producer
convertible-arb-1.0.0. Every reference here is computed independently in this file: dates become years as actual
days / 365 (ACT/365F) rounded half-even to the 12 decimals the producer accepts (exact Decimal arithmetic), and bond
values are closed-form continuous discounting at r + spread. Inputs are synthetic; nothing here is a market price, a
market quote or evidence of trading performance. The limitations each test records are classified, with owners, in
GFM59-CONVERTIBLE-DATED-READBACK-HANDOFF.md. Tolerances are those of the existing GF-M59 tests: 1e-12 for closed forms
the producer evaluates directly, 1e-9 (places=9) where the value comes from the averaged lattice.
"""
import math
import unittest
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal

from gefi_quant.cash import NumericalError
from gefi_quant.convertible_arb import VERSION, convertible_arb

FACE, COUPON, RATE, SPREAD = 100.0, 2.0, 0.03, 0.02

# Regular schedule, same synthetic bond as test_convertible_dated_schedule.py: issued 2027-01-15, valued 2027-03-01,
# 4% a year paid semiannually; the last coupon falls on the maturity date.
REGULAR = {'valuation': date(2027, 3, 1), 'accrualStart': date(2027, 1, 15),
           'dates': [date(2027, 7, 15), date(2028, 1, 15), date(2028, 7, 15), date(2029, 1, 15), date(2029, 7, 15),
                     date(2030, 1, 15)],
           'amounts': None}

# Irregular schedule: issued 2027-11-20 with a short first period to 2028-03-31 that spans 2028-02-29, then
# 31 March / 30 September; valued 2027-12-01. The stub coupon accrues 4% x actual days / 365 on 100 face.
STUB_START, STUB_FIRST = date(2027, 11, 20), date(2028, 3, 31)


def q12(x):
    return x.quantize(Decimal('1e-12'), rounding=ROUND_HALF_EVEN)


STUB_AMOUNT = q12(Decimal(4) * Decimal((STUB_FIRST - STUB_START).days) / Decimal(365))
STUB = {'valuation': date(2027, 12, 1), 'accrualStart': STUB_START,
        'dates': [STUB_FIRST, date(2028, 9, 30), date(2029, 3, 31), date(2029, 9, 30), date(2030, 3, 31)],
        'amounts': [str(STUB_AMOUNT)] + [str(COUPON)] * 4}


def years_text(schedule, d):
    return str(q12(Decimal((d - schedule['valuation']).days) / Decimal(365)))


def years(schedule, d):
    return float(years_text(schedule, d))


def amounts(schedule):
    return [float(a) for a in schedule['amounts']] if schedule['amounts'] else [COUPON] * len(schedule['dates'])


def shifted(d, k):
    return date.fromordinal(d.toordinal() + k)


def config(schedule=REGULAR, ratio='1.25', spot='64', vol='0.3', spread=str(SPREAD), call=None, put=None,
           market_price=None, scenarios=None, stock_bps='0', cb_bps='0', steps=200):
    texts = schedule['amounts'] or [str(COUPON)] * len(schedule['dates'])
    return {'bond': {'face': str(FACE), 'conversionRatio': ratio,
                     'coupons': [{'timeYears': years_text(schedule, d), 'amount': a}
                                 for d, a in zip(schedule['dates'], texts)],
                     'maturityYears': years_text(schedule, schedule['dates'][-1]), 'call': call, 'put': put},
            'market': {'spot': spot, 'volatility': vol, 'riskFreeRate': str(RATE), 'creditSpread': spread,
                       'dividendYield': '0', 'marketPrice': market_price},
            'model': {'steps': steps, 'finiteDifferenceBump': '0.05'},
            'hedge': {'stockCostBps': stock_bps, 'convertibleCostBps': cb_bps},
            'tolerances': {'deltaRelative': '0.05', 'gammaRelative': '0.2', 'continuitySlack': '0.02'},
            'scenarios': scenarios or [scenario('none')],
            'requestedAssurance': 'none'}


def scenario(sid, elapsed='0', move='0', shift_bps='0'):
    return {'id': sid, 'stockMove': move, 'spreadShiftBps': shift_bps, 'elapsedYears': elapsed}


def straight(schedule, elapsed, spread=SPREAD):
    """Independent dated straight bond: remaining coupons and face at r + spread from the scenario date."""
    y = RATE + spread
    pv = FACE * math.exp(-y * (years(schedule, schedule['dates'][-1]) - elapsed))
    for d, a in zip(schedule['dates'], amounts(schedule)):
        left = years(schedule, d) - elapsed
        if left > 1e-12:
            pv += a * math.exp(-y * left)
    return pv


def refused(cfg):
    try:
        convertible_arb(cfg)
    except NumericalError as error:
        return error.code, error.field
    return None


class DatedBasisPins(unittest.TestCase):
    def test_both_schedules_map_to_act_365_fixed_years(self):
        self.assertEqual([(d - REGULAR['valuation']).days for d in REGULAR['dates']], [136, 320, 502, 686, 867, 1051])
        self.assertEqual([(d - STUB['valuation']).days for d in STUB['dates']], [121, 304, 486, 669, 851])
        # The stub accrues over 132 actual days including 2028-02-29; ACT/365F does not drop the leap day.
        self.assertEqual((STUB_FIRST - STUB_START).days, 132)
        self.assertEqual(str(STUB_AMOUNT), '1.446575342466')
        self.assertEqual([years_text(STUB, d) for d in STUB['dates']],
                         ['0.331506849315', '0.832876712329', '1.331506849315', '1.832876712329', '2.331506849315'])
        # A leap-year coupon period of 183 days is 183/365 > 0.5 years under ACT/365F.
        self.assertEqual((date(2028, 9, 30) - STUB_FIRST).days, 183)

    def test_producer_version_is_the_pinned_one(self):
        self.assertEqual(VERSION, 'convertible-arb-1.0.0')
        self.assertEqual(convertible_arb(config())['modelVersion'], 'convertible-arb-1.0.0')


class OnceOnlyCouponCashTests(unittest.TestCase):
    """Day before / on / after every coupon date, ratio 0 so the lattice value is the dated straight bond."""

    def check_schedule(self, schedule):
        last = schedule['dates'][-1]
        cash = amounts(schedule)
        cases = []
        for n, d in enumerate(schedule['dates']):
            for k, label in ((-1, 'before'), (0, 'on'), (1, 'after')):
                if d == last and k >= 0:
                    continue  # refusal boundary, checked below
                el = years_text(schedule, shifted(d, k))
                cases.append((f'c{n}_{label}', el, sum(cash[: n + (k >= 0)])))
        r = convertible_arb(config(schedule, ratio='0', scenarios=[scenario(sid, el) for sid, el, _ in cases]))
        got = {s['id']: s for s in r['scenarios']}
        for sid, el, paid in cases:
            s = got[sid]
            with self.subTest(case=sid, elapsed=el):
                self.assertAlmostEqual(s['convertibleValue'], straight(schedule, float(el)), places=9)
                # No stock move: hedged P&L less the value change is the cumulative coupon cash received, once each.
                self.assertAlmostEqual(s['hedgedPnlBeforeCosts'] - (s['convertibleValue'] - r['value']), paid, places=12)
        for n, d in enumerate(schedule['dates'][:-1]):
            before, on = got[f'c{n}_before'], got[f'c{n}_on']
            with self.subTest(coupon_date=str(d)):
                # Holder's total (value + coupons received) moves across a payment date by one day's carry only.
                jump = (on['convertibleValue'] + cash[n]) - before['convertibleValue']
                el_b, el_o = years(schedule, shifted(d, -1)), years(schedule, d)
                self.assertAlmostEqual(jump, straight(schedule, el_o) + cash[n] - straight(schedule, el_b), places=9)
                self.assertLess(abs(jump), 0.05)
        return r

    def test_regular_schedule_every_coupon_date(self):
        self.check_schedule(REGULAR)

    def test_irregular_leap_day_stub_schedule_every_coupon_date(self):
        self.check_schedule(STUB)

    def test_maturity_coincident_coupon_is_a_refusal_boundary_not_a_valuation(self):
        # The final coupon is paid with the face at maturity. 1.0.0 cannot value a scenario at elapsed == maturity
        # (no remaining tree), so the on-date cash is not checked by valuation: it is refused, and after it the
        # elapsed bound refuses. Recorded as refusals, not as passes.
        for schedule in (REGULAR, STUB):
            last = schedule['dates'][-1]
            with self.subTest(maturity=str(last)):
                self.assertEqual(refused(config(schedule, ratio='0', scenarios=[
                    scenario('maturity', years_text(schedule, last))])), ('ELAPSED_BEYOND_MATURITY', 'elapsedYears'))
                self.assertEqual(refused(config(schedule, ratio='0', scenarios=[
                    scenario('after', years_text(schedule, shifted(last, 1)))])),
                    ('VALUE_RANGE', 'scenarios.elapsedYears'))


class ConversionBasisTests(unittest.TestCase):
    GRID = [(ratio, spot) for ratio in ('0', '0.5', '0.8333', '1.25', '2.5') for spot in ('40', '64', '100')]
    # Parity, the hedge-ratio normalisation and the parity/floor lower bounds hold at any lattice resolution, so the
    # grid prices a coarser tree; the 200-step default stays in the tests whose expected values come from the lattice.
    STEPS = 60

    def test_parity_and_hedge_ratio_over_ratio_spot_grid(self):
        for ratio, spot in self.GRID:
            r = convertible_arb(config(ratio=ratio, spot=spot, scenarios=[scenario('up', move='0.1')], steps=self.STEPS))
            cr, s0 = float(ratio), float(spot)
            delta = r['checks']['treeDelta']
            with self.subTest(ratio=ratio, spot=spot):
                self.assertAlmostEqual(r['checks']['parity'], cr * s0, places=12)
                if cr == 0:
                    self.assertIsNone(r['hedgeRatioShares'])
                    self.assertAlmostEqual(delta, 0.0, places=12)
                else:
                    # hedgeRatioShares is a normalised fraction of the conversion ratio, not a share count.
                    self.assertAlmostEqual(r['hedgeRatioShares'], delta / cr, places=15)
                    self.assertAlmostEqual(r['hedgeRatioShares'] * cr, delta, places=12)
                # The scenario stock hedge is short treeDelta shares per bond.
                self.assertAlmostEqual(r['scenarios'][0]['stockHedgePnl'], -delta * (s0 * 1.1 - s0), places=12)
                self.assertGreaterEqual(r['value'], cr * s0 - 1e-9)
                self.assertGreaterEqual(r['value'], r['checks']['bondFloor'] - 1e-9)


class IndependentFloorTests(unittest.TestCase):
    VARIANTS = [{}, {'spot': '20'}, {'spot': '500'}, {'vol': '0.05'}, {'vol': '1.2'}, {'ratio': '0'},
                {'ratio': '3'}, {'call': {'price': '105', 'fromYears': '1'}},
                {'put': {'price': '98', 'fromYears': '1.5'}},
                {'call': {'price': '110', 'fromYears': '0'}, 'put': {'price': '95', 'fromYears': '2'}}]
    # bondFloor is the closed-form dated straight bond, independent of the lattice, so the variants price a coarser tree.
    STEPS = 60

    def test_floor_matches_the_dated_schedule_and_ignores_equity_and_options(self):
        for schedule, name in ((REGULAR, 'regular'), (STUB, 'leap_stub')):
            ref = straight(schedule, 0.0)
            floors = []
            for v in self.VARIANTS:
                r = convertible_arb(config(schedule, steps=self.STEPS, **v))
                floors.append(r['checks']['bondFloor'])
                with self.subTest(schedule=name, variant=v):
                    self.assertAlmostEqual(r['checks']['bondFloor'], ref, places=12)
            with self.subTest(schedule=name):
                self.assertEqual(len(set(floors)), 1)

    def test_ratio_zero_lattice_is_the_leap_stub_straight_bond(self):
        z = convertible_arb(config(STUB, ratio='0'))
        self.assertAlmostEqual(z['value'], straight(STUB, 0.0), places=9)
        self.assertEqual(z['equityComponent'], 0.0)


class CreditReadbackTests(unittest.TestCase):
    def test_ratio_zero_credit_term_is_the_closed_form_spread_repricing(self):
        shifts = ('-150', '-50', '25', '150', '400')
        r = convertible_arb(config(ratio='0', scenarios=[scenario(f's{b}', shift_bps=b) for b in shifts]))
        for s, b in zip(r['scenarios'], shifts):
            cs1 = SPREAD + float(b) / 10000
            with self.subTest(shift_bps=b):
                self.assertAlmostEqual(s['creditSpread'], cs1, places=12)
                self.assertAlmostEqual(s['decomposition']['credit'],
                                       straight(REGULAR, 0.0, cs1) - straight(REGULAR, 0.0, SPREAD), places=9)

    def test_spread_applies_to_debt_only_and_flat(self):
        # Widening lowers the convertible by no more than it lowers the straight bond: the equity component is
        # discounted at the risk-free rate. No default/recovery leg exists to test.
        r = convertible_arb(config(scenarios=[scenario('wide', shift_bps='300')]))
        credit = r['scenarios'][0]['decomposition']['credit']
        self.assertLess(credit, 0.0)
        self.assertGreater(credit, straight(REGULAR, 0.0, SPREAD + 0.03) - straight(REGULAR, 0.0, SPREAD))

    def test_negative_shifted_spread_is_refused(self):
        self.assertEqual(refused(config(scenarios=[scenario('neg', shift_bps='-201')])),
                         ('VALUE_RANGE', 'scenarios.spreadShiftBps'))


class QuoteReadbackTests(unittest.TestCase):
    def test_residual_is_quote_minus_model_dirty_value_without_accrued_conversion(self):
        # Independent ACT/365F accrued interest at valuation: 4% x 45 days / 365 on 100 face.
        days = (REGULAR['valuation'] - REGULAR['accrualStart']).days
        accrued = float(q12(Decimal(4) * Decimal(days) / Decimal(365)))
        self.assertEqual(days, 45)
        self.assertEqual(accrued, 0.493150684932)
        dirty = straight(REGULAR, 0.0)
        clean_quote = f'{dirty - accrued:.12f}'
        r = convertible_arb(config(ratio='0', market_price=clean_quote))
        # The producer value is a dirty price (next full coupon included) and is compared with the quote as given.
        self.assertAlmostEqual(r['value'], dirty, places=9)
        self.assertAlmostEqual(r['pricingResidual'], float(clean_quote) - r['value'], places=12)
        # A clean quote therefore carries the whole accrued interest as residual. Recorded limitation, not corrected.
        self.assertAlmostEqual(r['pricingResidual'], -accrued, places=9)
        self.assertIsNone(convertible_arb(config(ratio='0'))['pricingResidual'])

    def test_bid_ask_or_quote_time_inputs_are_refused(self):
        for extra in ({'bid': '99'}, {'ask': '101'}, {'quoteTime': '2027-03-01T16:00:00Z'}):
            cfg = config()
            cfg['market'].update(extra)
            with self.subTest(extra=sorted(extra)):
                self.assertEqual(refused(cfg), ('INPUT_FIELDS', 'market'))


class HedgeReadbackTests(unittest.TestCase):
    def test_hedge_pnl_has_no_borrow_financing_or_rehedging_term(self):
        r = convertible_arb(config(scenarios=[scenario('quarter_down', '0.25', '-0.2'),
                                             scenario('half_flat', '0.5')], stock_bps='5', cb_bps='10'))
        delta, base = r['checks']['treeDelta'], r['value']
        for s in r['scenarios']:
            dS = s['stock'] - 64.0
            coupons = sum(a for d, a in zip(REGULAR['dates'], amounts(REGULAR))
                          if years(REGULAR, d) <= s['elapsedYears'] + 1e-12)
            with self.subTest(scenario=s['id']):
                # Static hedge set once at the root delta; no stock borrow fee, short rebate or cash financing.
                self.assertAlmostEqual(s['hedgedPnlBeforeCosts'], s['convertibleValue'] + coupons - base - delta * dS,
                                       places=12)
                costs = base * 10 / 10000 + abs(delta) * 64.0 * 5 / 10000
                self.assertAlmostEqual(s['decomposition']['transactionCosts'], -costs, places=12)
                self.assertAlmostEqual(s['hedgedPnlAfterCosts'], s['hedgedPnlBeforeCosts'] - costs, places=12)

    def test_borrow_input_is_refused(self):
        cfg = config()
        cfg['hedge']['borrowBps'] = '50'
        self.assertEqual(refused(cfg), ('INPUT_FIELDS', 'hedge'))

    def test_limitations_and_status_stay_declared(self):
        r = convertible_arb(config())
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        self.assertEqual(r['permittedUse'], 'research_valuation_and_hedge_analysis_not_execution')
        self.assertIn('No accrued-interest, soft-call trigger or call-notice modelling', r['limitations'])
        proof = config()
        proof['requestedAssurance'] = 'proof_required'
        self.assertEqual(convertible_arb(proof)['code'], 'UNSUPPORTED_CAPABILITY')


if __name__ == '__main__':
    unittest.main()
