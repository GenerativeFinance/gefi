import copy
import json
import unittest
from fractions import Fraction as F
from pathlib import Path
from unittest import mock
from gefi_quant import sentiment_outcomes
from gefi_quant.sentiment_outcomes import near_duplicate_split, sentiment_net_outcomes, shingles, jaccard, union_find
from gefi_quant.sentiment_signal import holdout_split, normalise
from gefi_quant.cash import NumericalError
from reference_study import execute

SPECS = Path(__file__).with_name('reference_studies')
A = 'Acme raises full year guidance'   # 2-shingles: acme raises, raises full, full year, year guidance
B = 'Acme raises full year outlook'    # shares 3 of A's; |A∪B| = 5 -> 3/5
C = 'Acme lifts full year outlook'     # B∩C = {full year, year outlook} of 6 -> 1/3; A∩C = {full year} of 7 -> 1/7


def doc(i, issuers, first, *texts, source='wire', licensed=True):
    """texts are (publishedAt, text) pairs; the first is the first publication."""
    return dict(documentId=i, issuerIds=issuers, sourceId=source, kind='news', firstPublishedAt=first,
                versions=[dict(versionId=f'v{n}', publishedAt=t, text=x) for n, (t, x) in enumerate(texts, 1)],
                license=dict(licensed=licensed))


def corpus():
    return [
        doc('n1', ['AAA'], '2026-03-01T09:00:00Z', ('2026-03-01T09:00:00Z', A + '.')),
        doc('n2', ['AAA'], '2026-03-01T10:00:00Z', ('2026-03-01T10:00:00Z', 'ACME raises full year   GUIDANCE!!'), source='portal'),
        doc('n3', ['AAA', 'BBB'], '2026-03-01T11:00:00Z', ('2026-03-01T11:00:00Z', B), source='desk'),
        doc('n4', ['CCC'], '2026-03-01T12:00:00Z', ('2026-03-01T12:00:00Z', 'Gamma plant restarts after outage')),
        doc('n5', ['CCC'], '2026-03-01T13:00:00Z', ('2026-03-01T13:00:00Z', 'Gamma plant restarts after long outage'), source='desk'),
        doc('n6', ['DDD'], '2026-03-01T14:00:00Z', ('2026-03-01T14:00:00Z', 'Delta note'), licensed=False),
        doc('n7', ['EEE'], '2026-03-02T09:00:00Z', ('2026-03-02T09:00:00Z', 'Echo signs supply deal')),
    ]


def split(threshold='0.6', k=2, docs=None, holdout=('BBB',)):
    return dict(documents=corpus() if docs is None else docs, holdoutIssuerIds=list(holdout), cutoff='2026-03-02T00:00:00Z',
                shingleSize=k, jaccardThreshold=threshold, requestedAssurance='none')


def lab(d, label, score):
    return dict(documentId=d, versionId='v1', label=label, score=score, classifierId='clf', classifierVersion='1.0.0')


def signal_config():
    # Decision 2026-03-02 14:00Z; AAA 0.8; BBB -0.4; CCC mean (0.6-0.2)/2 = 0.2 with agreement 1/2 < 0.6 -> contradictory;
    # DDD 0.1 but newest cluster 76h old > 48h -> stale; EEE no sources.
    docs = [doc('s1', ['AAA'], '2026-03-02T09:00:00Z', ('2026-03-02T09:00:00Z', 'Acme beats')),
            doc('s2', ['BBB'], '2026-03-02T10:00:00Z', ('2026-03-02T10:00:00Z', 'Beta misses')),
            doc('s3', ['CCC'], '2026-03-02T11:00:00Z', ('2026-03-02T11:00:00Z', 'Gamma wins order')),
            doc('s4', ['CCC'], '2026-03-02T12:00:00Z', ('2026-03-02T12:00:00Z', 'Gamma loses client')),
            doc('s5', ['DDD'], '2026-02-27T10:00:00Z', ('2026-02-27T10:00:00Z', 'Delta steady'))]
    labels = [lab('s1', 'positive', '0.8'), lab('s2', 'negative', '-0.4'), lab('s3', 'positive', '0.6'),
              lab('s4', 'negative', '-0.2'), lab('s5', 'positive', '0.1')]
    return dict(decisionTime='2026-03-02T14:00:00Z', horizonDays=5, lookbackHours=96, maxStaleHours=48, agreementThreshold='0.6',
                issuerIds=['AAA', 'BBB', 'CCC', 'DDD', 'EEE'], documents=docs, labels=labels, requestedAssurance='none')


