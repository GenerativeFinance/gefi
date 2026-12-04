import copy
import unittest
from fractions import Fraction as F
from gefi_quant.kyb_source_freshness import assess_source_freshness, evaluate_freshness_cases
from gefi_quant.cash import NumericalError

LEGAL = ['ltd', 'limited', 'gmbh', 'inc', 'co']


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rec(i, name, kind='organisation', reg=None, rid=None, obs='2026-01-01'):
    return {'id': i, 'type': kind, 'name': name, 'jurisdiction': 'J1', 'registry': reg, 'registryId': rid,
            'sourceId': 'src-' + (reg or 'filing'), 'observedDate': obs}


def edge(i, owner, owned, share, obs='2026-01-01'):
    return {'id': i, 'owner': owner, 'owned': owned, 'kind': 'shareholding', 'share': share, 'sourceId': 'src-e',
            'observedDate': obs}


def policy():
    return [{'registry': 'REG1', 'maxAgeDays': 180}, {'registry': 'REG2', 'maxAgeDays': 365},
            {'registry': None, 'maxAgeDays': 90}]


def config(records=None, edges=None, as_of='2026-06-30'):
    # As of 2026-06-30: S age 60 (REG1 <= 180 fresh), H1 age 180 (= max, fresh), H2 age 545 (REG2 > 365, stale),
    # P1 age 29 (unregistered <= 90 fresh), P2 age 121 (> 90 stale), P3 observed after the cutoff (withheld).
    return {'asOfDate': as_of, 'freshnessPolicy': policy(), 'informationCutoff': '2026-06-30',
            'matchRules': {'mergeThreshold': '0.8', 'reviewThreshold': '0.5', 'legalFormTokens': list(LEGAL)},
            'records': records if records is not None else [
                rec('S', 'Subject Holdings Ltd', reg='REG1', rid='S-001', obs='2026-05-01'),
                rec('H1', 'Alpha Holdings Ltd', reg='REG1', rid='A-100', obs='2026-01-01'),
                rec('H2', 'Beta Investments Ltd', reg='REG2', rid='B-200', obs='2025-01-01'),
                rec('P1', 'Jane Roe', kind='person', obs='2026-06-01'),
                rec('P2', 'John Doe', kind='person', obs='2026-03-01'),
                rec('P3', 'Late Person', kind='person', obs='2026-07-05')],
            'ownershipEdges': edges if edges is not None else [
                edge('e1', 'H1', 'S', '0.6'), edge('e3', 'H2', 'S', '0.4'), edge('e4', 'P1', 'H1', '0.5'),
                edge('e5', 'P2', 'H1', '0.5'), edge('e6', 'P1', 'H2', '1')],
            'subject': 'S',
            'beneficialOwnerPolicy': {'policyId': 'synthetic-bo-25', 'jurisdiction': 'J1', 'threshold': '0.25',
                                      'effectiveFrom': '2025-01-01'},
            'requestedAssurance': 'none'}


def guard_config(with_stale_owner=True):
    # S 100% owned by fresh P1. Q (stale person) owns U, which is outside S's chain. O (REG2, stale) claims 40% of S.
    records = [rec('S', 'Subject Holdings Ltd', reg='REG1', rid='S-001', obs='2026-05-01'),
               rec('P1', 'Jane Roe', kind='person', obs='2026-06-01'),
               rec('U', 'Unrelated Ltd', reg='REG1', rid='U-1', obs='2026-05-01'),
               rec('Q', 'Old Person', kind='person', obs='2025-06-01')]
    edges = [edge('e1', 'P1', 'S', '1'), edge('eQ', 'Q', 'U', '1')]
    if with_stale_owner:
        records.append(rec('O', 'Old Owner Ltd', reg='REG2', rid='O-1', obs='2024-01-01'))
        edges.append(edge('eO', 'O', 'S', '0.4'))
    return config(records, edges)


def by_registry(r):
    return {x['registry']: x for x in r['byRegistry']}


