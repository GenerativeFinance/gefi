"""GF-M15 slice 2: typed control links, path completeness and reviewer disagreement.

Research reference only. Extends `kyb-graph-1.0.0` (unchanged), whose entity resolution and
exact ownership traversal are reused as-is. Control is kept distinct from economic ownership:
voting rights, board appointment rights and declared control agreements are typed links
judged against a caller-declared control policy, and control paths are reported separately
from ownership paths. Two evaluation helpers compute ownership path completeness against
expert-labelled paths (with a direct-holdings baseline) and reviewer-disagreement metrics
(pairwise agreement and Cohen's kappa as exact ratios) on caller-supplied synthetic labels.
Conflicting or over-allocated control evidence leaves a link undetermined, never controlling.
"""
from fractions import Fraction as F
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day
from . import kyb_graph as s1

VERSION = 'kyb-review-metrics-1.0.0'
MAX_LINKS = 1000
MAX_EXPERT_PATHS = 1000
MAX_REVIEWS = 5000
MAX_CATEGORIES = 20
MAX_PATH_LENGTH = 50
LINK_KINDS = ('voting_rights', 'board_appointment', 'control_agreement')
GRAPH_FIELDS = ('informationCutoff', 'matchRules', 'records', 'ownershipEdges', 'subject', 'beneficialOwnerPolicy')
UNITS = {**s1.UNITS,
         'votingShare': 'fraction of the controlled entity\'s votes in (0,1] (exact ratio)',
         'boardSeats': 'integer seats appointed out of integer total seats',
         'pathMetrics': 'fraction of paths or hops (exact ratio); null when the denominator is 0',
         'agreement': 'fraction of shared items (exact ratio)', 'kappa': 'Cohen\'s kappa (exact ratio, may be negative)'}
RULES = {
    'graphReuse': 'records, matching, ownership edges and the subject are analysed by kyb-graph-1.0.0 unchanged; '
                  'control links are mapped to its resolved entities',
    'pointInTime': 'control links, expert paths and reviews dated after informationCutoff are withheld and counted; a '
                   'link or expert path touching a withheld record is withheld',
    'linkKinds': 'voting_rights (votingShare in (0,1]), board_appointment (seatsAppointed <= seatsTotal), '
                 'control_agreement (agreementId); fields of other kinds must be null',
    'linkConsolidation': 'per (controller entity, controlled entity, kind): equal values -> one basis keeping every '
                         'evidence id; different values -> conflicting_evidence; a link that becomes a self-link '
                         'after entity resolution is listed and ignored',
    'totals': 'consistent voting shares into one entity summing above 1 -> unsupported_total for every voting basis '
              'into it; consistent board links into one entity with different seatsTotal -> conflicting_evidence; '
              'appointed seats summing above the declared total -> unsupported_total',
    'basisTest': 'voting_rights met when votingShare <comparison> votingThreshold; board_appointment met when '
                 'seatsAppointed/seatsTotal <comparison> boardThreshold; control_agreement met when declared',
    'linkStatus': 'controls if any basis is met; otherwise undetermined if any basis is conflicting_evidence or '
                  'unsupported_total; otherwise not_controlling',
    'controlPaths': 'simple paths of controls links from an entity to the subject (control is transitive along a '
                    'chain and is never multiplied); paths never revisit an entity, so traversal terminates',
    'ultimateController': 'controller of the subject with no incoming controls link',
    'controlCoverage': 'undetermined_links_present when an undetermined link points at the subject or at an entity '
                       'with a declared control link path to the subject; otherwise determined',
    'controlVsOwnership': 'per entity: ownership_and_control, control_without_economic_ownership, '
                          'control_with_undetermined_ownership or ownership_without_control; control never enters '
                          'ownership percentages and ownership never implies control',
    'pathCompleteness': 'expert paths (record ids owner..subject) are mapped to resolved entities; a path that repeats '
                        'an entity after mapping is excluded (collapsed_by_resolution). completeness = distinct '
                        'expert paths returned by the model / distinct expert paths; precision = matched / model '
                        'paths; only computed owners return paths, so cycles and conflicts reduce completeness',
    'pathBaseline': 'direct holdings only: one-hop paths [owner, subject] for every consistent consolidated '
                    'shareholding edge into the subject',
    'reviewerAgreement': 'per reviewer pair over items both reviewed: agreement = equal labels / shared items; '
                         'chance agreement pe = sum over categories of pA(k) * pB(k) from each reviewer\'s labels '
                         'on the shared items; kappa = (po - pe) / (1 - pe), null when pe = 1',
    'disagreementCases': 'items with at least two reviews and more than one distinct label'}
