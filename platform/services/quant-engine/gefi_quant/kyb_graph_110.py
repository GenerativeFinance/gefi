"""GF-M15 KYB graph: deterministic entity resolution and exact ownership traversal.

Research reference only. Records, identifiers and ownership edges are caller-declared
evidence; nothing is verified against a live registry. Matching uses declared token
rules, merges keep their evidence and refuse conflicting registry identifiers, and
ownership is computed exactly through acyclic chains. Cycles, conflicting evidence and
over-allocated ownership are reported as unresolved, never silently resolved.

kyb-graph-1.1.0 is kyb-graph-1.0.0 (gefi_quant.kyb_graph, left unchanged) with one change to entity
resolution: when a record's equal-score name merges reach two clusters holding different identifiers in
one registry, both candidates are routed to review and neither merges, instead of the smaller record id
deciding. Without such a tie the merge order, and therefore every result, is 1.0.0's.
"""
from fractions import Fraction as F
import re
import unicodedata
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, NumericalError
from .cash import day

VERSION = 'kyb-graph-1.1.0'
MAX_RECORDS = 300
MAX_EDGES = 1000
MAX_PATHS = 10000
TYPES = ('organisation', 'person')
EDGE_KINDS = ('shareholding', 'control')
UNITS = {'share': 'fraction of the owned entity in [0,1] (exact ratio)',
         'effectiveOwnership': 'fraction of the subject (exact ratio)',
         'matchScore': 'token-set Jaccard similarity in [0,1] (exact ratio)',
         'precisionRecall': 'pairwise fraction (exact ratio); null when the denominator is 0',
         'dates': 'ISO calendar dates', 'ageDays': 'calendar days before informationCutoff'}
RULES = {
    'nameNormalisation': 'NFKD, drop combining marks, casefold, "&" -> " and ", delete "." and "\'", other '
                         'non-alphanumerics -> space, split on whitespace, drop declared legalFormTokens '
                         '(all tokens kept if every token is a legal form)',
    'identifierNormalisation': 'delete whitespace, ".", "-", "/"; uppercase; must be [A-Z0-9]{1,64}',
    'matchScore': '|tokensA & tokensB| / |tokensA | tokensB| (exact)',
    'pairDecision': 'type differs -> no_match; same registry and equal id -> merge (score 1); same registry and '
                    'different id -> refused (registry_identifier_conflict); score >= mergeThreshold and same '
                    'jurisdiction -> merge; score >= reviewThreshold -> review (competing match preserved, not '
                    'merged); otherwise no_match; equal-score name merges from one record to two clusters with '
                    'conflicting identifiers -> review (tied_name_match_conflicting_identifiers), neither merged',
    'mergeOrder': 'identifier merges first, then name merges by descending score, ties by record ids; a merge '
                  'whose clusters hold different identifiers in one registry is refused '
                  '(refused_transitive_identifier_conflict); entityId = smallest member record id',
    'pointInTime': 'records, edges and labels observed after informationCutoff are withheld and counted; an edge '
                   'touching a withheld record is withheld',
    'edgeConsolidation': 'shareholding edges between the same resolved entities: equal shares -> one edge keeping '
                         'every evidence id; different shares -> conflicting_evidence (no value used)',
    'effectiveOwnership': 'sum over simple paths owner->subject of the product of shares, exact; computed only when '
                          'everything reachable from the owner is acyclic, consistent and not over-allocated',
    'statusPriority': 'cycle_detected > conflicting_evidence > unsupported_ownership_total > computed',
    'overAllocation': 'an entity whose consistent incoming shareholding sums to more than 1 is unsupported',
    'unresolvedExposure': '1 - sum of effective ownership of natural persons; equals the sum over organisations of '
                          'unattributed incoming share * effective ownership (checked)',
    'beneficialOwner': 'natural person with computed effective ownership >= declared threshold',
    'control': 'control edges are reported as indicators and never enter percentages'}
LIMITATIONS = ('Caller-declared synthetic evidence only; no registry lookup, identity authentication or screening '
               'is performed. Match scores are declared token rules, not calibrated probabilities. Legal ownership, '
               'indirect economic interest and control are reported separately; no legal conclusion is drawn.')


