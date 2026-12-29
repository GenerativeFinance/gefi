"""GF-M03: are the declared class probabilities of a sentiment classifier calibrated on held-out reviewer labels?

The caller supplies one probability per class for each held-out passage and the label a reviewer gave it. This producer
reports the multi-class Brier score, reliability per class in declared bins and the calibration error, all as exact
fractions, next to a baseline that always forecasts the class shares of an earlier training label set. No classifier
runs here.

Time and issuer rules follow `holdout_split` in sentiment_signal: training is strictly before the holdout start, a
publication at the start belongs to the holdout, and an issuer sits on one side only. A breach is refused. Missing,
ambiguous and disputed values are listed and left out of the score, and too little evidence gives `inconclusive`.
"""
from bisect import bisect_right
from fractions import Fraction as F
import re
from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata, ratio
from .sentiment_signal import LABELS, instant

MODEL, VERSION = 'GF-M03', 'sentiment-calibration-1.0.0'
UNRESOLVED = ('ambiguous', 'disputed')
MINIMUMS = ('passages', 'documents', 'issuers', 'labelsPerClass', 'trainingLabels')
MAX_DOCUMENTS, MAX_PASSAGES, MAX_BINS = 5000, 50000, 100
UNITS = {'timestamps': 'ISO-8601 UTC, whole seconds, Z suffix',
         'ratio': 'exact fraction as numerator and denominator',
         'brierScore': 'mean over passages of the squared error summed over the three classes, in [0,2]',
         'calibrationError': 'sum over bins of (bin count / passages) x |mean forecast - observed share|, in [0,1]',
         'bins': 'lower edge included, upper edge excluded; the last bin includes 1'}


def _rows(value, limit, code, field):
    if not isinstance(value, list) or len(value) > limit:
        raise NumericalError(code, field)
    return value


def _share(value, field):
    result = decimal(value, field)
    if not 0 <= result <= 1:
        raise NumericalError('SHARE_RANGE', field)
    return result


def _protocol(c):
    """The rules fixed before the holdout: when it starts, the bins, the minimum evidence and the acceptance limits."""
    start, cutoff = instant(c['holdoutStart'], 'holdoutStart'), instant(c['evaluationCutoff'], 'evaluationCutoff')
    if start >= cutoff:
        raise NumericalError('EVALUATION_WINDOW', 'evaluationCutoff')
    if instant(c['registeredAt'], 'registeredAt') >= start:
        raise NumericalError('REGISTRATION_AFTER_HOLDOUT_START', 'registeredAt')
    fields(c['classifier'], 'classifierId classifierVersion frozenAt', 'classifier')
    for name in ('classifierId', 'classifierVersion'):
        identity(c['classifier'][name], f'classifier.{name}')
    if instant(c['classifier']['frozenAt'], 'classifier.frozenAt') >= start:
        raise NumericalError('CLASSIFIER_AFTER_HOLDOUT_START', 'classifier.frozenAt')
    edges = [decimal(x, 'binEdges') for x in _rows(c['binEdges'], MAX_BINS + 1, 'BIN_EDGES', 'binEdges')]
    if len(edges) < 2 or edges[0] != 0 or edges[-1] != 1 or any(a >= b for a, b in zip(edges, edges[1:])):
        raise NumericalError('BIN_EDGES', 'binEdges')
    fields(c['minimumCounts'], ' '.join(MINIMUMS), 'minimumCounts')
    minimums = {k: integer(c['minimumCounts'][k], 1, MAX_PASSAGES, f'minimumCounts.{k}') for k in MINIMUMS}
    fields(c['acceptance'], 'maximumCalibrationError minimumBrierImprovement', 'acceptance')
    limits = {k: _share(c['acceptance'][k], f'acceptance.{k}') for k in c['acceptance']}
    return start, cutoff, edges, minimums, _share(c['minimumScoredShare'], 'minimumScoredShare'), limits


