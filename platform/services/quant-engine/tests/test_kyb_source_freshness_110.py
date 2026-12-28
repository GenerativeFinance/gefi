"""GF-M15 source freshness 1.1.0: dropping a stale record must not make coverage look complete (#128)."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.kyb_source_freshness import assess_source_freshness, evaluate_freshness_cases
from gefi_quant.kyb_source_freshness_110 import assess_source_freshness_110, evaluate_freshness_cases_110

DECLARATIONS = Path(__file__).resolve().parents[1] / 'declarations'


def stored(name):
    return json.loads((DECLARATIONS / f'{name}-example.json').read_text())['input']


def record(i, name, registry=None, number=None, date='2026-02-01', kind='organisation'):
    return {'id': i, 'type': kind, 'name': name, 'jurisdiction': 'SYN', 'registry': registry, 'registryId': number,
            'sourceId': 'source-1', 'observedDate': date}


def blocked_by_a_stale_record():
    """A owns S. P owns B. A and B share a name, but the stale record AR gives A another registry number than B."""
    value = stored('kyb-source-freshness-assessment-1.0.0')
    value['records'] = [record('S', 'Subject'), record('A', 'Holding'), record('AR', 'Holding', 'REG', '1', '2025-01-01'),
                        record('B', 'Holding', 'REG', '2'), record('P', 'Person', kind='person')]
    edge = value['ownershipEdges'][0]
    value['ownershipEdges'] = [{**edge, 'id': 'e1', 'owner': 'A', 'owned': 'S', 'share': '1'},
                               {**edge, 'id': 'e2', 'owner': 'P', 'owned': 'B', 'share': '1'}]
    return value


def same(new, old, *changed):
    skip = {'modelVersion', 'rules', 'mergesAfterStaleRemoval', *changed}
    return {k: v for k, v in new.items() if k not in skip} == {k: v for k, v in old.items() if k not in skip}


class AssessmentTests(unittest.TestCase):
    def test_the_merge_is_listed_and_coverage_stays_incomplete(self):
        value = blocked_by_a_stale_record()
        old, new = assess_source_freshness(deepcopy(value)), assess_source_freshness_110(deepcopy(value))
        self.assertEqual((old['coverageStatus'], old['beneficialOwnerOutcome'], old['staleGuardApplied']), ('complete', 'identified', False))
        self.assertEqual((new['coverageStatus'], new['beneficialOwnerOutcome'], new['staleGuardApplied']),
                         ('incomplete_stale_evidence_excluded', 'identified_coverage_incomplete', True))
        self.assertEqual(new['mergesAfterStaleRemoval'],
                         [{'entityId': 'A', 'memberRecordIds': ['A', 'B'], 'baselineEntityIds': ['A', 'B'], 'onSubjectChain': True}])
        self.assertEqual(new['modelVersion'], 'kyb-source-freshness-1.1.0')
        self.assertTrue(same(new, old, 'coverageStatus', 'beneficialOwnerOutcome', 'staleGuardApplied'))

    def test_no_owner_above_the_threshold_becomes_undetermined(self):
        value = blocked_by_a_stale_record()
        # Five people own 20% each. No one reaches the policy threshold of 25%.
        value['records'][-1:] = [record(f'P{i}', f'Person {n}', kind='person') for i, n in enumerate(('Ash', 'Birch', 'Cedar', 'Oak', 'Yew'))]
        value['ownershipEdges'][1:] = [{**value['ownershipEdges'][1], 'id': f'p{i}', 'owner': f'P{i}', 'share': '0.2'} for i in range(5)]
        value['beneficialOwnerPolicy']['threshold'] = '0.25'
        self.assertEqual(assess_source_freshness(deepcopy(value))['beneficialOwnerOutcome'], 'none_at_threshold_coverage_complete')
        self.assertEqual(assess_source_freshness_110(value)['beneficialOwnerOutcome'], 'undetermined')

    def test_a_merge_away_from_the_subject_is_listed_but_changes_nothing(self):
        value = blocked_by_a_stale_record()
        value['ownershipEdges'] = [{**value['ownershipEdges'][0], 'owner': 'P'}]
        old, new = assess_source_freshness(deepcopy(value)), assess_source_freshness_110(deepcopy(value))
        self.assertEqual([m['onSubjectChain'] for m in new['mergesAfterStaleRemoval']], [False])
        self.assertEqual(new['coverageStatus'], 'complete')
        self.assertTrue(same(new, old))

    def test_a_merge_of_the_subject_itself_counts(self):
        value = blocked_by_a_stale_record()
        value['subject'] = 'A'  # P owns B, which becomes the same entity as A once AR is dropped
        old, new = assess_source_freshness(deepcopy(value)), assess_source_freshness_110(deepcopy(value))
        self.assertEqual((old['baseline']['coverageStatus'], old['coverageStatus']), ('incomplete_unattributed', 'complete'))
        self.assertEqual((new['coverageStatus'], new['staleGuardApplied']), ('incomplete_stale_evidence_excluded', True))

    def test_a_fresh_conflicting_record_still_keeps_them_apart(self):
        value = blocked_by_a_stale_record()
        value['records'][2]['observedDate'] = '2026-02-01'
        new = assess_source_freshness_110(deepcopy(value))
        self.assertEqual(new['mergesAfterStaleRemoval'], [])
        self.assertTrue(same(new, assess_source_freshness(value)))

    def test_other_inputs_give_the_1_0_0_result(self):
        value = stored('kyb-source-freshness-assessment-1.0.0')
        for edit in (lambda v: None, lambda v: v.update(asOfDate='2030-01-01'), lambda v: v.update(requestedAssurance='proof_required')):
            case = deepcopy(value)
            edit(case)
            self.assertTrue(same(assess_source_freshness_110(deepcopy(case)), assess_source_freshness(case)))


class CasesTests(unittest.TestCase):
    def test_the_false_clean_call_is_gone(self):
        value = stored('kyb-source-freshness-cases-1.0.0')
        first = value['cases'][0]
        value['cases'] = [{**first, 'caseId': 'blocked', 'analysis': blocked_by_a_stale_record(),
                           'label': {**first['label'], 'cleanCoverage': False, 'labelledDate': blocked_by_a_stale_record()['asOfDate']}}]
        old, new = evaluate_freshness_cases(deepcopy(value)), evaluate_freshness_cases_110(deepcopy(value))
        one, none = {'numerator': '1', 'denominator': '1'}, {'numerator': '0', 'denominator': '1'}
        self.assertEqual(old['model'], {'agreement': 0, 'agreementRate': none, 'falseClean': 1, 'falseCleanRateOnLabelledNotClean': one, 'predictedClean': 1})
        self.assertEqual(new['model'], {'agreement': 1, 'agreementRate': one, 'falseClean': 0, 'falseCleanRateOnLabelledNotClean': none, 'predictedClean': 0})
        self.assertEqual({k: new['cases'][0][k] for k in ('predictedClean', 'coverageStatus', 'staleGuardApplied')},
                         {'predictedClean': False, 'coverageStatus': 'incomplete_stale_evidence_excluded', 'staleGuardApplied': True})
        self.assertTrue(same(new, old, 'cases', 'model'))

    def test_other_cases_give_the_1_0_0_result(self):
        value = stored('kyb-source-freshness-cases-1.0.0')
        self.assertTrue(same(evaluate_freshness_cases_110(deepcopy(value)), evaluate_freshness_cases(deepcopy(value))))
        value['requestedAssurance'] = 'proof_required'
        self.assertEqual(evaluate_freshness_cases_110(value)['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
