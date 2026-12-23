from fractions import Fraction
import unittest

from convertible_hedge_recall import ACT365_MS, replay_hedge_recall


def quote(id_, when, bid, ask, bid_depth, ask_depth):
    return dict(quoteId=id_, observedMs=when - 10, availableMs=when, bidMinor=bid, askMinor=ask,
                bidDepthShares=bid_depth, askDepthShares=ask_depth)


def config():
    entry, recall = 1000, 1000 + ACT365_MS
    return dict(hedgeId='synthetic-convertible-stock', entryMs=entry, recallMs=recall, maxQuoteAgeMs=500,
                shortShares=10, openingCashMinor='5000', reserveBps='2500', executionFeeBps='10',
                locate=dict(id='locate-1', availableMs=900, expiresMs=2000, shares=10, annualBorrowFeeBps='200'),
                entryQuote=quote('entry', entry, '1000', '1002', 10, 10),
                recallQuote=quote('cover', recall, '1048', '1050', 10, 10))


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class ConvertibleHedgeRecallTests(unittest.TestCase):
    def test_funded_cover_reconciles_executable_sides_fees_and_borrow(self):
        r = replay_hedge_recall(config())
        self.assertEqual((r['status'], r['coveredShares'], r['openShares']), ('closed_paper_hedge', 10, 0))
        self.assertEqual(exact(r['entryFeeMinor']), 10)
        self.assertEqual(exact(r['coverFeeMinor']), Fraction('10.5'))
        self.assertEqual(exact(r['borrowAccruedThroughRecallMinor']), 200)
        self.assertEqual(exact(r['hedgePnlMinor']), Fraction('-720.5'))
        self.assertEqual(exact(r['settledCashMinor']), Fraction('4279.5'))
        self.assertEqual(r['liveOrderCount'], 0)

    def test_entry_at_locate_expiry_or_without_funded_margin_posts_no_short(self):
        q = config()
        q['locate']['expiresMs'] = q['entryMs']
        r = replay_hedge_recall(q)
        self.assertEqual((r['reason'], r['openShares']), ('LOCATE_NOT_AVAILABLE_FOR_REQUESTED_SIZE', 0))
        q = config()
        q['openingCashMinor'] = '2514'  # reserve 2,505 + fees 10
        self.assertEqual(replay_hedge_recall(q)['reason'], 'ENTRY_MARGIN_UNFUNDED')

    def test_partial_recall_leaves_residual_restricted_proceeds_and_no_full_pnl(self):
        c = config()
        c['recallQuote']['askDepthShares'] = 4
        r = replay_hedge_recall(c)
        self.assertEqual((r['reason'], r['coveredShares'], r['openShares']), ('RECALL_ASK_DEPTH_PARTIAL', 4, 6))
        self.assertEqual(exact(r['shortProceedsRestrictedMinor']), 6000)
        self.assertEqual(exact(r['remainingMarginRequiredMinor']), 1575)
        self.assertEqual(exact(r['settledCashMinor']), Fraction('4585.8'))
        self.assertIsNone(r['hedgePnlMinor'])

    def test_stale_or_unfunded_recall_does_not_manufacture_a_cover(self):
        c = config()
        c['recallQuote']['observedMs'] = c['recallMs'] - 501
        r = replay_hedge_recall(c)
        self.assertEqual((r['reason'], r['openShares']), ('STALE_QUOTE', 10))
        self.assertFalse(r['borrowPaidInThisReplay'])
        self.assertIsNone(r['hedgePnlMinor'])
        c = config()
        c['recallQuote']['askMinor'] = '2000'
        r = replay_hedge_recall(c)
        self.assertEqual((r['reason'], r['openShares']), ('RECALL_COVER_OR_RESIDUAL_MARGIN_UNFUNDED', 10))
        self.assertEqual(exact(r['shortProceedsRestrictedMinor']), 10000)
