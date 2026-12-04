"""GF-M72 source timing, syndication dedup, holdout split and signal mapping for sentiment alpha.

Labels are caller-supplied classifier outputs; no transformer inference or text generation runs here.
"""
from datetime import datetime, timedelta, timezone
from fractions import Fraction as F
from hashlib import sha256
import math
import re
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, integer, NumericalError

MODEL, VERSION = 'GF-M72', 'sentiment-signal-1.0.0'
LABELS = ('negative', 'neutral', 'positive')
KINDS = ('news', 'transcript', 'licensed_note')
SIGNAL_FIELDS = ('decisionTime horizonDays lookbackHours maxStaleHours agreementThreshold '
                 'issuerIds documents labels requestedAssurance')
UNITS = {'timestamps': 'ISO-8601 UTC, whole seconds, Z suffix', 'score': 'caller classifier score in [-1,1], dimensionless',
         'signal': 'equal-weighted mean of cluster-representative scores in [-1,1]',
         'agreement': 'fraction of included clusters carrying the majority label', 'weight': 'fraction of issuer signal',
         'lookbackHours': 'hours', 'maxStaleHours': 'hours', 'horizonDays': 'days of 24 hours',
         'forwardReturn': 'simple return as decimal fraction', 'informationCoefficient': 'Spearman rank correlation',
         'attributionCoverage': 'fraction of declared issuers', 'f1': 'fraction'}
STAMP = '%Y-%m-%dT%H:%M:%SZ'


def instant(value, field):
    """Strict UTC parser: 'YYYY-MM-DDTHH:MM:SSZ' only; naive or offset times are rejected."""
    match = re.fullmatch(r'([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})(.*)', value) if isinstance(value, str) else None
    if match is None:
        raise NumericalError('INVALID_TIMESTAMP', field)
    if match.group(2) != 'Z':
        raise NumericalError('NON_UTC_TIMESTAMP', field)
    try:
        return datetime.strptime(value, STAMP).replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def stamp(t):
    return t.strftime(STAMP)


def normalise(text):
    """Lowercase, drop punctuation (non-alphanumeric, non-space), collapse whitespace."""
    return ' '.join(''.join(ch for ch in text.lower() if ch.isalnum() or ch.isspace()).split())


def digest(text):
    return sha256(normalise(text).encode()).hexdigest()


def ids(values, field, code):
    if not isinstance(values, list) or not 1 <= len(values) <= 1000:
        raise NumericalError(code, field)
    out = [identity(v, field) for v in values]
    if len(set(out)) != len(out):
        raise NumericalError(code, field)
    return out


def documents(values):
    if not isinstance(values, list) or len(values) > 5000:
        raise NumericalError('DOCUMENTS_RANGE', 'documents')
    out, seen = [], set()
    for d in values:
        fields(d, 'documentId issuerIds sourceId kind firstPublishedAt versions license', 'documents')
        doc = identity(d['documentId'], 'documentId')
        if doc in seen:
            raise NumericalError('DUPLICATE_DOCUMENT', 'documentId')
        seen.add(doc)
        if d['kind'] not in KINDS:
            raise NumericalError('DOCUMENT_KIND', 'kind')
        fields(d['license'], 'licensed', 'license')
        if type(d['license']['licensed']) is not bool:
            raise NumericalError('LICENSE_FLAG', 'license')
        if not isinstance(d['versions'], list) or not 1 <= len(d['versions']) <= 100:
            raise NumericalError('VERSIONS_RANGE', 'versions')
        versions = []
        for v in d['versions']:
            fields(v, 'versionId publishedAt text', 'versions')
            if not isinstance(v['text'], str) or not v['text'].strip() or len(v['text']) > 100000:
                raise NumericalError('INVALID_TEXT', 'text')
            versions.append((identity(v['versionId'], 'versionId'), instant(v['publishedAt'], 'publishedAt'), v['text']))
        if len({v[0] for v in versions}) != len(versions):
            raise NumericalError('DUPLICATE_VERSION', 'versionId')
        if any(a[1] >= b[1] for a, b in zip(versions, versions[1:])):
            raise NumericalError('VERSION_ORDER', 'versions')
        first = instant(d['firstPublishedAt'], 'firstPublishedAt')
        if versions[0][1] != first:
            raise NumericalError('FIRST_PUBLICATION_MISMATCH', 'firstPublishedAt')
        out.append({'documentId': doc, 'issuerIds': sorted(ids(d['issuerIds'], 'issuerIds', 'ISSUER_IDS')),
                    'sourceId': identity(d['sourceId'], 'sourceId'), 'kind': d['kind'], 'first': first,
                    'versions': versions, 'licensed': d['license']['licensed']})
    return out