def _documents(values):
    out, texts = {}, set()
    for i, d in enumerate(_rows(values, MAX_DOCUMENTS, 'DOCUMENTS_RANGE', 'documents')):
        at = f'documents.{i}'
        fields(d, 'documentId issuerId publishedAt textSha256', at)
        if identity(d['documentId'], f'{at}.documentId') in out:
            raise NumericalError('DUPLICATE_DOCUMENT', f'{at}.documentId')
        text = d['textSha256']
        if not isinstance(text, str) or not re.fullmatch('[0-9a-f]{64}', text):
            raise NumericalError('INVALID_DIGEST', f'{at}.textSha256')
        if text in texts:  # the same text twice is one observation, or leakage when the copies sit on both sides
            raise NumericalError('DUPLICATE_TEXT', f'{at}.textSha256')
        texts.add(text)
        out[d['documentId']] = (identity(d['issuerId'], f'{at}.issuerId'), instant(d['publishedAt'], f'{at}.publishedAt'))
    return out


def _probabilities(value, field):
    if value is None:
        return None
    fields(value, ' '.join(LABELS), field)
    out = [decimal(value[k], f'{field}.{k}') for k in LABELS]
    if any(not 0 <= p <= 1 for p in out):
        raise NumericalError('PROBABILITY_RANGE', field)
    if sum(out) != 1:
        raise NumericalError('PROBABILITY_SUM', field)
    return out


def _passages(values, side, documents, seen):
    """Parsed passages of one side as (passage, document, label, labelled time, probabilities)."""
    names = 'passageId documentId label' + (' probabilities' if side == 'holdout' else '')
    out = []
    for i, x in enumerate(_rows(values, MAX_PASSAGES, 'PASSAGES_RANGE', side)):
        at = f'{side}.{i}'
        fields(x, names, at)
        if identity(x['passageId'], f'{at}.passageId') in seen:
            raise NumericalError('DUPLICATE_PASSAGE', f'{at}.passageId')
        seen.add(x['passageId'])
        if identity(x['documentId'], f'{at}.documentId') not in documents:
            raise NumericalError('UNKNOWN_DOCUMENT', f'{at}.documentId')
        label, labelled = None, None
        if x['label'] is not None:
            fields(x['label'], 'value labelledAt', f'{at}.label')
            label, labelled = x['label']['value'], instant(x['label']['labelledAt'], f'{at}.label.labelledAt')
            if label not in LABELS + UNRESOLVED:
                raise NumericalError('INVALID_LABEL', f'{at}.label.value')
        out.append((x['passageId'], x['documentId'], label, labelled,
                    _probabilities(x['probabilities'], f'{at}.probabilities') if side == 'holdout' else None))
    return out


def _refuse_leakage(training, holdout, documents, start, cutoff):
    used = [{row[1] for row in side} for side in (training, holdout)]
    if used[0] & used[1]:
        raise NumericalError('DOCUMENT_LEAKAGE', 'holdout')
    if {documents[d][0] for d in used[0]} & {documents[d][0] for d in used[1]}:
        raise NumericalError('ISSUER_LEAKAGE', 'holdout')
    for side, rows in (('training', training), ('holdout', holdout)):
        for i, (_, document, _, labelled, _) in enumerate(rows):
            at, published = f'{side}.{i}', documents[document][1]
            if side == 'training' and published >= start:
                raise NumericalError('TRAINING_AFTER_HOLDOUT_START', f'{at}.documentId')
            if side == 'holdout' and published < start:
                raise NumericalError('HOLDOUT_BEFORE_START', f'{at}.documentId')
            if published > cutoff:
                raise NumericalError('DOCUMENT_AFTER_CUTOFF', f'{at}.documentId')
            if labelled is None:
                continue
            if labelled < published:
                raise NumericalError('LABEL_BEFORE_PUBLICATION', f'{at}.label.labelledAt')
            if side == 'training' and labelled >= start:
                raise NumericalError('TRAINING_LABEL_AFTER_HOLDOUT_START', f'{at}.label.labelledAt')
            if labelled > cutoff:
                raise NumericalError('LABEL_AFTER_CUTOFF', f'{at}.label.labelledAt')


def _score(pairs, edges):
    """Brier score, reliability and calibration error of (three forecasts, observed label) pairs; needs at least one."""
    n = len(pairs)
    brier = sum(((p[k] - (label == name)) ** 2 for p, label in pairs for k, name in enumerate(LABELS)), F(0)) / n
    classes, errors = [], []
    for k, name in enumerate(LABELS):
        bins = [[0, F(0), 0] for _ in edges[1:]]
        for p, label in pairs:
            cell = bins[min(bisect_right(edges, p[k]), len(bins)) - 1]
            cell[0] += 1
            cell[1] += p[k]
            cell[2] += label == name
        error = sum((abs(total - hits) for _, total, hits in bins), F(0)) / n
        errors.append(error)
        classes.append({'label': name, 'observed': sum(b[2] for b in bins), 'calibrationError': ratio(error), 'bins': [
            {'lower': ratio(low), 'upper': ratio(high), 'count': count,
             'meanForecast': ratio(total / count) if count else None,
             'observedShare': ratio(F(hits, count)) if count else None}
            for low, high, (count, total, hits) in zip(edges, edges[1:], bins)]})
    return brier, max(errors), {'brierScore': ratio(brier), 'maximumCalibrationError': ratio(max(errors)),
                                'meanCalibrationError': ratio(sum(errors) / len(errors)), 'classes': classes}


