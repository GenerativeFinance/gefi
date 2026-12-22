from fractions import Fraction
from itertools import permutations
import unittest

from gefi_quant.cash import NumericalError
from ranking_bucket_readback import read_bucket_spread


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def request(scores=('3', '2', '1', '0'), outcomes=('0.1', '0.06', '0.02', '-0.02')):
    keys = ('A', 'B', 'C', 'D')
    return {'decisionDate': '2025-01-01', 'evaluationAsOf': '2025-02-04',
            'universeAvailableOn': '2024-12-31', 'universeId': 'point-in-time-demo', 'members': list(keys),
            'buckets': 2, 'roundTripCost': '0.01', 'outcomeStart': '2025-01-02', 'outcomeEnd': '2025-02-02',
            'scores': [dict(assetId=key, availableOn='2025-01-01', score=v) for key, v in zip(keys, scores)],
            'outcomes': [dict(assetId=key, start='2025-01-02', end='2025-02-02', availableOn='2025-02-03',
                              returnFraction=v) for key, v in zip(keys, outcomes)]}


class RankingBucketReadbackTests(unittest.TestCase):
    def test_all_tied_outcome_assignments_withhold_spread(self):
        for outcomes in set(permutations(('0.1', '0.1', '-0.1', '-0.1'))):
            c = request(('1', '1.0', '1.00', '1'), outcomes)
            r = read_bucket_spread(c)
            self.assertEqual(r['reason'], 'TIE_STRADDLES_BUCKET_BOUNDARY')
            self.assertIsNone(r['spread'])

    def test_only_the_cut_off_tie_changes_availability(self):
        r = read_bucket_spread(request(('3', '2', '2.0', '1')))
        self.assertEqual(r['reason'], 'TIE_STRADDLES_BUCKET_BOUNDARY')
        self.assertEqual(exact(r['boundaryScore']), 2)

    def test_ties_inside_one_bucket_keep_exact_spread_and_cost(self):
        c = request(('2', '2', '1', '1'))
        original = read_bucket_spread(c)
        self.assertEqual(original['bucketSizes'], [2, 2])
        self.assertEqual(exact(original['spread']['gross']), Fraction('0.08'))
        self.assertEqual(exact(original['spread']['net']), Fraction('0.07'))
        c['scores'].reverse()
        c['outcomes'].reverse()
        self.assertEqual(read_bucket_spread(c), original)
        c['roundTripCost'] = '-0.01'
        with self.assertRaisesRegex(NumericalError, 'COST_DOMAIN'):
            read_bucket_spread(c)

    def test_missing_delisting_return_stays_in_denominator(self):
        c = request()
        c['outcomes'].pop()  # The former universe member cannot silently disappear.
        r = read_bucket_spread(c)
        self.assertEqual((r['declaredMembers'], r['missingOutcomes'], r['spread']), (4, ['D'], None))
        c['outcomes'].append(request(outcomes=('0.1', '0.06', '0.02', '-1'))['outcomes'][-1])
        self.assertEqual(exact(read_bucket_spread(c)['spread']['gross']), Fraction('0.57'))

    def test_future_scores_and_independently_dated_outcomes(self):
        c = request()
        c['scores'][0]['availableOn'] = '2025-01-02'
        c['outcomes'][2]['availableOn'] = '2025-02-05'
        r = read_bucket_spread(c)
        self.assertEqual((r['missingScores'], r['missingOutcomes']), (['A'], ['C']))
        c['outcomes'][2]['start'] = '2025-01-01'
        with self.assertRaisesRegex(NumericalError, 'RANKING_OUTCOME_WINDOW'):
            read_bucket_spread(c)
        c = request()
        c['universeAvailableOn'] = '2025-01-02'
        with self.assertRaisesRegex(NumericalError, 'RANKING_EVALUATION_WINDOW'):
            read_bucket_spread(c)