def _rules(m):
    fields(m, 'mergeThreshold reviewThreshold legalFormTokens', 'matchRules')
    merge = decimal(m['mergeThreshold'], 'matchRules.mergeThreshold')
    review = decimal(m['reviewThreshold'], 'matchRules.reviewThreshold')
    if not 0 < review <= merge <= 1:
        raise NumericalError('THRESHOLD_ORDER', 'matchRules')
    tokens = m['legalFormTokens']
    if not isinstance(tokens, list) or len(tokens) > 100 or any(
            not isinstance(t, str) or not re.fullmatch('[0-9a-z]{1,20}', t) for t in tokens):
        raise NumericalError('INVALID_LEGAL_FORM_TOKENS', 'matchRules.legalFormTokens')
    if len(set(tokens)) != len(tokens):
        raise NumericalError('DUPLICATE_LEGAL_FORM_TOKEN', 'matchRules.legalFormTokens')
    return {'merge': merge, 'review': review, 'legalForms': frozenset(tokens)}


def normalise_name(name, legal_forms=frozenset()):
    """Return the declared normalised token sequence for a name."""
    if not isinstance(name, str) or not 1 <= len(name) <= 300:
        raise NumericalError('INVALID_NAME', 'records.name')
    text = unicodedata.normalize('NFKD', name)
    text = ''.join(ch for ch in text if not unicodedata.combining(ch)).casefold().replace('&', ' and ')
    text = re.sub(r"[.']", '', text)
    tokens = re.sub(r'[\W_]+', ' ', text).split()
    if not tokens:
        raise NumericalError('INVALID_NAME', 'records.name')
    kept = [t for t in tokens if t not in legal_forms]
    return tuple(kept or tokens)


def normalise_identifier(value):
    if not isinstance(value, str):
        raise NumericalError('INVALID_IDENTIFIER', 'records.registryId')
    result = re.sub(r'[\s./-]', '', value).upper()
    if not re.fullmatch('[A-Z0-9]{1,64}', result):
        raise NumericalError('INVALID_IDENTIFIER', 'records.registryId')
    return result


def _records(rows, cutoff, rules):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_RECORDS:
        raise NumericalError('RECORD_COUNT', 'records')
    current, types, withheld = {}, {}, []
    for r in rows:
        fields(r, 'id type name jurisdiction registry registryId sourceId observedDate', 'records')
        rid = identity(r['id'], 'records.id')
        if rid in types:
            raise NumericalError('DUPLICATE_RECORD_ID', 'records.id')
        if r['type'] not in TYPES:
            raise NumericalError('INVALID_ENTITY_TYPE', 'records.type')
        tokens = normalise_name(r['name'], rules['legalForms'])
        if (r['registry'] is None) != (r['registryId'] is None):
            raise NumericalError('IDENTIFIER_PAIR', 'records.registry')
        registry = None if r['registry'] is None else identity(r['registry'], 'records.registry')
        reg_id = None if r['registryId'] is None else normalise_identifier(r['registryId'])
        rec = {'id': rid, 'type': r['type'], 'name': r['name'], 'tokens': tokens,
               'jurisdiction': identity(r['jurisdiction'], 'records.jurisdiction'), 'registry': registry,
               'registryId': reg_id, 'sourceId': identity(r['sourceId'], 'records.sourceId'),
               'observed': day(r['observedDate'], 'records.observedDate'), 'observedText': r['observedDate']}
        types[rid] = r['type']
        if rec['observed'] > cutoff:
            withheld.append(rid)
        else:
            current[rid] = rec
    if not current:
        raise NumericalError('NO_CURRENT_RECORDS', 'records')
    return current, types, sorted(withheld)


