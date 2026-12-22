from copy import deepcopy
import unittest

from credit_vintage_admission import audit_credit_vintages
from gefi_quant.cash import NumericalError


def row(key, group, origin, *, default=None, non_default=None, features=None):
    return {'facilityId': key, 'borrowerGroupId': group, 'originatedOn': origin,
            'featuresAvailableOn': features or origin,
            'defaultEvidence': {'defaultOn': default[0], 'availableOn': default[1]} if default else None,
            'nonDefaultEvidence': {'confirmedThrough': non_default[0], 'availableOn': non_default[1]}
            if non_default else None}


def fixture():
    return {'trainingCutoff': '2025-07-01', 'dataAsOf': '2025-12-31', 'horizonMonths': 3,
            'holdoutBorrowerGroupIds': ['held'], 'facilities': [
                row('T', 'train', '2025-01-31', non_default=('2025-04-30', '2025-07-01')),
                row('H', 'held', '2025-07-01', default=('2025-10-01', '2025-10-02')),
                row('Leak-1', 'train', '2025-07-01'),
                row('Leak-2', 'held', '2025-02-01'),
                row('Immature', 'held', '2025-10-01', default=('2025-11-01', '2025-11-02')),
                row('Pending', 'held', '2025-07-02', default=('2025-08-01', '2026-01-01')),
                row('Dup', 'train', '2025-01-01'),
                row('Dup', 'held', '2025-07-01'),
                row('T', 'train', '2025-01-31', features='2025-02-01'),
            ]}


class CreditVintageAdmissionTests(unittest.TestCase):
    def test_group_and_time_separation_preserve_every_source_row(self):
        c = fixture()
        before = deepcopy(c)
        r = audit_credit_vintages(c)
        self.assertEqual(c, before)
        self.assertEqual(r['admittedBorrowerGroups'], {'training': ['train'], 'holdout': ['held']})
        self.assertEqual(r['status'], 'scoring_population_available')
        self.assertEqual([row['status'] for row in r['records']], [
            'observed', 'observed', 'borrower_group_outside_declared_split', 'borrower_group_outside_declared_split',
            'immature_horizon', 'outcome_unavailable_at_cutoff', 'duplicate_facility', 'duplicate_facility',
            'feature_amendment_after_origin',
        ])
        self.assertEqual([row['label'] for row in r['records']], [0, 1] + [None] * 7)
        self.assertEqual(sum(row['sourceRows'] for row in r['byVintage']), 9)
        self.assertEqual(sum(row.get('observed', 0) for row in r['byVintage']), 2)

    def test_training_labels_are_not_backfilled_from_future_receipts(self):
        c = fixture()
        c['facilities'][0]['nonDefaultEvidence']['availableOn'] = '2025-07-02'
        r = audit_credit_vintages(c)
        self.assertIsNone(r['records'][0]['label'])
        self.assertEqual(r['records'][0]['status'], 'outcome_unavailable_at_cutoff')
        self.assertEqual(r['status'], 'inconclusive_empty_split')

    def test_contradictory_default_and_nondefault_receipts_are_refused(self):
        c = fixture()
        c['facilities'][1]['nonDefaultEvidence'] = {'confirmedThrough': '2025-10-01', 'availableOn': '2025-10-04'}
        with self.assertRaisesRegex(NumericalError, 'CONTRADICTORY_OUTCOME_EVIDENCE'):
            audit_credit_vintages(c)
