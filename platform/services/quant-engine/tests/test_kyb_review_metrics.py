import copy
import unittest
from fractions import Fraction as F
from gefi_quant.kyb_review_metrics import (analyse_control_links, evaluate_path_completeness,
                                           evaluate_reviewer_disagreement)
from gefi_quant.cash import NumericalError

LEGAL = ['ltd', 'limited', 'gmbh', 'inc', 'co']


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rec(i, name, kind='organisation', reg=None, rid=None, obs='2026-01-01'):
    return {'id': i, 'type': kind, 'name': name, 'jurisdiction': 'J1', 'registry': reg, 'registryId': rid,
            'sourceId': 'regA', 'observedDate': obs}


def edge(i, owner, owned, share, obs='2026-01-01'):
    return {'id': i, 'owner': owner, 'owned': owned, 'kind': 'shareholding', 'share': share, 'sourceId': 'regA',
            'observedDate': obs}


def link(i, controller, controlled, kind, value, src='filingA', obs='2026-02-01'):
    row = {'id': i, 'controller': controller, 'controlled': controlled, 'kind': kind, 'votingShare': None,
           'seatsAppointed': None, 'seatsTotal': None, 'agreementId': None, 'sourceId': src, 'observedDate': obs}
    if kind == 'voting_rights':
        row['votingShare'] = value
    elif kind == 'board_appointment':
        row['seatsAppointed'], row['seatsTotal'] = value
    else:
        row['agreementId'] = value
    return row


RECORDS = [rec('S', 'Subject Holdings Ltd', reg='REG1', rid='S1'), rec('H', 'Holdco Ltd', reg='REG1', rid='H1'),
           rec('P1', 'Ann One', 'person'), rec('P2', 'Bob Two', 'person'), rec('P3', 'Cy Three', 'person'),
           rec('P4', 'Di Four', 'person')]
# Economic: H 0.6 and P2 0.4 of S; P1 0.3 and P3 0.7 of H -> P1 0.18, P3 0.42, P2 0.4 (complete).
EDGES = [edge('e1', 'H', 'S', '0.6'), edge('e2', 'P2', 'S', '0.4'), edge('e3', 'P1', 'H', '0.3'), edge('e4', 'P3', 'H', '0.7')]
LINKS = [link('L1', 'H', 'S', 'voting_rights', '0.6'), link('L2', 'P1', 'H', 'board_appointment', (3, 5)),
         link('L3', 'P4', 'S', 'control_agreement', 'agr-7'), link('L4', 'P2', 'S', 'voting_rights', '0.4')]


def config(records=RECORDS, edges=EDGES, links=LINKS, comparison='>', voting='0.5', board='0.5'):
    return {'informationCutoff': '2026-06-30',
            'matchRules': {'mergeThreshold': '0.8', 'reviewThreshold': '0.5', 'legalFormTokens': list(LEGAL)},
            'records': copy.deepcopy(records), 'ownershipEdges': copy.deepcopy(edges), 'subject': 'S',
            'beneficialOwnerPolicy': {'policyId': 'synthetic-bo-25', 'jurisdiction': 'J1', 'threshold': '0.25',
                                      'effectiveFrom': '2025-01-01'},
            'controlLinks': copy.deepcopy(links),
            'controlPolicy': {'policyId': 'synthetic-control', 'jurisdiction': 'J1', 'effectiveFrom': '2025-01-01',
                              'votingThreshold': voting, 'boardThreshold': board, 'comparison': comparison},
            'requestedAssurance': 'none'}


def graph_only(c, extra):
    out = {k: c[k] for k in ('informationCutoff', 'matchRules', 'records', 'ownershipEdges', 'subject',
                             'beneficialOwnerPolicy', 'requestedAssurance')}
    out.update(extra)
    return out


def by(rows, key, value):
    return next(r for r in rows if r[key] == value)