def _score(a, b, rules):
    ta, tb = set(a['tokens']), set(b['tokens'])
    score = F(len(ta & tb), len(ta | tb))
    if a['type'] != b['type']:
        return 'no_match', 'type_mismatch', score
    if a['registry'] is not None and a['registry'] == b['registry']:
        if a['registryId'] == b['registryId']:
            return 'merge', 'registry_identifier_equal', F(1)
        return 'refused', 'registry_identifier_conflict', score
    if score >= rules['merge']:
        if a['jurisdiction'] == b['jurisdiction']:
            return 'merge', 'name_score_at_or_above_merge_threshold', score
        return 'review', 'jurisdiction_mismatch', score
    if score >= rules['review']:
        return 'review', 'name_score_in_review_band', score
    return 'no_match', 'below_review_threshold', score


def _resolve(records, rules):
    ids = sorted(records)
    candidates = []
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            decision, rule, score = _score(records[a], records[b], rules)
            if decision != 'no_match':
                candidates.append({'recordA': a, 'recordB': b, 'decision': decision, 'rule': rule, '_s': score})
    parent = {r: r for r in ids}
    idents = {r: ({records[r]['registry']: records[r]['registryId']} if records[r]['registry'] else {}) for r in ids}

    def find(x):
        while parent[x] != x:
            x = parent[x]
        return x

    def conflict(ra, rb):
        return any(k in idents[rb] and idents[rb][k] != v for k, v in idents[ra].items())

    def union(c):
        ra, rb = find(c['recordA']), find(c['recordB'])
        if ra == rb:
            c['mergeOutcome'] = 'already_same_entity'
        elif conflict(ra, rb):
            c['mergeOutcome'] = 'refused_transitive_identifier_conflict'
        else:
            root, other = min(ra, rb), max(ra, rb)
            parent[other] = root
            idents[root] = {**idents[ra], **idents[rb]}
            c['mergeOutcome'] = 'merged'

    for c in candidates:
        c['mergeOutcome'] = 'not_merged'
    merges = [c for c in candidates if c['decision'] == 'merge']
    by_identifier = sorted((c for c in merges if c['rule'] == 'registry_identifier_equal'),
                           key=lambda c: (c['recordA'], c['recordB']))
    by_name = [c for c in merges if c['rule'] != 'registry_identifier_equal']
    for c in by_identifier:
        union(c)
    # 1.1.0: a record whose equal-score name merges reach two clusters with conflicting identifiers cannot join
    # either on the evidence; both candidates go to review instead of the record-id order choosing one.
    ends = {}
    for k, c in enumerate(by_name):
        ends.setdefault(c['recordA'], []).append((k, c['recordB']))
        ends.setdefault(c['recordB'], []).append((k, c['recordA']))
    tied = set()
    for r, reach in ends.items():
        for i, (k1, x) in enumerate(reach):
            for k2, y in reach[i + 1:]:
                rx, ry, rr = find(x), find(y), find(r)
                if (by_name[k1]['_s'] == by_name[k2]['_s'] and rr not in (rx, ry) and rx != ry
                        and conflict(rx, ry)):
                    tied.update((k1, k2))
    for k in tied:
        by_name[k].update(decision='review', rule='tied_name_match_conflicting_identifiers')
    for c in sorted((c for k, c in enumerate(by_name) if k not in tied),
                    key=lambda c: (-c['_s'], c['recordA'], c['recordB'])):
        union(c)
    clusters = {}
    for r in ids:
        clusters.setdefault(find(r), []).append(r)
    return {r: find(r) for r in ids}, clusters, candidates


def _entities(records, clusters, candidates, of):
    out = []
    for root in sorted(clusters):
        members = clusters[root]
        idents = sorted({(records[m]['registry'], records[m]['registryId']) for m in members if records[m]['registry']})
        out.append({'entityId': root, 'type': records[root]['type'], 'memberRecordIds': members,
                    'normalisedNames': sorted({' '.join(records[m]['tokens']) for m in members}),
                    'jurisdictions': sorted({records[m]['jurisdiction'] for m in members}),
                    'identifiers': [{'registry': g, 'registryId': i} for g, i in idents],
                    'sourceIds': sorted({records[m]['sourceId'] for m in members}),
                    'mergeEvidence': [{'recordA': c['recordA'], 'recordB': c['recordB'], 'rule': c['rule'],
                                       'score': ratio(c['_s'])} for c in candidates
                                      if c['mergeOutcome'] == 'merged' and of[c['recordA']] == root]})
    return out