def delayed(docs, hours):
    """Add a publication delay to every timestamp (first publication and each version)."""
    lag = timedelta(hours=hours)
    return [{**d, 'first': d['first'] + lag, 'versions': [(v, t + lag, x) for v, t, x in d['versions']]} for d in docs]


def labels(values, docs):
    if not isinstance(values, list) or len(values) > 50000:
        raise NumericalError('LABELS_RANGE', 'labels')
    known = {d['documentId']: {v[0] for v in d['versions']} for d in docs}
    out, classifiers = {}, set()
    for x in values:
        fields(x, 'documentId versionId label score classifierId classifierVersion', 'labels')
        key = (identity(x['documentId'], 'labels.documentId'), identity(x['versionId'], 'labels.versionId'))
        if key[0] not in known:
            raise NumericalError('UNKNOWN_DOCUMENT', 'labels.documentId')
        if key[1] not in known[key[0]]:
            raise NumericalError('UNKNOWN_VERSION', 'labels.versionId')
        if key in out:
            raise NumericalError('DUPLICATE_LABEL', 'labels')
        if x['label'] not in LABELS:
            raise NumericalError('INVALID_LABEL', 'labels.label')
        score = decimal(x['score'], 'labels.score')
        if not -1 <= score <= 1:
            raise NumericalError('SCORE_RANGE', 'labels.score')
        classifiers.add((identity(x['classifierId'], 'classifierId'), identity(x['classifierVersion'], 'classifierVersion')))
        out[key] = (x['label'], score)
    if len(classifiers) > 1:
        raise NumericalError('MIXED_CLASSIFIERS', 'labels')
    classifier = [{'classifierId': a, 'classifierVersion': b} for a, b in classifiers]
    return out, (classifier[0] if classifier else None)


def parse(c):
    fields(c, SIGNAL_FIELDS, 'sentimentSignal')
    p = {'at': instant(c['decisionTime'], 'decisionTime'), 'horizon': integer(c['horizonDays'], 1, 366, 'horizonDays'),
         'lookback': integer(c['lookbackHours'], 1, 8784, 'lookbackHours'),
         'stale': integer(c['maxStaleHours'], 1, 8784, 'maxStaleHours'),
         'threshold': decimal(c['agreementThreshold'], 'agreementThreshold'),
         'issuers': ids(c['issuerIds'], 'issuerIds', 'ISSUER_IDS')}
    if not 0 < p['threshold'] <= 1:
        raise NumericalError('AGREEMENT_THRESHOLD_RANGE', 'agreementThreshold')
    docs = documents(c['documents'])
    labelmap, classifier = labels(c['labels'], docs)
    return p, docs, labelmap, classifier


def bundle(docs, at):
    """Resolve each licensed document to its latest version published at or before `at`, then cluster by text digest."""
    excluded, groups = [], {}
    for d in docs:
        visible = [v for v in d['versions'] if v[1] <= at]
        reason = 'unlicensed' if not d['licensed'] else ('not_yet_published' if not visible else None)
        if reason:
            excluded.append({'documentId': d['documentId'], 'reason': reason})
            continue
        vid, published, text = visible[-1]
        groups.setdefault(digest(text), []).append({**d, 'versionId': vid, 'versionPublishedAt': published,
                                                    'laterVersionsWithheld': len(d['versions']) - len(visible)})
    clusters = []
    for key, members in sorted(groups.items()):
        members.sort(key=lambda m: (m['first'], m['documentId']))
        clusters.append({'clusterId': 'cluster:' + key[:24], 'textSha256': key, 'first': members[0]['first'],
                         'members': members, 'issuerIds': sorted({i for m in members for i in m['issuerIds']}),
                         'sourceIds': sorted({m['sourceId'] for m in members})})
    return clusters, excluded


