"""GF-M63: domains, roll dates, scenarios and the variance rule at its exact boundary (#1236)."""
import math
from statistics import NormalDist
import unittest

from gefi_quant.calendar_spread import calendar_spread as calendar_101
from gefi_quant.calendar_spread_110 import calendar_spread as calendar_110
from gefi_quant.cash import NumericalError
from test_m63_calendar_spread import futures, options


def edited(c, near=(), far=(), **change):
    c['near'].update(near)
    c['far'].update(far)
    return {**c, **change}


def call(forward, strike, volatility, days):
    """Undiscounted Black 1976 call, written out separately."""
    spread = volatility * math.sqrt(days / 365)
    d = math.log(forward / strike) / spread + spread / 2
    return forward * NormalDist().cdf(d) - strike * NormalDist().cdf(d - spread)


class Refusals(unittest.TestCase):
    def test_domains(self):
        both = lambda c, **leg: edited(c, leg, leg)  # noqa: E731
        shock = dict(id='s', forwardShift='0', volShift='0', daysForward=0)
        for code, c in (
                ('LEG_DOMAIN', both(futures(), multiplier='0')),
                ('LEG_DOMAIN', both(futures(), quantity=0)),
                ('DELIVERY_WINDOW', edited(futures(), dict(deliveryStart='2027-03-20', deliveryEnd='2027-03-19'))),
                ('OPTION_TYPE', both(options(), optionType='straddle')),
                ('OPTION_DOMAIN', both(options(), strike='0')),
                ('OPTION_DOMAIN', both(options(), volatility='5.1')),
                ('UNSUPPORTED_CONTRACT', {**options(), 'contractType': 'swap'}),
                ('DUPLICATE_ID', edited(futures(), dict(contractId='CLK7'))),
                ('DELIVERY_WINDOW_OVERLAP', edited(futures(), dict(deliveryEnd='2027-05-27'))),
                ('CALENDAR_STRIKE_OR_TYPE_MISMATCH', edited(options(), dict(optionType='put'))),
                ('SCENARIO_LIMIT', {**options(), 'scenarios': [{**shock, 'id': f's{i}'} for i in range(33)]}),
                ('SCENARIO_DOMAIN', {**options(), 'scenarios': [{**shock, 'forwardShift': '-1'}]}),
                ('CARRY_NOT_APPLICABLE', {**options(), 'carry': futures()['carry']}),
                ('CARRY_DOMAIN', {**futures(), 'carry': {**futures()['carry'], 'spotPrice': '0'}}),
                ('CARRY_DOMAIN', {**futures(), 'carry': {**futures()['carry'], 'financingRate': '1.1'}})):
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                calendar_101(c)
            self.assertEqual(caught.exception.code, code)


class Futures(unittest.TestCase):
    def test_roll_is_counted_from_the_start_of_delivery(self):
        # The contract expires on 15 March and delivery starts on 20 March. 78 days before that is the valuation date.
        for days, date, status in ((5, '2027-03-15', 'scheduled'), (78, '2027-01-01', 'scheduled'), (79, '2026-12-31', 'roll_window_passed')):
            roll = calendar_101(edited(futures(), dict(deliveryStart='2027-03-20'), rollDaysBeforeDelivery=days))['rollSchedule']
            self.assertEqual((roll['rollDate'], roll['status']), (date, status))

    def test_carry_and_scenario_by_hand(self):
        r = calendar_101(futures())
        near, far = 69 * math.exp(.06 * .2), 69 * math.exp(.06 * .4)
        self.assertAlmostEqual(r['sensitivities']['carryRateDeltaCurrencyPerUnitRate'], 1000 * (far * .4 - near * .2), delta=1e-7)
        self.assertAlmostEqual(r['carry']['observedMinusFairSpreadPerUnit'], 1 - (far - near), delta=1e-10)
        # The far price rises by 3 and the near price by 1.
        self.assertEqual(r['scenarios'][0]['spreadChangePerUnit']['value'], 2)


class Options(unittest.TestCase):
    def run_one(self, **shock):
        c = {**options(), 'scenarios': [dict(id='s', **{**dict(forwardShift='0', volShift='0', daysForward=0), **shock})]}
        r = calendar_101(c)
        return r, r['scenarios'][0]

    def test_revaluation_matches_a_separate_formula(self):
        start = call(100, 100, .2, 146) - call(100, 100, .2, 73)
        r, up = self.run_one(forwardShift='0.1')
        self.assertAlmostEqual(r['modelPositionValue'], 100 * start, delta=1e-7)
        self.assertAlmostEqual(up['pnl'], 100 * (call(110, 100, .2, 146) - call(110, 100, .2, 73) - start), delta=1e-7)
        self.assertAlmostEqual(r['sensitivities']['thetaPerCalendarDay'], 100 * (call(100, 100, .2, 145) - call(100, 100, .2, 72) - start), delta=1e-7)
        # Volatility stops at zero, where an option at the money is worth nothing.
        self.assertAlmostEqual(self.run_one(volShift='-0.3')[1]['pnl'], -100 * start, delta=1e-7)

    def test_the_near_leg_expires_on_its_date(self):
        self.assertEqual([self.run_one(daysForward=d)[1]['nearExpired'] for d in (72, 73)], [False, True])


class VarianceRule(unittest.TestCase):
    def test_equal_total_variance_is_allowed(self):
        # 73 and 292 days: 0.4 squared for one period equals 0.2 squared for four.
        r = calendar_110(edited(options(), dict(volatility='0.4'), dict(expiryDate='2027-10-20', volatility='0.2')))
        self.assertEqual(r['varianceOrder'], {'status': 'consistent', 'reason': None, 'forwardVariance': {'numerator': '0', 'denominator': '1'}})

    def test_equal_forwards_may_be_written_differently(self):
        self.assertEqual(calendar_110(edited(options(), dict(forward='100.0')))['varianceOrder']['status'], 'consistent')


if __name__ == '__main__':
    unittest.main()
