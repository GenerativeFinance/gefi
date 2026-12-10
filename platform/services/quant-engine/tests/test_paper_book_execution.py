import copy
from decimal import Decimal
from fractions import Fraction
import unittest

from gefi_quant.paper_book_execution import replay_paper_execution
from gefi_quant.reference_common import NumericalError


def quote(bid, ask, bid_size, ask_size):
    return {'bidMinor': str(bid), 'askMinor': str(ask), 'bidShares': bid_size, 'askShares': ask_size}


def worked_input():
    return {
        'order': {'side': 'buy', 'quantity': 8, 'arrivalPriceMinor': '100', 'currency': 'USD', 'minorDigits': 2},
        'book': [
            {'marketVolume': 10, 'quote': quote(98, 102, 10, 3)},
            {'marketVolume': 20, 'quote': None},
            {'marketVolume': 6, 'quote': quote(106, 110, 5, 5)},
            {'marketVolume': 20, 'quote': quote(96, 100, 9, 9)},
        ],
        'schedule': [4, 0, 4, 0], 'forecastVolumes': [1, 2, 3, 2], 'latencyBuckets': [1, 0],
        'bucketDurationMs': 250, 'participationCap': '0.5',
        'position': {'openingShares': 1, 'minimumShares': -7, 'maximumShares': 7},
        'feeBps': '100', 'completionPenaltyBps': '500', 'terminalReferenceMinor': '98',
        'requestedAssurance': 'none',
    }


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class PaperBookExecutionTests(unittest.TestCase):
    def test_independent_buy_accounting_and_delay(self):
        source = worked_input()
        frozen = copy.deepcopy(source)
        result = replay_paper_execution(source)
        self.assertEqual(source, frozen)
        self.assertEqual(result, replay_paper_execution(source))
        self.assertEqual([row['latencyMs'] for row in result['runs']], [0, 250])
        immediate, delayed = [row['schedules']['supplied'] for row in result['runs']]
        self.assertEqual([row['filledShares'] for row in immediate['buckets']], [3, 0, 3, 0])
        self.assertEqual([row['filledShares'] for row in delayed['buckets']], [0, 0, 0, 4])
        self.assertEqual(immediate['buckets'][0]['bindingLimits'], ['displayed_depth'])
        self.assertEqual(immediate['buckets'][2]['bindingLimits'], ['participation', 'position'])
        self.assertEqual(delayed['buckets'][1]['bindingLimits'], ['missing_quote'])
        for key, value in {
            'grossNotionalMinor': '636', 'netCashMinor': '-642.36', 'feesMinor': '6.36',
            'marketMovementMinor': '24', 'quotedSpreadCostMinor': '12',
            'executionShortfallMinor': '42.36', 'opportunityCostMinor': '-4',
            'totalShortfallMinor': '38.36', 'completionPenaltyMinor': '10',
            'penalizedCostBps': '604.5', 'rewardBps': '-604.5',
        }.items():
            self.assertEqual(exact(immediate[key]), Decimal(value), key)
        self.assertEqual(exact(delayed['totalShortfallMinor']), -4)
        self.assertEqual(exact(delayed['completionPenaltyMinor']), 20)
        self.assertEqual(exact(delayed['rewardBps']), -200)
        self.assertEqual((immediate['closingPositionShares'], delayed['closingPositionShares']), (7, 5))

    def test_sell_consumes_bid_inventory_and_deducts_fees_from_cash(self):
        source = worked_input()
        source['order']['side'] = 'sell'
        source['position']['minimumShares'] = -2
        row = replay_paper_execution(source)['runs'][0]['schedules']['supplied']
        self.assertEqual([b['filledShares'] for b in row['buckets']], [3, 0, 0, 0])
        self.assertEqual(row['closingPositionShares'], -2)
        self.assertEqual(exact(row['averageFillPriceMinor']), 98)
        self.assertEqual(exact(row['netCashMinor']), Decimal('291.06'))
        self.assertEqual(exact(row['executionShortfallMinor']), Decimal('8.94'))
        self.assertEqual(exact(row['opportunityCostMinor']), 10)

    def test_baselines_are_forecast_only_and_fixed_across_latency(self):
        source = worked_input()
        result = replay_paper_execution(source)
        source['book'] = [{'marketVolume': None, 'quote': None}] * 4
        missing = replay_paper_execution(source)
        self.assertNotEqual(result['configurationSha256'], missing['configurationSha256'])
        for run in [*result['runs'], *missing['runs']]:
            self.assertEqual(run['schedules']['twap']['schedule'], [2, 2, 2, 2])
            self.assertEqual(run['schedules']['vwap']['schedule'], [1, 2, 3, 2])
        for run in missing['runs']:
            for row in run['schedules'].values():
                self.assertEqual(row['filledShares'], 0)
                self.assertIsNone(row['averageFillPriceMinor'])
        notes = missing['runs'][0]['schedules']['supplied']['buckets'][0]['bindingLimits']
        self.assertEqual(notes, ['missing_quote', 'missing_market_volume'])

    def test_no_lookahead_no_rollover_and_exclusive_deadline(self):
        source = worked_input()
        source['schedule'] = [0, 0, 0, 8]
        source['latencyBuckets'] = [0, 1, 4]
        direct, delayed, expired = [row['schedules']['supplied'] for row in replay_paper_execution(source)['runs']]
        self.assertEqual(direct['filledShares'], 6)
        self.assertEqual(direct['buckets'][-1]['cancelledIocShares'], 2)
        self.assertEqual(delayed['filledShares'], 0)
        self.assertEqual(delayed['expiredInTransitShares'], 8)
        self.assertEqual(expired['expiredInTransitShares'], 8)
        self.assertTrue(all(b['arrivingDecisionBucket'] is None for b in expired['buckets']))
        source['schedule'] = [8, 0, 0, 0]
        early = replay_paper_execution(source)['runs'][0]['schedules']['supplied']
        self.assertEqual([b['filledShares'] for b in early['buckets']], [3, 0, 0, 0])
        self.assertEqual(early['buckets'][0]['cancelledIocShares'], 5)

    def test_full_completion_has_no_terminal_cost_and_fixed_notional_denominator(self):
        source = worked_input()
        source['position']['maximumShares'] = 9
        source['book'][0]['quote']['askShares'] = 5
        source['schedule'] = [5, 0, 3, 0]
        row = replay_paper_execution(source)['runs'][0]['schedules']['supplied']
        self.assertEqual(row['executionStatus'], 'complete')
        self.assertEqual(row['filledShares'], 8)
        self.assertEqual(exact(row['opportunityCostMinor']), 0)
        self.assertEqual(exact(row['completionPenaltyMinor']), 0)
        self.assertEqual(exact(row['totalShortfallBps']), exact(row['executionShortfallMinor']) * 10000 / 800)

    def test_independent_parent_child_and_cash_conservation_for_both_sides(self):
        for side in ('buy', 'sell'):
            source = worked_input()
            source['order']['side'] = side
            source['latencyBuckets'] = list(range(5))
            direction = 1 if side == 'buy' else -1
            for run in replay_paper_execution(source)['runs']:
                for name, row in run['schedules'].items():
                    with self.subTest(side=side, delay=run['latencyBuckets'], schedule=name):
                        self.assertEqual(sum(row['schedule']), row['filledShares'] + row['expiredInTransitShares']
                                         + sum(b['cancelledIocShares'] for b in row['buckets']))
                        self.assertEqual(row['filledShares'] + row['unfilledShares'], 8)
                        self.assertEqual(row['closingPositionShares'], 1 + direction * row['filledShares'])
                        self.assertEqual(sum(exact(b['netCashMinor']) for b in row['buckets']), exact(row['netCashMinor']))
                        self.assertEqual(exact(row['netCashMinor']),
                                         -direction * exact(row['grossNotionalMinor']) - exact(row['feesMinor']))
                        self.assertEqual(sum(exact(b['executionCostMinor']) for b in row['buckets']),
                                         exact(row['executionShortfallMinor']))
                        for bucket in row['buckets']:
                            if bucket['filledShares']:
                                self.assertLessEqual(exact(bucket['participation']), Fraction(1, 2))
                                self.assertLessEqual(bucket['filledShares'], bucket['displayedShares'])

    def test_invalid_action_clock_and_book_are_refused(self):
        changes = [
            ('schedule', [8, 1, 0, 0], 'SCHEDULE_EXCEEDS_ORDER'),
            ('forecastVolumes', [0, 0, 0, 0], 'FORECAST_PROFILE_ZERO'),
            ('latencyBuckets', [0, 0], 'DUPLICATE_LATENCY'),
            ('latencyBuckets', [], 'LATENCY_COUNT'),
            ('book', [{'marketVolume': 10, 'quote': quote(102, 101, 3, 3)}], 'CROSSED_BOOK'),
            ('book', [], 'BOOK_LENGTH'),
            ('completionPenaltyBps', '-1', 'BPS_RANGE'),
            ('position', {'openingShares': 1, 'minimumShares': -3, 'maximumShares': 0},
             'OPENING_POSITION_OUTSIDE_LIMITS'),
        ]
        for field, value, code in changes:
            with self.subTest(field=field, code=code):
                source = worked_input()
                source[field] = value
                with self.assertRaisesRegex(NumericalError, code):
                    replay_paper_execution(source)
        for field, value in [('schedule', [-1, 0, 0, 0]), ('latencyBuckets', [5]), ('bucketDurationMs', 0)]:
            source = worked_input()
            source[field] = value
            with self.subTest(field=field), self.assertRaises(NumericalError):
                replay_paper_execution(source)