def _public(c):
    return {**{k: v for k, v in c.items() if k != '_s'}, 'score': ratio(c['_s'])}


def _edges(rows, cutoff, types, current):
    if not isinstance(rows, list) or len(rows) > MAX_EDGES:
        raise NumericalError('EDGE_COUNT', 'ownershipEdges')
    out, seen, withheld = [], set(), []
    for e in rows:
        fields(e, 'id owner owned kind share sourceId observedDate', 'ownershipEdges')
        eid = identity(e['id'], 'ownershipEdges.id')
        if eid in seen:
            raise NumericalError('DUPLICATE_EDGE_ID', 'ownershipEdges.id')
        seen.add(eid)
        owner, owned = identity(e['owner'], 'ownershipEdges.owner'), identity(e['owned'], 'ownershipEdges.owned')
        if owner not in types or owned not in types:
            raise NumericalError('UNKNOWN_RECORD', 'ownershipEdges')
        if owner == owned:
            raise NumericalError('SELF_EDGE', 'ownershipEdges')
        if types[owned] == 'person':
            raise NumericalError('PERSON_OWNED', 'ownershipEdges.owned')
        if e['kind'] not in EDGE_KINDS:
            raise NumericalError('INVALID_EDGE_KIND', 'ownershipEdges.kind')
        if e['kind'] == 'control':
            if e['share'] is not None:
                raise NumericalError('CONTROL_SHARE_NOT_NULL', 'ownershipEdges.share')
            share = None
        else:
            share = decimal(e['share'], 'ownershipEdges.share')
            if not 0 < share <= 1:
                raise NumericalError('SHARE_RANGE', 'ownershipEdges.share')
        observed = day(e['observedDate'], 'ownershipEdges.observedDate')
        source = identity(e['sourceId'], 'ownershipEdges.sourceId')
        if observed > cutoff:
            withheld.append({'edgeId': eid, 'reason': 'observed_after_cutoff'})
        elif owner not in current or owned not in current:
            withheld.append({'edgeId': eid, 'reason': 'references_withheld_record'})
        else:
            out.append({'id': eid, 'owner': owner, 'owned': owned, 'kind': e['kind'], 'share': share,
                        'sourceId': source, 'observed': observed})
    return out, sorted(withheld, key=lambda w: w['edgeId'])


def _sccs(nodes, succ):
    index, low, stack, on, out, counter = {}, {}, [], set(), [], [0]

    def visit(v):
        index[v] = low[v] = counter[0]
        counter[0] += 1
        stack.append(v)
        on.add(v)
        for w in sorted(succ.get(v, ())):
            if w not in index:
                visit(w)
                low[v] = min(low[v], low[w])
            elif w in on:
                low[v] = min(low[v], index[w])
        if low[v] == index[v]:
            comp = []
            while True:
                w = stack.pop()
                on.discard(w)
                comp.append(w)
                if w == v:
                    break
            out.append(sorted(comp))

    for v in sorted(nodes):
        if v not in index:
            visit(v)
    return out


def _reach(start, succ):
    seen, todo = set(), [start]
    while todo:
        for w in succ.get(todo.pop(), ()):
            if w not in seen:
                seen.add(w)
                todo.append(w)
    return seen


