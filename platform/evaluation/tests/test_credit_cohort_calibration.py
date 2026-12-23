"""Hand arithmetic for the cohort calibration readback (#1561)."""
from copy import deepcopy
from fractions import Fraction
import unittest

from credit_calibration_experiment import wilson
from credit_cohort_calibration import MEASURE, cohort_calibration, wilson_contains
from gefi_quant.cash import NumericalError


def facility(key, group, origin, default):
    evidence = {'defaultOn': default, 'availableOn': default} if default else None
    survived = None if default else {'confirmedThrough': '2025-12-31', 'availableOn': '2025-12-31'}
    return {'facilityId': key, 'borrowerGroupId': group, 'originatedOn': origin, 'featuresAvailableOn': origin,
            'defaultEvidence': evidence, 'nonDefaultEvidence': survived}


def fixture(holdout=100, defaults=20, probability='0.2'):
    """20 training loans with 2 defaults, then one January 2025 cohort with one loan per borrower."""
    train = [facility(f'T{i}', f'train{i}', '2024-01-01', '2024-02-01' if i < 2 else None) for i in range(20)]
    for row in train:
        if row['nonDefaultEvidence']:
            row['nonDefaultEvidence'] = {'confirmedThrough': '2024-12-31', 'availableOn': '2024-12-31'}
    held = [facility(f'H{i}', f'held{i}', '2025-01-01', '2025-02-01' if i < defaults else None) for i in range(holdout)]
    return {'population': {'trainingCutoff': '2025-01-01', 'dataAsOf': '2025-12-31', 'horizonMonths': 6,
                           'holdoutBorrowerGroupIds': [f'held{i}' for i in range(holdout)], 'facilities': [*train, *held]},
            'predictions': [{'facilityId': f'H{i}', 'measure': MEASURE, 'horizonMonths': 6, 'probability': probability} for i in range(holdout)],
            'acceptance': {'minimumBorrowerGroups': 30, 'minimumOutcomeCompletenessPpm': 950_000, 'registeredBeforeScoring': True}}


def value(ratio):
    return Fraction(int(ratio['numerator']), int(ratio['denominator']))