LIMITATIONS = (s1.LIMITATIONS + ' Control bases and thresholds are caller-declared synthetic policy, not any '
               'jurisdiction\'s definition of control. Expert paths and reviews are caller-supplied labels; agreement '
               'statistics describe those labels only.')


def _graph(c):
    g = s1.analyse_kyb_graph({**{k: c[k] for k in GRAPH_FIELDS}, 'requestedAssurance': 'none'})
    of = {m: e['entityId'] for e in g['entities'] for m in e['memberRecordIds']}
    types = {r['id']: r['type'] for r in c['records']}
    return g, of, types, set(g['withheld']['records'])


def _policy(p, cutoff):
    fields(p, 'policyId jurisdiction effectiveFrom votingThreshold boardThreshold comparison', 'controlPolicy')
    out = {'policyId': identity(p['policyId'], 'controlPolicy.policyId'),
           'jurisdiction': identity(p['jurisdiction'], 'controlPolicy.jurisdiction')}
    if day(p['effectiveFrom'], 'controlPolicy.effectiveFrom') > cutoff:
        raise NumericalError('POLICY_NOT_EFFECTIVE', 'controlPolicy.effectiveFrom')
    for k in ('votingThreshold', 'boardThreshold'):
        out[k] = decimal(p[k], 'controlPolicy.' + k)
        if not 0 < out[k] <= 1:
            raise NumericalError('THRESHOLD_RANGE', 'controlPolicy.' + k)
    if p['comparison'] not in ('>', '>='):
        raise NumericalError('INVALID_COMPARISON', 'controlPolicy.comparison')
    out['comparison'] = p['comparison']
    return out


def _links(rows, cutoff, types, withheld_records):
    if not isinstance(rows, list) or len(rows) > MAX_LINKS:
        raise NumericalError('LINK_COUNT', 'controlLinks')
    out, seen, withheld = [], set(), []
    for k in rows:
        fields(k, 'id controller controlled kind votingShare seatsAppointed seatsTotal agreementId sourceId observedDate',
               'controlLinks')
        lid = identity(k['id'], 'controlLinks.id')
        if lid in seen:
            raise NumericalError('DUPLICATE_LINK_ID', 'controlLinks.id')
        seen.add(lid)
        u, v = identity(k['controller'], 'controlLinks.controller'), identity(k['controlled'], 'controlLinks.controlled')
        if u not in types or v not in types:
            raise NumericalError('UNKNOWN_RECORD', 'controlLinks')
        if u == v:
            raise NumericalError('SELF_EDGE', 'controlLinks')
        if types[v] == 'person':
            raise NumericalError('PERSON_CONTROLLED', 'controlLinks.controlled')
        kind = k['kind']
        if kind not in LINK_KINDS:
            raise NumericalError('INVALID_LINK_KIND', 'controlLinks.kind')
        need = {'voting_rights': ('votingShare',), 'board_appointment': ('seatsAppointed', 'seatsTotal'),
                'control_agreement': ('agreementId',)}[kind]
        for f in ('votingShare', 'seatsAppointed', 'seatsTotal', 'agreementId'):
            if (k[f] is None) == (f in need):
                raise NumericalError('LINK_VALUE_FIELDS', 'controlLinks.' + f)
        if kind == 'voting_rights':
            value = decimal(k['votingShare'], 'controlLinks.votingShare')
            if not 0 < value <= 1:
                raise NumericalError('SHARE_RANGE', 'controlLinks.votingShare')
        elif kind == 'board_appointment':
            total = integer(k['seatsTotal'], 1, 100, 'controlLinks.seatsTotal')
            value = (integer(k['seatsAppointed'], 1, total, 'controlLinks.seatsAppointed'), total)
        else:
            value = identity(k['agreementId'], 'controlLinks.agreementId')
        source = identity(k['sourceId'], 'controlLinks.sourceId')
        if day(k['observedDate'], 'controlLinks.observedDate') > cutoff:
            withheld.append({'linkId': lid, 'reason': 'observed_after_cutoff'})
        elif u in withheld_records or v in withheld_records:
            withheld.append({'linkId': lid, 'reason': 'references_withheld_record'})
        else:
            out.append({'id': lid, 'controller': u, 'controlled': v, 'kind': kind, 'value': value, 'sourceId': source})
    return out, sorted(withheld, key=lambda w: w['linkId'])


