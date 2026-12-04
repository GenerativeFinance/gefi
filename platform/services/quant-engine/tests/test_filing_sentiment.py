import copy
import unittest
from gefi_quant.filing_sentiment import analyse_filing, evaluate_spans
from gefi_quant.cash import NumericalError

BODY = 'Revenue improved strongly. We do not expect improved margins. Litigation may adversely affect results.'


def filing(id='10k-2024', issuer='acme', text=BODY, published='2024-03-01T12:00:00Z', version=1, fmt='text', language='en'):
    return dict(id=id, issuerId=issuer, version=version, language=language, publishedAt=published, sourceFormat=fmt,
                sections=[dict(id='mdna', title="Management's discussion", text=text)])


def config():
    lexicon = dict(id='lm-subset', version='2024.1', language='en', negations=['not', 'no'],
                   categories=dict(positive=['improved'], negative=['adversely'], uncertainty=['may'], litigious=['litigation'],
                                   forward_looking=['expect', 'we expect']))
    return dict(filing=filing(), lexicon=lexicon, negationWindow=3, requestedAssurance='none',
                previousFilings=[filing('10k-2023', text='Revenue improved.', published='2023-03-01T12:00:00Z'),
                                 filing('10k-2025', published='2025-03-01T12:00:00Z'), filing('other', issuer='beta', published='2023-01-01T00:00:00Z')])