def analyse_kyb_graph(c):
    """Resolve entities, consolidate ownership evidence and compute exact ownership of one subject."""
    fields(c, 'informationCutoff matchRules records ownershipEdges subject beneficialOwnerPolicy requestedAssurance',
           'kybGraph')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    rules = _rules(c['matchRules'])
    p = c['beneficialOwnerPolicy']
    fields(p, 'policyId jurisdiction threshold effectiveFrom', 'beneficialOwnerPolicy')
    threshold = decimal(p['threshold'], 'beneficialOwnerPolicy.threshold')
    if not 0 < threshold <= 1:
        raise NumericalError('THRESHOLD_RANGE', 'beneficialOwnerPolicy.threshold')
    if day(p['effectiveFrom'], 'beneficialOwnerPolicy.effectiveFrom') > cutoff:
        raise NumericalError('POLICY_NOT_EFFECTIVE', 'beneficialOwnerPolicy.effectiveFrom')
    policy = {'policyId': identity(p['policyId'], 'beneficialOwnerPolicy.policyId'),
              'jurisdiction': identity(p['jurisdiction'], 'beneficialOwnerPolicy.jurisdiction'),
              'threshold': ratio(threshold), 'effectiveFrom': p['effectiveFrom'], 'comparison': '>='}
    records, types, withheld_records = _records(c['records'], cutoff, rules)
    of, clusters, candidates = _resolve(records, rules)
    edges, withheld_edges = _edges(c['ownershipEdges'], cutoff, types, records)
    subject_record = identity(c['subject'], 'subject')
    if subject_record not in types:
        raise NumericalError('UNKNOWN_RECORD', 'subject')
    if subject_record not in records:
        raise NumericalError('SUBJECT_NOT_CURRENT', 'subject')
    if types[subject_record] != 'organisation':
        raise NumericalError('SUBJECT_TYPE', 'subject')
    s = of[subject_record]

    grouped, control = {}, []
    for e in edges:
        u, v = of[e['owner']], of[e['owned']]
        if e['kind'] == 'control':
            control.append((u, v, e))
        else:
            grouped.setdefault((u, v), []).append(e)
    pairs = {}
    for (u, v), es in grouped.items():
        values = sorted({e['share'] for e in es})
        pairs[(u, v)] = {'owner': u, 'owned': v, 'evidenceEdgeIds': sorted(e['id'] for e in es),
                         'status': 'consistent' if len(values) == 1 else 'conflicting_evidence',
                         'share': values[0] if len(values) == 1 else None,
                         'declaredShares': values if len(values) > 1 else None}
    succ, pred = {}, {}
    for (u, v) in pairs:
        succ.setdefault(u, set()).add(v)
        pred.setdefault(v, set()).add(u)
    ancestors = _reach(s, pred)
    ancestors.discard(s)
    nodes = ancestors | {s}
    gsucc = {u: {v for v in vs if v in nodes} for u, vs in succ.items() if u in nodes}
    cyclic, cycles = set(), []
    for comp in _sccs(nodes, gsucc):
        if len(comp) > 1 or comp[0] in gsucc.get(comp[0], ()):
            cyclic.update(comp)
            cycles.append(comp)
    incoming = {n: sum((pr['share'] for (u, v), pr in pairs.items() if v == n and pr['share'] is not None), F(0))
                for n in nodes}
    over = {n for n in nodes if incoming[n] > 1}
    conflicted_owners = {u for (u, v), pr in pairs.items() if pr['status'] == 'conflicting_evidence' and v in nodes}

    def status(x):
        reach = _reach(x, gsucc)
        if x in cyclic or reach & cyclic:
            return 'cycle_detected'
        if conflicted_owners & (reach | {x}):
            return 'conflicting_evidence'
        if reach & over:
            return 'unsupported_ownership_total'
        return 'computed'

    memo = {s: F(1)}

    def effective(n):
        if n not in memo:
            memo[n] = sum((pairs[(n, v)]['share'] * effective(v) for v in sorted(gsucc.get(n, ()))), F(0))
        return memo[n]

    budget = [0]

    def paths(n, trail):
        if n == s:
            budget[0] += 1
            if budget[0] > MAX_PATHS:
                raise NumericalError('PATH_LIMIT', 'ownershipEdges')
            yield list(trail)
            return
        for v in sorted(gsucc.get(n, ())):
            yield from paths(v, trail + [v])

    owners = []
    for x in sorted(ancestors):
        st = status(x)
        row = {'entityId': x, 'type': records[x]['type'], 'status': st,
               'directShare': ratio(pairs[(x, s)]['share']) if (x, s) in pairs and pairs[(x, s)]['share'] is not None else None,
               'effectiveOwnership': None, 'paths': None}
        if st == 'computed':
            row['effectiveOwnership'] = ratio(effective(x))
            plist = []
            for trail in paths(x, [x]):
                hops = list(zip(trail, trail[1:]))
                product = F(1)
                for h in hops:
                    product *= pairs[h]['share']
                plist.append({'entities': trail, 'share': ratio(product),
                              'evidenceEdgeIds': [pairs[h]['evidenceEdgeIds'] for h in hops]})
            row['paths'] = plist
        owners.append(row)
    all_computed = not (cycles or conflicted_owners or over) and all(r['status'] == 'computed' for r in owners)
    unresolved_nodes = [{'entityId': n, 'declaredIncomingShare': ratio(incoming[n]),
                         'unattributedShare': ratio(1 - incoming[n]) if incoming[n] <= 1 else None,
                         'reason': 'no_declared_owners' if incoming[n] == 0 else 'partial_declared_owners'}
                        for n in sorted(nodes) if records[n]['type'] == 'organisation' and incoming[n] < 1]
    exposure = None
    if all_computed:
        persons = sum((effective(x) for x in ancestors if records[x]['type'] == 'person'), F(0))
        exposure = 1 - persons
        check = sum(((1 - incoming[n]) * effective(n) for n in nodes if records[n]['type'] == 'organisation'), F(0))
        if check != exposure:
            raise NumericalError('OWNERSHIP_CONSERVATION', 'ownershipEdges')
    if cycles:
        coverage = 'cycle_detected'
    elif conflicted_owners:
        coverage = 'conflicting_evidence'
    elif over:
        coverage = 'unsupported_ownership_total'
    else:
        coverage = 'complete' if exposure == 0 else 'incomplete_unattributed'
    bos = []
    for r in owners:
        if r['type'] != 'person':
            continue
        if r['status'] != 'computed':
            flag = 'undetermined'
        else:
            flag = 'meets_threshold' if F(int(r['effectiveOwnership']['numerator']),
                                            int(r['effectiveOwnership']['denominator'])) >= threshold else 'below_threshold'
        bos.append({'entityId': r['entityId'], 'effectiveOwnership': r['effectiveOwnership'], 'flag': flag})
    met = any(b['flag'] == 'meets_threshold' for b in bos)
    if coverage == 'complete':
        outcome = 'identified' if met else 'none_at_threshold_coverage_complete'
    else:
        outcome = 'identified_coverage_incomplete' if met else 'undetermined'
    freshness = {}
    for when, src in [(r['observed'], r['sourceId']) for r in records.values()] + [(e['observed'], e['sourceId']) for e in edges]:
        lo, hi = freshness.get(src, (when, when))
        freshness[src] = (min(lo, when), max(hi, when))
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'informationCutoff': c['informationCutoff'], 'beneficialOwnerPolicy': policy,
            'withheld': {'records': withheld_records, 'edges': withheld_edges,
                         'recordCount': len(withheld_records), 'edgeCount': len(withheld_edges)},
            'entities': _entities(records, clusters, candidates, of),
            'matchCandidates': [_public(x) for x in candidates],
            'subjectEntityId': s,
            'consolidatedEdges': [{**{k: v for k, v in pr.items() if k not in ('share', 'declaredShares')},
                                   'share': ratio(pr['share']) if pr['share'] is not None else None,
                                   'declaredShares': [ratio(x) for x in pr['declaredShares']] if pr['declaredShares'] else None}
                                  for _, pr in sorted(pairs.items())],
            'cycles': cycles, 'overAllocatedEntities': sorted(over),
            'owners': owners, 'unresolvedNodes': unresolved_nodes, 'coverageStatus': coverage,
            'unresolvedExposureShare': ratio(exposure) if exposure is not None else None,
            'beneficialOwners': bos, 'beneficialOwnerOutcome': outcome,
            'controlIndicators': [{'edgeId': e['id'], 'controller': u, 'controlled': v, 'sourceId': e['sourceId']}
                                  for u, v, e in sorted(control, key=lambda t: t[2]['id']) if v in nodes],
            'sourceFreshness': [{'sourceId': k, 'oldestObservedDate': lo.isoformat(), 'newestObservedDate': hi.isoformat(),
                                 'newestAgeDays': (cutoff - hi).days, 'oldestAgeDays': (cutoff - lo).days}
                                for k, (lo, hi) in sorted(freshness.items())],
            'notClaimed': 'no identity authenticity, registry verification, legal ownership conclusion or screening result'}