def _value_out(kind, value):
    if kind == 'voting_rights':
        return {'votingShare': ratio(value)}
    if kind == 'board_appointment':
        return {'seatsAppointed': value[0], 'seatsTotal': value[1]}
    return {'agreementIds': sorted(value)}


def _consolidate(links, of, policy):
    groups, self_links = {}, []
    for k in links:
        u, v = of[k['controller']], of[k['controlled']]
        if u == v:
            self_links.append({'linkId': k['id'], 'entityId': u, 'reason': 'self_link_after_entity_resolution'})
            continue
        groups.setdefault((u, v, k['kind']), []).append(k)
    bases = {}
    for (u, v, kind), ks in groups.items():
        values = sorted({k['value'] for k in ks})
        b = {'basis': kind, 'evidenceLinkIds': sorted(k['id'] for k in ks)}
        if kind == 'control_agreement':
            b.update(status='consistent', value=values)
        elif len(values) == 1:
            b.update(status='consistent', value=values[0])
        else:
            b.update(status='conflicting_evidence', value=None, declaredValues=values)
        bases[(u, v, kind)] = b
    voting, board = {}, {}
    for (u, v, kind), b in bases.items():
        if b['status'] == 'consistent' and kind == 'voting_rights':
            voting[v] = voting.get(v, F(0)) + b['value']
        if b['status'] == 'consistent' and kind == 'board_appointment':
            board.setdefault(v, []).append(b['value'])
    cmp = (lambda x, t: x > t) if policy['comparison'] == '>' else (lambda x, t: x >= t)
    pairs = {}
    for (u, v, kind), b in sorted(bases.items()):
        if b['status'] == 'consistent' and kind == 'voting_rights' and voting[v] > 1:
            b['status'] = 'unsupported_total'
        if b['status'] == 'consistent' and kind == 'board_appointment':
            totals = {t for _, t in board[v]}
            if len(totals) > 1:
                b['status'] = 'conflicting_evidence'
            elif sum(a for a, _ in board[v]) > next(iter(totals)):
                b['status'] = 'unsupported_total'
        if b['status'] == 'consistent':
            if kind == 'voting_rights':
                met = cmp(b['value'], policy['votingThreshold'])
            elif kind == 'board_appointment':
                met = cmp(F(*b['value']), policy['boardThreshold'])
            else:
                met = True
            b['result'] = 'met' if met else 'not_met'
        else:
            b['result'] = b['status']
        pairs.setdefault((u, v), []).append(b)
    out = {}
    for (u, v), bs in pairs.items():
        results = {b['result'] for b in bs}
        status = ('controls' if 'met' in results else
                  'undetermined' if results & {'conflicting_evidence', 'unsupported_total'} else 'not_controlling')
        out[(u, v)] = {'controller': u, 'controlled': v, 'status': status, 'bases': bs}
    return out, self_links


def _public_link(p):
    rows = []
    for b in p['bases']:
        row = {'basis': b['basis'], 'status': b['status'], 'result': b['result'], 'evidenceLinkIds': b['evidenceLinkIds']}
        row.update(_value_out(b['basis'], b['value']) if b['value'] is not None else {'value': None})
        if 'declaredValues' in b:
            row['declaredValues'] = [_value_out(b['basis'], x) for x in b['declaredValues']]
        rows.append(row)
    return {'controller': p['controller'], 'controlled': p['controlled'], 'status': p['status'], 'bases': rows}