class FilingSentimentTests(unittest.TestCase):
    def test_hand_spans_offsets_and_negation(self):
        c = config(); before = copy.deepcopy(c); r = analyse_filing(c)
        self.assertEqual(c, before)
        got = [(s['start'], s['end'], s['label']) for s in r['spans']]
        self.assertEqual(got, [(0, 26, 'tone_positive'), (27, 61, 'tone_negative'), (27, 61, 'forward_looking'),
                               (62, 102, 'tone_negative'), (62, 102, 'risk')])
        for s in r['spans']:
            self.assertEqual(BODY[s['start']:s['end']], s['quote'])
            for e in s['evidence']:
                self.assertEqual(BODY[e['start']:e['end']], e['quote'])
        negated = [e for e in r['spans'][1]['evidence'] if e['negated']]
        self.assertEqual([(e['term'], e['category']) for e in negated], [('improved', 'negative')])
        a = r['aggregates']
        self.assertEqual(a['termCounts'], dict(positive=1, negative=2, uncertainty=1, litigious=1, forward_looking=1))
        self.assertEqual((a['words'], a['netTone'], a['sourceCoverage']), (14, '-0.333333333333', '1.000000000000'))
        self.assertIsNone(r['classProbabilities'])

    def test_negation_window_zero_keeps_positive(self):
        c = config(); c['negationWindow'] = 0
        self.assertEqual(analyse_filing(c)['spans'][1]['label'], 'tone_positive')

    def test_previous_filing_excludes_future_and_other_issuers(self):
        r = analyse_filing(config())
        p = r['previousComparison']
        self.assertEqual((p['filingId'], p['relation']), ('10k-2023', 'prior_filing'))
        self.assertEqual(p['netToneChange'], '-1.333333333333')  # -1/3 - 1
        self.assertEqual(p['termCountChange']['negative'], 2)
        self.assertEqual(r['previousExcluded'], {'futureOrSimultaneous': 1, 'otherIssuer': 1})

    def test_amendment_relation(self):
        c = config(); c['filing']['version'] = 2
        c['previousFilings'] = [filing(published='2024-02-01T00:00:00Z')]
        self.assertEqual(analyse_filing(c)['previousComparison']['relation'], 'amendment')

    def test_scanned_malformed_empty_and_language_abstain(self):
        for f, reason in [(filing(fmt='ocr_text', text='|| 1l1 ## 0O0 // ~~ 1|1'), 'LOW_QUALITY_SCAN'),
                          (filing(text='Rev��nue improved'), 'MALFORMED_TEXT'), (filing(text='   \n'), 'EMPTY_TEXT'),
                          (filing(language='de'), 'UNSUPPORTED_LANGUAGE')]:
            c = config(); c['filing'] = f; c['previousFilings'] = []
            r = analyse_filing(c)
            self.assertEqual(r['measurementStatus'], 'abstained')
            self.assertEqual(r['sections'][0]['reason'], reason)
            self.assertEqual(r['spans'], [])
            self.assertIsNone(r['aggregates']['netTone'])

    def test_partial_abstention_reports_coverage(self):
        c = config(); c['filing']['sections'].append(dict(id='exhibit', title='scan', text='�' * 10))
        r = analyse_filing(c)
        self.assertEqual(r['measurementStatus'], 'measured')
        self.assertEqual(r['aggregates']['sourceCoverage'], '0.910714285714')  # 102/112

    def test_invalid_inputs_rejected(self):
        cases = []
        c = config(); c['lexicon']['categories']['negative'].append('improved'); cases.append((c, 'AMBIGUOUS_TERM'))
        c = config(); c['lexicon']['categories']['positive'] = ['Improved']; cases.append((c, 'INVALID_TERM'))
        c = config(); c['filing']['publishedAt'] = '2024-03-01'; cases.append((c, 'INVALID_TIMESTAMP'))
        c = config(); c['filing']['sections'].append(copy.deepcopy(c['filing']['sections'][0])); cases.append((c, 'DUPLICATE_SECTION'))
        c = config(); c['negationWindow'] = 11; cases.append((c, 'INVALID_INTEGER'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                analyse_filing(c)
            self.assertEqual(e.exception.code, code)

    def test_proof_required_is_blocked(self):
        c = config(); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(analyse_filing(c)['code'], 'UNSUPPORTED_CAPABILITY')


def span(s, e, label, section='s'):
    return dict(sectionId=section, start=s, end=e, label=label)


def evaluation():
    reg = dict(id='m03-reg', registeredAt='2024-01-01T00:00:00Z', splitId='issuer-time', informationCutoff='2023-12-31T00:00:00Z',
               baselineId='lexicon-lm-subset', thresholds=dict(minSpanF1='0.5'))
    doc = dict(filingId='a', issuerId='x', publishedAt='2024-02-01T00:00:00Z', split='test', abstained=False, sectionLengths=dict(s=100),
               predicted=[span(0, 26, 'tone_positive'), span(27, 61, 'forward_looking')], gold=[span(0, 26, 'tone_positive'), span(27, 61, 'tone_negative')])
    return dict(registration=reg, documents=[
        doc, dict(doc, filingId='b', issuerId='z', abstained=True, sectionLengths=dict(s=50), predicted=[], gold=[span(0, 5, 'risk')]),
        dict(doc, filingId='t', issuerId='y', publishedAt='2023-06-01T00:00:00Z', split='train')])


class FilingEvaluationTests(unittest.TestCase):
    def test_hand_span_metrics(self):
        r = evaluate_spans(evaluation())
        self.assertEqual(r['spanF1'], '0.400000000000')  # tp1 fp1 fn2
        self.assertEqual(r['macroF1'], '0.250000000000')
        self.assertEqual(r['perLabelF1']['tone_positive'], '1.000000000000')
        self.assertEqual(r['abstentionRate'], '0.500000000000')
        self.assertEqual(r['sourceCoverage'], '0.666666666667')
        self.assertEqual(r['calibration']['status'], 'unavailable')
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_leakage_offsets_and_registration(self):
        cases = []
        c = evaluation(); c['documents'][2]['issuerId'] = 'x'; cases.append((c, 'ISSUER_LEAKAGE'))
        c = evaluation(); c['documents'][2]['publishedAt'] = '2024-03-01T00:00:00Z'; cases.append((c, 'FUTURE_FILING_IN_TRAINING'))
        c = evaluation(); c['documents'][0]['gold'][0]['end'] = 101; cases.append((c, 'INVALID_OFFSET'))
        c = evaluation(); c['documents'][0]['predicted'][0]['start'] = 26; cases.append((c, 'INVALID_OFFSET'))
        c = evaluation(); c['registration']['registeredAt'] = '2024-02-02T00:00:00Z'; cases.append((c, 'THRESHOLD_AFTER_OUTCOME'))
        c = evaluation(); c['documents'] = c['documents'][:2]; cases.append((c, 'SPLIT_REQUIRED'))
        for c, code in cases:
            with self.assertRaises(NumericalError) as e:
                evaluate_spans(c)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