def ret(issuer, value, start='2026-03-02T15:00:00Z', end='2026-03-07T15:00:00Z'):
    return dict(issuerId=issuer, windowStart=start, windowEnd=end, **{'return': value})


def outcomes(kind='sign', cap='1', rate='0.001', policy='exclude', prev=None):
    returns = [ret('AAA', '0.05'), ret('BBB', '-0.02'), ret('CCC', '0.03'), ret('DDD', '0.01'), ret('EEE', '0.04')]
    return dict(signal=signal_config(), forwardReturns=returns, positionRule=dict(kind=kind, grossCap=cap), costRate=rate,
                previousPositions=prev, flaggedIssuerPolicy=policy, requestedAssurance='none')


def q(x):
    return dict(numerator=str(F(x).numerator), denominator=str(F(x).denominator))


def pos(r):
    return {p['issuerId']: p for p in r['positions']}


class NearDuplicateSplitTests(unittest.TestCase):
    def test_shingles_and_exact_jaccard_by_hand(self):
        a, b, c = shingles(A, 2), shingles(B, 2), shingles(C, 2)
        self.assertEqual(a, {('acme', 'raises'), ('raises', 'full'), ('full', 'year'), ('year', 'guidance')})
        self.assertEqual((jaccard(a, b), jaccard(b, c), jaccard(a, c)), (F(3, 5), F(1, 3), F(1, 7)))
        # Unigrams: A={acme,raises,full,year,guidance}, B swaps guidance->outlook: 4/6 = 2/3.
        self.assertEqual(jaccard(shingles(A, 1), shingles(B, 1)), F(2, 3))
        # Fewer words than k: one whole-text shingle, so identical short texts compare equal.
        self.assertEqual(shingles('Delta note', 3), {('delta', 'note')})
        # Uses slice-1 normalisation: case, punctuation and whitespace differences vanish.
        self.assertIs(sentiment_outcomes.normalise, normalise)
        self.assertEqual(jaccard(shingles(A + '.', 2), shingles('ACME raises full year   GUIDANCE!!', 2)), 1)

    def test_near_duplicate_group_moves_to_test(self):
        r = near_duplicate_split(split())
        # n1/n2 exact cluster (train before grouping) is 3/5 >= 0.6 similar to holdout-issuer n3 (test): 2 crossing pairs.
        self.assertEqual([(p['documentIds'], p['jaccardExact'], p['crossesSplitBeforeGrouping']) for p in r['nearDuplicatePairs']],
                         [(['n1', 'n3'], q('3/5'), True), (['n2', 'n3'], q('3/5'), True)])
        g = {x['representativeDocumentId']: x for x in r['groups']}
        self.assertEqual((g['n1']['side'], g['n1']['kind'], g['n1']['documentIds']),
                         ('test', 'near_duplicate_group', ['n1', 'n2', 'n3']))
        self.assertEqual(g['n1']['reasons'], ['holdout_issuer', 'near_duplicate_of_test_cluster'])
        self.assertEqual((g['n4']['side'], g['n5']['side'], g['n7']['side']), ('train', 'train', 'test'))
        self.assertEqual(g['n7']['reasons'], ['at_or_after_cutoff'])
        counts = r['counts']
        self.assertEqual((counts['exactDuplicateClusters'], counts['exactDuplicateDocuments'], counts['nearDuplicateGroups'],
                          counts['clustersInNearDuplicateGroups']), (1, 1, 1, 2))
        self.assertEqual((counts['crossingPairsBeforeGrouping'], counts['crossingPairsAfterGrouping'],
                          counts['clustersMovedToTest'], counts['documentsMovedToTest']), (2, 0, 1, 2))
        self.assertEqual((counts['train'], counts['test']),
                         (dict(groups=2, clusters=2, documents=2), dict(groups=2, clusters=3, documents=4)))
        self.assertEqual(r['excludedDocuments'], [dict(documentId='n6', reason='unlicensed')])

    def test_threshold_compared_exactly(self):
        # 3/5 is exactly 0.6: included at '0.6', excluded at the next 12-decimal value above it.
        self.assertEqual(near_duplicate_split(split('0.6'))['counts']['nearDuplicatePairs'], 2)
        r = near_duplicate_split(split('0.600000000001'))
        self.assertEqual((r['counts']['nearDuplicatePairs'], r['counts']['nearDuplicateGroups']), (0, 0))
        # Gamma texts: 3 shared of 6 distinct 2-shingles = 1/2 -> grouped at 0.5; both train, so no crossing.
        r = near_duplicate_split(split('0.5'))
        self.assertEqual((r['counts']['nearDuplicateGroups'], r['counts']['crossingPairsBeforeGrouping']), (2, 2))
        self.assertEqual(r['counts']['train'], dict(groups=1, clusters=2, documents=2))

    def test_transitive_chain_moves_indirect_neighbour(self):
        # Union-find: 0-1 and 1-2 join 0..2 although 0-2 is not an edge; 3 stays alone; 4-5 join.
        self.assertEqual(union_find(6, [(1, 2), (0, 1), (5, 4)]), [0, 0, 0, 3, 4, 4])
        self.assertEqual(union_find(3, []), [0, 1, 2])
        docs = [doc('a', ['XA'], '2026-03-01T09:00:00Z', ('2026-03-01T09:00:00Z', A)),
                doc('b', ['XB'], '2026-03-01T10:00:00Z', ('2026-03-01T10:00:00Z', B)),
                doc('c', ['XC'], '2026-03-01T11:00:00Z', ('2026-03-01T11:00:00Z', C))]
        r = near_duplicate_split(split('0.3', docs=docs, holdout=['XC']))
        # Edges a-b (3/5) and b-c (1/3 >= 0.3); a-c is 1/7 < 0.3 but a joins c's test group through b.
        self.assertEqual([p['documentIds'] for p in r['nearDuplicatePairs']], [['a', 'b'], ['b', 'c']])
        self.assertEqual(r['counts']['crossingPairsBeforeGrouping'], 1)
        self.assertEqual([(g['side'], g['documentIds']) for g in r['groups']], [('test', ['a', 'b', 'c'])])
        self.assertEqual(r['counts']['documentsMovedToTest'], 2)

    def test_matches_slice1_when_no_near_duplicates_and_fixes_its_edit_leak(self):
        c = split('1')
        r = near_duplicate_split(c)
        base = holdout_split(dict(documents=c['documents'], holdoutIssuerIds=['BBB'], cutoff=c['cutoff'], requestedAssurance='none'))
        self.assertEqual(sorted((x['clusterId'], x['side']) for x in r['clusters']),
                         sorted((x['clusterId'], x['side']) for x in base['clusters']))
        self.assertEqual(r['trainVersionsWithheldAtOrAfterCutoff'], base['trainVersionsWithheldAtOrAfterCutoff'])
        # Holdout-issuer n8 is later edited to n4's exact text: slice 1 fails, slice 2 groups n4 with n8 on the test side.
        docs = corpus() + [doc('n8', ['BBB'], '2026-03-01T15:00:00Z', ('2026-03-01T15:00:00Z', 'Beta update'),
                               ('2026-03-01T16:00:00Z', 'gamma plant restarts after outage'))]
        with self.assertRaises(NumericalError) as e:
            holdout_split(dict(documents=docs, holdoutIssuerIds=['BBB'], cutoff=c['cutoff'], requestedAssurance='none'))
        self.assertEqual(e.exception.code, 'CLUSTER_LEAKAGE')
        r = near_duplicate_split(split('0.9', docs=docs))
        pair = [p for p in r['nearDuplicatePairs'] if p['documentIds'] == ['n4', 'n8']][0]
        self.assertEqual((pair['versionIds'], pair['jaccardExact']), (['v1', 'v2'], q(1)))
        self.assertEqual({x['representativeDocumentId']: x['side'] for x in r['clusters']}['n4'], 'test')

    def test_leakage_guard_is_hard_error(self):
        # Sabotage the grouping (no unions): the near-duplicate pair would straddle the split and must be refused.
        with mock.patch.object(sentiment_outcomes, 'union_find', lambda n, edges: list(range(n))):
            with self.assertRaises(NumericalError) as e:
                near_duplicate_split(split())
        self.assertEqual(e.exception.code, 'NEAR_DUPLICATE_LEAKAGE')

    def test_split_invalid_inputs(self):
        for key, value, code in [('shingleSize', 0, 'INVALID_INTEGER'), ('shingleSize', 9, 'INVALID_INTEGER'),
                                 ('jaccardThreshold', '0', 'JACCARD_THRESHOLD_RANGE'),
                                 ('jaccardThreshold', '1.1', 'JACCARD_THRESHOLD_RANGE'),
                                 ('jaccardThreshold', 0.5, 'INVALID_DECIMAL'), ('cutoff', '2026-03-02T00:00:00', 'NON_UTC_TIMESTAMP')]:
            c = split(); c[key] = value
            with self.subTest(key=key, value=value), self.assertRaises(NumericalError) as e:
                near_duplicate_split(c)
            self.assertEqual(e.exception.code, code)
        c = split(); c['extra'] = 1
        with self.assertRaises(NumericalError):
            near_duplicate_split(c)


