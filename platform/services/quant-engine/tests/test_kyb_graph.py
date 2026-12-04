import copy
import unittest
from fractions import Fraction as F
from gefi_quant.kyb_graph import analyse_kyb_graph, evaluate_entity_matching, normalise_name, normalise_identifier
from gefi_quant.cash import NumericalError

LEGAL = ['ltd', 'limited', 'gmbh', 'inc', 'co']


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rec(i, name, kind='organisation', jur='J1', reg=None, rid=None, src='regA', obs='2026-01-01'):
    return {'id': i, 'type': kind, 'name': name, 'jurisdiction': jur, 'registry': reg, 'registryId': rid,
            'sourceId': src, 'observedDate': obs}


def edge(i, owner, owned, share, kind='shareholding', src='regA', obs='2026-01-01'):
    return {'id': i, 'owner': owner, 'owned': owned, 'kind': kind, 'share': share, 'sourceId': src, 'observedDate': obs}


def rules(merge='0.8', review='0.5', legal=None):
    return {'mergeThreshold': merge, 'reviewThreshold': review,
            'legalFormTokens': list(LEGAL if legal is None else legal)}


def config(records=None, edges=None, subject='S'):
    return {'informationCutoff': '2026-06-30', 'matchRules': rules(),
            'records': records if records is not None else [
                rec('S', 'Subject Holdings Ltd', reg='REG1', rid='S-001'),
                rec('H1', 'Alpha Holdings Limited', reg='REG1', rid='A-100'),
                rec('H1b', 'ALPHA HOLDINGS LTD.', reg='REG1', rid='a 100', src='filingB'),
                rec('H2', 'Beta Investments Ltd'),
                rec('P1', 'Jane Roe', kind='person'), rec('P2', 'John Doe', kind='person')],
            'ownershipEdges': edges if edges is not None else [
                edge('e1', 'H1', 'S', '0.6'), edge('e2', 'H1b', 'S', '0.6', src='filingB'),
                edge('e3', 'H2', 'S', '0.3'), edge('e4', 'P1', 'H1', '0.5'), edge('e5', 'P2', 'H1b', '0.5'),
                edge('e6', 'P1', 'H2', '1')],
            'subject': subject,
            'beneficialOwnerPolicy': {'policyId': 'synthetic-bo-25', 'jurisdiction': 'J1', 'threshold': '0.25',
                                      'effectiveFrom': '2025-01-01'},
            'requestedAssurance': 'none'}


def owner(r, entity):
    return next(o for o in r['owners'] if o['entityId'] == entity)


