from fractions import Fraction
import unittest
from unittest.mock import patch

from fx_depth_admission_reference import qualify_fx_replay


def book(key, base, quote, bids, asks, at=1000):
    return {'id': key, 'base': base, 'quote': quote, 'sourceId': f'syn-{key}', 'timestampMs': at, 'feeBps': '0',
            'bids': [{'price': price, 'size': size} for price, size in bids],
            'asks': [{'price': price, 'size': size} for price, size in asks]}


def fixture():
    return {'depthInput': {'startCurrency': 'USD', 'notionals': ['1000'], 'asOfTimestampMs': 1100,
                           'latencyMs': 400, 'maxQuoteAgeMs': 500, 'requestedAssurance': 'none',
                           'books': [
                               book('eu-us','EUR','USD',[('1.19','1000')],[('1.2','500'),('1.25','1000')]),
                               book('eu-gb','EUR','GBP',[('0.8','300'),('0.76','1000')],[('0.81','1000')]),
                               book('gb-us','GBP','USD',[('1.6','10000')],[('1.61','10000')]),
                           ]}, 'fundedStartAmount': '2000', 'minimumNetBps': '0',
            'maxBookSkewMs': 75, 'partialFillFractions': ['1', '1', '1']}


def target(result):
    return next(row for row in result['cycles'] if row['path'] == ['USD','EUR','GBP','USD'])


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class FxDepthAdmissionTests(unittest.TestCase):
    def test_exact_latency_boundary_admits_only_parent_eligible_direction(self):
        r = qualify_fx_replay(fixture())
        self.assertEqual(target(r)['status'], 'eligible_paper_quote')
        # USD 1,000 -> EUR 820 -> GBP 635.2 -> USD 1,016.32 after walking the supplied book.
        self.assertEqual(exact(target(r)['fullFillStartAmount']), Fraction('1016.32'))
        self.assertEqual(exact(target(r)['partial']['portfolioPnlStartCurrency']), Fraction('16.32'))
        self.assertEqual(sum(c['status'] == 'eligible_paper_quote' for c in r['cycles']), 1)

    def test_501_ms_parent_staleness_never_runs_depth(self):
        c = fixture()
        c['depthInput']['books'][2]['timestampMs'] = 999
        with patch('fx_depth_admission_reference.fx_depth_ladder') as nested:
            r = target(qualify_fx_replay(c))
            self.assertEqual(r['reason'], 'PARENT_STALE_QUOTE')
            self.assertEqual(r['staleQuoteIds'], ['gb-us'])
            self.assertFalse(r['depthEvaluated'])
            self.assertNotIn('fullFillStartAmount', r)
            nested.assert_not_called()

    def test_individual_freshness_is_insufficient_when_books_not_synchronized(self):
        c = fixture()
        c['depthInput']['books'][2]['timestampMs'] = 1080
        r = target(qualify_fx_replay(c))
        self.assertEqual((r['reason'], r['bookSkewMs']), ('BOOK_CLOCK_SKEW', 80))
        self.assertFalse(r['depthEvaluated'])

    def test_parent_marginal_edge_does_not_override_size_specific_depth_or_edge(self):
        c = fixture()
        c['depthInput']['notionals'] = ['2000']
        self.assertEqual(target(qualify_fx_replay(c))['reason'], 'SIZE_EXCEEDS_DISPLAYED_DEPTH')
        c['depthInput']['notionals'] = ['1000']
        c['minimumNetBps'] = '200'
        self.assertEqual(target(qualify_fx_replay(c))['reason'], 'SIZE_SPECIFIC_EDGE_BELOW_FLOOR')
        c['fundedStartAmount'] = '999'
        self.assertEqual(qualify_fx_replay(c)['reason'], 'FX_START_AMOUNT_UNFUNDED')

    def test_unfilled_exit_keeps_foreign_inventory_out_of_cash_pnl(self):
        c = fixture()
        c['partialFillFractions'] = ['1', '1', '0']
        p = target(qualify_fx_replay(c))['partial']
        self.assertEqual(p['status'], 'incomplete_unmarked')
        self.assertEqual(exact(p['cashInStartCurrency']), 0)
        self.assertEqual(exact(p['residualInventory']['GBP']), Fraction('635.2'))
        self.assertEqual(p['unmarkedCurrencies'], ['GBP'])
        self.assertIsNone(p['portfolioPnlStartCurrency'])

    def test_reciprocal_consistency_cannot_become_a_positive_cycle(self):
        c = fixture()
        c['depthInput']['books'][2]['bids'][0]['price'] = '1.5'
        c['depthInput']['books'][2]['asks'][0]['price'] = '1.51'
        with patch('fx_depth_admission_reference.fx_depth_ladder') as nested:
            self.assertEqual(target(qualify_fx_replay(c))['reason'], 'PARENT_NOT_ELIGIBLE')
            nested.assert_not_called()
