import unittest

from credit_outcome_validation import competing_exits, dated_workout
from gefi_quant.cash import NumericalError


def cohort():
    loans = []
    for i in range(100):
        event = (('prepay', '2025-02-01') if i < 50 else ('default', '2025-03-01') if i < 70 else None)
        loans.append({'loanId': f'loan-{i}', 'followUpThrough': '2025-06-30',
                      'followUpAvailableOn': '2025-07-01',
                      'firstExit': dict(kind=event[0], eventOn=event[1], availableOn=event[1]) if event else None})
    return dict(origin='2025-01-01', horizonEnd='2025-06-30', dataAsOf='2025-07-01', loans=loans)


def workout():
    return dict(currency='USD', minorDigits=2, exposureAtDefaultMinor='10000', defaultOn='2024-01-01',
                asOf='2025-03-01', annualRate='0.10',
                entries=[
                    dict(id='recovery', kind='recovery', cashOn='2024-12-31', availableOn='2025-01-02', amountMinor='6600'),
                    dict(id='cost', kind='expense', cashOn='2024-01-01', availableOn='2024-01-01', amountMinor='1000'),
                ],
                resolution=dict(resolvedOn='2025-01-03', availableOn='2025-01-04'))


def exact(n, d=1):
    return {'numerator': str(n), 'denominator': str(d)}


class CreditOutcomeTests(unittest.TestCase):
    def test_observed_incidence_and_hypothetical_net_default_use_different_risk_sets(self):
        result = competing_exits(cohort())
        self.assertEqual((result['denominator'], result['defaults'], result['prepayments'],
                          result['activeAtHorizon'], result['unknownAtHorizon']), (100, 20, 50, 30, 0))
        self.assertEqual(result['observedDefaultIncidence'], exact(1, 5))
        self.assertEqual(result['hypotheticalNetDefaultUnderPrepaymentCensoring'], exact(2, 5))
        self.assertEqual([row['atRisk'] for row in result['riskSets']], [100, 50, 30])

    def test_censoring_and_unmatured_vintage_withhold_rates(self):
        c = cohort()
        c['loans'][-1]['followUpAvailableOn'] = '2025-07-02'
        result = competing_exits(c)
        self.assertEqual((result['denominator'], result['unknownAtHorizon']), (100, 1))
        self.assertIsNone(result['observedDefaultIncidence'])
        self.assertIsNone(result['hypotheticalNetDefaultUnderPrepaymentCensoring'])
        c['dataAsOf'] = '2025-06-29'
        with self.assertRaisesRegex(NumericalError, 'VINTAGE_NOT_MATURE'):
            competing_exits(c)

    def test_ambiguous_probability_and_duplicate_facility_are_refused(self):
        c = cohort()
        c['loans'][0]['probability'] = '0.2'
        with self.assertRaisesRegex(NumericalError, 'INPUT_FIELDS: loans.0'):
            competing_exits(c)
        del c['loans'][0]['probability']
        c['loans'][1]['loanId'] = c['loans'][0]['loanId']
        with self.assertRaisesRegex(NumericalError, 'DUPLICATE_LOAN'):
            competing_exits(c)

    def test_discounted_cash_and_losses_reconcile_exactly(self):
        c = workout()
        delayed = dated_workout(c)
        self.assertEqual(delayed['included'][0]['presentValueMinor'], exact(6000))
        self.assertEqual(delayed['netPresentRecoveryMinor'], exact(5000))
        self.assertEqual(delayed['realizedLossMinor'], exact(5000))
        self.assertEqual(delayed['realizedLgd'], exact(1, 2))
        c['entries'][0]['cashOn'] = '2024-01-01'
        immediate = dated_workout(c)
        self.assertEqual(immediate['netPresentRecoveryMinor'], exact(5600))
        self.assertEqual(immediate['realizedLossMinor'], exact(4400))

    def test_unavailable_receipt_and_resolution_are_neither_loss_nor_cure(self):
        c = workout()
        c['asOf'] = '2024-12-31'
        result = dated_workout(c)
        self.assertEqual(result['excludedEntryIds'], ['recovery'])
        self.assertEqual(result['netPresentRecoveryMinor'], exact(-1000))
        self.assertEqual(result['workoutStatus'], 'unresolved')
        self.assertIsNone(result['realizedLossMinor'])
        self.assertIsNone(result['realizedLgd'])
        c['asOf'] = '2025-03-01'
        c['resolution'] = None
        self.assertEqual(dated_workout(c)['workoutStatus'], 'unresolved')

    def test_duplicate_and_cross_timeline_cash_are_rejected(self):
        c = workout()
        c['entries'].append(c['entries'][0].copy())
        with self.assertRaisesRegex(NumericalError, 'DUPLICATE_WORKOUT_CASH'):
            dated_workout(c)
        c = workout()
        c['entries'][0]['availableOn'] = '2024-12-30'
        with self.assertRaisesRegex(NumericalError, 'WORKOUT_CASH_SCOPE'):
            dated_workout(c)