class NetOutcomeTests(unittest.TestCase):
    def test_sign_rule_with_both_flagged_policies(self):
        r = sentiment_net_outcomes(outcomes())
        p = pos(r)
        # Eligible AAA (+1), BBB (-1); CCC contradictory, DDD stale excluded; EEE no signal. Scale 1/2 each.
        self.assertEqual([p[i]['weightExact'] for i in ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']],
                         [q('1/2'), q('-1/2'), q(0), q(0), q(0)])
        self.assertEqual([p[i]['eligibility'] for i in ['CCC', 'DDD', 'EEE']], ['excluded_flagged', 'excluded_flagged', 'excluded_no_signal'])
        o = r['netOutcome']
        # Gross .5*.05 + (-.5)(-.02) = .035; flat book -> turnover 1, cost .001; net .034.
        self.assertEqual((o['grossReturnExact'], o['turnoverExact'], o['costExact'], o['netReturnExact']),
                         (q('7/200'), q(1), q('1/1000'), q('17/500')))
        self.assertEqual((o['grossExposureExact'], o['netExposureExact']), (q(1), q(0)))
        self.assertEqual(r['counts'], dict(declaredIssuers=5, withSignal=4, noSignal=1, flagged=2, flaggedIncluded=0,
                                           flaggedExcluded=2, eligible=2, zeroScore=0, positioned=2))
        self.assertEqual((r['computationStatus'], r['previousPositionsBasis']), ('computed_provisional', 'none_declared_assumed_flat'))
        o = sentiment_net_outcomes(outcomes(cap='2', policy='include'))
        # Signs +,-,+,+ -> |s| sum 4, weights ±1/2: gross .025+.01+.015+.005 = .055; turnover 2, cost .002; net .053.
        self.assertEqual([x['weightExact'] for x in o['positions']], [q('1/2'), q('-1/2'), q('1/2'), q('1/2'), q(0)])
        self.assertEqual((o['netOutcome']['grossReturnExact'], o['netOutcome']['netReturnExact']), (q('11/200'), q('53/1000')))
        self.assertEqual((o['counts']['flaggedIncluded'], o['counts']['flaggedExcluded']), (2, 0))

    def test_previous_positions_reduce_turnover(self):
        r = sentiment_net_outcomes(outcomes(prev=[dict(issuerId='AAA', weight='0.5'), dict(issuerId='BBB', weight='-0.25')]))
        o = r['netOutcome']
        # |.5-.5| + |-.5+.25| = .25; cost .00025; net .035 - .00025 = 139/4000.
        self.assertEqual((o['turnoverExact'], o['costExact'], o['netReturnExact']), (q('1/4'), q('1/4000'), q('139/4000')))
        # Unwinding a previous CCC holding is traded too: |.5-.25| + .5 + |0-.25| = 1.
        r = sentiment_net_outcomes(outcomes(prev=[dict(issuerId='AAA', weight='0.25'), dict(issuerId='CCC', weight='0.25')]))
        self.assertEqual(r['netOutcome']['turnoverExact'], q(1))

    def test_rank_rule_demeaned(self):
        o = sentiment_net_outcomes(outcomes(kind='rank', rate='0.002', policy='include'))
        # Signals .8,-.4,.2,.1 -> ranks 4,1,3,2, mean 2.5 -> 1.5,-1.5,.5,-.5; sum|d| = 4 -> 3/8,-3/8,1/8,-1/8.
        self.assertEqual([x['weightExact'] for x in o['positions']], [q('3/8'), q('-3/8'), q('1/8'), q('-1/8'), q(0)])
        self.assertEqual(o['positions'][0]['score'], q('3/2'))
        # Gross 3/8*.05 + 3/8*.02 + 1/8*.03 - 1/8*.01 = .02875; cost .002*1; net .02675.
        self.assertEqual((o['netOutcome']['grossReturnExact'], o['netOutcome']['netReturnExact']), (q('23/800'), q('107/4000')))
        self.assertEqual(o['netOutcome']['netExposureExact'], q(0))
        self.assertAlmostEqual(o['netOutcome']['netReturn'], 0.02675, places=15)

    def test_flat_when_everything_excluded(self):
        c = outcomes(kind='rank', prev=[dict(issuerId='AAA', weight='0.4')]); c['signal']['maxStaleHours'] = 1
        o = sentiment_net_outcomes(c)
        # Every signal is now stale and excluded: no positions; unwinding AAA .4 costs .0004, net -.0004.
        self.assertEqual((o['positionStatus'], o['counts']['eligible'], o['counts']['flaggedExcluded']), ('flat_constant_ranks', 0, 4))
        self.assertEqual((o['netOutcome']['grossReturnExact'], o['netOutcome']['netReturnExact']), (q(0), q('-1/2500')))
        c = outcomes(); c['signal']['maxStaleHours'] = 1
        self.assertEqual(sentiment_net_outcomes(c)['positionStatus'], 'flat_no_eligible_nonzero_signal')

    def test_missing_return_for_positioned_issuer_is_unavailable(self):
        c = outcomes(); c['forwardReturns'] = c['forwardReturns'][1:]
        o = sentiment_net_outcomes(c)
        self.assertEqual((o['computationStatus'], o['netOutcome']['missingReturnIssuers']), ('unavailable_missing_forward_returns', ['AAA']))
        self.assertIsNone(o['netOutcome']['netReturnExact'])
        self.assertEqual(o['netOutcome']['costExact'], q('1/1000'))
        # A missing return for an unpositioned issuer (EEE) does not matter.
        c = outcomes(); c['forwardReturns'] = c['forwardReturns'][:4]
        self.assertEqual(sentiment_net_outcomes(c)['netOutcome']['netReturnExact'], q('17/500'))

    def test_look_ahead_horizon_and_invalid_inputs(self):
        def mutate(f):
            c = outcomes(); f(c); return c
        cases = [(lambda c: c['forwardReturns'].__setitem__(0, ret('AAA', '0.05', '2026-03-02T14:00:00Z', '2026-03-07T14:00:00Z')), 'LOOK_AHEAD'),
                 (lambda c: c['forwardReturns'].__setitem__(0, ret('AAA', '0.05', end='2026-03-08T15:00:00Z')), 'HORIZON_MISMATCH'),
                 (lambda c: c['forwardReturns'].append(ret('AAA', '0.01')), 'DUPLICATE_RETURN'),
                 (lambda c: c['forwardReturns'].append(ret('ZZZ', '0.01')), 'UNKNOWN_ISSUER'),
                 (lambda c: c['forwardReturns'].__setitem__(0, ret('AAA', '-1.5')), 'RETURN_RANGE'),
                 (lambda c: c['positionRule'].update(kind='equal'), 'POSITION_RULE_KIND'),
                 (lambda c: c['positionRule'].update(grossCap='0'), 'GROSS_CAP_RANGE'),
                 (lambda c: c.update(costRate='0.2'), 'COST_RATE_RANGE'),
                 (lambda c: c.update(flaggedIssuerPolicy='drop'), 'FLAGGED_POLICY'),
                 (lambda c: c.update(previousPositions=[dict(issuerId='AAA', weight='0.1')] * 2), 'DUPLICATE_POSITION'),
                 (lambda c: c['signal'].update(decisionTime='2026-03-02T14:00:00'), 'NON_UTC_TIMESTAMP')]
        for f, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                sentiment_net_outcomes(mutate(f))
            self.assertEqual(e.exception.code, code)

    def test_immutability_metadata_and_proof_required(self):
        c = outcomes(prev=[dict(issuerId='AAA', weight='0.1')]); before = copy.deepcopy(c)
        r = sentiment_net_outcomes(c)
        s = split(); s_before = copy.deepcopy(s); near_duplicate_split(s)
        self.assertEqual((c, s), (before, s_before))
        self.assertEqual((r['model'], r['modelVersion'], r['experimentStatus']), ('GF-M72', 'sentiment-outcomes-1.0.0', 'not_run'))
        self.assertEqual(r['base']['modelVersion'], 'sentiment-signal-1.0.0')
        c['signal']['requestedAssurance'] = 'proof_required'
        self.assertEqual(sentiment_net_outcomes(c)['code'], 'UNSUPPORTED_CAPABILITY')
        s['requestedAssurance'] = 'proof_required'
        self.assertEqual(near_duplicate_split(s)['computationStatus'], 'blocked')

    def test_reference_study_specs_execute(self):
        for name, n in [('sentiment-signal-2026-12-04', 6), ('sentiment-outcomes-2026-12-04', 7)]:
            spec = json.loads((SPECS / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), n)


if __name__ == '__main__':
    unittest.main()
