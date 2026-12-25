"""GF-M62 retained-receipt readback: full-population positive readback plus in-memory tamper negatives.

The receipts on disk are only read. Every negative mutates a deep copy held in memory.
"""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gfm62_receipt_readback as rb  # noqa: E402

EXPECTED_COUNTS = {
    'studyCases': 7, 'scenarioCases': 9, 'computedOutputs': 12, 'refusals': 4, 'cycles': 24, 'legs': 72,
    'partialFills': 14, 'handChecks': 25, 'reciprocalCycles': 2, 'fieldsCompared': 1368, 'mismatches': 0,
}


def number(value):
    value = F(value)
    return {'exact': {'numerator': str(value.numerator), 'denominator': str(value.denominator)}, 'value': float(value)}


def cycle(output, path):
    return next(c for c in output['cycles'] if c['path'] == path)


FORWARD, REVERSE = ['USD', 'EUR', 'GBP', 'USD'], ['USD', 'GBP', 'EUR', 'USD']


class Gfm62ReceiptReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.blobs = rb.load_blobs()
        cls.study = json.loads(cls.blobs['study'])
        cls.scenarios = json.loads(cls.blobs['scenarios'])
        cls.inputs = json.loads(cls.blobs['inputs'])

    def readback(self, study=None, scenarios=None):
        return rb.readback_values(study or self.study, scenarios or self.scenarios, self.inputs)

    def case(self, receipt, case_id):
        receipt = deepcopy(receipt)
        return receipt, next(c for c in receipt['cases'] if c['id'] == case_id)

    def assertDetected(self, result, kind):
        self.assertGreater(result['counts']['mismatches'], 0)
        self.assertGreater(result['byKind'][kind]['mismatches'], 0, result['mismatches'])

    # ---------------------------------------------------------------- positive

    def test_full_population_reads_back_with_exact_counts_and_no_mismatch(self):
        before = deepcopy(self.blobs)
        report = rb.run(self.blobs)
        self.assertEqual(report['status'], 'passed', report['mismatches'][:5])
        self.assertEqual(report['pinFailures'], [])
        self.assertEqual(report['counts'], EXPECTED_COUNTS)
        self.assertTrue(all(v['mismatches'] == 0 for v in report['byKind'].values()))
        for kind in ('side', 'reciprocal', 'quantity-limit', 'stale', 'net-after-cost', 'residual-unmarked', 'hand-check'):
            self.assertGreater(report['byKind'][kind]['compared'], 0, kind)
        self.assertEqual(report['experimentStatus'], 'not_run')
        self.assertFalse(report['producerImportedByReadback'])
        self.assertEqual(self.blobs, before)
        for name, path in rb.PATHS.items():  # nothing on disk was touched
            self.assertEqual(path.read_bytes(), before[name], name)

    def test_retained_result_matches_a_fresh_readback(self):
        retained = json.loads(rb.RESULT.read_text())
        fresh = rb.run(self.blobs)
        for key in ('status', 'counts', 'byKind', 'mismatches', 'pinFailures', 'inputs', 'scope', 'experimentStatus'):
            self.assertEqual(retained[key], fresh[key], key)
        self.assertEqual(retained['status'], 'passed')
        self.assertIn('realized or market opportunity', retained['notClaimed'])

    def test_reciprocal_and_executable_side_conventions(self):
        quote = {'id': 'x', 'base': 'EUR', 'quote': 'USD', 'bid': '1.19', 'ask': '1.21', 'bidSize': '7', 'askSize': '5',
                 'feeBps': '25', 'timestampMs': 0}
        sell = rb.executable_leg(quote, 'EUR', 'USD')
        buy = rb.executable_leg(quote, 'USD', 'EUR')
        self.assertEqual((sell['side'], sell['rate'], sell['inputBound']), ('sell_base_at_bid', F('1.19') * F(9975, 10000), 7))
        self.assertEqual((buy['side'], buy['rate'], buy['inputBound']), ('buy_base_at_ask', F(9975, 10000) / F('1.21'), F('6.05')))
        self.assertLess(sell['rate'] * buy['rate'], 1)  # a spread and fees never round-trip to a gain
        with self.assertRaises(rb.ReadbackError):
            rb.executable_leg(quote, 'EUR', 'GBP')
        _, no_inverse = self.case(self.study, 'no-inverse-synthesis')
        self.assertEqual(rb.recompute(no_inverse['input']), {'refusal': 'NO_SUPPORTED_CYCLE'})
        self.assertEqual(no_inverse['observed']['errorCode'], 'NO_SUPPORTED_CYCLE')

    def test_stale_boundary_equal_to_max_age_is_fresh(self):
        scenarios, fresh = self.case(self.scenarios, 'fresh')
        for data in (fresh['input'], fresh['output']['input']):
            data['latencyMs'] = 400  # 1100 + 400 - 1000 == maxQuoteAgeMs 500
        for c in fresh['output']['cycles']:
            c['quoteAgesMs'], c['maxQuoteAgeMs'] = [500, 500, 500], 500
        self.assertEqual(self.readback(scenarios=scenarios)['counts']['mismatches'], 0)
        forward = cycle(fresh['output'], FORWARD)
        forward['status'], forward['staleQuoteIds'] = 'rejected_stale_quote', [leg['quoteId'] for leg in forward['legs']]
        self.assertDetected(self.readback(scenarios=scenarios), 'stale')

    # ---------------------------------------------------------------- tamper negatives (in-memory copies only)

    def test_swapped_bid_ask_side_is_detected(self):
        study, case = self.case(self.study, 'mid-inconsistency-not-executable')
        leg = cycle(case['observed'], REVERSE)['legs'][1]  # GBP -> EUR buys EUR at ask 0.76
        self.assertEqual((leg['from'], leg['to'], leg['side']), ('GBP', 'EUR', 'buy_base_at_ask'))
        leg['side'] = 'sell_base_at_bid'
        self.assertDetected(self.readback(study=study), 'side')
        leg['side'] = 'buy_base_at_ask'
        leg['outputAmount'] = number(rb.exact(leg['inputAmount']) / F('0.75'))  # priced at the bid instead
        self.assertDetected(self.readback(study=study), 'amount')

    def test_ask_limit_inflated_by_post_fee_output_is_detected(self):
        scenarios, case = self.case(self.scenarios, 'ask_before_output_fee')
        forward = cycle(case['output'], FORWARD)
        self.assertEqual(rb.exact(forward['limitingStartNotional']), 600)  # askSize 500 EUR * ask 1.2, before the fee
        inflated = F(500) / (F(9950, 10000) / F('1.2'))  # 500 EUR counted after the output fee
        forward['limitingStartNotional'] = number(inflated)
        self.assertDetected(self.readback(scenarios=scenarios), 'quantity-limit')

    def test_stale_row_relabelled_as_opportunity_is_detected(self):
        study, case = self.case(self.study, 'stale-leg-rejected')
        forward = cycle(case['observed'], FORWARD)
        self.assertEqual(forward['status'], 'rejected_stale_quote')
        forward['status'], forward['staleQuoteIds'] = 'opportunity', []
        case['observed']['opportunityCount'] += 1
        case['observed']['staleRejectionCount'] -= 1
        result = self.readback(study=study)
        self.assertDetected(result, 'stale')
        self.assertDetected(result, 'status')

    def test_altered_net_after_cost_bps_is_detected(self):
        study, case = self.case(self.study, 'fees-remove-edge')
        forward = cycle(case['observed'], FORWARD)
        forward['netBps'] = number(rb.exact(forward['netBps']) + F(1, 3))
        self.assertDetected(self.readback(study=study), 'net-after-cost')
        study2, case2 = self.case(self.study, 'fees-remove-edge')
        cycle(case2['observed'], FORWARD)['netBps']['value'] += 1e-9  # display value drifting from the exact rational
        self.assertDetected(self.readback(study=study2), 'display-value')

    def test_invented_residual_mark_is_detected(self):
        study, case = self.case(self.study, 'partial-fill-residual')
        partial = cycle(case['observed'], FORWARD)['partialFills'][0]
        self.assertEqual(partial['residualValuation'], rb.UNMARKED)
        partial['residualValuation'] = 'marked_at_mid'
        self.assertDetected(self.readback(study=study), 'residual-unmarked')
        partial['residualValuation'] = rb.UNMARKED
        partial['residualValueStartCurrency'] = number(300)
        self.assertDetected(self.readback(study=study), 'residual-unmarked')

    def test_synthesised_reciprocal_pair_is_detected(self):
        study, case = self.case(self.study, 'no-inverse-synthesis')
        _, consistent = self.case(self.study, 'consistent-round-trip')
        case['observed'] = consistent['observed']  # pretend a cycle was formed without a EUR/GBP quote
        self.assertDetected(self.readback(study=study), 'reciprocal')

    def test_digest_mismatch_is_detected(self):
        for name in ('study', 'scenarios', 'inputs'):
            blobs = dict(self.blobs)
            blobs[name] = blobs[name] + b'\n'
            failures, _ = rb.verify_pins(blobs)
            self.assertTrue(failures, name)
            report = rb.run(blobs)
            self.assertEqual(report['status'], 'failed', name)

    def test_readback_does_not_import_the_producer(self):
        self.assertFalse(rb.imports_producer())


if __name__ == '__main__':
    unittest.main()
