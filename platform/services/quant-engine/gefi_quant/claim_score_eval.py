"""GF-M12 slice 2: evaluation of caller-supplied external claim-image scores against point-in-time labels.

Evaluation only: scores are taken exactly as supplied by an external model (identified, not run, not trained or
recalibrated here). Exact average precision and PR curve, Brier score, fixed-bin reliability, referral-budget
precision/recall and robustness strata by declared image-quality and capture-source buckets are computed on the
test partition, after a claimant/device/near-duplicate split check that reuses slice 1's leakage guard
(`claim-anomaly-1.0.0`, unchanged). A score is a reason to investigate, never a fraud finding.
"""
from datetime import datetime, timezone
from fractions import Fraction as F
import re
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .claim_anomaly import check_split_leakage, MAX_IMAGES

VERSION = 'claim-score-eval-1.0.0'
MAX_BINS = 100
MAX_BUCKETS = 50
MAX_BUDGETS = 50
UNITS = {'scores': 'caller-supplied decimals in [0, 1], higher = more suspicious; not verified as probabilities',
         'labels': 'boolean investigator labels (true = confirmed anomaly worth review), admitted by labelledAt',
         'timestamps': 'UTC ISO-8601 YYYY-MM-DDTHH:MM:SSZ', 'budgets': 'integer number of referred test records',
         'rates': 'exact {numerator, denominator}; null when undefined',
         'brier': 'mean squared error of score against label in [0, 1] (exact ratio)'}
RULES = {'splitCheck': 'slice-1 check_split_leakage over all records (claimant, non-null device, train/test hash '
                       'distance <= nearDuplicateThreshold); leakage_detected -> no metrics are computed '
                       '(evaluationStatus blocked_split_leakage); unverified_missing_metadata -> metrics computed '
                       'and marked splitVerified false',
         'labelAdmission': 'label admitted iff label is not null and labelledAt <= asOf; later or missing labels '
                           'are counted and excluded',
         'evaluationSet': 'test partition records with an admitted label and a non-null score; null test scores '
                          'are abstentions, counted and excluded (exclusion can bias metrics)',
         'averagePrecision': 'distinct scores descending as thresholds (ties form one step); '
                             'AP = sum over thresholds of (recall_k - recall_{k-1}) * precision_k; null if no positive',
         'prCurve': 'one point per distinct score threshold: refer iff score >= threshold',
         'brier': 'mean of (score - label)^2 over the evaluation set',
         'reliability': 'B equal-width bins on [0, 1]; bin = min(floor(score*B), B-1); per bin count, mean score, '
                        'observed positive rate, gap = observed - mean score; ECE = sum count/n * |gap|',
         'referralBudget': 'refer the top k by score descending, ties broken by record id ascending (tiesAtCut '
                           'reported); k clipped to the evaluation-set size; precision, recall and '
                           'false-investigation rate FP/(FP+TN)',
         'baseline': 'train_prevalence_baseline: constant score = positive rate of admitted train labels '
                     '(no test label used); its AP equals test prevalence and its Brier is mean (p - label)^2',
         'strata': 'evaluation set split by declared imageQuality and captureSource buckets; per bucket count, '
                   'positives, AP and Brier; empty buckets are listed'}
LIMITATIONS = ('Scores come from an external model that is not run, versioned or verified here; only the declared '
               'source identity is echoed.',
               'Image-quality and capture-source buckets are caller-declared; no image is decoded or graded.',
               'Labels are investigator outcomes and may be incomplete or biased toward previously referred claims.',
               'Abstentions (null test scores) are excluded, which can bias every metric.')
NOT_CLAIMED = ('no model training, recalibration or threshold selection, no fraud determination, no localisation '
               'quality, no predictive utility beyond the supplied holdout; experiment GF-M12 is not_run')


