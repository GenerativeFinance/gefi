"""Quantity, time and participation limits of execution-completion-policy-1.0.0 (#185).

Every validation and test trajectory, for the learned policy and each TWAP, forecast-VWAP and
arrival-front-loaded baseline, is replayed here with exact integers and Fractions computed
independently of the producer from the proposed schedule and the scenario's declared bucket
volumes. The checks cover per-bucket fills against floor(cap * volume), no execution after the
declared horizon, filled + unfilled = order quantity, and that each clipped proposal is counted
as a violation rather than accepted silently. Inputs are small invented synthetic paths only.
The producer is unchanged and its outputs remain simulation-only and not_run; a failure here is
a producer defect to record, and a fix needs an approved successor version.
"""

from fractions import Fraction
import unittest

from gefi_quant.execution_completion_policy import VERSION, train_completion_policy
from gefi_quant.execution_sim import RULES, VIOLATIONS

BASELINES = ('twap', 'vwap', 'arrival_front_loaded')
SCHEDULES = ('learned', *BASELINES)


def scenario(id_, volumes, mids, family='linear', eta='0.1', gamma='0.05'):
    return {'id': id_, 'temporaryImpact': eta, 'permanentImpact': gamma, 'impactFamily': family,
            'buckets': [{'bucket': index, 'marketVolume': volume, 'midPriceMinor': str(mid)}
                        for index, (volume, mid) in enumerate(zip(volumes, mids))]}


def learning(seed='11', episodes=60):
    return {'seed': seed, 'episodes': episodes, 'learningRate': '0.5', 'epsilon': '0.3', 'remainingBins': 3,
            'actionGrid': ['0', '0.5', '1'], 'curveChunk': 20}


def base_config():
    return {
        'order': {'side': 'buy', 'quantity': 30, 'arrivalPriceMinor': '100', 'currency': 'USD', 'minorDigits': 2},
        'participationCap': '0.5', 'forecastVolumes': [20, 20, 20, 20], 'requestedAssurance': 'none',
        'completionPenaltyBps': '5000', 'learning': learning(),
        'trainScenarios': [scenario('fit-a', [22, 18, 25, 20], [100, 101, 99, 102]),
                           scenario('fit-b', [18, 24, 20, 19], [100, 99, 98, 100])],
        'validationScenarios': [scenario('val-a', [20, 20, 20, 20], [100, 100, 101, 101]),
                                scenario('val-b', [21, 19, 23, 17], [100, 102, 103, 101], 'square_root')],
        'testScenarios': [scenario('test-a', [19, 26, 15, 22], [100, 98, 97, 99], 'square_root'),
                          scenario('test-b', [25, 20, 20, 25], [100, 103, 104, 106])],
    }


def shock_config():
    # Sell order; held-out paths include a price gap and a liquidity drought well below the forecast.
    config = base_config()
    config['order'] = {'side': 'sell', 'quantity': 30, 'arrivalPriceMinor': '250', 'currency': 'EUR', 'minorDigits': 2}
    config['trainScenarios'] = [scenario('fit-a', [22, 18, 25, 20], [250, 251, 249, 252]),
                                scenario('fit-b', [18, 24, 20, 19], [250, 248, 247, 250])]
    config['validationScenarios'] = [scenario('val-surge', [40, 40, 40, 40], [250, 300, 320, 310], eta='0.2')]
    config['testScenarios'] = [scenario('test-drought', [4, 2, 6, 3], [250, 180, 170, 200], eta='0.4', gamma='0.3'),
                               scenario('test-gap', [9, 30, 1, 12], [250, 190, 195, 260], 'square_root', eta='0.4')]
    return config


def missing_config():
    config = base_config()
    config['trainScenarios'] = [scenario('fit-gap', [20, None, 20, 20], [100, 100, 101, 100]),
                                scenario('fit-b', [18, 24, 20, 19], [100, 99, 98, 100])]
    config['validationScenarios'] = [scenario('val-gap', [None, 20, None, 20], [100, 101, 102, 103])]
    config['testScenarios'] = [scenario('test-gap', [20, None, None, None], [100, 99, 98, 97], 'square_root'),
                               scenario('test-tail', [30, 30, 30, None], [100, 100, 100, 100])]
    return config


def zero_liquidity_config():
    config = base_config()
    config['validationScenarios'] = [scenario('val-zero-mixed', [0, 20, 0, 20], [100, 101, 102, 103])]
    config['testScenarios'] = [scenario('test-zero', [0, 0, 0, 0], [100, 110, 120, 130]),
                               scenario('test-none', [None, None, None, None], [100, 90, 80, 70], 'square_root')]
    return config


def thin_config():
    # Forecast capacity floor(0.1 * 10) * 3 = 3 shares against a 100-share order: no schedule can complete.
    return {
        'order': {'side': 'buy', 'quantity': 100, 'arrivalPriceMinor': '50', 'currency': 'USD', 'minorDigits': 2},
        'participationCap': '0.1', 'forecastVolumes': [10, 10, 10], 'requestedAssurance': 'none',
        'completionPenaltyBps': '10000', 'learning': learning('29', 30),
        'trainScenarios': [scenario('fit-thin', [10, 10, 10], [50, 51, 52])],
        'validationScenarios': [scenario('val-thin', [15, 9, 30], [50, 50, 49])],
        'testScenarios': [scenario('test-thin', [10, 19, 99], [50, 55, 60], 'square_root'),
                          scenario('test-thinner', [5, 0, None], [50, 48, 47])],
    }