def analyse_control_links(c):
    """Typed control links judged against a declared policy, with control paths kept separate from ownership."""
    fields(c, 'informationCutoff matchRules records ownershipEdges subject beneficialOwnerPolicy controlLinks '
              'controlPolicy requestedAssurance', 'kybControl')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    g, of, types, withheld_records = _graph(c)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    policy = _policy(c['controlPolicy'], cutoff)
    links, withheld = _links(c['controlLinks'], cutoff, types, withheld_records)
    pairs, self_links = _consolidate(links, of, policy)
    s = g['subjectEntityId']
    controls, declared, pred_ctrl = {}, {}, {}
    for (u, v), p in pairs.items():
        declared.setdefault(v, set()).add(u)
        if p['status'] == 'controls':
            controls.setdefault(u, set()).add(v)
            pred_ctrl.setdefault(v, set()).add(u)
    upstream = s1._reach(s, declared) | {s}
    relevant = {k: p for k, p in pairs.items() if k[1] in upstream}
    budget = [0]

    def paths(n, trail):
        if n == s:
            budget[0] += 1
            if budget[0] > s1.MAX_PATHS:
                raise NumericalError('PATH_LIMIT', 'controlLinks')
            yield list(trail)
            return
        for w in sorted(controls.get(n, ())):
            if w not in trail:
                yield from paths(w, trail + [w])

    controllers = []
    etype = {e['entityId']: e['type'] for e in g['entities']}
    for x in sorted(s1._reach(s, pred_ctrl) - {s}):
        plist = []
        for trail in paths(x, [x]):
            hops = list(zip(trail, trail[1:]))
            plist.append({'entities': trail, 'hops': [{'controller': a, 'controlled': b,
                                                       'metBases': [q['basis'] for q in pairs[(a, b)]['bases']
                                                                    if q['result'] == 'met'],
                                                       'evidenceLinkIds': sorted(i for q in pairs[(a, b)]['bases']
                                                                                 for i in q['evidenceLinkIds'])}
                                                      for a, b in hops]})
        controllers.append({'entityId': x, 'type': etype[x], 'ultimateController': not pred_ctrl.get(x),
                            'directController': s in controls.get(x, ()), 'controlPaths': plist})
    csucc = {u: {v for v in vs if v in upstream} for u, vs in controls.items() if u in upstream}
    cycles = [comp for comp in s1._sccs(upstream, csucc) if len(comp) > 1]
    undetermined = [_public_link(p) for k, p in sorted(relevant.items()) if p['status'] == 'undetermined']
    owners = {o['entityId']: o for o in g['owners']}
    ctl = {x['entityId']: x for x in controllers}
    compare = []
    for x in sorted(set(owners) | set(ctl)):
        o = owners.get(x)
        if x in ctl:
            if o is None:
                rel = 'control_without_economic_ownership'
            elif o['status'] != 'computed':
                rel = 'control_with_undetermined_ownership'
            else:
                rel = 'ownership_and_control'
        else:
            rel = 'ownership_without_control'
        compare.append({'entityId': x, 'type': etype[x], 'relation': rel,
                        'ownershipStatus': o['status'] if o else 'not_an_owner',
                        'directShare': o['directShare'] if o else None,
                        'effectiveOwnership': o['effectiveOwnership'] if o else None,
                        'controlsSubject': x in ctl, 'ultimateController': ctl[x]['ultimateController'] if x in ctl else False})
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'slice1Version': s1.VERSION, 'informationCutoff': c['informationCutoff'],
            'controlPolicy': {**policy, 'votingThreshold': ratio(policy['votingThreshold']),
                              'boardThreshold': ratio(policy['boardThreshold']), 'effectiveFrom': c['controlPolicy']['effectiveFrom']},
            'subjectEntityId': s,
            'withheld': {'links': withheld, 'linkCount': len(withheld), 'records': g['withheld']['records']},
            'selfLinksAfterResolution': sorted(self_links, key=lambda x: x['linkId']),
            'controlLinks': [_public_link(p) for _, p in sorted(pairs.items())],
            'controllers': controllers,
            'ultimateControllers': [x['entityId'] for x in controllers if x['ultimateController']],
            'controlCycles': cycles, 'undeterminedLinks': undetermined,
            'controlCoverage': 'undetermined_links_present' if undetermined else 'determined',
            'controlVsOwnership': compare,
            'economicOwnership': {k: g[k] for k in ('coverageStatus', 'unresolvedExposureShare', 'beneficialOwners',
                                                     'beneficialOwnerOutcome', 'owners', 'cycles')},
            'untypedControlIndicators': g['controlIndicators'],
            'notClaimed': 'no legal conclusion on control or ownership; no registry verification or screening result'}


def _frac(r):
    return F(int(r['numerator']), int(r['denominator']))