class KybGraphTests(unittest.TestCase):
    def test_normalisation_rules(self):
        # Accents dropped, casefolded, "&" -> and, dots deleted, legal forms dropped.
        self.assertEqual(normalise_name('Société Générale & Cie S.A.', frozenset(['sa'])),
                         ('societe', 'generale', 'and', 'cie'))
        self.assertEqual(normalise_name('ALPHA HOLDINGS LTD.', frozenset(LEGAL)), ('alpha', 'holdings'))
        # Every token a legal form -> tokens kept rather than an empty name.
        self.assertEqual(normalise_name('Limited Ltd', frozenset(LEGAL)), ('limited', 'ltd'))
        self.assertEqual(normalise_identifier(' ab-12/3.4 '), 'AB1234')
        with self.assertRaises(NumericalError) as e:
            normalise_name('!!!')
        self.assertEqual(e.exception.code, 'INVALID_NAME')

    def test_hand_computed_multi_layer_ownership(self):
        # H1 and H1b share REG1 id A100 -> one entity H1 with evidence e1+e2 (both 0.6, consistent).
        # P1: 0.5*0.6 (via H1) + 1*0.3 (via H2) = 0.6; P2: 0.5*0.6 = 0.3.
        # Persons total 0.9 -> unresolved exposure 0.1 = S unattributed (1 - 0.9) * 1.
        r = analyse_kyb_graph(config())
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual(r['modelVersion'], 'kyb-graph-1.0.0')
        h1 = next(e for e in r['entities'] if e['entityId'] == 'H1')
        self.assertEqual(h1['memberRecordIds'], ['H1', 'H1b'])
        self.assertEqual(h1['mergeEvidence'][0]['rule'], 'registry_identifier_equal')
        self.assertEqual(h1['sourceIds'], ['filingB', 'regA'])
        e = next(x for x in r['consolidatedEdges'] if x['owner'] == 'H1')
        self.assertEqual((e['evidenceEdgeIds'], fr(e['share'])), (['e1', 'e2'], F(3, 5)))
        self.assertEqual(fr(owner(r, 'P1')['effectiveOwnership']), F(3, 5))
        self.assertEqual(fr(owner(r, 'P2')['effectiveOwnership']), F(3, 10))
        self.assertIsNone(owner(r, 'P1')['directShare'])
        self.assertEqual(fr(owner(r, 'H2')['directShare']), F(3, 10))
        self.assertEqual([(p['entities'], fr(p['share'])) for p in owner(r, 'P1')['paths']],
                         [(['P1', 'H1', 'S'], F(3, 10)), (['P1', 'H2', 'S'], F(3, 10))])
        self.assertEqual(fr(r['unresolvedExposureShare']), F(1, 10))
        self.assertEqual(r['coverageStatus'], 'incomplete_unattributed')
        self.assertEqual([(b['entityId'], b['flag']) for b in r['beneficialOwners']],
                         [('P1', 'meets_threshold'), ('P2', 'meets_threshold')])
        self.assertEqual(r['beneficialOwnerOutcome'], 'identified_coverage_incomplete')
        self.assertEqual(r['unresolvedNodes'], [{'entityId': 'S', 'declaredIncomingShare': {'numerator': '9', 'denominator': '10'},
                                                 'unattributedShare': {'numerator': '1', 'denominator': '10'},
                                                 'reason': 'partial_declared_owners'}])

    def test_threshold_boundary_and_complete_coverage(self):
        # Three layers: P -> A 0.8, A -> B 0.5, B -> S 0.625 -> 0.25 exactly (>= threshold, flagged);
        # Q -> S 0.375 directly. P: 0.8*0.5*0.625 = 0.25.
        # Unattributed: A has 0.2 unowned (eff 0.3125 -> 0.0625), B 0.5 unowned (eff 0.625 -> 0.3125).
        # Exposure = 1 - (0.25 + 0.375) = 0.375 = 0.0625 + 0.3125. Q direct 0.375 also meets.
        recs = [rec('S', 'Subject'), rec('A', 'Alpha'), rec('B', 'Beta'), rec('P', 'Pat Lee', 'person'),
                rec('Q', 'Quinn Ray', 'person')]
        es = [edge('a', 'P', 'A', '0.8'), edge('b', 'A', 'B', '0.5'), edge('c', 'B', 'S', '0.625'),
              edge('d', 'Q', 'S', '0.375')]
        r = analyse_kyb_graph(config(recs, es))
        self.assertEqual(fr(owner(r, 'P')['effectiveOwnership']), F(1, 4))
        self.assertEqual(fr(r['unresolvedExposureShare']), F(3, 8))
        self.assertEqual([b['flag'] for b in r['beneficialOwners']], ['meets_threshold', 'meets_threshold'])
        # Fully attributed graph: P -> S 1 -> complete coverage, exposure exactly 0.
        r = analyse_kyb_graph(config([rec('S', 'Subject'), rec('P', 'Pat Lee', 'person')], [edge('a', 'P', 'S', '1')]))
        self.assertEqual((r['coverageStatus'], fr(r['unresolvedExposureShare'])), ('complete', 0))
        self.assertEqual(r['beneficialOwnerOutcome'], 'identified')
        # 0.24999 is below the declared 0.25 threshold.
        r = analyse_kyb_graph(config([rec('S', 'Subject'), rec('P', 'Pat Lee', 'person')], [edge('a', 'P', 'S', '0.24999')]))
        self.assertEqual(r['beneficialOwners'][0]['flag'], 'below_threshold')
        self.assertEqual(r['beneficialOwnerOutcome'], 'undetermined')

    def test_cycles_detected_and_reported_not_resolved(self):
        # A -> S 0.5, B -> A 0.5, A -> B 0.3 (cycle A<->B), P -> B 0.7; Q -> S 0.5 avoids the cycle.
        recs = [rec('S', 'Subject'), rec('A', 'Alpha'), rec('B', 'Beta'), rec('P', 'Pat Lee', 'person'),
                rec('Q', 'Quinn Ray', 'person')]
        es = [edge('1', 'A', 'S', '0.5'), edge('2', 'B', 'A', '0.5'), edge('3', 'A', 'B', '0.3'),
              edge('4', 'P', 'B', '0.7'), edge('5', 'Q', 'S', '0.5')]
        r = analyse_kyb_graph(config(recs, es))
        self.assertEqual(r['cycles'], [['A', 'B']])
        self.assertEqual({o['entityId']: o['status'] for o in r['owners']},
                         {'A': 'cycle_detected', 'B': 'cycle_detected', 'P': 'cycle_detected', 'Q': 'computed'})
        self.assertIsNone(owner(r, 'P')['effectiveOwnership'])
        self.assertEqual(fr(owner(r, 'Q')['effectiveOwnership']), F(1, 2))
        self.assertIsNone(r['unresolvedExposureShare'])
        self.assertEqual(r['coverageStatus'], 'cycle_detected')
        self.assertEqual({b['entityId']: b['flag'] for b in r['beneficialOwners']},
                         {'P': 'undetermined', 'Q': 'meets_threshold'})
        # Subject in its own cycle (S -> A, A -> S) and a merge-induced self-loop both terminate.
        r = analyse_kyb_graph(config([rec('S', 'Subject'), rec('A', 'Alpha')],
                                     [edge('1', 'A', 'S', '0.5'), edge('2', 'S', 'A', '0.5')]))
        self.assertEqual((r['cycles'], r['coverageStatus']), ([['A', 'S']], 'cycle_detected'))
        r = analyse_kyb_graph(config([rec('S', 'Subject', reg='R', rid='1'), rec('S2', 'Subject Co', reg='R', rid='1')],
                                     [edge('1', 'S2', 'S', '0.1')]))
        self.assertEqual((r['cycles'], r['coverageStatus']), ([['S']], 'cycle_detected'))
        self.assertIsNone(r['unresolvedExposureShare'])

    def test_identifier_conflicts_refuse_merges(self):
        # Same name, different REG1 ids -> refused; unidentified Gx matches both by name: first merge (G1,Gx)
        # succeeds, then (G2,Gx) would join G1's and G2's identifiers -> refused transitively.
        recs = [rec('G1', 'Gamma Ltd', reg='REG1', rid='G1'), rec('G2', 'Gamma Limited', reg='REG1', rid='G2'),
                rec('Gx', 'GAMMA'), rec('S', 'Subject')]
        r = analyse_kyb_graph(config(recs, []))
        cand = {(c['recordA'], c['recordB']): c for c in r['matchCandidates']}
        self.assertEqual((cand[('G1', 'G2')]['decision'], cand[('G1', 'G2')]['rule']), ('refused', 'registry_identifier_conflict'))
        self.assertEqual(fr(cand[('G1', 'G2')]['score']), 1)
        self.assertEqual(cand[('G1', 'Gx')]['mergeOutcome'], 'merged')
        self.assertEqual(cand[('G2', 'Gx')]['mergeOutcome'], 'refused_transitive_identifier_conflict')
        self.assertEqual([e['memberRecordIds'] for e in r['entities']], [['G1', 'Gx'], ['G2'], ['S']])
        # Owners with no declared edges: exposure 1, never a clean result.
        self.assertEqual((r['coverageStatus'], r['beneficialOwnerOutcome']), ('incomplete_unattributed', 'undetermined'))
        self.assertEqual(r['unresolvedNodes'][0]['reason'], 'no_declared_owners')

    def test_review_band_and_jurisdiction_keep_competing_matches(self):
        # {acme, trading} vs {acme, trading, partners}: 2/3 -> review band (0.5 <= s < 0.8), not merged.
        # Identical tokens in another jurisdiction -> review (jurisdiction_mismatch); person vs org never merged.
        recs = [rec('A', 'Acme Trading Ltd'), rec('B', 'Acme Trading Partners'), rec('C', 'Acme Trading', jur='J2'),
                rec('D', 'Acme Trading', kind='person'), rec('S', 'Subject')]
        r = analyse_kyb_graph(config(recs, []))
        cand = {(c['recordA'], c['recordB']): c for c in r['matchCandidates']}
        self.assertEqual((cand[('A', 'B')]['decision'], fr(cand[('A', 'B')]['score'])), ('review', F(2, 3)))
        self.assertEqual(cand[('A', 'C')]['rule'], 'jurisdiction_mismatch')
        self.assertNotIn(('A', 'D'), cand)
        self.assertTrue(all(c['mergeOutcome'] == 'not_merged' for c in r['matchCandidates']))
        self.assertEqual(len(r['entities']), 5)

    def test_conflicting_registries_and_over_allocation(self):
        # Two sources disagree on X -> S (0.4 vs 0.6): conflicting_evidence, no value used, owner P blocked.
        recs = [rec('S', 'Subject'), rec('X', 'Xeno'), rec('P', 'Pat Lee', 'person'), rec('Q', 'Quinn Ray', 'person')]
        es = [edge('1', 'X', 'S', '0.4'), edge('2', 'X', 'S', '0.6', src='regB'), edge('3', 'P', 'X', '1'),
              edge('4', 'Q', 'S', '0.3')]
        r = analyse_kyb_graph(config(recs, es))
        c = next(x for x in r['consolidatedEdges'] if x['owner'] == 'X')
        self.assertEqual((c['status'], c['share']), ('conflicting_evidence', None))
        self.assertEqual([fr(v) for v in c['declaredShares']], [F(2, 5), F(3, 5)])
        self.assertEqual(owner(r, 'P')['status'], 'conflicting_evidence')
        self.assertEqual(owner(r, 'Q')['status'], 'computed')
        self.assertEqual(r['coverageStatus'], 'conflicting_evidence')
        self.assertIsNone(r['unresolvedExposureShare'])
        # 0.7 + 0.5 = 1.2 > 1 into S: unsupported total, no percentages emitted.
        es = [edge('1', 'X', 'S', '0.7'), edge('3', 'P', 'X', '1'), edge('4', 'Q', 'S', '0.5')]
        r = analyse_kyb_graph(config(recs, es))
        self.assertEqual(r['overAllocatedEntities'], ['S'])
        self.assertEqual({o['status'] for o in r['owners']}, {'unsupported_ownership_total'})
        self.assertEqual(r['coverageStatus'], 'unsupported_ownership_total')
        self.assertTrue(all(o['effectiveOwnership'] is None for o in r['owners']))

    def test_point_in_time_withholding_control_and_freshness(self):
        recs = [rec('S', 'Subject', obs='2026-03-01'), rec('P', 'Pat Lee', 'person', obs='2026-06-30'),
                rec('L', 'Late Holder', obs='2026-07-01'), rec('Q', 'Quinn Ray', 'person', src='regB', obs='2025-12-31')]
        es = [edge('a', 'P', 'S', '0.4'), edge('b', 'Q', 'S', '0.2', obs='2026-08-01'), edge('c', 'L', 'S', '0.3'),
              edge('d', 'Q', 'S', None, kind='control', src='regB')]
        r = analyse_kyb_graph(config(recs, es))
        self.assertEqual(r['withheld']['records'], ['L'])
        self.assertEqual(r['withheld']['edges'], [{'edgeId': 'b', 'reason': 'observed_after_cutoff'},
                                                  {'edgeId': 'c', 'reason': 'references_withheld_record'}])
        self.assertEqual([o['entityId'] for o in r['owners']], ['P'])
        self.assertEqual(r['controlIndicators'], [{'edgeId': 'd', 'controller': 'Q', 'controlled': 'S', 'sourceId': 'regB'}])
        self.assertEqual(fr(r['unresolvedExposureShare']), F(3, 5))
        fresh = {f['sourceId']: f for f in r['sourceFreshness']}
        # regA newest 2026-06-30 (age 0), oldest 2026-01-01 edge (age 180);
        # regB newest = control edge 2026-01-01 (180), oldest = record Q 2025-12-31 (181).
        self.assertEqual((fresh['regA']['newestAgeDays'], fresh['regA']['oldestAgeDays']), (0, 180))
        self.assertEqual((fresh['regB']['newestAgeDays'], fresh['regB']['oldestAgeDays']), (180, 181))

    def test_pairwise_precision_recall_against_labels(self):
        # Model clusters {r1,r2} only (r3 differs by jurisdiction -> review; r4/r5 conflicting ids; r7 review band).
        # Truth pairs (r1,r2),(r1,r3),(r2,r3). Model TP1 FP0 FN2 -> precision 1, recall 1/3.
        # Baseline (exact tokens, ignores identifiers/jurisdiction): (r1,r2),(r1,r3),(r2,r3),(r4,r5)
        # -> TP3 FP1 FN0 -> precision 3/4, recall 1. Differences +1/4 and -2/3.
        recs = [rec('r1', 'Acme Trading Ltd'), rec('r2', 'ACME Trading Limited'), rec('r3', 'Acme Trading', jur='J2'),
                rec('r4', 'Delta Foods GmbH', reg='REG1', rid='D1'), rec('r5', 'Delta Foods', reg='REG1', rid='D2'),
                rec('r7', 'Acme Trading Partners'), rec('r8', 'Acme Trading', obs='2026-09-01'), rec('r9', 'Omega')]
        labels = [{'recordId': r, 'entityLabel': l, 'labelledDate': '2026-05-01'} for r, l in
                  [('r1', 'acme'), ('r2', 'acme'), ('r3', 'acme'), ('r4', 'd1'), ('r5', 'd2'), ('r7', 'acp'), ('r8', 'acme')]]
        labels.append({'recordId': 'r9', 'entityLabel': 'acme', 'labelledDate': '2026-07-15'})
        c = {'informationCutoff': '2026-06-30', 'matchRules': rules(), 'records': recs, 'labels': labels,
             'requestedAssurance': 'none'}
        r = evaluate_entity_matching(c)
        self.assertEqual(r['evaluatedRecordIds'], ['r1', 'r2', 'r3', 'r4', 'r5', 'r7'])
        self.assertEqual(r['excluded'], {'withheldRecords': ['r8'], 'withheldLabels': ['r9'],
                                         'unlabelledCurrentRecords': ['r9']})
        self.assertEqual((r['evaluatedPairCount'], r['truePairCount']), (15, 3))
        m, b = r['model'], r['baseline']
        self.assertEqual((m['truePositivePairs'], m['falsePositivePairs'], m['falseNegativePairs']), (1, 0, 2))
        self.assertEqual((fr(m['precision']), fr(m['recall'])), (1, F(1, 3)))
        self.assertEqual((fr(b['precision']), fr(b['recall'])), (F(3, 4), 1))
        self.assertEqual(b['falsePositives'], [['r4', 'r5']])
        self.assertEqual((fr(r['modelMinusBaseline']['precision']), fr(r['modelMinusBaseline']['recall'])),
                         (F(1, 4), F(-2, 3)))
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c['records'].append(rec('S', 'Dup')), 'DUPLICATE_RECORD_ID'),
                 (lambda c: c['records'][0].update(type='trust'), 'INVALID_ENTITY_TYPE'),
                 (lambda c: c['records'][0].update(registryId=None), 'IDENTIFIER_PAIR'),
                 (lambda c: c['records'][0].update(observedDate='2026-02-30'), 'INVALID_DATE'),
                 (lambda c: c['ownershipEdges'].append(edge('e1', 'P1', 'S', '0.1')), 'DUPLICATE_EDGE_ID'),
                 (lambda c: c['ownershipEdges'].append(edge('z', 'NOPE', 'S', '0.1')), 'UNKNOWN_RECORD'),
                 (lambda c: c['ownershipEdges'].append(edge('z', 'S', 'S', '0.1')), 'SELF_EDGE'),
                 (lambda c: c['ownershipEdges'].append(edge('z', 'H2', 'P1', '0.1')), 'PERSON_OWNED'),
                 (lambda c: c['ownershipEdges'].append(edge('z', 'H2', 'S', '1.5')), 'SHARE_RANGE'),
                 (lambda c: c['ownershipEdges'].append(edge('z', 'H2', 'S', '0.1', kind='control')), 'CONTROL_SHARE_NOT_NULL'),
                 (lambda c: c.update(matchRules=rules(merge='0.4')), 'THRESHOLD_ORDER'),
                 (lambda c: c.update(matchRules=rules(legal=['ltd', 'ltd'])), 'DUPLICATE_LEGAL_FORM_TOKEN'),
                 (lambda c: c['beneficialOwnerPolicy'].update(effectiveFrom='2027-01-01'), 'POLICY_NOT_EFFECTIVE'),
                 (lambda c: c['beneficialOwnerPolicy'].update(threshold='0'), 'THRESHOLD_RANGE'),
                 (lambda c: c.update(subject='P1'), 'SUBJECT_TYPE'),
                 (lambda c: c.update(extra=1), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                analyse_kyb_graph(c)
            self.assertEqual(e.exception.code, code)
        c = config()
        c['records'][0]['observedDate'] = '2026-12-01'
        with self.assertRaises(NumericalError) as e:
            analyse_kyb_graph(c)
        self.assertEqual(e.exception.code, 'SUBJECT_NOT_CURRENT')

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = analyse_kyb_graph(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        c = {'informationCutoff': '2026-06-30', 'matchRules': rules(), 'records': [], 'labels': [],
             'requestedAssurance': 'proof_required'}
        r = evaluate_entity_matching(c)
        self.assertEqual((r['computationStatus'], r['code'], r['modelVersion']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'kyb-graph-1.0.0'))

    def test_inputs_not_mutated_and_deterministic_order(self):
        c = config()
        before = copy.deepcopy(c)
        first = analyse_kyb_graph(c)
        self.assertEqual(c, before)
        shuffled = copy.deepcopy(c)
        shuffled['records'].reverse()
        shuffled['ownershipEdges'].reverse()
        second = analyse_kyb_graph(shuffled)
        for k in ('entities', 'matchCandidates', 'consolidatedEdges', 'owners', 'beneficialOwners', 'unresolvedExposureShare'):
            self.assertEqual(first[k], second[k])

    def test_traversal_terminates_on_dense_cyclic_graph(self):
        # 40 organisations each holding 0.02 of every other: every owner is cycle_detected, no infinite loop.
        recs = [rec('S', 'Subject')] + [rec(f'N{i:02d}', f'Node {i}') for i in range(40)]
        es = [edge(f'x{i}-{j}', f'N{i:02d}', f'N{j:02d}', '0.02') for i in range(40) for j in range(40) if i != j]
        r = analyse_kyb_graph(config(recs, [edge('top', 'N00', 'S', '0.5')] + es[:999]))
        self.assertEqual(r['coverageStatus'], 'cycle_detected')
        self.assertTrue(all(o['status'] == 'cycle_detected' for o in r['owners']))


if __name__ == '__main__':
    unittest.main()