CASES = {'base': base_config, 'shock': shock_config, 'missing_liquidity': missing_config,
         'zero_liquidity': zero_liquidity_config, 'thin_infeasible': thin_config}


def floor_cap(cap, volume):
    return cap.numerator * volume // cap.denominator


def replay(proposed, volumes, cap, quantity):
    """Independent integer replay of the declared enforcement order: negative->0; missing->0;
    clip to floor(cap*volume); clip to remaining; nothing past the horizon."""
    executed, filled, missing = [], 0, 0
    counts = dict.fromkeys(VIOLATIONS, 0)
    for index, shares in enumerate(proposed):
        if index >= len(volumes):
            counts['after_horizon'] += 1
            continue
        if shares < 0:
            counts['negative_slice'] += 1
            shares = 0
        volume = volumes[index]
        if volume is None:
            missing += 1
            shares = 0
        else:
            limit = floor_cap(cap, volume)
            if shares > limit:
                counts['over_participation_cap'] += 1
                shares = limit
            if shares > quantity - filled:
                counts['exceeds_remaining_quantity'] += 1
                shares = quantity - filled
        executed.append(shares)
        filled += shares
    return executed, counts, missing


class ExecutionCompletionLimitTests(unittest.TestCase):
    def test_declared_enforcement_rule_is_the_one_replayed(self):
        self.assertEqual(RULES['enforcementOrder'],
                         'negative->0; missing liquidity->0; clip to floor(cap*volume); clip to remaining; '
                         'slices at index >= horizon are not executed')
        self.assertEqual(VIOLATIONS, ('negative_slice', 'over_participation_cap', 'exceeds_remaining_quantity',
                                      'after_horizon'))

    def check_trajectory(self, label, run, proposed, volumes, cap, quantity, forecast):
        horizon = len(forecast)
        executed = run['executedSchedule']
        self.assertEqual(run['proposedSchedule'], proposed, label)
        # Time: exactly one executed slice per declared bucket and nothing afterwards.
        self.assertEqual(len(volumes), horizon, label)
        self.assertEqual(len(proposed), horizon, label)
        self.assertEqual(len(executed), horizon, label)
        expected, counts, missing = replay(proposed, volumes, cap, quantity)
        self.assertEqual(executed, expected, label)
        self.assertEqual(run['violations'], counts, label)
        self.assertEqual(run['violations']['after_horizon'], 0, label)
        self.assertEqual(run['totalViolations'], sum(counts.values()), label)
        self.assertEqual(run['missingLiquidityBuckets'], missing, label)
        # Participation: every bucket stays within floor(cap * volume); missing liquidity executes nothing.
        for index, (shares, volume) in enumerate(zip(executed, volumes)):
            self.assertIsInstance(shares, int, label)
            self.assertGreaterEqual(shares, 0, (label, index))
            if volume is None:
                self.assertEqual(shares, 0, (label, index))
            else:
                self.assertLessEqual(shares, floor_cap(cap, volume), (label, index))
                self.assertLessEqual(Fraction(shares), cap * volume, (label, index))
        # Quantity: conservation and completion status follow from the executed slices alone.
        filled = sum(executed)
        self.assertLessEqual(filled, quantity, label)
        self.assertEqual(run['filledShares'], filled, label)
        self.assertEqual(run['unfilledShares'], quantity - filled, label)
        self.assertEqual(run['filledShares'] + run['unfilledShares'], quantity, label)
        self.assertEqual(run['quantityResidual'], 0, label)
        self.assertEqual(run['executionStatus'], 'complete' if filled == quantity else 'incomplete_unfilled', label)
        completion = run['completion']
        self.assertEqual(Fraction(int(completion['numerator']), int(completion['denominator'])),
                         Fraction(filled, quantity), label)
        return counts

    def check_case(self, name, config):
        result = train_completion_policy(config)
        cap = Fraction(config['participationCap'])
        quantity, forecast = config['order']['quantity'], config['forecastVolumes']
        slices = [floor_cap(cap, volume) for volume in forecast]
        self.assertEqual(result['modelVersion'], VERSION)
        self.assertEqual(result['routing'], 'not_supported_simulation_only')
        self.assertEqual(result['experimentStatus'], 'not_run')
        self.assertEqual(result['computationStatus'], 'computed_provisional')
        self.assertEqual(result['horizonBuckets'], len(forecast))
        self.assertEqual(result['orderQuantity'], quantity)
        baselines = result['baselineSchedules']
        self.assertEqual(set(baselines), set(BASELINES))
        for schedule in (baselines['twap'], baselines['vwap']):
            self.assertEqual(sum(schedule), quantity)
        self.assertEqual(baselines['arrival_front_loaded'][0], min(quantity, slices[0]))
        totals = dict.fromkeys(VIOLATIONS, 0)
        for partition, key in (('validation', 'validationScenarios'), ('test', 'testScenarios')):
            output, scenarios = result[partition], config[key]
            self.assertEqual(output['scenarioCount'], len(scenarios))
            self.assertEqual([row['scenarioId'] for row in output['records']], [s['id'] for s in scenarios])
            for record, source in zip(output['records'], scenarios):
                volumes = [bucket['marketVolume'] for bucket in source['buckets']]
                runs = record['schedules']
                self.assertEqual(set(runs), set(SCHEDULES))
                learned = runs['learned']['proposedSchedule']
                remaining = quantity
                for index, (proposal, limit) in enumerate(zip(learned, slices)):
                    # The learned proposal never exceeds the forecast cap slice or remaining shares.
                    self.assertGreaterEqual(proposal, 0)
                    self.assertLessEqual(proposal, min(remaining, limit), (name, record['scenarioId'], index))
                    remaining -= runs['learned']['executedSchedule'][index]
                for schedule in SCHEDULES:
                    proposed = learned if schedule == 'learned' else baselines[schedule]
                    label = (name, partition, record['scenarioId'], schedule)
                    counts = self.check_trajectory(label, runs[schedule], proposed, volumes, cap, quantity, forecast)
                    for violation, count in counts.items():
                        totals[violation] += count
            self.assertEqual(output['completeCases'],
                             {schedule: sum(not row['schedules'][schedule]['unfilledShares'] for row in output['records'])
                              for schedule in SCHEDULES})
        return result, totals

    def test_every_held_out_trajectory_respects_limits(self):
        for name, build in CASES.items():
            with self.subTest(case=name):
                _, totals = self.check_case(name, build())
                # Every schedule proposes at most the remaining order, so only the cap clip can fire here; the
                # replay above still checks the other counters equal the producer's.
                self.assertEqual((totals['negative_slice'], totals['exceeds_remaining_quantity'],
                                  totals['after_horizon']), (0, 0, 0))

    def test_liquidity_shock_clips_are_counted_not_accepted(self):
        result, totals = self.check_case('shock', shock_config())
        self.assertGreater(totals['over_participation_cap'], 0)
        drought = result['test']['records'][0]['schedules']
        # floor(0.5 * [4, 2, 6, 3]) = [2, 1, 3, 1]: no schedule can fill more than 7 of 30 shares.
        for schedule in SCHEDULES:
            self.assertLessEqual(drought[schedule]['filledShares'], 7)
            self.assertGreater(drought[schedule]['totalViolations'], 0)
        self.assertEqual(result['test']['completeCases'], dict.fromkeys(SCHEDULES, 0))

    def test_missing_and_zero_liquidity_execute_nothing_in_those_buckets(self):
        result, _ = self.check_case('missing_liquidity', missing_config())
        gap = result['test']['records'][0]['schedules']
        for schedule in SCHEDULES:
            self.assertEqual(gap[schedule]['missingLiquidityBuckets'], 3)
            self.assertEqual(gap[schedule]['executedSchedule'][1:], [0, 0, 0])
            self.assertLessEqual(gap[schedule]['filledShares'], 10)
        result, totals = self.check_case('zero_liquidity', zero_liquidity_config())
        self.assertGreater(totals['over_participation_cap'], 0)
        for record in result['test']['records']:
            for schedule in SCHEDULES:
                run = record['schedules'][schedule]
                self.assertEqual(run['executedSchedule'], [0, 0, 0, 0])
                self.assertEqual((run['filledShares'], run['unfilledShares']), (0, 30))
                self.assertEqual(run['executionStatus'], 'incomplete_unfilled')
        self.assertEqual(result['test']['records'][1]['schedules']['learned']['missingLiquidityBuckets'], 4)

    def test_infeasible_capacity_never_reports_completion(self):
        config = thin_config()
        cap = Fraction(config['participationCap'])
        for key in ('validationScenarios', 'testScenarios'):
            for source in config[key]:
                capacity = sum(floor_cap(cap, bucket['marketVolume']) for bucket in source['buckets']
                               if bucket['marketVolume'] is not None)
                self.assertLess(capacity, config['order']['quantity'])
        result, totals = self.check_case('thin_infeasible', config)
        self.assertGreater(totals['over_participation_cap'], 0)
        for partition in ('validation', 'test'):
            self.assertEqual(result[partition]['completeCases'], dict.fromkeys(SCHEDULES, 0))
        self.assertEqual(result['baselineSchedules']['arrival_front_loaded'], [1, 1, 1])

    def test_proof_request_is_refused_without_schedules(self):
        config = base_config()
        config['requestedAssurance'] = 'proof_required'
        result = train_completion_policy(config)
        self.assertEqual(result['computationStatus'], 'blocked')
        self.assertEqual(result['experimentStatus'], 'not_run')
        self.assertNotIn('validation', result)
        self.assertNotIn('test', result)


if __name__ == '__main__':
    unittest.main()