def evaluate_path_completeness(c):
    """Ownership path completeness against expert-labelled paths, with a direct-holdings baseline."""
    fields(c, 'informationCutoff matchRules records ownershipEdges subject beneficialOwnerPolicy expertPaths '
              'requestedAssurance', 'pathCompletenessEvaluation')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    g, of, types, withheld_records = _graph(c)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    s = g['subjectEntityId']
    rows = c['expertPaths']
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_EXPERT_PATHS:
        raise NumericalError('EXPERT_PATH_COUNT', 'expertPaths')
    expert, seen, withheld, excluded = {}, set(), [], []
    for p in rows:
        fields(p, 'id recordPath reviewerId labelledDate', 'expertPaths')
        pid = identity(p['id'], 'expertPaths.id')
        if pid in seen:
            raise NumericalError('DUPLICATE_EXPERT_PATH_ID', 'expertPaths.id')
        seen.add(pid)
        reviewer = identity(p['reviewerId'], 'expertPaths.reviewerId')
        path = p['recordPath']
        if not isinstance(path, list) or not 2 <= len(path) <= MAX_PATH_LENGTH:
            raise NumericalError('EXPERT_PATH_LENGTH', 'expertPaths.recordPath')
        path = [identity(r, 'expertPaths.recordPath') for r in path]
        if any(r not in types for r in path):
            raise NumericalError('UNKNOWN_RECORD', 'expertPaths.recordPath')
        if day(p['labelledDate'], 'expertPaths.labelledDate') > cutoff:
            withheld.append({'expertPathId': pid, 'reason': 'labelled_after_cutoff'})
            continue
        if any(r in withheld_records for r in path):
            withheld.append({'expertPathId': pid, 'reason': 'references_withheld_record'})
            continue
        mapped = tuple(of[r] for r in path)
        if mapped[-1] != s:
            raise NumericalError('EXPERT_PATH_SUBJECT', 'expertPaths.recordPath')
        if len(set(mapped)) != len(mapped):
            excluded.append({'expertPathId': pid, 'reason': 'collapsed_by_resolution', 'entities': list(mapped)})
            continue
        expert.setdefault(mapped, {'expertPathIds': [], 'reviewerIds': set()})
        expert[mapped]['expertPathIds'].append(pid)
        expert[mapped]['reviewerIds'].add(reviewer)
    if not expert:
        raise NumericalError('EVALUATION_TOO_SMALL', 'expertPaths')
    status = {o['entityId']: o['status'] for o in g['owners']}
    model = {tuple(p['entities']) for o in g['owners'] if o['paths'] for p in o['paths']}
    edges = {(e['owner'], e['owned']): e for e in g['consolidatedEdges']}
    baseline = {(u, v) for (u, v), e in edges.items() if v == s and e['status'] == 'consistent'}

    def reason(path):
        for hop in zip(path, path[1:]):
            if hop not in edges:
                return 'hop_not_in_declared_edges', list(hop)
        return 'owner_status_' + status.get(path[0], 'not_an_owner'), None

    matched, missing = [], []
    for path in sorted(expert):
        meta_row = {'entities': list(path), 'expertPathIds': sorted(expert[path]['expertPathIds']),
                    'reviewerIds': sorted(expert[path]['reviewerIds'])}
        if path in model:
            matched.append(meta_row)
        else:
            why, hop = reason(path)
            missing.append({**meta_row, 'reason': why, 'hop': hop})

    def hops(paths):
        return {h for p in paths for h in zip(p, p[1:])}

    def metrics(found, total_model):
        n = len(expert)
        return {'matchedPathCount': found, 'pathCompleteness': ratio(F(found, n)),
                'modelPathCount': total_model, 'pathPrecision': ratio(F(found, total_model)) if total_model else None}

    m = metrics(len(matched), len(model))
    eh, mh = hops(expert), hops(model)
    m.update(expertHopCount=len(eh), matchedHopCount=len(eh & mh), hopRecall=ratio(F(len(eh & mh), len(eh))))
    b = metrics(sum(p in baseline for p in expert), len(baseline))
    diff = {k: ratio(_frac(m[k]) - _frac(b[k])) if m[k] is not None and b[k] is not None else None
            for k in ('pathCompleteness', 'pathPrecision')}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'slice1Version': s1.VERSION, 'informationCutoff': c['informationCutoff'],
            'subjectEntityId': s, 'ownershipCoverageStatus': g['coverageStatus'],
            'expertPathCount': len(expert), 'withheldExpertPaths': sorted(withheld, key=lambda w: w['expertPathId']),
            'excludedExpertPaths': excluded, 'matchedPaths': matched, 'missingPaths': missing,
            'unlabelledModelPaths': [list(p) for p in sorted(model - set(expert))],
            'model': m, 'baseline': {**b, 'rule': RULES['pathBaseline']}, 'modelMinusBaseline': diff,
            'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'agreement with caller-labelled synthetic paths; not evidence of production path recovery'}