class KybSourceFreshnessTests(unittest.TestCase):
    def test_record_ages_and_status_hand_computed(self):
        r = assess_source_freshness(config())
        self.assertEqual(r['modelVersion'], 'kyb-source-freshness-1.0.0')
        self.assertEqual((r['experimentStatus'], r['slice1Version']), ('not_run', 'kyb-graph-1.0.0'))
        recs = {x['recordId']: (x['ageDays'], x['maxAgeDays'], x['status']) for x in r['records']}
        self.assertEqual(recs, {'S': (60, 180, 'fresh'), 'H1': (180, 180, 'fresh'), 'H2': (545, 365, 'stale'),
                                'P1': (29, 90, 'fresh'), 'P2': (121, 90, 'stale'),
                                'P3': (None, 90, 'withheld_after_cutoff')})
        self.assertEqual(r['counts'], {'records': 6, 'fresh': 3, 'stale': 2, 'withheldAfterCutoff': 1,
                                       'excludedEdges': 3, 'relevantExcludedEdges': 3})

    def test_stale_records_excluded_and_exposure_recomputed(self):
        r = assess_source_freshness(config())
        # Edges touching H2 or P2 (e3, e5, e6) are excluded, never treated as current.
        self.assertEqual([(x['edgeId'], x['staleRecords']) for x in r['excludedEdges']],
                         [('e3', ['H2']), ('e5', ['P2']), ('e6', ['H2'])])
        # Baseline (freshness ignored): P1 = 0.6*0.5 + 0.4*1 = 0.7, P2 = 0.3 -> exposure 0, complete.
        self.assertEqual(r['baseline']['coverageStatus'], 'complete')
        self.assertEqual(fr(r['unresolvedExposure']['baselineIgnoringFreshness']), 0)
        # Fresh only: e1 0.6 and e4 0.5 -> P1 = 0.3; exposure 1 - 0.3 = 0.7 (S unattributed 0.4 + H1 0.5*0.6).
        self.assertEqual(fr(r['unresolvedExposure']['freshOnly']), F(7, 10))
        self.assertEqual(fr(r['unresolvedExposure']['freshMinusBaseline']), F(7, 10))
        self.assertEqual(r['coverageStatus'], 'incomplete_unattributed')
        self.assertEqual(r['beneficialOwnerOutcome'], 'identified_coverage_incomplete')
        owners = {o['entityId']: o for o in r['freshAnalysis']['owners']}
        self.assertEqual(set(owners), {'H1', 'P1'})
        self.assertEqual(fr(owners['P1']['effectiveOwnership']), F(3, 10))

    def test_freshness_and_coverage_by_registry(self):
        g = by_registry(assess_source_freshness(config()))
        self.assertEqual(list(g), [None, 'REG1', 'REG2'])
        self.assertEqual((g['REG1']['fresh'], g['REG1']['stale'], fr(g['REG1']['freshShare'])), (2, 0, 1))
        self.assertEqual((g['REG1']['oldestAgeDays'], g['REG1']['newestAgeDays'], g['REG1']['excludedEdges']), (180, 60, 0))
        self.assertEqual((g['REG2']['staleRecordIds'], fr(g['REG2']['freshShare']), g['REG2']['excludedEdges']),
                         (['H2'], 0, 2))
        # Unregistered: P1 fresh, P2 stale, P3 withheld -> fresh share 1/2 (withheld not in the denominator).
        n = g[None]
        self.assertEqual((n['records'], n['fresh'], n['stale'], n['withheldAfterCutoff']), (3, 1, 1, 1))
        self.assertEqual((fr(n['freshShare']), n['oldestAgeDays'], n['newestAgeDays']), (F(1, 2), 121, 29))
        # Coverage: subject-chain records (baseline S and its owners) that are fresh.
        self.assertEqual((g['REG1']['subjectChainRecords'], fr(g['REG1']['subjectChainFreshShare'])), (2, 1))
        self.assertEqual((g['REG2']['subjectChainRecords'], fr(g['REG2']['subjectChainFreshShare'])), (1, 0))
        self.assertEqual((n['subjectChainRecords'], fr(n['subjectChainFreshShare'])), (2, F(1, 2)))

    def test_stale_exclusion_never_produces_a_clean_result(self):
        r = assess_source_freshness(guard_config())
        # Baseline: S incoming 1 + 0.4 = 1.4 -> unsupported. Fresh-only arithmetic: S 100% P1, exposure 0 ...
        self.assertEqual(r['baseline']['coverageStatus'], 'unsupported_ownership_total')
        self.assertEqual(r['freshAnalysis']['coverageStatus'], 'complete')
        self.assertEqual(fr(r['unresolvedExposure']['freshOnly']), 0)
        self.assertIsNone(r['unresolvedExposure']['freshMinusBaseline'])
        # ... but the stale O -> S edge pointed into the subject chain, so the result is never reported as clean.
        self.assertTrue(r['staleGuardApplied'])
        self.assertEqual(r['coverageStatus'], 'incomplete_stale_evidence_excluded')
        self.assertEqual(r['beneficialOwnerOutcome'], 'identified_coverage_incomplete')
        excluded = {x['edgeId']: x['relevantToSubjectChain'] for x in r['excludedEdges']}
        self.assertEqual(excluded, {'eO': True, 'eQ': False})

    def test_irrelevant_stale_exclusion_keeps_complete_coverage(self):
        r = assess_source_freshness(guard_config(with_stale_owner=False))
        # Q -> U is outside S's chain: excluded and reported, but coverage of S stays complete.
        self.assertFalse(r['staleGuardApplied'])
        self.assertEqual([x['edgeId'] for x in r['excludedEdges']], ['eQ'])
        self.assertEqual((r['coverageStatus'], r['beneficialOwnerOutcome']), ('complete', 'identified'))

    def test_stale_subject_is_undetermined(self):
        c = config()
        c['records'][0]['observedDate'] = '2025-12-31'  # age 181 > 180
        r = assess_source_freshness(c)
        self.assertEqual((r['coverageStatus'], r['beneficialOwnerOutcome']), ('undetermined_subject_stale', 'undetermined'))
        self.assertIsNone(r['unresolvedExposure']['freshOnly'])
        self.assertIsNone(r['freshAnalysis'])

    def test_later_as_of_date_ages_records(self):
        r = assess_source_freshness(config(as_of='2026-07-01'))
        # One day later H1 is 181 days old (> 180): stale, so e1 and e4 are excluded too and S has no fresh owner.
        self.assertEqual({x['recordId']: x['status'] for x in r['records']}['H1'], 'stale')
        self.assertEqual(fr(r['unresolvedExposure']['freshOnly']), 1)

    def test_errors(self):
        for change, code in ((lambda c: c.update(freshnessPolicy=policy()[:1] + policy()[2:]), 'MISSING_FRESHNESS_POLICY'),
                             (lambda c: c['freshnessPolicy'].append({'registry': 'REG1', 'maxAgeDays': 5}),
                              'DUPLICATE_FRESHNESS_POLICY'),
                             (lambda c: c.update(asOfDate='2026-06-29'), 'AS_OF_BEFORE_CUTOFF'),
                             (lambda c: c['freshnessPolicy'][0].update(maxAgeDays=-1), 'INVALID_INTEGER'),
                             (lambda c: c.update(freshnessPolicy=[]), 'FRESHNESS_POLICY_COUNT'),
                             (lambda c: c.update(asOfDate='2026-02-30'), 'INVALID_DATE'),
                             (lambda c: c['ownershipEdges'].append(edge('e9', 'ZZ', 'S', '0.1')), 'UNKNOWN_RECORD'),
                             (lambda c: c.update(extra=1), 'INPUT_FIELDS')):
            c = config()
            change(c)
            with self.assertRaises(NumericalError) as e:
                assess_source_freshness(c)
            self.assertEqual(e.exception.code, code)

    def test_evaluation_against_labels_with_freshness_ignoring_baseline(self):
        def case(cid, analysis, clean, labelled='2026-06-30'):
            return {'caseId': cid, 'analysis': analysis,
                    'label': {'cleanCoverage': clean, 'labelledDate': labelled, 'reviewerId': 'rev-1'}}
        c = {'cases': [case('C1', config(), False), case('C2', guard_config(), False),
                       case('C3', guard_config(with_stale_owner=False), True),
                       case('C4', config(), True, labelled='2026-07-01')], 'requestedAssurance': 'none'}
        r = evaluate_freshness_cases(c)
        self.assertEqual((r['scoredCases'], r['withheldLabelCaseIds']), (3, ['C4']))
        # Model: C1 not clean, C2 not clean (guard), C3 clean -> 3/3 agree, no false clean.
        self.assertEqual((fr(r['model']['agreementRate']), r['model']['falseClean']), (1, 0))
        # Baseline: C1 clean (stale owners counted as current) -> false clean; 2/3 agree, false-clean rate 1/2.
        self.assertEqual(fr(r['baseline']['agreementRate']), F(2, 3))
        self.assertEqual((r['baseline']['falseClean'], fr(r['baseline']['falseCleanRateOnLabelledNotClean'])),
                         (1, F(1, 2)))
        pooled = {x['registry']: x for x in r['freshnessByRegistryPooled']}
        # REG2 over all four cases: H2 stale in C1 and C4, O stale in C2 -> 0 fresh, 3 stale.
        self.assertEqual((pooled['REG2']['fresh'], pooled['REG2']['stale'], fr(pooled['REG2']['freshShare'])), (0, 3, 0))
        with self.assertRaises(NumericalError) as e:
            evaluate_freshness_cases({'cases': [case('C1', config(), False), case('C1', config(), False)],
                                      'requestedAssurance': 'none'})
        self.assertEqual(e.exception.code, 'DUPLICATE_CASE_ID')

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = assess_source_freshness(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        r = evaluate_freshness_cases({'cases': [], 'requestedAssurance': 'proof_required'})
        self.assertEqual((r['computationStatus'], r['assurance']), ('blocked', 'unsupported_complete_workload'))

    def test_inputs_not_mutated_and_order_independent(self):
        c = config()
        c0 = copy.deepcopy(c)
        r = assess_source_freshness(c)
        self.assertEqual(c, c0)
        c2 = copy.deepcopy(c)
        c2['records'].reverse()
        c2['ownershipEdges'].reverse()
        c2['freshnessPolicy'].reverse()
        r2 = assess_source_freshness(c2)
        drop = ('configurationSha256',)
        self.assertEqual({k: v for k, v in r2.items() if k not in drop}, {k: v for k, v in r.items() if k not in drop})
        self.assertIn('notClaimed', r)


if __name__ == '__main__':
    unittest.main()
