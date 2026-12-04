import copy
import unittest
from gefi_quant.sentiment_signal import sentiment_signal, holdout_split, evaluate_signal, instant
from gefi_quant.cash import NumericalError


def doc(i, issuers, source, first, *texts, kind='news', licensed=True):
    """texts are (publishedAt, text) pairs; the first one must be the first publication."""
    return dict(documentId=i, issuerIds=issuers, sourceId=source, kind=kind, firstPublishedAt=first,
                versions=[dict(versionId=f'v{n}', publishedAt=t, text=x) for n, (t, x) in enumerate(texts, 1)],
                license=dict(licensed=licensed))


def lab(d, v, label, score):
    return dict(documentId=d, versionId=v, label=label, score=score, classifierId='clf', classifierVersion='1.0.0')


def config():
    # Decision 2026-03-02 14:00Z, lookback 96h (window starts 2026-02-26 14:00Z), stale after 48h.
    docs = [
        doc('d1', ['AAA'], 'wire', '2026-03-02T09:00:00Z', ('2026-03-02T09:00:00Z', 'Acme beats estimates, raises guidance.')),
        # Syndicated copy: same text after normalisation (case, punctuation, whitespace).
        doc('d2', ['AAA'], 'portal', '2026-03-02T10:00:00Z', ('2026-03-02T10:00:00Z', 'ACME beats estimates   raises guidance!!')),
        # Transcript edited at 16:00Z, after the decision time: the edit must not leak.
        doc('d3', ['AAA'], 'desk', '2026-03-01T12:00:00Z', ('2026-03-01T12:00:00Z', 'Acme management cautious on margins'),
            ('2026-03-02T16:00:00Z', 'Acme management very bullish on margins'), kind='transcript'),
        doc('d4', ['BBB'], 'wire', '2026-03-01T09:00:00Z', ('2026-03-01T09:00:00Z', 'Beta note'), kind='licensed_note', licensed=False),
        doc('d5', ['BBB'], 'wire', '2026-03-03T09:00:00Z', ('2026-03-03T09:00:00Z', 'Beta tomorrow story')),
        doc('d6', ['BBB'], 'desk', '2026-02-27T10:00:00Z', ('2026-02-27T10:00:00Z', 'Beta plant fire disrupts output')),
        doc('d7', ['DDD'], 'agency', '2026-03-02T08:00:00Z', ('2026-03-02T08:00:00Z', 'Delta wins contract')),
    ]
    labels = [lab('d1', 'v1', 'positive', '0.8'), lab('d2', 'v1', 'positive', '0.6'), lab('d3', 'v1', 'negative', '-0.4'),
              lab('d3', 'v2', 'positive', '0.9'), lab('d6', 'v1', 'negative', '-0.7'), lab('d7', 'v1', 'positive', '0.1')]
    return dict(decisionTime='2026-03-02T14:00:00Z', horizonDays=5, lookbackHours=96, maxStaleHours=48,
                agreementThreshold='0.6', issuerIds=['AAA', 'BBB', 'CCC', 'DDD'], documents=docs, labels=labels,
                requestedAssurance='none')


def by_issuer(r):
    return {s['issuerId']: s for s in r['signals']}


def window(issuer, ret, start='2026-03-02T15:00:00Z', end='2026-03-07T15:00:00Z'):
    return dict(issuerId=issuer, windowStart=start, windowEnd=end, **{'return': ret})


def evaluation(delay=6):
    items = [('pos', 'positive', 'positive'), ('pos2', 'positive', 'positive'), ('pos3', 'negative', 'positive'),
             ('neg1', 'negative', 'negative'), ('neg2', 'positive', 'negative'), ('neu1', 'neutral', 'neutral')]
    return dict(signal=config(), classifications=[dict(itemId=i, predicted=p, gold=g) for i, p, g in items],
                forwardReturns=[window('AAA', '0.01'), window('BBB', '-0.01'), window('CCC', '0.02'), window('DDD', '0.03')],
                publicationDelayHours=delay, requestedAssurance='none')


