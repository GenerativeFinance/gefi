"""GF-M03 sentiment-calibration-1.0.0: a four-passage holdout worked by hand, its time boundaries and its refusals (#116).

Synthetic values only: no filing, reviewer or classifier is represented.
"""
from copy import deepcopy
from fractions import Fraction as F
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.sentiment_calibration import evaluate_sentiment_calibration as evaluate

CLASSES = ('negative', 'neutral', 'positive')
START, CUTOFF = '2026-01-01T00:00:00Z', '2026-07-01T00:00:00Z'


def document(number, issuer, published):
    return {'documentId': f'doc-{number}', 'issuerId': issuer, 'publishedAt': published, 'textSha256': f'{number:064x}'}


def label(value, at):
    return None if value is None else {'value': value, 'labelledAt': at}


def passage(name, doc, value, *probabilities):
    return {'passageId': name, 'documentId': f'doc-{doc}', 'label': label(value, '2026-06-01T00:00:00Z'),
            'probabilities': dict(zip(CLASSES, probabilities, strict=True)) if probabilities else None}


def case():
    return {
        'classifier': {'classifierId': 'synthetic', 'classifierVersion': '1', 'frozenAt': '2025-12-01T00:00:00Z'},
        'registeredAt': '2025-12-15T00:00:00Z', 'holdoutStart': START, 'evaluationCutoff': CUTOFF,
        'binEdges': ['0', '0.25', '0.5', '1'],
        'minimumCounts': {'passages': 4, 'documents': 3, 'issuers': 2, 'labelsPerClass': 1, 'trainingLabels': 4},
        'minimumScoredShare': '0.5', 'acceptance': {'maximumCalibrationError': '0.2125', 'minimumBrierImprovement': '0.3474'},
        'documents': [document(1, 'train-a', '2025-03-01T00:00:00Z'), document(2, 'train-b', '2025-04-01T00:00:00Z'),
                      document(3, 'test-a', '2026-02-01T00:00:00Z'), document(4, 'test-a', '2026-03-01T00:00:00Z'),
                      document(5, 'test-b', '2026-04-01T00:00:00Z'), document(6, 'test-c', '2026-05-01T00:00:00Z')],
        'training': [{'passageId': f't{i}', 'documentId': f'doc-{1 + i % 2}', 'label': label(v, '2025-06-01T00:00:00Z')}
                     for i, v in enumerate(('negative', 'neutral', 'neutral', 'positive', 'ambiguous', 'disputed', None))],
        'holdout': [passage('h1', 3, 'negative', '0.5', '0.25', '0.25'), passage('h2', 3, 'neutral', '0.25', '0.5', '0.25'),
                    passage('h3', 4, 'positive', '0', '0', '1'), passage('h4', 5, 'positive', '0.1', '0.6', '0.3'),
                    passage('h5', 5, 'disputed', '0.2', '0.2', '0.6'), passage('h6', 6, 'ambiguous'),
                    passage('h7', 6, None, '0.2', '0.2', '0.6'), passage('h8', 6, 'neutral')],
        'requestedAssurance': 'none'}


def number(value):
    return None if value is None else F(int(value['numerator']), int(value['denominator']))


def table(metrics):
    return [[(b['count'], number(b['meanForecast']), number(b['observedShare'])) for b in row['bins']]
            for row in metrics['classes']]


