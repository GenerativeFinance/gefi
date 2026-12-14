from copy import deepcopy
from fractions import Fraction
import unittest

from gefi_quant.execution_completion_policy import train_completion_policy
from gefi_quant.reference_common import NumericalError


def scenario(id_, first, last, volume, family='linear'):
    return {'id': id_, 'temporaryImpact': '0', 'permanentImpact': '0', 'impactFamily': family, 'buckets': [
        {'bucket': 0, 'marketVolume': volume, 'midPriceMinor': str(first)},
        {'bucket': 1, 'marketVolume': 10, 'midPriceMinor': str(last)},
    ]}


def worked_input():
    return {
        'order': {'side': 'buy', 'quantity': 10, 'arrivalPriceMinor': '100', 'currency': 'USD', 'minorDigits': 2},
        'participationCap': '0.5', 'forecastVolumes': [20, 10], 'requestedAssurance': 'none',
        'completionPenaltyBps': '5000',
        'trainScenarios': [scenario('synthetic-fit', 100, 80, 20)],
        'validationScenarios': [scenario('synthetic-validation', 101, 81, 20)],
        'testScenarios': [scenario('synthetic-test', 110, 80, 4, 'square_root')],
        'learning': {'seed': '17', 'episodes': 20, 'learningRate': '1', 'epsilon': '1', 'remainingBins': 1,
                     'actionGrid': ['0', '1'], 'curveChunk': 20},
    }


def exact(row):
    return Fraction(int(row['numerator']), int(row['denominator']))


class CompletionObjectiveTests(unittest.TestCase):
    def test_terminal_penalty_changes_trained_action_in_hand_case(self):
        config = worked_input()
        config['completionPenaltyBps'] = '0'
        unpenalized = train_completion_policy(config)
        self.assertEqual(unpenalized['training']['rows'][0]['values'], [2000, 0])
        self.assertEqual(unpenalized['training']['rows'][0]['greedyAction'], '0')
        config['completionPenaltyBps'] = '5000'
        penalized = train_completion_policy(config)
        row = penalized['training']['rows'][0]
        self.assertEqual(row['values'], [-500, 0])
        self.assertEqual(row['greedyAction'], '1')
        self.assertTrue(all(row['visits']))
        self.assertEqual(penalized['training']['decisionSteps'], 20)
        self.assertEqual(exact(penalized['training']['curve'][0]['meanRewardBps']),
                         Fraction(-500 * row['visits'][0], 20))

    def test_test_replay_reconciles_partial_fill_and_same_reward(self):
        result = train_completion_policy(worked_input())
        test = result['test']
        learned = test['records'][0]['schedules']['learned']
        self.assertEqual(learned['executedSchedule'], [2, 5])
        self.assertEqual(learned['unfilledShares'], 3)
        self.assertEqual(exact(learned['totalShortfallMinor']), -140)
        self.assertEqual(exact(learned['completionPenaltyMinor']), 150)
        self.assertEqual(exact(learned['penalizedCostBps']), 100)
        self.assertEqual(exact(learned['rewardBps']), -100)
        self.assertEqual(test['scenarioCount'], 1)
        self.assertEqual(test['completeCases']['learned'], 0)
        for name, difference in test['meanPairedPenalizedCostDifferenceBps'].items():
            self.assertEqual(exact(difference), 100 - exact(test['records'][0]['schedules'][name]['penalizedCostBps']))
        self.assertEqual(result['validation']['completeCases']['learned'], 1)

    def test_validation_and_test_paths_never_affect_fit_or_other_partition(self):
        config = worked_input()
        baseline = train_completion_policy(config)
        original = deepcopy(config)
        revised = deepcopy(config)
        revised['testScenarios'][0]['buckets'][0]['midPriceMinor'] = '200'
        changed = train_completion_policy(revised)
        self.assertEqual(baseline['training'], changed['training'])
        self.assertEqual(baseline['validation'], changed['validation'])
        self.assertNotEqual(baseline['test'], changed['test'])
        revised = deepcopy(config)
        revised['validationScenarios'][0]['buckets'][0]['midPriceMinor'] = '800'
        changed = train_completion_policy(revised)
        self.assertEqual(baseline['training'], changed['training'])
        self.assertEqual(baseline['test'], changed['test'])
        self.assertNotEqual(baseline['validation'], changed['validation'])
        self.assertEqual(baseline['training']['scenarioAccess'], {'synthetic-fit': 20})
        self.assertEqual(baseline['validation']['scenarioAccess'], {'synthetic-validation': 4})
        self.assertEqual(baseline['test']['scenarioAccess'], {'synthetic-test': 4})
        self.assertEqual(config, original)

    def test_refuses_cross_split_reuse_even_after_impact_and_id_change(self):
        config = worked_input()
        config['testScenarios'][0]['buckets'] = deepcopy(config['trainScenarios'][0]['buckets'])
        config['testScenarios'][0]['temporaryImpact'] = '0.1'
        with self.assertRaisesRegex(NumericalError, 'MARKET_PATH_SPLIT_OVERLAP'):
            train_completion_policy(config)
        config = worked_input()
        config['validationScenarios'][0]['id'] = config['testScenarios'][0]['id']
        with self.assertRaisesRegex(NumericalError, 'DUPLICATE_SCENARIO_ID'):
            train_completion_policy(config)

    def test_seed_is_exact_string_and_other_declared_bounds_hold(self):
        config = worked_input()
        seed = str(2**64 - 1)
        config['learning']['seed'] = seed
        first = train_completion_policy(config)
        self.assertEqual(first['training']['seed'], seed)
        self.assertEqual(first, train_completion_policy(config))
        for candidate in ('00', str(2**64), 17):
            config['learning']['seed'] = candidate
            with self.assertRaisesRegex(NumericalError, 'INVALID_SEED'):
                train_completion_policy(config)
        config['learning']['seed'] = '17'
        config['completionPenaltyBps'] = '-1'
        with self.assertRaisesRegex(NumericalError, 'BPS_RANGE'):
            train_completion_policy(config)
