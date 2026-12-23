from fractions import Fraction
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from paper_funded_replay import proposal_digest, replay_funded_paper

EXAMPLE = Path(__file__).resolve().parents[2] / 'services/quant-engine/declarations/paper-book-execution-1.0.0-example.json'


def order(side, bucket):
    request = json.loads(EXAMPLE.read_bytes())['input']
    request['order'].update(side=side, quantity=3 if side == 'sell' else 4)
    request['position'] = {'openingShares': 5 if side == 'sell' else 0, 'minimumShares': 0, 'maximumShares': 10}
    request['schedule'] = [0] * 4
    request['schedule'][bucket] = request['order']['quantity']
    request['latencyBuckets'] = [0]
    return request


def config(buy_bucket=2):
    return {'proposalId': 'paper-qualifier', 'authorId': 'planner', 'currency': 'USD', 'minorDigits': 2,
            'openingSettledCashMinor': '100', 'reserveMinor': '50', 'maxGrossTurnoverMinor': '1000',
            'restrictedAssetIds': [], 'settlementLagBuckets': 1,
            'orders': [{'assetId': 'sale', 'bookReplay': order('sell', 0)},
                       {'assetId': 'purchase', 'bookReplay': order('buy', buy_bucket)}]}


def review(proposal, reviewer='independent'):
    return {'reviewerId': reviewer, 'proposalSha256': proposal_digest(proposal), 'decision': 'approve_paper'}


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class FundedPaperReplayTests(unittest.TestCase):
    def test_real_paper_partial_fill_cash_settlement_and_cancellation(self):
        proposal = config()
        result = replay_funded_paper(proposal, review(proposal))
        self.assertEqual(result['status'], 'funded_paper_readback')
        # Sell 3 × 98 less 1%; buy 3 × 110 plus 1%. The fourth buy is cancelled.
        self.assertEqual([exact(row['settledCashMinor']) for row in result['cashChecks']],
                         list(map(Fraction, ('100', '391.06', '391.06', '57.76'))))
        self.assertEqual(exact(result['cashChecks'][2]['pendingPayablesMinor']), Fraction('333.30'))
        self.assertEqual(exact(result['cashChecks'][2]['availableCashMinor']), Fraction('57.76'))
        self.assertEqual(exact(result['grossTurnoverMinor']), 624)
        self.assertEqual(result['positions'][1],
                         {'assetId': 'purchase', 'positionShares': 3, 'filledShares': 3, 'cancelledIocShares': 1,
                          'expiredShares': 0, 'unsubmittedShares': 0, 'residualTargetShares': 1})
        self.assertEqual((result['liveOrderCount'], result['routing']), (0, 'not_supported_simulation_only'))

    def test_unsettled_sales_never_fund_a_same_bucket_buy(self):
        proposal = config(buy_bucket=0)
        result = replay_funded_paper(proposal, review(proposal))
        self.assertEqual((result['status'], result['reason'], result['firstBlockedBucket']),
                         ('blocked', 'UNSETTLED_FUNDING_SHORTFALL', 0))
        self.assertEqual(exact(result['availableAfterCandidateMinor']), Fraction('-209.06'))
        self.assertNotIn('positions', result)

    def test_exact_bound_review_and_restrictions_precede_execution(self):
        proposal = config()
        with patch('paper_funded_replay.replay_paper_execution') as engine:
            self.assertEqual(replay_funded_paper(proposal, review(proposal, 'planner'))['reason'],
                             'INDEPENDENT_BOUND_PAPER_REVIEW_REQUIRED')
            old = review(proposal)
            proposal['reserveMinor'] = '51'
            self.assertEqual(replay_funded_paper(proposal, old)['reason'], 'INDEPENDENT_BOUND_PAPER_REVIEW_REQUIRED')
            proposal['restrictedAssetIds'] = ['purchase']
            self.assertEqual(replay_funded_paper(proposal, review(proposal))['reason'], 'RESTRICTED_ASSET')
            proposal['restrictedAssetIds'] = []
            proposal['maxGrossTurnoverMinor'] = '699'
            self.assertEqual(replay_funded_paper(proposal, review(proposal))['reason'], 'PROPOSED_TURNOVER_LIMIT')
            engine.assert_not_called()

    def test_last_bucket_payable_remains_reserved_after_the_replay_window(self):
        proposal = config(buy_bucket=3)
        proposal['orders'][1]['bookReplay']['book'][3]['quote']['askShares'] = 3
        result = replay_funded_paper(proposal, review(proposal))
        self.assertEqual(result['status'], 'funded_paper_readback')
        self.assertEqual(exact(result['pendingPaymentsMinor']), 303)
        self.assertEqual(exact(result['cashChecks'][-1]['settledCashMinor']), Fraction('391.06'))
        self.assertEqual(exact(result['cashChecks'][-1]['availableCashMinor']), Fraction('88.06'))

    def test_actual_simulated_turnover_is_checked_as_well_as_proposal_turnover(self):
        proposal = config()
        proposal['openingSettledCashMinor'] = '1000'
        proposal['maxGrossTurnoverMinor'] = '700'
        proposal['orders'][1]['bookReplay']['book'][2]['marketVolume'] = 10
        result = replay_funded_paper(proposal, review(proposal))
        self.assertEqual(result['reason'], 'REALIZED_PAPER_TURNOVER_LIMIT')
        self.assertEqual(exact(result['computedTurnoverMinor']), 734)
        self.assertNotIn('positions', result)