def compute(p, docs, labelmap):
    clusters, excluded = bundle(docs, p['at'])
    hidden = {e['documentId'] for e in excluded}
    reps = {(c['members'][0]['documentId'], c['members'][0]['versionId']) for c in clusters}
    dupes = {(m['documentId'], m['versionId']) for c in clusters for m in c['members'][1:]}
    audit = {'supplied': len(labelmap), 'used': 0, 'ignoredNonSelectedVersion': 0,
             'ignoredExcludedDocument': 0, 'ignoredDuplicateMember': 0}
    for key in labelmap:
        bucket = ('ignoredExcludedDocument' if key[0] in hidden else 'ignoredDuplicateMember' if key in dupes
                  else 'used' if key in reps else 'ignoredNonSelectedVersion')
        audit[bucket] += 1
    start = p['at'] - timedelta(hours=p['lookback'])
    rows = []
    for c in clusters:
        rep = c['members'][0]
        label = labelmap.get((rep['documentId'], rep['versionId']))
        status = 'outside_lookback' if c['first'] < start else ('missing_representative_label' if label is None else 'included')
        rows.append({**c, 'status': status, 'label': label})
    signals, exact = [], {}
    for issuer in p['issuers']:
        mine = [r for r in rows if r['status'] == 'included' and issuer in r['issuerIds']]
        if not mine:
            exact[issuer] = None
            signals.append({'issuerId': issuer, 'status': 'no_sources', 'signal': None, 'signalExact': None,
                            'clusterCount': 0, 'agreement': None, 'majorityLabels': [], 'flags': ['no_sources'],
                            'attribution': [], 'horizonDays': p['horizon']})
            continue
        n = len(mine)
        mean = sum(r['label'][1] for r in mine) / n
        counts = {k: sum(r['label'][0] == k for r in mine) for k in LABELS}
        agreement = F(max(counts.values()), n)
        newest = max(r['first'] for r in mine)
        flags = []
        if p['at'] - newest > timedelta(hours=p['stale']):
            flags.append('stale')
        if counts['positive'] and counts['negative'] and agreement < p['threshold']:
            flags.append('contradictory')
        exact[issuer] = mean
        signals.append({'issuerId': issuer, 'status': 'computed_provisional', 'signal': float(mean), 'signalExact': ratio(mean),
                        'clusterCount': n, 'labelCounts': counts, 'agreement': float(agreement), 'agreementExact': ratio(agreement),
                        'majorityLabels': [k for k in LABELS if counts[k] == max(counts.values())], 'flags': flags,
                        'newestClusterFirstPublishedAt': stamp(newest), 'horizonDays': p['horizon'],
                        'attribution': [{'clusterId': r['clusterId'], 'sourceIds': r['sourceIds'],
                                         'documentIds': [m['documentId'] for m in r['members']],
                                         'representative': {'documentId': r['members'][0]['documentId'],
                                                            'versionId': r['members'][0]['versionId']},
                                         'label': r['label'][0], 'score': ratio(r['label'][1]), 'weight': ratio(F(1, n))}
                                        for r in mine]})
    public = [{'clusterId': r['clusterId'], 'textSha256': r['textSha256'], 'firstPublishedAt': stamp(r['first']),
               'representativeDocumentId': r['members'][0]['documentId'],
               'duplicateDocumentIds': [m['documentId'] for m in r['members'][1:]], 'issuerIds': r['issuerIds'],
               'sourceIds': r['sourceIds'], 'status': r['status'],
               'selectedVersions': [{'documentId': m['documentId'], 'versionId': m['versionId'],
                                     'laterVersionsWithheld': m['laterVersionsWithheld']} for m in r['members']]}
              for r in rows]
    visible = {m['documentId']: m['versionId'] for r in rows for m in r['members']}
    return {'signals': signals, 'clusters': public, 'excludedDocuments': excluded, 'labelAudit': audit}, exact, visible


def sentiment_signal(c):
    """Per-issuer research signal at decisionTime from caller-supplied labels over deduplicated, time-resolved sources."""
    fields(c, SIGNAL_FIELDS, 'sentimentSignal')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    p, docs, labelmap, classifier = parse(c)
    result, _, _ = compute(p, docs, labelmap)
    return {**meta, 'computationStatus': 'computed_provisional', 'inference': 'caller_supplied_labels_only',
            'classifier': classifier, 'decisionTime': stamp(p['at']), 'horizonDays': p['horizon'],
            'lookbackHours': p['lookback'], 'maxStaleHours': p['stale'], 'agreementThreshold': ratio(p['threshold']),
            'units': UNITS, 'permittedUse': 'research_signal_only_not_investment_advice', **result}


