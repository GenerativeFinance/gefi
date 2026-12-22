from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from paper_corporate_actions import read_corporate_actions


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def config(as_of, basis, price, mark_date=None):
    original = dict(markId='opaque-mark', availableOn=mark_date or as_of, observedOn=mark_date or as_of,
                    shareBasisId=basis, unitPriceMinor=str(price))
    actions = [dict(id='split', kind='split', effectiveOn='2026-02-02', availableOn='2026-01-30',
                    sequence=1, newShares=2, oldShares=1, outputShareBasisId='post-split'),
               dict(id='dividend', kind='dividend', effectiveOn='2026-02-03', availableOn='2026-01-30',
                    sequence=1, perShareMinor='2', payableOn='2026-02-06',
                    settlement=dict(settledOn='2026-02-06', availableOn='2026-02-07', receiptId='cash-dividend'))]
    return dict(assetId='CLASS-A', currency='USD', minorDigits=2, openingDate='2026-02-01',
                asOf=as_of, openingShares='10', openingCashMinor='100', openingShareBasisId='native',
                actionsCompleteThrough=as_of, actions=actions, maxMarkAgeDays=1, mark=original)


class PaperCorporateActionsTests(unittest.TestCase):
    def test_split_and_dividend_conserve_value_under_independent_marks(self):
        dates = [('2026-02-01', 'native', 100), ('2026-02-02', 'post-split', 50),
                 ('2026-02-03', 'post-split', 48), ('2026-02-07', 'post-split', 48)]
        results = [read_corporate_actions(config(*case)) for case in dates]
        self.assertEqual([exact(r['navMinor']) for r in results], [1100] * 4)
        self.assertEqual([exact(r['shares']) for r in results], [10, 20, 20, 20])
        self.assertEqual([exact(r['dividendReceivableMinor']) for r in results], [0, 0, 40, 0])
        self.assertEqual([exact(r['settledCashMinor']) for r in results], [100, 100, 100, 140])

    def test_payable_date_is_not_cash_before_confirmation(self):
        c = config('2026-02-06', 'post-split', 48)
        for settlement in (c['actions'][1]['settlement'], None):
            c['actions'][1]['settlement'] = settlement
            r = read_corporate_actions(c)
            self.assertEqual(exact(r['settledCashMinor']), 100)
            self.assertEqual(exact(r['dividendReceivableMinor']), 40)
            self.assertEqual(r['events'][1]['state'], 'receivable')

    def test_stale_mixed_basis_and_missing_marks_withhold_nav(self):
        for basis, date, reason in [('post-split', '2026-02-03', 'STALE_MARK'),
                                     ('native', '2026-02-07', 'MARK_SHARE_BASIS_MISMATCH')]:
            c = config('2026-02-07', basis, 48, mark_date=date)
            r = read_corporate_actions(c)
            self.assertEqual(r['reason'], reason)
            self.assertIsNone(r['navMinor'])
            self.assertEqual(exact(r['settledCashMinor']), 140)
        c['mark'] = None
        self.assertEqual(read_corporate_actions(c)['reason'], 'MISSING_MARK')

    def test_missing_action_coverage_and_duplicate_order_do_not_guess(self):
        c = config('2026-02-07', 'post-split', 48)
        c['actionsCompleteThrough'] = '2026-02-06'
        self.assertEqual(read_corporate_actions(c)['reason'], 'CORPORATE_ACTION_COVERAGE_INCOMPLETE')
        c['actionsCompleteThrough'] = c['asOf']
        c['actions'][1]['effectiveOn'] = c['actions'][0]['effectiveOn']
        with self.assertRaisesRegex(NumericalError, 'DUPLICATE_CORPORATE_ACTION_OR_SEQUENCE'):
            read_corporate_actions(c)

    def test_one_dividend_receipt_cannot_increment_cash_twice(self):
        c = config('2026-02-07', 'post-split', 48)
        c['actions'].append({**c['actions'][1], 'id': 'different-dividend', 'sequence': 2})
        with self.assertRaisesRegex(NumericalError, 'DUPLICATE_DIVIDEND_RECEIPT'):
            read_corporate_actions(c)