def _ts(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value):
        raise NumericalError('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def _rate(n, d):
    return None if d == 0 else ratio(F(n, d))


def _buckets(value, field):
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_BUCKETS:
        raise NumericalError('BUCKET_COUNT', field)
    out = [identity(b, field) for b in value]
    if len(set(out)) != len(out):
        raise NumericalError('DUPLICATE_BUCKET', field)
    return sorted(out)


def _score(value, field):
    if value is None:
        return None
    s = decimal(value, field)
    if not 0 <= s <= 1:
        raise NumericalError('SCORE_RANGE', field)
    return s


def _parse(c):
    as_of = _ts(c['asOf'], 'asOf')
    src = c['scoreSource']
    fields(src, 'modelId modelVersion', 'scoreSource')
    source = {'modelId': identity(src['modelId'], 'scoreSource.modelId'),
              'modelVersion': identity(src['modelVersion'], 'scoreSource.modelVersion')}
    quality = _buckets(c['imageQualityBuckets'], 'imageQualityBuckets')
    capture = _buckets(c['captureSourceBuckets'], 'captureSourceBuckets')
    bins = integer(c['reliabilityBins'], 1, MAX_BINS, 'reliabilityBins')
    budgets = c['referralBudgets']
    if (not isinstance(budgets, list) or not 1 <= len(budgets) <= MAX_BUDGETS
            or any(type(k) is not int or not 1 <= k <= MAX_IMAGES for k in budgets) or len(set(budgets)) != len(budgets)):
        raise NumericalError('INVALID_BUDGET', 'referralBudgets')
    recs = c['records']
    if not isinstance(recs, list) or not 1 <= len(recs) <= MAX_IMAGES:
        raise NumericalError('RECORD_COUNT', 'records')
    rows, seen = [], set()
    for r in recs:
        fields(r, 'id claimId claimantId deviceId perceptualHash partition score label labelledAt imageQuality '
                  'captureSource', 'records')
        rid = identity(r['id'], 'records.id')
        if rid in seen:
            raise NumericalError('DUPLICATE_RECORD_ID', 'records.id')
        seen.add(rid)
        identity(r['claimId'], 'records.claimId')
        if r['partition'] not in ('train', 'test'):
            raise NumericalError('INVALID_PARTITION', 'records.partition')
        if r['label'] is None:
            if r['labelledAt'] is not None:
                raise NumericalError('LABEL_TIME_WITHOUT_LABEL', 'records.labelledAt')
            label_ok = False
        else:
            if type(r['label']) is not bool:
                raise NumericalError('INVALID_LABEL', 'records.label')
            if r['labelledAt'] is None:
                raise NumericalError('LABEL_TIME_REQUIRED', 'records.labelledAt')
            label_ok = _ts(r['labelledAt'], 'records.labelledAt') <= as_of
        if r['imageQuality'] not in quality:
            raise NumericalError('UNKNOWN_BUCKET', 'records.imageQuality')
        if r['captureSource'] not in capture:
            raise NumericalError('UNKNOWN_BUCKET', 'records.captureSource')
        rows.append({'id': rid, 'part': r['partition'], 'score': _score(r['score'], 'records.score'),
                     'label': r['label'], 'labelOk': label_ok, 'quality': r['imageQuality'],
                     'capture': r['captureSource']})
    rows.sort(key=lambda x: x['id'])
    return as_of, source, quality, capture, bins, sorted(budgets), rows


def _ranked(rows):
    return sorted(rows, key=lambda r: (-r['score'], r['id']))


def _pr(rows):
    """Exact PR curve and average precision with tie groups as single thresholds."""
    pos = sum(1 for r in rows if r['label'])
    points, tp, fp, ap, prev = [], 0, 0, F(0), F(0)
    ranked = _ranked(rows)
    i = 0
    while i < len(ranked):
        s = ranked[i]['score']
        while i < len(ranked) and ranked[i]['score'] == s:
            tp, fp = tp + ranked[i]['label'], fp + (not ranked[i]['label'])
            i += 1
        precision = F(tp, tp + fp)
        recall = F(tp, pos) if pos else None
        if pos:
            ap += (recall - prev) * precision
            prev = recall
        points.append({'threshold': ratio(s), 'truePositive': tp, 'falsePositive': fp,
                       'precision': ratio(precision), 'recall': None if recall is None else ratio(recall)})
    return (ratio(ap) if pos else None), points


def _brier(rows, const=None):
    if not rows:
        return None
    return ratio(sum(((r['score'] if const is None else const) - r['label']) ** 2 for r in rows) / len(rows))


def _reliability(rows, bins):
    table, ece, n = [], F(0), len(rows)
    for b in range(bins):
        sel = [r for r in rows if min(int(r['score'] * bins), bins - 1) == b]
        lower, upper = F(b, bins), F(b + 1, bins)
        if not sel:
            table.append({'bin': b, 'lower': ratio(lower), 'upper': ratio(upper), 'count': 0, 'meanScore': None,
                          'observedRate': None, 'gap': None})
            continue
        mean = sum(r['score'] for r in sel) / len(sel)
        obs = F(sum(1 for r in sel if r['label']), len(sel))
        ece += F(len(sel), n) * abs(obs - mean)
        table.append({'bin': b, 'lower': ratio(lower), 'upper': ratio(upper), 'count': len(sel),
                      'meanScore': ratio(mean), 'observedRate': ratio(obs), 'gap': ratio(obs - mean)})
    return table, (ratio(ece) if n else None)


def _budget(rows, k):
    ranked = _ranked(rows)
    eff = min(k, len(ranked))
    top = ranked[:eff]
    pos = sum(1 for r in rows if r['label'])
    neg = len(rows) - pos
    tp = sum(1 for r in top if r['label'])
    fp = eff - tp
    cut = top[-1]['score'] if top else None
    ties = 0 if cut is None or eff == len(ranked) else sum(1 for r in ranked[eff:] if r['score'] == cut)
    return {'budget': k, 'effectiveBudget': eff, 'truePositive': tp, 'falsePositive': fp,
            'precision': _rate(tp, eff), 'recall': _rate(tp, pos), 'falseInvestigationRate': _rate(fp, neg),
            'tiesAtCut': ties}


def _summary(rows):
    ap, _ = _pr(rows)
    pos = sum(1 for r in rows if r['label'])
    return {'count': len(rows), 'positives': pos, 'prevalence': _rate(pos, len(rows)), 'averagePrecision': ap,
            'brier': _brier(rows)}


def evaluate_claim_scores(c):
    """Evaluate supplied external scores on the test partition under a slice-1 split-leakage check."""
    fields(c, 'records scoreSource asOf hashBits nearDuplicateThreshold imageQualityBuckets captureSourceBuckets '
              'reliabilityBins referralBudgets requestedAssurance', 'claimScoreEval')
    meta = metadata(c, 'GF-M12', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of, source, quality, capture, bins, budgets, rows = _parse(c)
    split = check_split_leakage({'images': [{'id': r['id'], 'claimantId': r['claimantId'], 'deviceId': r['deviceId'],
                                             'perceptualHash': r['perceptualHash'], 'partition': r['partition']}
                                            for r in c['records']],
                                 'hashBits': c['hashBits'], 'nearDuplicateThreshold': c['nearDuplicateThreshold'],
                                 'requestedAssurance': 'none'})
    split_out = {k: split[k] for k in ('status', 'trainImages', 'testImages', 'nearDuplicatePairs', 'sharedClaimantIds',
                                       'sharedDeviceIds', 'imagesMissingHash', 'imagesMissingDevice')}
    split_out['guardVersion'] = split['modelVersion']
    test = [r for r in rows if r['part'] == 'test']
    counts = {'testRecords': len(test),
              'testLabelsWithheldOrMissing': sum(1 for r in test if not r['labelOk']),
              'testAbstentions': sum(1 for r in test if r['score'] is None and r['labelOk'])}
    evaluated = [{**r, 'label': int(r['label'])} for r in test if r['labelOk'] and r['score'] is not None]
    counts['evaluated'] = len(evaluated)
    base = {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'scoreSource': {**source, 'status': 'external_scores_taken_as_supplied_not_run_here'},
            'decisionAuthority': 'human_investigator', 'asOf': c['asOf'], 'splitCheck': split_out, 'counts': counts,
            'thresholds': 'none declared; acceptance thresholds must be preregistered before a statistical run',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}
    if split['status'] == 'leakage_detected':
        return {**base, 'evaluationStatus': 'blocked_split_leakage', 'splitVerified': False, 'metrics': None}
    train = [r for r in rows if r['part'] == 'train' and r['labelOk']]
    p = F(sum(1 for r in train if r['label']), len(train)) if train else None
    ap, curve = _pr(evaluated)
    table, ece = _reliability(evaluated, bins)
    pos = sum(1 for r in evaluated if r['label'])
    strata = {}
    for name, key, buckets in (('imageQuality', 'quality', quality), ('captureSource', 'capture', capture)):
        strata[name] = {b: _summary([r for r in evaluated if r[key] == b]) for b in buckets}
    return {**base, 'evaluationStatus': 'evaluated' if evaluated else 'no_evaluable_records',
            'splitVerified': split['status'] == 'clean',
            'metrics': {'count': len(evaluated), 'positives': pos, 'prevalence': _rate(pos, len(evaluated)),
                        'averagePrecision': ap, 'prCurve': curve, 'brier': _brier(evaluated),
                        'reliability': {'bins': bins, 'table': table, 'expectedCalibrationError': ece},
                        'referralBudgets': [_budget(evaluated, k) for k in budgets]},
            'baseline': {'rule': 'train_prevalence_baseline',
                         'trainLabelledRecords': len(train),
                         'constantScore': None if p is None else ratio(p),
                         'averagePrecision': _rate(pos, len(evaluated)) if p is not None and pos else None,
                         'brier': None if p is None else _brier(evaluated, p)},
            'robustnessStrata': strata}