def holdout_split(c):
    """Assign syndication clusters (first-version text digest) to train/test; duplicates always move together."""
    fields(c, 'documents holdoutIssuerIds cutoff requestedAssurance', 'holdoutSplit')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    docs = documents(c['documents'])
    holdout = set(ids(c['holdoutIssuerIds'], 'holdoutIssuerIds', 'ISSUER_IDS'))
    cutoff = instant(c['cutoff'], 'cutoff')
    excluded = [{'documentId': d['documentId'], 'reason': 'unlicensed'} for d in docs if not d['licensed']]
    groups = {}
    for d in docs:
        if d['licensed']:
            groups.setdefault(digest(d['versions'][0][2]), []).append(d)
    clusters, usable = [], {'train': set(), 'test': set()}
    withheld = 0
    for key, members in sorted(groups.items()):
        members.sort(key=lambda m: (m['first'], m['documentId']))
        reasons = ([] if holdout.isdisjoint(i for m in members for i in m['issuerIds']) else ['holdout_issuer'])
        reasons += ['at_or_after_cutoff'] if members[0]['first'] >= cutoff else []
        side = 'test' if reasons else 'train'
        for m in members:
            # The train side may only use versions published before the cutoff; later edits are withheld.
            kept = [v for v in m['versions'] if side == 'test' or v[1] < cutoff]
            withheld += len(m['versions']) - len(kept)
            usable[side].update(digest(v[2]) for v in kept)
        clusters.append({'clusterId': 'cluster:' + key[:24], 'side': side, 'reasons': reasons or ['train_eligible'],
                         'firstPublishedAt': stamp(members[0]['first']), 'representativeDocumentId': members[0]['documentId'],
                         'documentIds': [m['documentId'] for m in members]})
    overlap = usable['train'] & usable['test']
    if overlap:
        raise NumericalError('CLUSTER_LEAKAGE', 'holdoutSplit')
    count = {s: {'clusters': sum(x['side'] == s for x in clusters),
                 'documents': sum(len(x['documentIds']) for x in clusters if x['side'] == s)} for s in ('train', 'test')}
    return {**meta, 'computationStatus': 'computed_provisional', 'cutoff': stamp(cutoff),
            'holdoutIssuerIds': sorted(holdout), 'clusterKey': 'sha256_of_normalised_first_version_text',
            'clusters': clusters, 'excludedDocuments': excluded, 'counts': count,
            'duplicateDocumentsMovedWithCluster': sum(len(x['documentIds']) - 1 for x in clusters),
            'trainVersionsWithheldAtOrAfterCutoff': withheld, 'textDigestOverlap': 0,
            'leakageCheck': 'passed_no_text_digest_on_both_sides'}


def macro_f1(items):
    if not isinstance(items, list) or len(items) > 100000:
        raise NumericalError('CLASSIFICATIONS_RANGE', 'classifications')
    seen, pairs = set(), []
    for x in items:
        fields(x, 'itemId predicted gold', 'classifications')
        key = identity(x['itemId'], 'itemId')
        if key in seen:
            raise NumericalError('DUPLICATE_ITEM', 'itemId')
        seen.add(key)
        if x['predicted'] not in LABELS or x['gold'] not in LABELS:
            raise NumericalError('INVALID_LABEL', 'classifications')
        pairs.append((x['predicted'], x['gold']))
    rows, supported = [], []
    for k in LABELS:
        tp = sum(a == k and g == k for a, g in pairs)
        fp = sum(a == k and g != k for a, g in pairs)
        fn = sum(a != k and g == k for a, g in pairs)
        f1 = F(2 * tp, 2 * tp + fp + fn) if tp + fn else None
        if f1 is not None:
            supported.append(f1)
        rows.append({'label': k, 'support': tp + fn, 'truePositives': tp, 'falsePositives': fp, 'falseNegatives': fn,
                     'precision': float(F(tp, tp + fp)) if tp + fp else None, 'recall': float(F(tp, tp + fn)) if tp + fn else None,
                     'f1': None if f1 is None else float(f1), 'status': 'supported' if f1 is not None else 'no_support'})
    macro = sum(supported) / len(supported) if supported else None
    return {'items': len(pairs), 'perClass': rows, 'macroF1': None if macro is None else float(macro),
            'macroF1Exact': None if macro is None else ratio(macro), 'averagedOver': 'supported_classes_only',
            'status': 'computed' if supported else 'unavailable_no_items'}


def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    out, i = [F(0)] * len(xs), 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = F(i + j, 2) + 1
        i = j + 1
    return out


