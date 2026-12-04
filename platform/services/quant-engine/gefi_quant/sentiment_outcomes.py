"""GF-M72 slice 2: near-duplicate holdout grouping and net outcomes after costs for sentiment signals.

Builds on `sentiment_signal` (sentiment-signal-1.0.0), which is called, never modified. Labels remain
caller-supplied classifier outputs; no transformer inference or text generation runs here.
"""
from datetime import timedelta
from fractions import Fraction as F
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, integer, NumericalError
from .sentiment_signal import (SIGNAL_FIELDS, documents, ids, instant, stamp, normalise, digest, ranks,
                               sentiment_signal)

MODEL, VERSION = 'GF-M72', 'sentiment-outcomes-1.0.0'
MAX_COMPARED_VERSIONS = 1000
POLICIES = ('exclude', 'include')
RULES = ('sign', 'rank')
SPLIT_UNITS = {'timestamps': 'ISO-8601 UTC, whole seconds, Z suffix', 'shingleSize': 'words',
               'jaccard': 'exact |A∩B|/|A∪B| over distinct word k-shingles of normalised text, dimensionless'}
OUTCOME_UNITS = {'weight': 'fraction of capital, signed (short < 0)', 'grossCap': 'sum of |weight|, fraction of capital',
                 'forwardReturn': 'simple return over horizonDays as decimal fraction',
                 'grossReturn': 'sum of weight x forward return, fraction of capital',
                 'turnover': 'sum of |weight - previous weight|, fraction of capital',
                 'costRate': 'proportional cost per unit of traded notional',
                 'cost': 'costRate x turnover, fraction of capital', 'netReturn': 'grossReturn - cost, fraction of capital',
                 'horizonDays': 'days of 24 hours'}


def shingles(text, k):
    """Distinct word k-shingles of the slice-1 normalised text; fewer than k words gives one whole-text shingle."""
    words = normalise(text).split()
    if len(words) < k:
        return frozenset({tuple(words)})
    return frozenset(tuple(words[i:i + k]) for i in range(len(words) - k + 1))


def jaccard(a, b):
    return F(len(a & b), len(a | b))


def union_find(n, edges):
    """Return the root (smallest index) of each node after joining every edge; grouping is transitive."""
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for a, b in edges:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)
    return [find(i) for i in range(n)]


def exact_clusters(docs, holdout, cutoff):
    """Slice-1 holdout rule on first-version text digests: test if a holdout issuer or first publication >= cutoff."""
    groups = {}
    for d in docs:
        groups.setdefault(digest(d['versions'][0][2]), []).append(d)
    out = []
    for key, members in sorted(groups.items()):
        members.sort(key=lambda m: (m['first'], m['documentId']))
        reasons = ([] if holdout.isdisjoint(i for m in members for i in m['issuerIds']) else ['holdout_issuer'])
        reasons += ['at_or_after_cutoff'] if members[0]['first'] >= cutoff else []
        out.append({'clusterId': 'cluster:' + key[:24], 'key': key, 'members': members, 'first': members[0]['first'],
                    'sideBeforeGrouping': 'test' if reasons else 'train', 'reasonsBeforeGrouping': reasons or ['train_eligible']})
    return out


