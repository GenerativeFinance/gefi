"""Successor versions for old observations (#1238: GF-M51, GF-M63) and for a scorecard overflow (#119: GF-M06)."""
import copy
import decimal
import unittest

import test_credit_oracle
import test_trend_following
from gefi_quant.calendar_spread_110 import calendar_spread as calendar_110
from gefi_quant.calendar_spread_120 import calendar_spread
from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle_missing import score_borrower_consistent_missing as missing_100
from gefi_quant.credit_oracle_missing_110 import score_borrower_consistent_missing as missing_110
from gefi_quant.trend_following_110 import trend_following as trend_110
from gefi_quant.trend_following_120 import trend_following
from test_m63_calendar_spread import futures, options

STAMP = ('modelVersion', 'configurationSha256')


def without(result, *keys):
    return {k: v for k, v in result.items() if k not in (*STAMP, *keys)}


class SuccessorCase(unittest.TestCase):
    def refused(self, code, field, function, c):
        with self.assertRaises(NumericalError) as raised:
            function(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))


class TrendFollowingAge(SuccessorCase):
    def request(self, decision, limit=3):
        # Five daily bars from 5 January 2026, so the newest is 9 January.
        bars = test_trend_following.series(['100', '101', '103', '102', '104'])
        return {**test_trend_following.config(bars), 'decisionDate': decision, 'maxAgeDays': limit}

    def test_age_limit(self):
        for decision, age, status in (('2026-01-09', 0, 'fresh'), ('2026-01-12', 3, 'fresh'), ('2026-01-13', 4, 'stale')):
            with self.subTest(decision):
                result = trend_following(self.request(decision))
                self.assertEqual(result['modelVersion'], 'trend-following-1.2.0')
                self.assertEqual(result['dataFreshness'], {'status': status, 'measuredFrom': 'date_of_newest_bar', 'newestBar': '2026-01-09',
                                                           'decisionDate': decision, 'ageDays': age, 'maxAgeDays': 3})
                self.assertEqual(result['warnings'], ['stale_source_observation'] if status == 'stale' else [])

    def test_the_calculation_is_1_1_0(self):
        c = self.request('2027-01-01')
        old = trend_110({k: v for k, v in c.items() if k not in ('decisionDate', 'maxAgeDays')})
        self.assertEqual(without(trend_following(c), 'dataFreshness', 'warnings'), without(old))

    def test_refusals(self):
        self.refused('BAR_AFTER_DECISION', 'decisionDate', trend_following, self.request('2026-01-08'))
        for limit in (-1, 3661, None, '3', True):
            with self.subTest(limit), self.assertRaises(NumericalError):
                trend_following(self.request('2026-01-09', limit))
        for key in ('decisionDate', 'maxAgeDays'):
            c = self.request('2026-01-09')
            del c[key]
            with self.subTest(key), self.assertRaises(NumericalError):
                trend_following(c)
        blocked = trend_following({**self.request('2026-01-09'), 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['modelVersion']), ('blocked', 'trend-following-1.2.0'))


class CalendarSpreadAge(SuccessorCase):
    def request(self, near, far, limit=5, base=options):
        c = base()
        c.update(valuationDate='2026-09-07', priceDates={'near': near, 'far': far}, maxPriceAgeDays=limit)
        return c

    def test_each_leg_has_its_own_age(self):
        cases = ((('2026-09-07', '2026-09-02'), (0, 5), ('fresh', 'fresh')), (('2026-09-01', '2026-09-07'), (6, 0), ('stale', 'fresh')),
                 (('2026-09-07', '2026-09-01'), (0, 6), ('fresh', 'stale')))
        for base in (options, futures):
            for dates, ages, states in cases:
                with self.subTest(base=base.__name__, dates=dates):
                    result = calendar_spread(self.request(*dates, base=base))
                    self.assertEqual(result['modelVersion'], 'calendar-spread-1.2.0')
                    self.assertEqual(result['priceFreshness'], {
                        'status': 'stale' if 'stale' in states else 'fresh', 'maxPriceAgeDays': 5,
                        'legs': {leg: {'status': s, 'priceDate': d, 'ageDays': a} for leg, s, d, a in zip(('near', 'far'), states, dates, ages)},
                        'notMeasured': 'age_of_carry_forward_discount_and_volatility_assumptions'})
                    self.assertEqual(result['warnings'], ['stale_source_observation'] if 'stale' in states else [])

    def test_the_calculation_is_1_1_0(self):
        for base in (options, futures):
            c = self.request('2020-01-01', '2026-09-07', base=base)
            old = calendar_110({k: v for k, v in c.items() if k not in ('priceDates', 'maxPriceAgeDays')})
            self.assertEqual(without(calendar_spread(c), 'priceFreshness', 'warnings'), without(old))

    def test_refusals(self):
        self.refused('PRICE_AFTER_VALUATION', 'priceDates.near', calendar_spread, self.request('2026-09-08', '2026-09-07'))
        self.refused('PRICE_AFTER_VALUATION', 'priceDates.far', calendar_spread, self.request('2026-09-07', '2026-09-08'))
        good = self.request('2026-09-07', '2026-09-07')
        for change in ({'maxPriceAgeDays': -1}, {'maxPriceAgeDays': 3661}, {'maxPriceAgeDays': None}, {'priceDates': None},
                       {'priceDates': {'near': '2026-09-07'}}, {'priceDates': {'near': 'x', 'far': '2026-09-07'}}, {'other': 1}):
            with self.subTest(change), self.assertRaises(NumericalError):
                calendar_spread({**good, **change})
        for key in ('priceDates', 'maxPriceAgeDays'):
            with self.subTest(key), self.assertRaises(NumericalError):
                calendar_spread({k: v for k, v in good.items() if k != key})
        with self.assertRaises(NumericalError):
            calendar_spread(None)
        blocked = calendar_spread({**good, 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['modelVersion']), ('blocked', 'calendar-spread-1.2.0'))


class MissingValueOverflow(SuccessorCase):
    def test_overflow_is_a_typed_refusal(self):
        observed = test_credit_oracle.config()
        observed['applicant']['features']['dti'] = test_credit_oracle.feat('-100000000000000000')
        # The optional value is null, so its reference is used: -0.1 times 10^17.
        imputed = test_credit_oracle.config()
        imputed['scorecard']['features'][2]['reference'] = '100000000000000000'
        imputed['applicant']['features']['tradelines'] = None
        for name, c in (('observed', observed), ('imputed', imputed)):
            with self.subTest(name):
                before = copy.deepcopy(c)
                with self.assertRaises(decimal.Overflow):
                    missing_100(c)
                self.refused('LOG_ODDS_OUT_OF_RANGE', 'logOdds', missing_110, c)
                self.assertEqual(c, before)

    def test_every_other_answer_is_1_0_0(self):
        missing = test_credit_oracle.config()
        missing['applicant']['features']['tradelines'] = None
        unavailable = test_credit_oracle.config()
        unavailable['applicant']['features']['dti'] = None
        large = test_credit_oracle.config()
        large['applicant']['features']['dti'] = test_credit_oracle.feat('-100000')  # log-odds near -300,000 do not overflow
        for c in (test_credit_oracle.config(), missing, unavailable, large):
            old, new = missing_100(c), missing_110(c)
            self.assertEqual(new, {**old, 'modelVersion': 'credit-oracle-missing-1.1.0'})
        self.refused('NUMERICAL_MODE_ONLY', 'requestedAssurance', missing_110, {**missing, 'requestedAssurance': 'proof_required'})


if __name__ == '__main__':
    unittest.main()