def _pairs(groups, members):
    out = set()
    for ids in groups:
        ids = sorted(i for i in ids if i in members)
        out.update((a, b) for i, a in enumerate(ids) for b in ids[i + 1:])
    return out


def _metrics(pred, truth):
    tp, fp, fn = len(pred & truth), len(pred - truth), len(truth - pred)
    return {'truePositivePairs': tp, 'falsePositivePairs': fp, 'falseNegativePairs': fn,
            'precision': ratio(F(tp, tp + fp)) if tp + fp else None,
            'recall': ratio(F(tp, tp + fn)) if tp + fn else None,
            'falsePositives': [list(x) for x in sorted(pred - truth)],
            'falseNegatives': [list(x) for x in sorted(truth - pred)]}


def evaluate_entity_matching(c):
    """Pairwise precision/recall of the declared resolver and an exact-normalised-name baseline on labels."""
    fields(c, 'informationCutoff matchRules records labels requestedAssurance', 'entityMatchingEvaluation')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    rules = _rules(c['matchRules'])
    records, types, withheld_records = _records(c['records'], cutoff, rules)
    labels = c['labels']
    if not isinstance(labels, list) or not 1 <= len(labels) <= MAX_RECORDS:
        raise NumericalError('LABEL_COUNT', 'labels')
    truth_of, withheld_labels = {}, []
    for lab in labels:
        fields(lab, 'recordId entityLabel labelledDate', 'labels')
        rid = identity(lab['recordId'], 'labels.recordId')
        if rid not in types:
            raise NumericalError('UNKNOWN_RECORD', 'labels.recordId')
        if rid in truth_of or rid in withheld_labels:
            raise NumericalError('DUPLICATE_LABEL', 'labels.recordId')
        label = identity(lab['entityLabel'], 'labels.entityLabel')
        if day(lab['labelledDate'], 'labels.labelledDate') > cutoff:
            withheld_labels.append(rid)
        else:
            truth_of[rid] = label
    evaluated = {r for r in records if r in truth_of}
    if len(evaluated) < 2:
        raise NumericalError('EVALUATION_TOO_SMALL', 'labels')
    _, clusters, _ = _resolve(records, rules)
    truth_groups = {}
    for r in evaluated:
        truth_groups.setdefault(truth_of[r], []).append(r)
    base_groups = {}
    for r, rec in records.items():
        base_groups.setdefault((rec['type'], rec['tokens']), []).append(r)
    truth = _pairs(truth_groups.values(), evaluated)
    model = _metrics(_pairs(clusters.values(), evaluated), truth)
    base = _metrics(_pairs(base_groups.values(), evaluated), truth)
    diff = {}
    for k in ('precision', 'recall'):
        if model[k] is not None and base[k] is not None:
            diff[k] = ratio(F(int(model[k]['numerator']), int(model[k]['denominator'])) -
                            F(int(base[k]['numerator']), int(base[k]['denominator'])))
        else:
            diff[k] = None
    n = len(evaluated)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'informationCutoff': c['informationCutoff'],
            'evaluatedRecordIds': sorted(evaluated), 'evaluatedPairCount': n * (n - 1) // 2,
            'truePairCount': len(truth),
            'excluded': {'withheldRecords': withheld_records, 'withheldLabels': sorted(withheld_labels),
                         'unlabelledCurrentRecords': sorted(set(records) - evaluated)},
            'model': model, 'baseline': base,
            'baselineRule': 'records cluster iff same type and identical normalised token sequence; identifiers ignored',
            'modelMinusBaseline': diff, 'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'arithmetic over caller-labelled synthetic fixtures; not evidence of production match quality'}