def near_duplicate_split(c):
    """Holdout split that moves whole near-duplicate groups (word-shingle Jaccard >= threshold) to one side."""
    fields(c, 'documents holdoutIssuerIds cutoff shingleSize jaccardThreshold requestedAssurance', 'nearDuplicateSplit')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    docs = documents(c['documents'])
    holdout = set(ids(c['holdoutIssuerIds'], 'holdoutIssuerIds', 'ISSUER_IDS'))
    cutoff = instant(c['cutoff'], 'cutoff')
    k = integer(c['shingleSize'], 1, 8, 'shingleSize')
    threshold = decimal(c['jaccardThreshold'], 'jaccardThreshold')
    if not 0 < threshold <= 1:
        raise NumericalError('JACCARD_THRESHOLD_RANGE', 'jaccardThreshold')
    licensed = [d for d in docs if d['licensed']]
    if sum(len(d['versions']) for d in licensed) > MAX_COMPARED_VERSIONS:
        raise NumericalError('COMPARISON_WORKLOAD', 'documents')
    excluded = [{'documentId': d['documentId'], 'reason': 'unlicensed'} for d in docs if not d['licensed']]
    clusters = exact_clusters(licensed, holdout, cutoff)
    home = {m['documentId']: n for n, cl in enumerate(clusters) for m in cl['members']}
    sets = {d['documentId']: [(v, shingles(x, k)) for v, _, x in d['versions']] for d in licensed}
    # Every version of every licensed document is compared (stricter than train-usable versions only).
    pairs, edges = [], []
    order = sorted(sets)
    for i, a in enumerate(order):
        for b in order[i + 1:]:
            if home[a] == home[b]:
                continue
            best = max(((jaccard(sa, sb), va, vb) for va, sa in sets[a] for vb, sb in sets[b]), key=lambda t: t[0])
            if best[0] >= threshold:
                edges.append((home[a], home[b]))
                pairs.append({'documentIds': [a, b], 'versionIds': [best[1], best[2]], 'jaccard': float(best[0]),
                              'jaccardExact': ratio(best[0]),
                              'clusterIds': [clusters[home[a]]['clusterId'], clusters[home[b]]['clusterId']],
                              'sidesBeforeGrouping': [clusters[home[a]]['sideBeforeGrouping'],
                                                      clusters[home[b]]['sideBeforeGrouping']]})
    for p in pairs:
        p['crossesSplitBeforeGrouping'] = p['sidesBeforeGrouping'][0] != p['sidesBeforeGrouping'][1]
    roots = union_find(len(clusters), edges)
    members = {}
    for n, root in enumerate(roots):
        members.setdefault(root, []).append(clusters[n])
    groups, side_of = [], {}
    for root in sorted(members):
        cls = sorted(members[root], key=lambda x: (x['first'], x['members'][0]['documentId']))
        test = any(x['sideBeforeGrouping'] == 'test' for x in cls)
        reasons = sorted({r for x in cls for r in x['reasonsBeforeGrouping'] if r != 'train_eligible'})
        if test and any(x['sideBeforeGrouping'] == 'train' for x in cls):
            reasons.append('near_duplicate_of_test_cluster')
        side = 'test' if test else 'train'
        gid = 'group:' + cls[0]['key'][:24]
        for x in cls:
            x['side'], x['groupId'] = side, gid
            for m in x['members']:
                side_of[m['documentId']] = side
        kind = ('near_duplicate_group' if len(cls) > 1 else
                'exact_duplicate_cluster' if len(cls[0]['members']) > 1 else 'singleton')
        groups.append({'groupId': gid, 'side': side, 'kind': kind, 'reasons': reasons or ['train_eligible'],
                       'firstPublishedAt': stamp(cls[0]['first']), 'representativeDocumentId': cls[0]['members'][0]['documentId'],
                       'clusterIds': [x['clusterId'] for x in cls],
                       'documentIds': [m['documentId'] for x in cls for m in x['members']]})
    # Impossible by construction: retained as hard errors so a grouping defect cannot pass silently.
    after = [p for p in pairs if side_of[p['documentIds'][0]] != side_of[p['documentIds'][1]]]
    if after:
        raise NumericalError('NEAR_DUPLICATE_LEAKAGE', 'nearDuplicateSplit')
    usable, withheld = {'train': set(), 'test': set()}, 0
    for d in licensed:
        side = side_of[d['documentId']]
        kept = [v for v in d['versions'] if side == 'test' or v[1] < cutoff]
        withheld += len(d['versions']) - len(kept)
        usable[side].update(digest(v[2]) for v in kept)
    if usable['train'] & usable['test']:
        raise NumericalError('CLUSTER_LEAKAGE', 'nearDuplicateSplit')
    moved = [x for x in clusters if x['side'] != x['sideBeforeGrouping']]
    count = {s: {'groups': sum(g['side'] == s for g in groups), 'clusters': sum(x['side'] == s for x in clusters),
                 'documents': sum(len(g['documentIds']) for g in groups if g['side'] == s)} for s in ('train', 'test')}
    count.update({'exactDuplicateClusters': sum(len(x['members']) > 1 for x in clusters),
                  'exactDuplicateDocuments': sum(len(x['members']) - 1 for x in clusters),
                  'nearDuplicatePairs': len(pairs), 'nearDuplicateGroups': sum(g['kind'] == 'near_duplicate_group' for g in groups),
                  'clustersInNearDuplicateGroups': sum(len(g['clusterIds']) for g in groups if g['kind'] == 'near_duplicate_group'),
                  'crossingPairsBeforeGrouping': sum(p['crossesSplitBeforeGrouping'] for p in pairs),
                  'crossingPairsAfterGrouping': len(after), 'clustersMovedToTest': len(moved),
                  'documentsMovedToTest': sum(len(x['members']) for x in moved)})
    return {**meta, 'computationStatus': 'computed_provisional', 'cutoff': stamp(cutoff), 'holdoutIssuerIds': sorted(holdout),
            'shingleSize': k, 'jaccardThreshold': ratio(threshold), 'units': SPLIT_UNITS,
            'normalisation': 'sentiment-signal-1.0.0 normalise (lowercase, drop non-alphanumeric, collapse whitespace)',
            'similarityBasis': 'max_jaccard_over_all_version_pairs_of_distinct_word_shingles',
            'exactClusterKey': 'sha256_of_normalised_first_version_text', 'grouping': 'union_find_transitive_over_pairs_at_or_above_threshold',
            'groups': groups, 'nearDuplicatePairs': pairs,
            'clusters': [{'clusterId': x['clusterId'], 'groupId': x['groupId'], 'sideBeforeGrouping': x['sideBeforeGrouping'],
                          'reasonsBeforeGrouping': x['reasonsBeforeGrouping'], 'side': x['side'],
                          'representativeDocumentId': x['members'][0]['documentId'],
                          'documentIds': [m['documentId'] for m in x['members']]} for x in clusters],
            'excludedDocuments': excluded, 'counts': count, 'trainVersionsWithheldAtOrAfterCutoff': withheld,
            'leakageCheck': 'passed_no_near_duplicate_pair_or_text_digest_on_both_sides'}