class CohortCalibrationTests(unittest.TestCase):
    def test_sample_size_rates_and_baseline(self):
        result = cohort_calibration(fixture())
        [cohort] = result['cohorts']
        self.assertEqual((cohort['labels'], cohort['defaults'], cohort['borrowerGroups'], cohort['sourceRows']), (100, 20, 100, 100))
        self.assertEqual(value(cohort['observedRate']), Fraction(1, 5))
        # Constant 20%: 0.2 * 0.8 = 0.16. Baseline 2/20 = 10%: 0.2 * 0.81 + 0.8 * 0.01 = 0.17.
        self.assertEqual((value(cohort['brier']), value(cohort['baselineBrier']), value(cohort['brierImprovement'])),
                         (Fraction(4, 25), Fraction(17, 100), Fraction(1, 100)))
        self.assertEqual((cohort['verdict'], result['status']), ('not_rejected', 'not_rejected'))

    def test_interval_agrees_with_the_existing_float_reference(self):
        for holdout, defaults in ((100, 20), (40, 0), (40, 40), (31, 1)):
            [cohort] = cohort_calibration(fixture(holdout, defaults))['cohorts']
            for bound, expected in zip(('lower', 'upper'), wilson(defaults, holdout)):
                self.assertAlmostEqual(float(cohort['wilson95'][bound]), expected, places=11)

    def test_rejection_at_the_interval_edge(self):
        lower, upper = wilson(20, 100)
        for probability, verdict in ((lower - 1e-9, 'calibration_rejected'), (lower + 1e-9, 'not_rejected'),
                                     (upper - 1e-9, 'not_rejected'), (upper + 1e-9, 'calibration_rejected')):
            with self.subTest(probability=probability):
                result = cohort_calibration(fixture(probability=f'{probability:.12f}'))
                self.assertEqual((result['cohorts'][0]['verdict'], result['status']), (verdict, verdict))
        self.assertTrue(wilson_contains(0, 40, Fraction(0)))
        self.assertFalse(wilson_contains(39, 40, Fraction(1)))

    def test_sparse_cohort_is_inconclusive_even_when_far_off(self):
        for holdout, verdict in ((29, 'inconclusive'), (30, 'calibration_rejected')):
            result = cohort_calibration(fixture(holdout, 0, '0.9'))
            self.assertEqual((result['cohorts'][0]['verdict'], result['status']), (verdict, verdict))
        self.assertEqual(cohort_calibration(fixture(29, 0, '0.9'))['cohorts'][0]['inconclusiveReasons'], ['too_few_borrower_groups'])

    def test_pending_outcomes_stay_in_the_denominator(self):
        for pending, verdict in ((5, 'not_rejected'), (6, 'inconclusive')):
            config = fixture()
            # Late publication, not absence of default: 95 of 100 known meets the 95% floor and 94 does not.
            for row in config['population']['facilities'][-pending:]:
                row['nonDefaultEvidence']['availableOn'] = '2026-01-01'
            [cohort] = cohort_calibration(config)['cohorts']
            self.assertEqual((cohort['sourceRows'], cohort['labels'], cohort['withheld']),
                             (100, 100 - pending, {'outcome_unavailable_at_cutoff': pending}))
            self.assertEqual(cohort['verdict'], verdict)

    def test_immature_cohort_has_no_rate_and_keeps_the_result_open(self):
        config = fixture()
        config['population']['facilities'].append(facility('Late', 'held0', '2025-08-01', '2025-09-01'))
        result = cohort_calibration(config)
        late = result['cohorts'][1]
        self.assertEqual((late['vintage'], late['labels'], late['verdict']), ('2025-08', 0, 'inconclusive'))
        self.assertNotIn('observedRate', late)
        self.assertEqual((result['cohorts'][0]['verdict'], result['status']), ('not_rejected', 'inconclusive'))

    def test_repeated_borrowers_do_not_add_evidence(self):
        config = fixture()
        for i, row in enumerate(config['population']['facilities'][20:]):
            row['borrowerGroupId'] = f'held{i // 2}'
        [cohort] = cohort_calibration(config)['cohorts']
        self.assertEqual((cohort['labels'], cohort['borrowerGroups'], cohort['inconclusiveReasons']), (100, 50, ['several_loans_per_borrower']))

    def test_no_training_labels_leaves_no_baseline(self):
        config = fixture()
        config['population']['facilities'] = config['population']['facilities'][20:]
        result = cohort_calibration(config)
        self.assertIsNone(result['baseline']['rate'])
        self.assertEqual(result['cohorts'][0]['inconclusiveReasons'], ['no_training_baseline'])

    def test_outcomes_published_after_the_cutoff_change_nothing(self):
        config, future = fixture(), None
        config['population']['facilities'][-1]['nonDefaultEvidence']['availableOn'] = '2026-01-01'
        future = deepcopy(config)
        future['population']['facilities'][-1].update(nonDefaultEvidence=None, defaultEvidence={'defaultOn': '2025-03-01', 'availableOn': '2026-01-01'})
        self.assertEqual(cohort_calibration(config), cohort_calibration(future))

    def test_refusals(self):
        def change(path, new):
            config = fixture()
            target = config
            for part in path[:-1]:
                target = target[part]
            target[path[-1]] = new
            return config
        for config, code in (
            (change(('predictions', 0, 'measure'), 'pd'), 'AMBIGUOUS_PROBABILITY'),
            (change(('predictions', 0, 'horizonMonths'), 12), 'AMBIGUOUS_PROBABILITY'),
            (change(('predictions', 1, 'facilityId'), 'H0'), 'DUPLICATE_PREDICTION'),
            (change(('predictions', 0, 'facilityId'), 'other'), 'PREDICTION_MISSING'),
            (change(('predictions', 0, 'probability'), '1.1'), 'DECIMAL_RANGE'),
            (change(('acceptance', 'registeredBeforeScoring'), False), 'ACCEPTANCE_NOT_REGISTERED'),
            (change(('acceptance', 'minimumBorrowerGroups'), 0), 'INVALID_INTEGER'),
            (change(('acceptance', 'threshold'), 1), 'INPUT_FIELDS'),
        ):
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                cohort_calibration(config)


if __name__ == '__main__':
    unittest.main()