class SentimentCalibration(unittest.TestCase):
    def refused(self, code, field, change):
        value = case()
        change(value)
        with self.assertRaises(NumericalError) as caught:
            evaluate(value)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))

    def verdict(self, change):
        value = case()
        change(value)
        r = evaluate(value)
        return r['calibrationVerdict'], r['verdictReasons']

    def test_the_worked_holdout_matches_the_hand_calculation(self):
        value = case()
        before = deepcopy(value)
        r = evaluate(value)
        self.assertEqual(value, before)
        # Squared errors: h1 0.25+0.0625+0.0625 = 0.375, h2 the same, h3 0, h4 0.01+0.36+0.49 = 0.86. Mean 1.61/4.
        self.assertEqual(number(r['forecast']['brierScore']), F(161, 400))
        self.assertEqual(table(r['forecast']), [
            # negative: 0 and 0.1 in the first bin, 0.25 on an edge goes up, 0.5 on an edge goes up and was negative
            [(2, F(1, 20), 0), (1, F(1, 4), 0), (1, F(1, 2), 1)],
            # neutral: 0, then 0.25, then 0.5 (neutral) and 0.6 (not): mean 0.55, share 1/2
            [(1, 0, 0), (1, F(1, 4), 0), (2, F(11, 20), F(1, 2))],
            # positive: nothing below 0.25, then 0.25, 0.25 and 0.3 with one positive: mean 0.8/3; a forecast of 1 is in the last bin
            [(0, None, None), (3, F(4, 15), F(1, 3)), (1, 1, 1)]])
        # Bin gaps times counts over 4: (0.1+0.25+0.5)/4, (0+0.25+0.1)/4 and (0.2+0)/4. Their mean is 0.35/3.
        self.assertEqual([number(row['calibrationError']) for row in r['forecast']['classes']], [F(17, 80), F(7, 80), F(1, 20)])
        self.assertEqual([row['observed'] for row in r['forecast']['classes']], [1, 1, 2])
        self.assertEqual(number(r['forecast']['maximumCalibrationError']), F(17, 80))
        self.assertEqual(number(r['forecast']['meanCalibrationError']), F(7, 60))
        # Baseline 1/4, 1/2, 1/4: errors 0.875 for negative and positive, 0.375 for neutral. Mean (3*0.875+0.375)/4 = 0.75.
        self.assertEqual({k: number(v) for k, v in r['baseline']['classShares'].items()},
                         {'negative': F(1, 4), 'neutral': F(1, 2), 'positive': F(1, 4)})
        self.assertEqual(number(r['baseline']['brierScore']), F(3, 4))
        # Observed shares are 1/4, 1/4 and 1/2, so the baseline is out by 0, 1/4 and 1/4.
        self.assertEqual([number(row['calibrationError']) for row in r['baseline']['classes']], [0, F(1, 4), F(1, 4)])
        self.assertEqual(number(r['baseline']['meanCalibrationError']), F(1, 6))
        self.assertEqual(number(r['brierImprovement']), F(139, 400))
        self.assertEqual((r['calibrationVerdict'], r['verdictReasons']), ('passed', []))
        self.assertEqual((r['experimentStatus'], r['permittedUse']),
                         ('not_run', 'calibration_check_only_not_predictive_or_investment_evidence'))

    def test_missing_ambiguous_and_disputed_passages_are_listed_and_not_scored(self):
        r = evaluate(case())
        self.assertEqual(r['excludedPassages'], [
            {'passageId': 'h5', 'reasons': ['disputed_label']},
            {'passageId': 'h6', 'reasons': ['ambiguous_label', 'missing_probabilities']},
            {'passageId': 'h7', 'reasons': ['missing_label']}, {'passageId': 'h8', 'reasons': ['missing_probabilities']}])
        # h1 to h4 are in three documents of two issuers; all eight passages are in four documents of three issuers.
        self.assertEqual(r['counts'], {
            'supplied': {'passages': 8, 'documents': 4, 'issuers': 3}, 'scored': {'passages': 4, 'documents': 3, 'issuers': 2},
            'scoredShare': {'numerator': '1', 'denominator': '2'},
            'holdoutLabels': {'negative': 1, 'neutral': 2, 'positive': 2, 'ambiguous': 1, 'disputed': 1, 'missing': 1},
            'trainingLabels': {'negative': 1, 'neutral': 2, 'positive': 1, 'ambiguous': 1, 'disputed': 1, 'missing': 1},
            'missingProbabilities': 2, 'excluded': 4, 'documentsWithoutPassages': 0})
        value = case()
        value['holdout'] = value['holdout'][:4]
        smaller = evaluate(value)
        self.assertEqual((smaller['forecast'], smaller['baseline']), (r['forecast'], r['baseline']))
        self.assertEqual(smaller['counts']['documentsWithoutPassages'], 1)

    def test_each_minimum_gives_inconclusive_and_never_a_pass_or_a_failure(self):
        # The worked case sits exactly on these counts (labelsPerClass and trainingLabels included), so one more is too many.
        for name in ('passages', 'documents', 'issuers', 'labelsPerClass', 'trainingLabels'):
            for limit in ('0.2125', '0'):
                def change(v):
                    v['minimumCounts'][name] += 1
                    v['acceptance']['maximumCalibrationError'] = limit
                self.assertEqual(self.verdict(change), ('inconclusive', [f'{name}_below_minimum']))
        self.assertEqual(self.verdict(lambda v: v.update(minimumScoredShare='0.500000000001')),
                         ('inconclusive', ['scoredShare_below_minimum']))

    def test_the_limits_are_an_inclusive_calibration_error_and_a_strict_improvement(self):
        self.assertEqual(self.verdict(lambda v: v['acceptance'].update(maximumCalibrationError='0.212499999999')),
                         ('failed', ['calibration_error_above_limit']))
        self.assertEqual(self.verdict(lambda v: v['acceptance'].update(minimumBrierImprovement='0.3475')),
                         ('failed', ['brier_improvement_not_above_minimum']))

        def copy_the_baseline(v):
            v['acceptance'].update(minimumBrierImprovement='0', maximumCalibrationError='1')
            for row in v['holdout'][:4]:
                row['probabilities'] = dict(zip(CLASSES, ('0.25', '0.5', '0.25')))
        self.assertEqual(self.verdict(copy_the_baseline), ('failed', ['brier_improvement_not_above_minimum']))

    def test_a_class_absent_from_the_holdout_or_from_training(self):
        value = case()
        value['holdout'] = [passage('a', 3, 'negative', '1', '0', '0'), passage('b', 5, 'neutral', '0', '1', '0')]
        value['training'] = value['training'][1:3]  # neutral only
        r = evaluate(value)
        # The forecasts are certain and right. The baseline says neutral every time: errors 1+1+0 and 0, mean 1.
        self.assertEqual((number(r['forecast']['brierScore']), number(r['forecast']['maximumCalibrationError'])), (0, 0))
        self.assertEqual(number(r['baseline']['brierScore']), 1)
        self.assertEqual(table(r['forecast'])[2], [(2, 0, 0), (0, None, None), (0, None, None)])
        self.assertEqual(r['calibrationVerdict'], 'inconclusive')
        self.assertIn('labelsPerClass_below_minimum', r['verdictReasons'])

    def test_no_scored_passage_or_no_usable_training_label_gives_no_score(self):
        value = case()
        value['training'] = value['training'][4:]
        r = evaluate(value)
        self.assertEqual((r['baseline'], r['brierImprovement'], r['verdictReasons']), (None, None, ['trainingLabels_below_minimum']))
        self.assertEqual(number(r['forecast']['brierScore']), F(161, 400))
        for rows in ([], value['holdout'][4:]):
            value['holdout'] = rows
            r = evaluate(value)
            self.assertEqual((r['forecast'], r['baseline'], r['brierImprovement'], r['calibrationVerdict']),
                             (None, None, None, 'inconclusive'))
            self.assertIn('scoredShare_below_minimum', r['verdictReasons'])
        self.assertEqual(r['counts']['scoredShare'], {'numerator': '0', 'denominator': '1'})

    def test_random_cases_match_a_second_calculation(self):
        rng = random.Random(116)
        for _ in range(60):
            value = case()
            cuts = sorted(rng.sample(range(1, 20), rng.randint(0, 5)))
            value['binEdges'] = ['0', *(f'{x * 5 / 100:.2f}' for x in cuts), '1']
            edges = [F(0), *(F(x, 20) for x in cuts), F(1)]
            rows = []
            for i in range(rng.randint(1, 25)):
                a, b = sorted(rng.randint(0, 20) for _ in range(2))
                rows.append((F(a, 20), F(b - a, 20), F(20 - b, 20), rng.choice(CLASSES)))
            value['holdout'] = [passage(f'r{i}', 3, row[3], *(f'{float(p):.2f}' for p in row[:3])) for i, row in enumerate(rows)]
            r = evaluate(value)['forecast']
            # Brier score as 1 - 2 x (forecast of the observed class) + sum of squared forecasts.
            self.assertEqual(number(r['brierScore']),
                             sum(1 - 2 * row[CLASSES.index(row[3])] + sum(p * p for p in row[:3]) for row in rows) / len(rows))
            for k, name in enumerate(CLASSES):
                error, expected = F(0), []
                for low, high in zip(edges, edges[1:]):
                    inside = [row for row in rows if low <= row[k] < high or row[k] == high == 1]
                    if inside:
                        forecast, seen = sum(row[k] for row in inside) / len(inside), F(sum(row[3] == name for row in inside), len(inside))
                        error += F(len(inside), len(rows)) * abs(forecast - seen)
                        expected.append((len(inside), forecast, seen))
                    else:
                        expected.append((0, None, None))
                self.assertEqual(table(r)[k], expected)
                self.assertEqual(number(r['classes'][k]['calibrationError']), error)

    def test_leakage_and_time_order_are_refused_to_the_second(self):
        def published(i, at):
            return lambda v: v['documents'][i].update(publishedAt=at)

        def labelled(side, i, at):
            return lambda v: v[side][i]['label'].update(labelledAt=at)
        late, early = '2026-07-01T00:00:01Z', '2025-12-31T23:59:59Z'
        for code, field, change in (
                ('DOCUMENT_LEAKAGE', 'holdout', lambda v: v['holdout'][7].update(documentId='doc-1')),
                ('ISSUER_LEAKAGE', 'holdout', lambda v: v['documents'][5].update(issuerId='train-b')),
                ('TRAINING_AFTER_HOLDOUT_START', 'training.0.documentId', published(0, START)),
                ('HOLDOUT_BEFORE_START', 'holdout.0.documentId', published(2, early)),
                ('DOCUMENT_AFTER_CUTOFF', 'holdout.5.documentId', published(5, late)),
                ('LABEL_BEFORE_PUBLICATION', 'holdout.0.label.labelledAt', labelled('holdout', 0, '2026-01-31T23:59:59Z')),
                ('LABEL_BEFORE_PUBLICATION', 'training.0.label.labelledAt', labelled('training', 0, '2025-02-01T00:00:00Z')),
                ('TRAINING_LABEL_AFTER_HOLDOUT_START', 'training.4.label.labelledAt', labelled('training', 4, START)),
                ('LABEL_AFTER_CUTOFF', 'holdout.4.label.labelledAt', labelled('holdout', 4, late)),
                ('REGISTRATION_AFTER_HOLDOUT_START', 'registeredAt', lambda v: v.update(registeredAt=START)),
                ('CLASSIFIER_AFTER_HOLDOUT_START', 'classifier.frozenAt', lambda v: v['classifier'].update(frozenAt=START)),
                ('EVALUATION_WINDOW', 'evaluationCutoff', lambda v: v.update(evaluationCutoff=START))):
            with self.subTest(code=code, field=field):
                self.refused(code, field, change)
        # The last permitted second on each side gives the same scores.
        value = case()
        value['classifier']['frozenAt'] = value['registeredAt'] = early
        value['documents'][0]['publishedAt'] = early
        for row in value['training']:
            if row['label']:
                row['label']['labelledAt'] = early
        value['documents'][2]['publishedAt'] = value['holdout'][0]['label']['labelledAt'] = START
        value['documents'][4]['publishedAt'] = CUTOFF
        for i in (3, 4):
            value['holdout'][i]['label']['labelledAt'] = CUTOFF
        self.assertEqual(evaluate(value)['forecast'], evaluate(case())['forecast'])

    def test_bad_probabilities_bins_and_identities_are_refused(self):
        def probabilities(*values):
            return lambda v: v['holdout'][0].update(probabilities=dict(zip(CLASSES, values)))
        for code, field, change in (
                ('PROBABILITY_SUM', 'holdout.0.probabilities', probabilities('0.333333333333', '0.333333333333', '0.333333333333')),
                ('PROBABILITY_SUM', 'holdout.0.probabilities', probabilities('0.5', '0.5', '0.000000000001')),
                ('PROBABILITY_RANGE', 'holdout.0.probabilities', probabilities('-0.5', '0.5', '1')),
                ('INVALID_DECIMAL', 'holdout.0.probabilities.negative', probabilities(0.5, '0.5', '0')),
                ('INPUT_FIELDS', 'holdout.0.probabilities', probabilities('0.5', '0.5')),
                # a bad probability is refused even where the passage would not be scored
                ('PROBABILITY_SUM', 'holdout.4.probabilities', lambda v: v['holdout'][4]['probabilities'].update(neutral='0')),
                ('BIN_EDGES', 'binEdges', lambda v: v.update(binEdges=['0.1', '1'])),
                ('BIN_EDGES', 'binEdges', lambda v: v.update(binEdges=['0', '0.9'])),
                ('BIN_EDGES', 'binEdges', lambda v: v.update(binEdges=['0', '0.5', '0.50', '1'])),
                ('BIN_EDGES', 'binEdges', lambda v: v.update(binEdges=['0'])),
                ('BIN_EDGES', 'binEdges', lambda v: v.update(binEdges='01')),
                ('SHARE_RANGE', 'minimumScoredShare', lambda v: v.update(minimumScoredShare='1.1')),
                ('INVALID_INTEGER', 'minimumCounts.passages', lambda v: v['minimumCounts'].update(passages=0)),
                ('DUPLICATE_DOCUMENT', 'documents.1.documentId', lambda v: v['documents'][1].update(documentId='doc-1')),
                ('DUPLICATE_TEXT', 'documents.2.textSha256', lambda v: v['documents'][2].update(textSha256=f'{1:064x}')),
                ('INVALID_DIGEST', 'documents.0.textSha256', lambda v: v['documents'][0].update(textSha256=['a'])),
                ('DUPLICATE_PASSAGE', 'holdout.0.passageId', lambda v: v['holdout'][0].update(passageId='t0')),
                ('UNKNOWN_DOCUMENT', 'holdout.0.documentId', lambda v: v['holdout'][0].update(documentId='doc-9')),
                ('INVALID_LABEL', 'holdout.0.label.value', lambda v: v['holdout'][0]['label'].update(value=['negative'])),
                ('INVALID_TIMESTAMP', 'documents.0.publishedAt', lambda v: v['documents'][0].update(publishedAt='0000-01-01T00:00:00Z')),
                ('NON_UTC_TIMESTAMP', 'registeredAt', lambda v: v.update(registeredAt='2025-12-15T00:00:00+01:00')),
                ('DOCUMENTS_RANGE', 'documents', lambda v: v.update(documents={})),
                ('PASSAGES_RANGE', 'training', lambda v: v.update(training='none')),
                ('ASSURANCE_POLICY', 'requestedAssurance', lambda v: v.update(requestedAssurance=['none'])),
                ('INPUT_FIELDS', 'sentimentCalibration', lambda v: v.update(extra=1))):
            with self.subTest(code=code, field=field):
                self.refused(code, field, change)

    def test_the_size_limits_are_inclusive(self):
        # At the limit the rows are read, so the empty row is refused; one row more is refused for its count.
        for name, limit, code in (('documents', 5000, 'DOCUMENTS_RANGE'), ('training', 50000, 'PASSAGES_RANGE'),
                                  ('holdout', 50000, 'PASSAGES_RANGE')):
            self.refused('INPUT_FIELDS', f'{name}.0', lambda v: v.update({name: [None] * limit}))
            self.refused(code, name, lambda v: v.update({name: [None] * (limit + 1)}))
        edges = [f'0.{i:03}' for i in range(101)]
        value = case()
        value['binEdges'] = [*edges[:100], '1']
        self.assertEqual(len(evaluate(value)['forecast']['classes'][0]['bins']), 100)
        self.refused('BIN_EDGES', 'binEdges', lambda v: v.update(binEdges=[*edges, '1']))
        for name in ('passages', 'documents', 'issuers', 'labelsPerClass', 'trainingLabels'):
            self.assertEqual(self.verdict(lambda v: v['minimumCounts'].update({name: 50000}))[0], 'inconclusive')
            self.refused('INVALID_INTEGER', f'minimumCounts.{name}', lambda v: v['minimumCounts'].update({name: 50001}))

    def test_the_first_and_last_calendar_years_are_kept_as_written(self):
        value = case()
        value['holdoutStart'], value['evaluationCutoff'] = '0002-01-01T00:00:00Z', '9999-12-31T23:59:59Z'
        value['registeredAt'] = value['classifier']['frozenAt'] = '0001-01-01T00:00:00Z'
        value['training'] = []
        r = evaluate(value)
        self.assertEqual((r['registeredAt'], r['holdoutStart'], r['evaluationCutoff']),
                         ('0001-01-01T00:00:00Z', '0002-01-01T00:00:00Z', '9999-12-31T23:59:59Z'))

    def test_a_proof_request_is_blocked(self):
        value = case()
        value['requestedAssurance'] = 'proof_required'
        r = evaluate(value)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertNotIn('forecast', r)


if __name__ == '__main__':
    unittest.main()