def forward_returns(values, issuers, at, horizon):
    if not isinstance(values, list) or len(values) > 1000:
        raise NumericalError('FORWARD_RETURNS_RANGE', 'forwardReturns')
    out = {}
    for x in values:
        fields(x, 'issuerId windowStart windowEnd return', 'forwardReturns')
        issuer = identity(x['issuerId'], 'forwardReturns.issuerId')
        if issuer not in issuers:
            raise NumericalError('UNKNOWN_ISSUER', 'forwardReturns.issuerId')
        if issuer in out:
            raise NumericalError('DUPLICATE_RETURN', 'forwardReturns.issuerId')
        start, end = instant(x['windowStart'], 'windowStart'), instant(x['windowEnd'], 'windowEnd')
        if start <= at:
            raise NumericalError('LOOK_AHEAD', 'forwardReturns.windowStart')
        if end - start != timedelta(days=horizon):
            raise NumericalError('HORIZON_MISMATCH', 'forwardReturns.windowEnd')
        r = decimal(x['return'], 'forwardReturns.return')
        if r < -1:
            raise NumericalError('RETURN_RANGE', 'forwardReturns.return')
        out[issuer] = r
    return out


def previous(values, issuers):
    """Declared previous weights; null means a flat book (all previous weights zero)."""
    if values is None:
        return {}
    if not isinstance(values, list) or len(values) > 1000:
        raise NumericalError('PREVIOUS_POSITIONS_RANGE', 'previousPositions')
    out = {}
    for x in values:
        fields(x, 'issuerId weight', 'previousPositions')
        issuer = identity(x['issuerId'], 'previousPositions.issuerId')
        if issuer not in issuers:
            raise NumericalError('UNKNOWN_ISSUER', 'previousPositions.issuerId')
        if issuer in out:
            raise NumericalError('DUPLICATE_POSITION', 'previousPositions.issuerId')
        out[issuer] = decimal(x['weight'], 'previousPositions.weight')
    return out


def scores(kind, signals):
    """Raw scores before scaling: sign in {-1,0,+1}, or average-tie rank minus its mean (sums to zero)."""
    if kind == 'sign':
        return {i: F((s > 0) - (s < 0)) for i, s in signals.items()}
    names = list(signals)
    r = ranks([signals[i] for i in names]) if names else []
    mean = sum(r) / len(r) if r else F(0)
    return {i: x - mean for i, x in zip(names, r)}