def spearman(a, b):
    ra, rb = ranks(a), ranks(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    va, vb = sum((x - ma) ** 2 for x in ra), sum((y - mb) ** 2 for y in rb)
    return None if not va or not vb else float(cov) / math.sqrt(float(va) * float(vb))


def changes(base, other, issuers):
    rows = [{'issuerId': i, 'base': None if base[i] is None else float(base[i]),
             'perturbed': None if other[i] is None else float(other[i]),
             'absoluteChange': None if base[i] is None or other[i] is None else float(abs(base[i] - other[i]))}
            for i in issuers]
    diffs = [r['absoluteChange'] for r in rows if r['absoluteChange'] is not None]
    return rows, (max(diffs) if diffs else None), sum(base[i] is not None and other[i] is None for i in issuers)


def evaluate_signal(c):
    """Macro F1, Spearman IC, attribution coverage and source-removal / publication-delay sensitivity."""
    fields(c, 'signal classifications forwardReturns publicationDelayHours requestedAssurance', 'evaluateSignal')
    meta = metadata(c, MODEL, VERSION)
    fields(c['signal'], SIGNAL_FIELDS, 'signal')
    metadata(c['signal'], MODEL, VERSION)
    if 'proof_required' in (c['requestedAssurance'], c['signal']['requestedAssurance']):
        return blocked(meta)
    p, docs, labelmap, _ = parse(c['signal'])
    delay = integer(c['publicationDelayHours'], 0, 8784, 'publicationDelayHours')
    f1 = macro_f1(c['classifications'])
    if not isinstance(c['forwardReturns'], list) or len(c['forwardReturns']) > 1000:
        raise NumericalError('FORWARD_RETURNS_RANGE', 'forwardReturns')
    returns = {}
    for x in c['forwardReturns']:
        fields(x, 'issuerId windowStart windowEnd return', 'forwardReturns')
        issuer = identity(x['issuerId'], 'forwardReturns.issuerId')
        if issuer not in p['issuers']:
            raise NumericalError('UNKNOWN_ISSUER', 'forwardReturns.issuerId')
        if issuer in returns:
            raise NumericalError('DUPLICATE_RETURN', 'forwardReturns.issuerId')
        start, end = instant(x['windowStart'], 'windowStart'), instant(x['windowEnd'], 'windowEnd')
        if start <= p['at']:
            raise NumericalError('LOOK_AHEAD', 'forwardReturns.windowStart')
        if end - start != timedelta(days=p['horizon']):
            raise NumericalError('HORIZON_MISMATCH', 'forwardReturns.windowEnd')
        returns[issuer] = decimal(x['return'], 'forwardReturns.return')
    base, exact, visible = compute(p, docs, labelmap)
    paired = [i for i in p['issuers'] if exact[i] is not None and i in returns]
    ic = spearman([exact[i] for i in paired], [returns[i] for i in paired]) if len(paired) >= 3 else None
    ic_status = ('unavailable_fewer_than_3_pairs' if len(paired) < 3 else
                 'unavailable_constant_ranks' if ic is None else 'computed')
    covered = sum(exact[i] is not None for i in p['issuers'])
    removal = []
    for source in sorted({d['sourceId'] for d in docs}):
        kept = [d for d in docs if d['sourceId'] != source]
        names = {d['documentId'] for d in kept}
        _, other, _ = compute(p, kept, {k: v for k, v in labelmap.items() if k[0] in names})
        rows, worst, lost = changes(exact, other, p['issuers'])
        removal.append({'sourceId': source, 'maxAbsoluteSignalChange': worst, 'issuersLosingSignal': lost, 'perIssuer': rows})
    _, late, late_visible = compute(p, delayed(docs, delay), labelmap)
    rows, worst, lost = changes(exact, late, p['issuers'])
    worst_removal = [r['maxAbsoluteSignalChange'] for r in removal if r['maxAbsoluteSignalChange'] is not None]
    return {**meta, 'computationStatus': 'computed_provisional', 'inference': 'caller_supplied_labels_only',
            'decisionTime': stamp(p['at']), 'horizonDays': p['horizon'], 'units': UNITS, 'classification': f1,
            'informationCoefficient': {'method': 'spearman_average_tie_ranks', 'value': ic, 'status': ic_status, 'pairs': len(paired),
                                       'issuersExcluded': [{'issuerId': i, 'reason': 'no_signal' if exact[i] is None else 'no_forward_return'}
                                                           for i in p['issuers'] if i not in paired]},
            'attributionCoverage': {'value': float(F(covered, len(p['issuers']))), 'exact': ratio(F(covered, len(p['issuers']))),
                                    'issuersWithAttributedSource': covered, 'declaredIssuers': len(p['issuers'])},
            'sourceRemoval': {'perSource': removal, 'maxAbsoluteSignalChange': max(worst_removal) if worst_removal else None},
            'publicationDelay': {'delayHours': delay, 'perIssuer': rows, 'maxAbsoluteSignalChange': worst, 'issuersLosingSignal': lost,
                                 'visibleDocumentsBase': sorted(visible), 'visibleDocumentsDelayed': sorted(late_visible),
                                 'newlyHiddenDocuments': sorted(set(visible) - set(late_visible)),
                                 'selectedVersionChanges': sorted(k for k in late_visible if late_visible[k] != visible.get(k, late_visible[k]))},
            'signal': base['signals'], 'netOutcomesAfterCosts': 'not_implemented_cost_and_portfolio_mapping_required'}