class KybControlTests(unittest.TestCase):
    def test_control_paths_distinct_from_ownership(self):
        # Control: H votes 0.6 > 0.5 over S; P1 appoints 3/5 = 0.6 > 0.5 of H's board; P4 holds a declared
        # control agreement over S; P2 votes 0.4 (not > 0.5) -> not controlling.
        r = analyse_control_links(config())
        self.assertEqual((r['modelVersion'], r['slice1Version'], r['experimentStatus']),
                         ('kyb-review-metrics-1.0.0', 'kyb-graph-1.0.0', 'not_run'))
        self.assertEqual([x['entityId'] for x in r['controllers']], ['H', 'P1', 'P4'])
        self.assertEqual(by(r['controllers'], 'entityId', 'P1')['controlPaths'][0]['entities'], ['P1', 'H', 'S'])
        self.assertEqual([h['metBases'] for h in by(r['controllers'], 'entityId', 'P1')['controlPaths'][0]['hops']],
                         [['board_appointment'], ['voting_rights']])
        self.assertEqual(r['ultimateControllers'], ['P1', 'P4'])
        self.assertEqual(by(r['controlLinks'], 'controller', 'P2')['status'], 'not_controlling')
        rel = {x['entityId']: x['relation'] for x in r['controlVsOwnership']}
        self.assertEqual(rel, {'H': 'ownership_and_control', 'P1': 'ownership_and_control', 'P2': 'ownership_without_control',
                               'P3': 'ownership_without_control', 'P4': 'control_without_economic_ownership'})
        # Economic interest is unchanged by control: P1 0.3 * 0.6 = 0.18 although P1 controls H; P3 0.42 controls nothing.
        eff = {x['entityId']: x['effectiveOwnership'] for x in r['controlVsOwnership']}
        self.assertEqual((fr(eff['P1']), fr(eff['P3']), eff['P4']), (F(9, 50), F(21, 50), None))
        self.assertEqual(r['economicOwnership']['coverageStatus'], 'complete')
        self.assertEqual(r['controlCoverage'], 'determined')

    def test_over_allocated_votes_leave_control_undetermined(self):
        # Votes into S: H 0.6 + P2 0.5 = 1.1 > 1 -> both voting bases unsupported_total; H -> S undetermined,
        # so the P1 -> H -> S control chain is not reported; P4's agreement still controls.
        links = [x if x['id'] != 'L4' else link('L4', 'P2', 'S', 'voting_rights', '0.5') for x in LINKS]
        r = analyse_control_links(config(links=links))
        self.assertEqual([x['entityId'] for x in r['controllers']], ['P4'])
        self.assertEqual(r['controlCoverage'], 'undetermined_links_present')
        self.assertEqual([(u['controller'], u['bases'][0]['result']) for u in r['undeterminedLinks']],
                         [('H', 'unsupported_total'), ('P2', 'unsupported_total')])

    def test_threshold_comparison_boundary(self):
        # Board 1/2 = threshold 0.5: '>' -> not met; '>=' -> met.
        links = [x if x['id'] != 'L2' else link('L2', 'P1', 'H', 'board_appointment', (1, 2)) for x in LINKS]
        r = analyse_control_links(config(links=links))
        self.assertEqual(by(r['controlLinks'], 'controller', 'P1')['status'], 'not_controlling')
        self.assertEqual(r['ultimateControllers'], ['H', 'P4'])
        r = analyse_control_links(config(links=links, comparison='>='))
        self.assertEqual(by(r['controlLinks'], 'controller', 'P1')['status'], 'controls')
        self.assertEqual(r['ultimateControllers'], ['P1', 'P4'])
        self.assertEqual(r['controlPolicy']['boardThreshold'], {'numerator': '1', 'denominator': '2'})

    def test_board_evidence_consolidation_and_conflicts(self):
        # A second filing with the same 3/5 is consolidated; a third with 2/5 makes the basis conflicting.
        same = LINKS + [link('L2b', 'P1', 'H', 'board_appointment', (3, 5), src='filingB')]
        r = analyse_control_links(config(links=same))
        b = by(r['controlLinks'], 'controller', 'P1')['bases'][0]
        self.assertEqual((b['evidenceLinkIds'], b['seatsAppointed'], b['result']), (['L2', 'L2b'], 3, 'met'))
        r = analyse_control_links(config(links=same + [link('L2c', 'P1', 'H', 'board_appointment', (2, 5))]))
        p1 = by(r['controlLinks'], 'controller', 'P1')
        self.assertEqual((p1['status'], p1['bases'][0]['status']), ('undetermined', 'conflicting_evidence'))
        self.assertEqual(p1['bases'][0]['declaredValues'], [{'seatsAppointed': 2, 'seatsTotal': 5},
                                                            {'seatsAppointed': 3, 'seatsTotal': 5}])
        # P3 declares 1 of 7 seats on H while P1 declares 3 of 5 -> board size conflict for both.
        r = analyse_control_links(config(links=LINKS + [link('L5', 'P3', 'H', 'board_appointment', (1, 7))]))
        self.assertEqual({u['controller'] for u in r['undeterminedLinks']}, {'P1', 'P3'})
        # Appointed 3 + 3 > 5 seats -> unsupported_total.
        r = analyse_control_links(config(links=LINKS + [link('L5', 'P3', 'H', 'board_appointment', (3, 5))]))
        self.assertEqual(by(r['controlLinks'], 'controller', 'P3')['bases'][0]['result'], 'unsupported_total')

    def test_control_cycle_terminates_and_is_reported(self):
        # A and B appoint each other's boards (control cycle); B votes 0.7 over S.
        records = RECORDS + [rec('A', 'Alpha Ltd'), rec('B', 'Beta Ltd')]
        links = [link('C1', 'A', 'B', 'board_appointment', (4, 5)), link('C2', 'B', 'A', 'board_appointment', (4, 5)),
                 link('C3', 'B', 'S', 'voting_rights', '0.7')]
        edges = [edge('e1', 'B', 'S', '0.7')]
        r = analyse_control_links(config(records=records, edges=edges, links=links))
        self.assertEqual(r['controlCycles'], [['A', 'B']])
        self.assertEqual({x['entityId']: [p['entities'] for p in x['controlPaths']] for x in r['controllers']},
                         {'A': [['A', 'B', 'S']], 'B': [['B', 'S']]})
        self.assertEqual(r['ultimateControllers'], [])

    def test_point_in_time_and_resolution_self_link(self):
        # Hb shares H's registry id -> merged into H; a link H -> Hb becomes a self-link and is ignored.
        records = RECORDS + [rec('Hb', 'HOLDCO LIMITED', reg='REG1', rid='h-1'), rec('Late', 'Late Co', obs='2026-08-01')]
        links = LINKS + [link('L6', 'H', 'Hb', 'control_agreement', 'agr-1'),
                         link('L7', 'P3', 'S', 'control_agreement', 'agr-2', obs='2026-07-01'),
                         link('L8', 'Late', 'S', 'control_agreement', 'agr-3')]
        r = analyse_control_links(config(records=records, links=links))
        self.assertEqual(r['selfLinksAfterResolution'],
                         [{'linkId': 'L6', 'entityId': 'H', 'reason': 'self_link_after_entity_resolution'}])
        self.assertEqual(r['withheld']['links'], [{'linkId': 'L7', 'reason': 'observed_after_cutoff'},
                                                  {'linkId': 'L8', 'reason': 'references_withheld_record'}])
        self.assertNotIn('P3', [x['entityId'] for x in r['controllers']])

    def test_path_completeness_hand_computed(self):
        records = [rec('S', 'Subject Holdings Ltd', reg='REG1', rid='S-001'),
                   rec('H1', 'Alpha Holdings Limited', reg='REG1', rid='A-100'),
                   rec('H1b', 'ALPHA HOLDINGS LTD.', reg='REG1', rid='a 100'), rec('H2', 'Beta Investments Ltd'),
                   rec('P1', 'Jane Roe', 'person'), rec('P2', 'John Doe', 'person')]
        edges = [edge('e1', 'H1', 'S', '0.6'), edge('e2', 'H1b', 'S', '0.6'), edge('e3', 'H2', 'S', '0.3'),
                 edge('e4', 'P1', 'H1', '0.5'), edge('e5', 'P2', 'H1b', '0.5'), edge('e6', 'P1', 'H2', '1')]

        def xp(i, path, reviewer='rev1', when='2026-05-01'):
            return {'id': i, 'recordPath': path, 'reviewerId': reviewer, 'labelledDate': when}
        expert = [xp('x1', ['P1', 'H1', 'S']), xp('x2', ['P2', 'H1b', 'S']), xp('x3', ['P1', 'H2', 'S']),
                  xp('x4', ['H2', 'S']), xp('x5', ['P2', 'H2', 'S']), xp('x6', ['P1', 'H1', 'S'], 'rev2'),
                  xp('x7', ['H1', 'S'], when='2026-09-01'), xp('x8', ['H1', 'H1b', 'S'])]
        c = graph_only(config(records=records, edges=edges), {'expertPaths': expert})
        r = evaluate_path_completeness(c)
        # Distinct mapped expert paths: [P1,H1,S] (x1,x6), [P2,H1,S] (x2 via H1b), [P1,H2,S], [H2,S], [P2,H2,S] = 5.
        # Model paths: [H1,S], [H2,S], [P1,H1,S], [P1,H2,S], [P2,H1,S] = 5; matched 4 -> completeness 4/5, precision 4/5.
        self.assertEqual(r['expertPathCount'], 5)
        self.assertEqual((fr(r['model']['pathCompleteness']), fr(r['model']['pathPrecision'])), (F(4, 5), F(4, 5)))
        self.assertEqual(r['missingPaths'], [{'entities': ['P2', 'H2', 'S'], 'expertPathIds': ['x5'], 'reviewerIds': ['rev1'],
                                              'reason': 'hop_not_in_declared_edges', 'hop': ['P2', 'H2']}])
        self.assertEqual(by(r['matchedPaths'], 'entities', ['P1', 'H1', 'S'])['reviewerIds'], ['rev1', 'rev2'])
        self.assertEqual(r['unlabelledModelPaths'], [['H1', 'S']])
        self.assertEqual(r['withheldExpertPaths'], [{'expertPathId': 'x7', 'reason': 'labelled_after_cutoff'}])
        self.assertEqual(r['excludedExpertPaths'][0]['reason'], 'collapsed_by_resolution')
        # Expert hops: P1H1, H1S, P2H1, P1H2, H2S, P2H2 = 6; all but P2H2 returned -> 5/6.
        self.assertEqual(fr(r['model']['hopRecall']), F(5, 6))
        # Baseline (direct holdings H1->S, H2->S): only [H2,S] is an expert path -> 1/5, precision 1/2.
        self.assertEqual((fr(r['baseline']['pathCompleteness']), fr(r['baseline']['pathPrecision'])), (F(1, 5), F(1, 2)))
        self.assertEqual((fr(r['modelMinusBaseline']['pathCompleteness']), fr(r['modelMinusBaseline']['pathPrecision'])),
                         (F(3, 5), F(3, 10)))
        # A cycle S -> H2 -> S puts the subject on a cycle: every owner reaches it, so every owner is
        # cycle_detected and returns no paths; nothing is converted into a match.
        c2 = copy.deepcopy(c)
        c2['ownershipEdges'].append(edge('e7', 'S', 'H2', '0.1'))
        r2 = evaluate_path_completeness(c2)
        self.assertEqual(r2['ownershipCoverageStatus'], 'cycle_detected')
        self.assertEqual(by(r2['missingPaths'], 'entities', ['H2', 'S'])['reason'], 'owner_status_cycle_detected')
        self.assertEqual((fr(r2['model']['pathCompleteness']), r2['model']['modelPathCount'], r2['model']['pathPrecision']),
                         (0, 0, None))
        self.assertEqual(fr(r2['baseline']['pathCompleteness']), F(1, 5))  # direct-holdings baseline unaffected

    def test_reviewer_agreement_and_kappa_hand_computed(self):
        def rv(item, who, label, when='2026-05-01'):
            return {'itemId': item, 'reviewerId': who, 'label': label, 'reviewedDate': when}
        a = 'yyyyyynnnn'
        b = 'yyyyynnnny'
        reviews = [rv('i%02d' % (k + 1), 'A', 'yes' if a[k] == 'y' else 'no') for k in range(10)]
        reviews += [rv('i%02d' % (k + 1), 'B', 'yes' if b[k] == 'y' else 'no') for k in range(10)]
        reviews += [rv('i01', 'C', 'yes'), rv('i02', 'C', 'yes'), rv('i03', 'C', 'no'), rv('i04', 'C', 'yes'),
                    rv('i01', 'D', 'yes'), rv('i02', 'D', 'yes'), rv('i05', 'E', 'no', when='2026-09-01')]
        r = evaluate_reviewer_disagreement({'informationCutoff': '2026-06-30', 'categories': ['yes', 'no'],
                                            'reviews': reviews, 'requestedAssurance': 'none'})
        ab = by(r['pairs'], 'reviewerB', 'B')
        # A-B: agree on i01-i05 and i07-i09 -> po = 8/10; pA(yes) = pB(yes) = 6/10;
        # pe = 0.36 + 0.16 = 13/25; kappa = (4/5 - 13/25) / (12/25) = 7/12.
        self.assertEqual((fr(ab['observedAgreement']), fr(ab['chanceAgreement']), fr(ab['kappa'])),
                         (F(4, 5), F(13, 25), F(7, 12)))
        self.assertIn({'labelA': 'yes', 'labelB': 'no', 'count': 1}, ab['confusion'])
        # A-C on i01-i04: A all yes, C yes,yes,no,yes -> po = 3/4, pe = 1 * 3/4 -> kappa 0.
        ac = next(p for p in r['pairs'] if (p['reviewerA'], p['reviewerB']) == ('A', 'C'))
        self.assertEqual((fr(ac['observedAgreement']), fr(ac['kappa'])), (F(3, 4), 0))
        # A-D: both all yes on two items -> pe = 1 -> kappa undefined (null), never reported as perfect.
        ad = next(p for p in r['pairs'] if (p['reviewerA'], p['reviewerB']) == ('A', 'D'))
        self.assertEqual((ad['kappa'], ad['kappaUndefinedReason'], fr(ad['observedAgreement'])),
                         (None, 'chance_agreement_is_1', 1))
        # Disagreements: i03 (C says no), i06 and i10 (A vs B) of 10 multiply reviewed items -> 3/10.
        self.assertEqual([d['itemId'] for d in r['disagreementCases']], ['i03', 'i06', 'i10'])
        self.assertEqual(fr(r['disagreementRate']), F(3, 10))
        # Pooled: agreements 8+3+2+3+2+2 = 20 over shared 10+4+2+4+2+2 = 24 -> 5/6.
        self.assertEqual(fr(r['pooledPairwiseAgreement']), F(5, 6))
        self.assertEqual((r['withheldReviews'], r['reviewerIds']), ([{'itemId': 'i05', 'reviewerId': 'E'}], ['A', 'B', 'C', 'D']))
        # Always disagreeing on two items: po 0, pe 1/2 -> kappa -1.
        r = evaluate_reviewer_disagreement({'informationCutoff': '2026-06-30', 'categories': ['yes', 'no'],
                                            'reviews': [rv('i1', 'A', 'yes'), rv('i2', 'A', 'no'),
                                                        rv('i1', 'B', 'no'), rv('i2', 'B', 'yes')],
                                            'requestedAssurance': 'none'})
        self.assertEqual(fr(r['pairs'][0]['kappa']), -1)

    def test_invalid_inputs_raise_specific_codes(self):
        def lk(**kw):
            def go(c):
                c['controlLinks'][0].update(kw)
            return go
        cases = [(lk(kind='influence'), 'INVALID_LINK_KIND'), (lk(seatsTotal=5), 'LINK_VALUE_FIELDS'),
                 (lk(votingShare=None), 'LINK_VALUE_FIELDS'), (lk(votingShare='1.2'), 'SHARE_RANGE'),
                 (lk(controller='S'), 'SELF_EDGE'), (lk(controlled='P1'), 'PERSON_CONTROLLED'),
                 (lk(controller='ZZ'), 'UNKNOWN_RECORD'), (lk(observedDate='2026-02-30'), 'INVALID_DATE'),
                 (lambda c: c['controlLinks'].append(dict(c['controlLinks'][0])), 'DUPLICATE_LINK_ID'),
                 (lambda c: c['controlLinks'][1].update(seatsAppointed=6), 'INVALID_INTEGER'),
                 (lambda c: c['controlPolicy'].update(comparison='>>'), 'INVALID_COMPARISON'),
                 (lambda c: c['controlPolicy'].update(votingThreshold='0'), 'THRESHOLD_RANGE'),
                 (lambda c: c['controlPolicy'].update(effectiveFrom='2026-07-01'), 'POLICY_NOT_EFFECTIVE'),
                 (lambda c: c.pop('controlPolicy'), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                analyse_control_links(c)
            self.assertEqual(e.exception.code, code, code)
        base = graph_only(config(), {'expertPaths': [{'id': 'x1', 'recordPath': ['H', 'S'], 'reviewerId': 'r',
                                                      'labelledDate': '2026-05-01'}]})
        for mutate, code in ((lambda c: c['expertPaths'][0].update(recordPath=['H', 'P1']), 'EXPERT_PATH_SUBJECT'),
                             (lambda c: c['expertPaths'][0].update(recordPath=['S']), 'EXPERT_PATH_LENGTH'),
                             (lambda c: c['expertPaths'][0].update(recordPath=['Q', 'S']), 'UNKNOWN_RECORD'),
                             (lambda c: c['expertPaths'].append(dict(c['expertPaths'][0])), 'DUPLICATE_EXPERT_PATH_ID'),
                             (lambda c: c['expertPaths'][0].update(labelledDate='2027-01-01'), 'EVALUATION_TOO_SMALL')):
            c = copy.deepcopy(base)
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_path_completeness(c)
            self.assertEqual(e.exception.code, code, code)
        rev = {'informationCutoff': '2026-06-30', 'categories': ['yes', 'no'], 'requestedAssurance': 'none',
               'reviews': [{'itemId': 'i1', 'reviewerId': 'A', 'label': 'yes', 'reviewedDate': '2026-05-01'},
                           {'itemId': 'i1', 'reviewerId': 'B', 'label': 'no', 'reviewedDate': '2026-05-01'}]}
        for mutate, code in ((lambda c: c['reviews'].append(dict(c['reviews'][0])), 'DUPLICATE_REVIEW'),
                             (lambda c: c['reviews'][0].update(label='maybe'), 'UNKNOWN_CATEGORY'),
                             (lambda c: c.update(categories=['yes', 'yes']), 'DUPLICATE_CATEGORY'),
                             (lambda c: c.update(categories=['yes']), 'CATEGORY_COUNT'),
                             (lambda c: c['reviews'][1].update(itemId='i2'), 'EVALUATION_TOO_SMALL')):
            c = copy.deepcopy(rev)
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_reviewer_disagreement(c)
            self.assertEqual(e.exception.code, code, code)

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = analyse_control_links(c)
        self.assertEqual((r['computationStatus'], r['code'], r['modelVersion']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'kyb-review-metrics-1.0.0'))
        r = evaluate_path_completeness(graph_only(c, {'expertPaths': []}))
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        r = evaluate_reviewer_disagreement({'informationCutoff': '2026-06-30', 'categories': [], 'reviews': [],
                                            'requestedAssurance': 'proof_required'})
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_inputs_not_mutated_and_order_independent(self):
        c = config(links=LINKS + [link('L2b', 'P1', 'H', 'board_appointment', (3, 5), src='filingB')])
        before = copy.deepcopy(c)
        first = analyse_control_links(c)
        self.assertEqual(c, before)
        c2 = copy.deepcopy(c)
        for k in ('records', 'ownershipEdges', 'controlLinks'):
            c2[k].reverse()
        second = analyse_control_links(c2)
        for k in ('controllers', 'controlLinks', 'controlVsOwnership', 'ultimateControllers', 'undeterminedLinks'):
            self.assertEqual(first[k], second[k], k)
        self.assertIn('controlPaths', first['rules'])
        self.assertIn('kappa', first['units'])


if __name__ == '__main__':
    unittest.main()