def sentiment_net_outcomes(c):
    """Net forward outcome after proportional costs of a declared signal-to-position rule on slice-1 signals."""
    fields(c, 'signal forwardReturns positionRule costRate previousPositions flaggedIssuerPolicy requestedAssurance',
           'sentimentNetOutcomes')
    meta = metadata(c, MODEL, VERSION)
    fields(c['signal'], SIGNAL_FIELDS, 'signal')
    metadata(c['signal'], MODEL, VERSION)
    if 'proof_required' in (c['requestedAssurance'], c['signal']['requestedAssurance']):
        return blocked(meta)
    fields(c['positionRule'], 'kind grossCap', 'positionRule')
    kind = c['positionRule']['kind']
    if kind not in RULES:
        raise NumericalError('POSITION_RULE_KIND', 'positionRule.kind')
    cap = decimal(c['positionRule']['grossCap'], 'positionRule.grossCap')
    if not 0 < cap <= 10:
        raise NumericalError('GROSS_CAP_RANGE', 'positionRule.grossCap')
    rate = decimal(c['costRate'], 'costRate')
    if not 0 <= rate <= F(1, 10):
        raise NumericalError('COST_RATE_RANGE', 'costRate')
    policy = c['flaggedIssuerPolicy']
    if policy not in POLICIES:
        raise NumericalError('FLAGGED_POLICY', 'flaggedIssuerPolicy')
    base = sentiment_signal(c['signal'])
    at, horizon = instant(base['decisionTime'], 'decisionTime'), base['horizonDays']
    issuers = [s['issuerId'] for s in base['signals']]
    returns = forward_returns(c['forwardReturns'], set(issuers), at, horizon)
    prev = previous(c['previousPositions'], set(issuers))
    rows, eligible = [], {}
    for s in base['signals']:
        exact = None if s['signalExact'] is None else F(int(s['signalExact']['numerator']), int(s['signalExact']['denominator']))
        status = ('excluded_no_signal' if exact is None else
                  'excluded_flagged' if s['flags'] and policy == 'exclude' else 'eligible')
        if status == 'eligible':
            eligible[s['issuerId']] = exact
        rows.append({'issuerId': s['issuerId'], 'signalStatus': s['status'], 'signalExact': s['signalExact'],
                     'flags': s['flags'], 'eligibility': status})
    raw = scores(kind, eligible)
    total = sum(abs(x) for x in raw.values())
    weights = {i: (cap * raw[i] / total if total else F(0)) for i in issuers if i in raw}
    position_status = ('positioned' if total else
                       'flat_no_eligible_nonzero_signal' if kind == 'sign' else 'flat_constant_ranks')
    turnover = F(0)
    for row in rows:
        i = row['issuerId']
        w, p = weights.get(i, F(0)), prev.get(i, F(0))
        turnover += abs(w - p)
        r = returns.get(i)
        row.update({'score': None if i not in raw else ratio(raw[i]), 'weightExact': ratio(w), 'weight': float(w),
                    'previousWeightExact': ratio(p), 'tradeExact': ratio(abs(w - p)),
                    'forwardReturnExact': None if r is None else ratio(r),
                    'contributionExact': None if w == 0 or r is None else ratio(w * r)})
    missing = [i for i in issuers if weights.get(i, 0) != 0 and i not in returns]
    cost = rate * turnover
    gross = None if missing else sum((w * returns[i] for i, w in weights.items() if w), F(0))
    net = None if gross is None else gross - cost
    outcome = {'status': 'unavailable_missing_forward_returns' if missing else 'computed_provisional',
               'missingReturnIssuers': missing,
               'grossExposureExact': ratio(sum(abs(w) for w in weights.values())),
               'netExposureExact': ratio(sum(weights.values(), F(0))),
               'turnover': float(turnover), 'turnoverExact': ratio(turnover), 'cost': float(cost), 'costExact': ratio(cost),
               'grossReturn': None if gross is None else float(gross), 'grossReturnExact': None if gross is None else ratio(gross),
               'netReturn': None if net is None else float(net), 'netReturnExact': None if net is None else ratio(net)}
    flagged = [r for r in rows if r['flags'] and r['signalExact'] is not None]
    counts = {'declaredIssuers': len(rows), 'withSignal': sum(r['signalExact'] is not None for r in rows),
              'noSignal': sum(r['eligibility'] == 'excluded_no_signal' for r in rows), 'flagged': len(flagged),
              'flaggedIncluded': sum(r['eligibility'] == 'eligible' for r in flagged),
              'flaggedExcluded': sum(r['eligibility'] == 'excluded_flagged' for r in flagged),
              'eligible': len(eligible), 'zeroScore': sum(x == 0 for x in raw.values()),
              'positioned': sum(w != 0 for w in weights.values())}
    return {**meta, 'computationStatus': outcome['status'], 'inference': 'caller_supplied_labels_only',
            'decisionTime': stamp(at), 'horizonDays': horizon, 'units': OUTCOME_UNITS,
            'positionRule': {'kind': kind, 'grossCap': ratio(cap),
                             'scaling': 'sign_scaled_to_gross_cap' if kind == 'sign' else 'demeaned_average_tie_rank_scaled_to_gross_cap'},
            'costRate': ratio(rate), 'flaggedIssuerPolicy': policy,
            'previousPositionsBasis': 'declared' if c['previousPositions'] is not None else 'none_declared_assumed_flat',
            'positionStatus': position_status, 'positions': rows, 'counts': counts, 'netOutcome': outcome,
            'permittedUse': 'research_signal_only_not_investment_advice', 'base': base}