def _label_counts(rows):
    return {**{k: sum(r[2] == k for r in rows) for k in LABELS + UNRESOLVED}, 'missing': sum(r[2] is None for r in rows)}


def _evidence(rows, documents):
    used = {r[1] for r in rows}
    return {'passages': len(rows), 'documents': len(used), 'issuers': len({documents[d][0] for d in used})}


def evaluate_sentiment_calibration(c):
    fields(c, 'classifier registeredAt holdoutStart evaluationCutoff binEdges minimumCounts minimumScoredShare acceptance '
              'documents training holdout requestedAssurance', 'sentimentCalibration')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    start, cutoff, edges, minimums, minimum_share, limits = _protocol(c)
    documents, seen = _documents(c['documents']), set()
    training = _passages(c['training'], 'training', documents, seen)
    holdout = _passages(c['holdout'], 'holdout', documents, seen)
    _refuse_leakage(training, holdout, documents, start, cutoff)

    scored, excluded = [], []
    for row in holdout:
        reasons = [] if row[2] in LABELS else ['missing_label' if row[2] is None else f'{row[2]}_label']
        reasons += ['missing_probabilities'] if row[4] is None else []
        if reasons:
            excluded.append({'passageId': row[0], 'reasons': reasons})
        else:
            scored.append(row)
    learned = [row for row in training if row[2] in LABELS]
    forecast = baseline = improvement = None
    if scored:
        brier, worst, forecast = _score([(r[4], r[2]) for r in scored], edges)
    if scored and learned:
        shares = [F(sum(r[2] == k for r in learned), len(learned)) for k in LABELS]
        base, _, metrics = _score([(shares, r[2]) for r in scored], edges)
        baseline = {'classShares': {k: ratio(s) for k, s in zip(LABELS, shares)}, **metrics}
        improvement = base - brier

    share = F(len(scored), len(holdout)) if holdout else None
    evidence = _evidence(scored, documents)
    counts = {**evidence, 'labelsPerClass': min(sum(r[2] == k for r in scored) for k in LABELS),
              'trainingLabels': len(learned)}
    short = [f'{k}_below_minimum' for k in MINIMUMS if counts[k] < minimums[k]]
    short += ['scoredShare_below_minimum'] if share is None or share < minimum_share else []
    if short:  # the minimums are at least one, so both scores exist when none is short
        verdict, reasons = 'inconclusive', short
    else:
        reasons = ['calibration_error_above_limit'] if worst > limits['maximumCalibrationError'] else []
        reasons += [] if improvement > limits['minimumBrierImprovement'] else ['brier_improvement_not_above_minimum']
        verdict = 'failed' if reasons else 'passed'
    return {**meta, 'computationStatus': 'computed_provisional', 'inference': 'caller_supplied_probabilities_only',
            'classifier': dict(c['classifier']), 'registeredAt': c['registeredAt'], 'holdoutStart': c['holdoutStart'],
            'evaluationCutoff': c['evaluationCutoff'], 'units': UNITS,
            'counts': {'supplied': _evidence(holdout, documents), 'scored': evidence,
                       'scoredShare': None if share is None else ratio(share),
                       'holdoutLabels': _label_counts(holdout), 'trainingLabels': _label_counts(training),
                       'missingProbabilities': sum(r[4] is None for r in holdout), 'excluded': len(excluded),
                       'documentsWithoutPassages': len(documents) - len({r[1] for r in training + holdout})},
            'excludedPassages': excluded, 'forecast': forecast, 'baseline': baseline,
            'brierImprovement': None if improvement is None else ratio(improvement),
            'calibrationVerdict': verdict, 'verdictReasons': reasons,
            'permittedUse': 'calibration_check_only_not_predictive_or_investment_evidence'}