class SentimentSignalTests(unittest.TestCase):
    def test_syndicated_duplicate_counted_once_and_contradictory(self):
        r = sentiment_signal(config())
        a = by_issuer(r)['AAA']
        # Clusters {d1,d2} (rep d1, 0.8) and {d3 v1} (-0.4): mean (0.8-0.4)/2 = 0.2, not (0.8+0.6-0.4)/3.
        self.assertEqual(a['signalExact'], dict(numerator='1', denominator='5'))
        self.assertEqual(a['clusterCount'], 2)
        # One positive, one negative: agreement 1/2 < 0.6 -> contradictory; newest cluster 5h old -> not stale.
        self.assertEqual(a['agreementExact'], dict(numerator='1', denominator='2'))
        self.assertEqual(a['flags'], ['contradictory'])
        syndicated = [x for x in a['attribution'] if x['representative']['documentId'] == 'd1'][0]
        self.assertEqual(syndicated['documentIds'], ['d1', 'd2'])
        self.assertEqual(syndicated['sourceIds'], ['portal', 'wire'])
        self.assertEqual(syndicated['weight'], dict(numerator='1', denominator='2'))
        cluster = [c for c in r['clusters'] if c['representativeDocumentId'] == 'd1'][0]
        self.assertEqual((cluster['duplicateDocumentIds'], cluster['firstPublishedAt']), (['d2'], '2026-03-02T09:00:00Z'))
        self.assertEqual(r['inference'], 'caller_supplied_labels_only')
        # Threshold 0.5: agreement 1/2 is not below it, so no contradictory flag.
        c = config(); c['agreementThreshold'] = '0.5'
        self.assertEqual(by_issuer(sentiment_signal(c))['AAA']['flags'], [])

    def test_edit_after_decision_time_ignored_and_counted(self):
        r = sentiment_signal(config())
        # d3 v2 (published 16:00Z > 14:00Z decision) label 0.9 ignored; with it AAA would be (0.8+0.9)/2.
        self.assertEqual(r['labelAudit'], dict(supplied=6, used=4, ignoredNonSelectedVersion=1,
                                               ignoredExcludedDocument=0, ignoredDuplicateMember=1))
        d3 = [c for c in r['clusters'] if c['representativeDocumentId'] == 'd3'][0]
        self.assertEqual(d3['selectedVersions'], [dict(documentId='d3', versionId='v1', laterVersionsWithheld=1)])
        c = config(); c['decisionTime'] = '2026-03-02T17:00:00Z'
        later = sentiment_signal(c)
        # Once v2 is published: (0.8 + 0.9)/2 = 17/20; v1's label is now the non-selected one.
        self.assertEqual(by_issuer(later)['AAA']['signalExact'], dict(numerator='17', denominator='20'))
        self.assertEqual(later['labelAudit']['ignoredNonSelectedVersion'], 1)

    def test_stale_exclusions_and_no_sources(self):
        r = sentiment_signal(config()); s = by_issuer(r)
        # BBB: only d6 (2026-02-27 10:00Z) within lookback; age 76h > 48h -> stale; signal -0.7, agreement 1.
        self.assertEqual(s['BBB']['signal'], -0.7); self.assertEqual(s['BBB']['flags'], ['stale'])
        self.assertEqual(s['BBB']['agreement'], 1.0)
        self.assertEqual(s['CCC']['status'], 'no_sources'); self.assertIsNone(s['CCC']['signal'])
        self.assertEqual(sorted((e['documentId'], e['reason']) for e in r['excludedDocuments']),
                         [('d4', 'unlicensed'), ('d5', 'not_yet_published')])
        # Lookback 72h starts 2026-02-27 14:00Z, after d6 -> BBB has no sources, d6 retained as outside_lookback.
        c = config(); c['lookbackHours'] = 72; r = sentiment_signal(c)
        self.assertEqual(by_issuer(r)['BBB']['status'], 'no_sources')
        self.assertEqual([x['status'] for x in r['clusters'] if x['representativeDocumentId'] == 'd6'], ['outside_lookback'])

    def test_strict_utc_timestamps(self):
        self.assertEqual(instant('2026-03-02T14:30:00Z', 't').hour, 14)
        for value, code in [('2026-03-02T14:30:00', 'NON_UTC_TIMESTAMP'), ('2026-03-02T14:30:00+01:00', 'NON_UTC_TIMESTAMP'),
                            ('2026-03-02T14:30:00+00:00', 'NON_UTC_TIMESTAMP'), ('2026-02-30T00:00:00Z', 'INVALID_TIMESTAMP'),
                            ('2026-03-02 14:30:00Z', 'INVALID_TIMESTAMP'), (20260302, 'INVALID_TIMESTAMP')]:
            with self.subTest(value=value), self.assertRaises(NumericalError) as e:
                instant(value, 't')
            self.assertEqual(e.exception.code, code)
        c = config(); c['decisionTime'] = '2026-03-02T14:00:00'
        with self.assertRaises(NumericalError) as e:
            sentiment_signal(c)
        self.assertEqual(e.exception.code, 'NON_UTC_TIMESTAMP')

    def test_invalid_inputs_have_specific_codes(self):
        def mutate(f):
            c = config(); f(c); return c
        cases = [
            (lambda c: c['labels'].append(lab('d1', 'v9', 'positive', '0.1')), 'UNKNOWN_VERSION'),
            (lambda c: c['labels'].append(lab('d1', 'v1', 'positive', '0.1')), 'DUPLICATE_LABEL'),
            (lambda c: c['labels'][0].update(score='1.5'), 'SCORE_RANGE'),
            (lambda c: c['labels'][0].update(label='bullish'), 'INVALID_LABEL'),
            (lambda c: c['labels'][0].update(classifierVersion='2.0.0'), 'MIXED_CLASSIFIERS'),
            (lambda c: c['documents'].append(copy.deepcopy(c['documents'][0])), 'DUPLICATE_DOCUMENT'),
            (lambda c: c['documents'][2]['versions'].reverse(), 'VERSION_ORDER'),
            (lambda c: c['documents'][0].update(firstPublishedAt='2026-03-02T08:00:00Z'), 'FIRST_PUBLICATION_MISMATCH'),
            (lambda c: c['documents'][0].update(kind='tweet'), 'DOCUMENT_KIND'),
            (lambda c: c.update(agreementThreshold='0'), 'AGREEMENT_THRESHOLD_RANGE'),
            (lambda c: c.update(issuerIds=['AAA', 'AAA']), 'ISSUER_IDS'),
            (lambda c: c.update(extra=1), 'INPUT_FIELDS'),
        ]
        for f, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                sentiment_signal(mutate(f))
            self.assertEqual(e.exception.code, code)

    def test_holdout_split_moves_duplicates_together(self):
        r = holdout_split(dict(documents=config()['documents'], holdoutIssuerIds=['BBB'],
                               cutoff='2026-03-02T09:30:00Z', requestedAssurance='none'))
        sides = {x['representativeDocumentId']: (x['side'], x['documentIds'], x['reasons']) for x in r['clusters']}
        # d2 is first published at 10:00Z (after cutoff) but its cluster first publication is d1's 09:00Z -> train with d1.
        self.assertEqual(sides['d1'], ('train', ['d1', 'd2'], ['train_eligible']))
        self.assertEqual(sides['d5'], ('test', ['d5'], ['holdout_issuer', 'at_or_after_cutoff']))
        self.assertEqual(sides['d6'][0], 'test'); self.assertEqual(sides['d7'][0], 'train')
        self.assertEqual(r['counts'], dict(train=dict(clusters=3, documents=4), test=dict(clusters=2, documents=2)))
        self.assertEqual(r['duplicateDocumentsMovedWithCluster'], 1)
        # Withheld from train: d2 v1 (10:00Z) and d3 v2 (16:00Z), both at/after the 09:30Z cutoff.
        self.assertEqual(r['trainVersionsWithheldAtOrAfterCutoff'], 2)
        self.assertEqual(r['excludedDocuments'], [dict(documentId='d4', reason='unlicensed')])

    def test_holdout_text_leakage_is_hard_error(self):
        docs = config()['documents']
        # Holdout-issuer d8 is later edited to the exact text of train transcript d3 v1.
        docs.append(doc('d8', ['BBB'], 'desk', '2026-03-02T11:00:00Z', ('2026-03-02T11:00:00Z', 'Beta update'),
                        ('2026-03-02T12:00:00Z', 'Acme management: cautious on margins.')))
        with self.assertRaises(NumericalError) as e:
            holdout_split(dict(documents=docs, holdoutIssuerIds=['BBB'], cutoff='2026-03-02T09:30:00Z', requestedAssurance='none'))
        self.assertEqual(e.exception.code, 'CLUSTER_LEAKAGE')

    def test_macro_f1_hand_computed(self):
        f = evaluate_signal(evaluation())['classification']
        # positive tp2 fp1 fn1 -> 4/6; negative tp1 fp1 fn1 -> 2/4; neutral tp1 -> 1; macro (2/3+1/2+1)/3 = 13/18.
        self.assertEqual([x['f1'] for x in f['perClass']], [0.5, 1.0, 2 / 3])
        self.assertEqual(f['macroF1Exact'], dict(numerator='13', denominator='18'))
        c = evaluation(); c['classifications'] = [x for x in c['classifications'] if x['gold'] != 'neutral']
        f = evaluate_signal(c)['classification']
        # Neutral has no support -> null, macro over the two supported classes: (2/3+1/2)/2 = 7/12.
        self.assertIsNone(f['perClass'][1]['f1']); self.assertEqual(f['perClass'][1]['status'], 'no_support')
        self.assertEqual(f['macroF1Exact'], dict(numerator='7', denominator='12'))

    def test_information_coefficient_and_coverage(self):
        r = evaluate_signal(evaluation())
        # Signals AAA .2, BBB -.7, DDD .1 -> ranks 3,1,2; returns .01,-.01,.03 -> ranks 2,1,3.
        # d^2 = 1+0+1 = 2; rho = 1 - 6*2/(3*(9-1)) = 0.5. CCC has no signal and is excluded.
        self.assertAlmostEqual(r['informationCoefficient']['value'], 0.5, places=12)
        self.assertEqual(r['informationCoefficient']['issuersExcluded'], [dict(issuerId='CCC', reason='no_signal')])
        self.assertEqual(r['attributionCoverage']['exact'], dict(numerator='3', denominator='4'))
        self.assertEqual(r['netOutcomesAfterCosts'], 'not_implemented_cost_and_portfolio_mapping_required')

    def test_look_ahead_and_horizon_mismatch(self):
        c = evaluation(); c['forwardReturns'][0] = window('AAA', '0.01', '2026-03-02T14:00:00Z', '2026-03-07T14:00:00Z')
        with self.assertRaises(NumericalError) as e:
            evaluate_signal(c)
        self.assertEqual(e.exception.code, 'LOOK_AHEAD')
        c = evaluation(); c['forwardReturns'][0] = window('AAA', '0.01', end='2026-03-08T15:00:00Z')
        with self.assertRaises(NumericalError) as e:
            evaluate_signal(c)
        self.assertEqual(e.exception.code, 'HORIZON_MISMATCH')

    def test_publication_delay_changes_visible_documents(self):
        d = evaluate_signal(evaluation(6))['publicationDelay']
        # +6h: d1 09:00->15:00 and d2 10:00->16:00 are after 14:00Z; d7 08:00->14:00 stays visible (<=).
        self.assertEqual(d['newlyHiddenDocuments'], ['d1', 'd2'])
        aaa = [x for x in d['perIssuer'] if x['issuerId'] == 'AAA'][0]
        # AAA falls from 0.2 to d3 alone (-0.4): |0.2 - (-0.4)| = 0.6.
        self.assertAlmostEqual(aaa['absoluteChange'], 0.6, places=12)
        self.assertAlmostEqual(d['maxAbsoluteSignalChange'], 0.6, places=12)
        self.assertEqual(evaluate_signal(evaluation(0))['publicationDelay']['maxAbsoluteSignalChange'], 0.0)

    def test_source_removal_sensitivity(self):
        s = {x['sourceId']: x for x in evaluate_signal(evaluation())['sourceRemoval']['perSource']}
        # Without wire, d2 becomes the representative and its label is used: (0.6-0.4)/2 = 0.1, change 0.1.
        self.assertAlmostEqual(s['wire']['maxAbsoluteSignalChange'], 0.1, places=12)
        self.assertEqual(s['portal']['maxAbsoluteSignalChange'], 0.0)
        # Without desk: AAA = 0.8 (change 0.6) and BBB loses its only source.
        self.assertAlmostEqual(s['desk']['maxAbsoluteSignalChange'], 0.6, places=12)
        self.assertEqual(s['desk']['issuersLosingSignal'], 1); self.assertEqual(s['agency']['issuersLosingSignal'], 1)

    def test_immutability_and_proof_required(self):
        c = evaluation(); before = copy.deepcopy(c)
        evaluate_signal(c); sentiment_signal(c['signal'])
        self.assertEqual(c, before)
        r = sentiment_signal(c['signal'])
        self.assertEqual((r['model'], r['modelVersion'], r['experimentStatus']), ('GF-M72', 'sentiment-signal-1.0.0', 'not_run'))
        c['signal']['requestedAssurance'] = 'proof_required'
        self.assertEqual(sentiment_signal(c['signal'])['code'], 'UNSUPPORTED_CAPABILITY')
        self.assertEqual(evaluate_signal(c)['code'], 'UNSUPPORTED_CAPABILITY')
        self.assertEqual(holdout_split(dict(documents=[], holdoutIssuerIds=['AAA'], cutoff='2026-03-02T00:00:00Z',
                                            requestedAssurance='proof_required'))['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