def evaluate_reviewer_disagreement(c):
    """Pairwise agreement, Cohen's kappa (exact) and listed disagreement cases over caller-supplied reviews."""
    fields(c, 'informationCutoff categories reviews requestedAssurance', 'reviewerDisagreementEvaluation')
    meta = metadata(c, 'GF-M15', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    cats = c['categories']
    if not isinstance(cats, list) or not 2 <= len(cats) <= MAX_CATEGORIES:
        raise NumericalError('CATEGORY_COUNT', 'categories')
    cats = [identity(k, 'categories') for k in cats]
    if len(set(cats)) != len(cats):
        raise NumericalError('DUPLICATE_CATEGORY', 'categories')
    rows = c['reviews']
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_REVIEWS:
        raise NumericalError('REVIEW_COUNT', 'reviews')
    labels, withheld, keys = {}, [], set()
    for r in rows:
        fields(r, 'itemId reviewerId label reviewedDate', 'reviews')
        key = (identity(r['itemId'], 'reviews.itemId'), identity(r['reviewerId'], 'reviews.reviewerId'))
        if key in keys:
            raise NumericalError('DUPLICATE_REVIEW', 'reviews')
        keys.add(key)
        if r['label'] not in cats:
            raise NumericalError('UNKNOWN_CATEGORY', 'reviews.label')
        if day(r['reviewedDate'], 'reviews.reviewedDate') > cutoff:
            withheld.append({'itemId': key[0], 'reviewerId': key[1]})
        else:
            labels.setdefault(key[1], {})[key[0]] = r['label']
    reviewers = sorted(labels)
    pairs, agree_total, shared_total = [], 0, 0
    for i, a in enumerate(reviewers):
        for b in reviewers[i + 1:]:
            shared = sorted(set(labels[a]) & set(labels[b]))
            n = len(shared)
            row = {'reviewerA': a, 'reviewerB': b, 'sharedItemCount': n}
            if not n:
                pairs.append({**row, 'agreementCount': 0, 'observedAgreement': None, 'chanceAgreement': None,
                              'kappa': None, 'kappaUndefinedReason': 'no_shared_items', 'confusion': []})
                continue
            agree = sum(labels[a][x] == labels[b][x] for x in shared)
            po = F(agree, n)
            pe = sum((F(sum(labels[a][x] == k for x in shared), n) * F(sum(labels[b][x] == k for x in shared), n)
                      for k in cats), F(0))
            confusion = {}
            for x in shared:
                confusion[(labels[a][x], labels[b][x])] = confusion.get((labels[a][x], labels[b][x]), 0) + 1
            agree_total, shared_total = agree_total + agree, shared_total + n
            pairs.append({**row, 'agreementCount': agree, 'observedAgreement': ratio(po), 'chanceAgreement': ratio(pe),
                          'kappa': ratio((po - pe) / (1 - pe)) if pe != 1 else None,
                          'kappaUndefinedReason': 'chance_agreement_is_1' if pe == 1 else None,
                          'confusion': [{'labelA': la, 'labelB': lb, 'count': k}
                                        for (la, lb), k in sorted(confusion.items())]})
    if not shared_total:
        raise NumericalError('EVALUATION_TOO_SMALL', 'reviews')
    items = {}
    for rv in reviewers:
        for x, lab in labels[rv].items():
            items.setdefault(x, []).append({'reviewerId': rv, 'label': lab})
    multi = {x: v for x, v in items.items() if len(v) >= 2}
    cases = [{'itemId': x, 'labels': v, 'distinctLabels': sorted({e['label'] for e in v})}
             for x, v in sorted(multi.items()) if len({e['label'] for e in v}) > 1]
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitations': LIMITATIONS, 'informationCutoff': c['informationCutoff'], 'categories': cats,
            'reviewerIds': reviewers, 'withheldReviews': sorted(withheld, key=lambda w: (w['itemId'], w['reviewerId'])),
            'withheldReviewCount': len(withheld), 'itemCount': len(items), 'multiplyReviewedItemCount': len(multi),
            'pairs': pairs, 'pooledPairwiseAgreement': ratio(F(agree_total, shared_total)),
            'disagreementCases': cases,
            'disagreementRate': ratio(F(len(cases), len(multi))) if multi else None,
            'baseline': 'chance agreement pe per pair (Cohen); kappa reports agreement beyond it',
            'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'describes caller-supplied synthetic reviews only; not a measure of reviewer competence or '
                          'model accuracy'}
