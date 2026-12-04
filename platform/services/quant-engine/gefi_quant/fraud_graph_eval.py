"""GF-M10 slice 2: budget precision-recall curves, evidence subgraphs and adversarial edge handling.

Wraps slice 1 (`fraud-graph-1.0.0`, unchanged): edges carry an entity-link confidence,
replayed edges and over-shared device identifiers are handled by declared rules, and the
admitted edges are then scored by slice 1's point-in-time rule baseline. No graph model is
trained, no calibrated risk estimate is produced and nothing is escalated or blocked.
"""
from fractions import Fraction as F
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from . import fraud_graph as fg

VERSION = 'fraud-graph-eval-1.0.0'
MAX_BUDGETS = 50
MAX_EVIDENCE_ALERTS = 1000
MAX_HOPS = 3
MAX_SUBGRAPH_EDGES = 200
LINK_KINDS = ('uses_device', 'account_link')
REPLAY_POLICIES = ('reject', 'collapse', 'report_only')
REASON_EDGES = {'rule:sharedDevice': 'uses_device edges of the payer and of other accounts on those devices',
                'rule:sharedAccount': 'account_link edges incident to the payer',
                'rule:fanOut': 'payment edges from the payer', 'rule:fanIn': 'payment edges to the payer',
                'rule:componentSize': 'component-wide: no bounded supporting edge set (see evidenceSubgraph)'}
UNITS = {**fg.UNITS, 'confidence': 'caller-declared link confidence in [0,1] (exact decimal)',
         'hops': 'undirected edge hops from the payer', 'averagePrecision': 'exact ratio in [0,1]'}
RULES = {'sliceOne': 'admitted edges are scored by fraud-graph-1.0.0 evaluate_time_split unchanged (strictly-before '
                     'payer features, tenant isolation, delayed labels, ranking by (-ruleScore, at, id))',
         'linkConfidence': 'uses_device and account_link edges require confidence in [0,1]; a link is admitted iff '
                           'confidence >= minLinkConfidence, else excluded and counted by kind; payments carry null',
         'replay': 'edges with identical (kind, from, to, at, amountMinor) and distinct ids form a replay group; '
                   'reject raises EDGE_REPLAY; collapse keeps the smallest id; report_only keeps all',
         'replayLabels': 'under collapse, labels on dropped replay payments are withheld and counted',
         'deviceCap': 'with deviceAccountCap = n, uses_device edges are processed in (at, id) order and an edge that '
                      'would add an (n+1)-th distinct account to a device is excluded and counted; earlier edges and '
                      'repeat edges of admitted accounts stay; decisions use only edges ordered before the edge; '
                      'null disables the cap',
         'filterOrder': 'replay handling, then confidence, then device cap',
         'curve': 'for each declared budget b: alerted = rank <= b; precision = alerted fraud / alerted labelled; '
                  'recall = alerted fraud / labelled fraud; null denominators give null',
         'tieAtCut': 'cutSplitsTie iff ranks b and b+1 exist with equal ruleScore (the cut depends on the (at, id) '
                     'tie-break)',
         'averagePrecision': 'over the ranking restricted to labelled transactions: (1/F) * sum over fraud positions '
                             'k of fraud-in-top-k / k; bounds re-order each equal-score group fraud-first (upper) or '
                             'fraud-last (lower)',
         'evidenceSubgraph': 'for each of the top evidenceTopN ranked transactions: admitted edges with at strictly '
                             'before the payment that are incident to an entity within evidenceHops-1 hops of the '
                             'payer (BFS over those edges); sorted by (hop, at, id), truncated at 200 edges',
         'reasonEdges': 'each slice-1 reason code maps to its supporting admitted edges before the payment '
                        '(truncated at 200); componentSize has no bounded set'}


def _confidence(e, field='edges.confidence'):
    if e['kind'] in LINK_KINDS:
        value = decimal(e['confidence'], field)
        if not 0 <= value <= 1:
            raise NumericalError('CONFIDENCE_RANGE', field)
        return value
    if e['confidence'] is not None:
        raise NumericalError('CONFIDENCE_NOT_ALLOWED', field)
    return None


def _budgets(bs):
    if not isinstance(bs, list) or not 1 <= len(bs) <= MAX_BUDGETS:
        raise NumericalError('BUDGET_COUNT', 'alertBudgets')
    out = [integer(b, 1, fg.MAX_EDGES, 'alertBudgets') for b in bs]
    if any(b <= a for a, b in zip(out, out[1:])):
        raise NumericalError('BUDGET_ORDER', 'alertBudgets')
    return out


def _prepare(c, tenant):
    """Validate the slice-2 edge schema, then apply replay, confidence and device-cap rules."""
    if not isinstance(c['edges'], list):
        raise NumericalError('EDGE_COUNT', 'edges')
    raw, conf = [], {}
    for e in c['edges']:
        fields(e, 'id tenantId at kind from to amountMinor confidence', 'edges')
        raw.append({k: v for k, v in e.items() if k != 'confidence'})
    parsed = fg._edges(raw, tenant)  # slice-1 validation: tenant, ids, timestamps, kinds, endpoints, amounts
    for e in c['edges']:
        conf[e['id']] = _confidence(e)
    by_id = {e['id']: e for e in raw}
    groups = {}
    for e in parsed:
        groups.setdefault((e['kind'], e['from'], e['to'], e['at'], e['amount']), []).append(e['id'])
    replays = [sorted(ids) for ids in groups.values() if len(ids) > 1]
    replays.sort()
    policy = c['replayPolicy']
    if policy not in REPLAY_POLICIES:
        raise NumericalError('INVALID_REPLAY_POLICY', 'replayPolicy')
    if replays and policy == 'reject':
        raise NumericalError('EDGE_REPLAY', 'edges')
    dropped = {i for g in replays for i in g[1:]} if policy == 'collapse' else set()
    threshold = decimal(c['minLinkConfidence'], 'minLinkConfidence')
    if not 0 <= threshold <= 1:
        raise NumericalError('CONFIDENCE_RANGE', 'minLinkConfidence')
    cap = c['deviceAccountCap']
    if cap is not None:
        cap = integer(cap, 1, fg.MAX_EDGES, 'deviceAccountCap')
    low = dict.fromkeys(LINK_KINDS, 0)
    low_ids, capped, members, saturated, kept = [], [], {}, {}, []
    for e in parsed:
        if e['id'] in dropped:
            continue
        if e['kind'] in LINK_KINDS and conf[e['id']] < threshold:
            low[e['kind']] += 1
            low_ids.append(e['id'])
            continue
        if e['kind'] == 'uses_device' and cap is not None:
            accounts = members.setdefault(e['to'], set())
            if e['from'] not in accounts and len(accounts) >= cap:
                capped.append(e['id'])
                s = saturated.setdefault(e['to'], {'device': e['to'], 'firstExcludedAt': e['atText'],
                                                   'excludedAccounts': set()})
                s['excludedAccounts'].add(e['from'])
                continue
            accounts.add(e['from'])
        kept.append(e)
    sat = [{**s, 'admittedAccounts': len(members[d]), 'excludedAccounts': sorted(s['excludedAccounts'])}
           for d, s in sorted(saturated.items())]
    admission = {'replayPolicy': policy, 'replayGroups': [{'edgeIds': g, 'kept': g if policy != 'collapse' else g[:1]}
                                                          for g in replays],
                 'replayEdgesDropped': sorted(dropped),
                 'minLinkConfidence': ratio(threshold), 'linksBelowConfidence': low, 'linksBelowConfidenceIds': low_ids,
                 'deviceAccountCap': cap, 'deviceCapExcludedEdgeIds': capped, 'saturatedDevices': sat,
                 'admittedEdges': len(kept), 'inputEdges': len(parsed)}
    return kept, [by_id[e['id']] for e in kept], conf, dropped, admission


def _ap(labelled, order):
    fraud = sum(x['label'] == 'fraud' for x in labelled)
    if not fraud:
        return None
    seq = sorted(labelled, key=order)
    hits, total = 0, F(0)
    for k, x in enumerate(seq, 1):
        if x['label'] == 'fraud':
            hits += 1
            total += F(hits, k)
    return total / fraud


def _neighbours(edges):
    adj = {}
    for e in edges:
        adj.setdefault(e['from'], []).append(e)
        adj.setdefault(e['to'], []).append(e)
    return adj


def _subgraph(adj, payer, at, hops):
    hop, frontier, chosen = {payer: 0}, [payer], {}
    for depth in range(hops):
        nxt = []
        for x in frontier:
            for e in adj.get(x, ()):
                if e['at'] >= at:
                    continue
                chosen.setdefault(e['id'], (depth, e))
                for y in (e['from'], e['to']):
                    if y not in hop:
                        hop[y] = depth + 1
                        nxt.append(y)
        frontier = sorted(nxt)
    rows = sorted(chosen.values(), key=lambda t: (t[0], t[1]['at'], t[1]['id']))
    kept = rows[:MAX_SUBGRAPH_EDGES]
    nodes = {payer} | {y for _, e in kept for y in (e['from'], e['to'])}
    return {'hops': hops, 'nodes': [{'entity': x, 'hop': hop[x]} for x in sorted(nodes, key=lambda x: (hop[x], x))],
            'edgeIds': [e['id'] for _, e in kept], 'totalEdges': len(rows), 'truncated': len(rows) > len(kept)}


def _reason_edges(adj, payer, at, code):
    before = [e for e in adj.get(payer, ()) if e['at'] < at]
    if code == 'rule:sharedDevice':
        devices = {e['to'] for e in before if e['kind'] == 'uses_device'}
        es = [e for d in devices for e in adj.get(d, ()) if e['kind'] == 'uses_device' and e['at'] < at]
    elif code == 'rule:sharedAccount':
        es = [e for e in before if e['kind'] == 'account_link']
    elif code == 'rule:fanOut':
        es = [e for e in before if e['kind'] == 'payment' and e['from'] == payer]
    elif code == 'rule:fanIn':
        es = [e for e in before if e['kind'] == 'payment' and e['to'] == payer]
    else:
        return {'reasonCode': code, 'supportingEdgeIds': None, 'note': REASON_EDGES[code]}
    es = sorted({e['id']: e for e in es}.values(), key=lambda e: (e['at'], e['id']))
    return {'reasonCode': code, 'supportingEdgeIds': [e['id'] for e in es[:MAX_SUBGRAPH_EDGES]],
            'truncated': len(es) > MAX_SUBGRAPH_EDGES, 'note': REASON_EDGES[code]}


def evaluate_alert_curves(c):
    """Exact budget PR curve, average precision and per-alert evidence over confidence/replay/cap-filtered edges."""
    fields(c, 'tenantId splitAt evaluationEnd currency minorDigits edges labels ruleBaseline alertBudgets '
              'minLinkConfidence replayPolicy deviceAccountCap evidenceHops evidenceTopN requestedAssurance',
           'fraudGraphEval')
    meta = metadata(c, 'GF-M10', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    tenant = identity(c['tenantId'], 'tenantId')
    budgets = _budgets(c['alertBudgets'])
    hops = integer(c['evidenceHops'], 1, MAX_HOPS, 'evidenceHops')
    top_n = integer(c['evidenceTopN'], 0, MAX_EVIDENCE_ALERTS, 'evidenceTopN')
    if top_n > budgets[-1]:
        raise NumericalError('EVIDENCE_TOPN_RANGE', 'evidenceTopN')
    kept, raw_kept, conf, dropped, admission = _prepare(c, tenant)
    if not isinstance(c['labels'], list):
        raise NumericalError('LABEL_COUNT', 'labels')
    labels = [lab for lab in c['labels'] if not (isinstance(lab, dict) and lab.get('transactionId') in dropped)]
    admission['labelsOnDroppedReplays'] = len(c['labels']) - len(labels)
    inner = {'tenantId': tenant, 'splitAt': c['splitAt'], 'evaluationEnd': c['evaluationEnd'], 'currency': c['currency'],
             'minorDigits': c['minorDigits'], 'edges': [dict(e) for e in raw_kept], 'labels': [dict(x) for x in labels],
             'ruleBaseline': c['ruleBaseline'], 'alertBudget': budgets[-1], 'requestedAssurance': 'none'}
    base = fg.evaluate_time_split(inner)
    ranked = base['testTransactions']
    labelled = [x for x in ranked if x['label'] is not None]
    fraud = [x for x in ranked if x['label'] == 'fraud']
    fraud_value = sum(int(x['amountMinor']) for x in fraud)
    curve = []
    for b in budgets:
        top = ranked[:b]
        tp = sum(x['label'] == 'fraud' for x in top)
        fp = sum(x['label'] == 'legit' for x in top)
        split = b < len(ranked) and ranked[b - 1]['ruleScore'] == ranked[b]['ruleScore']
        by_hist = {}
        for h in ('new', 'established'):
            hf = sum(x['label'] == 'fraud' and x['payerHistory'] == h for x in ranked)
            htp = sum(x['label'] == 'fraud' and x['payerHistory'] == h for x in top)
            by_hist[h] = {'fraud': hf, 'truePositives': htp, 'recall': ratio(F(htp, hf)) if hf else None}
        curve.append({'budget': b, 'effectiveAlerts': len(top), 'truePositives': tp, 'falsePositiveReviewVolume': fp,
                      'alertedUnlabelled': len(top) - tp - fp,
                      'precision': ratio(F(tp, tp + fp)) if tp + fp else None,
                      'recall': ratio(F(tp, len(fraud))) if fraud else None,
                      'fraudValueCapture': ratio(F(sum(int(x['amountMinor']) for x in top if x['label'] == 'fraud'),
                                                   fraud_value)) if fraud_value else None,
                      'cutSplitsTie': split, 'recallByPayerHistory': by_hist})
    pos = {x['transactionId']: i for i, x in enumerate(ranked)}
    ap = _ap(labelled, lambda x: pos[x['transactionId']])
    ap_hi = _ap(labelled, lambda x: (-x['ruleScore'], x['label'] != 'fraud', pos[x['transactionId']]))
    ap_lo = _ap(labelled, lambda x: (-x['ruleScore'], x['label'] == 'fraud', pos[x['transactionId']]))
    adj = _neighbours(kept)
    at_of = {e['id']: e['at'] for e in kept}
    evidence = []
    for x in ranked[:top_n]:
        t = at_of[x['transactionId']]
        sub = _subgraph(adj, x['payer'], t, hops)
        link_conf = [conf[i] for i in sub['edgeIds'] if conf[i] is not None]
        evidence.append({'transactionId': x['transactionId'], 'rank': x['rank'], 'payer': x['payer'],
                         'ruleScore': x['ruleScore'], 'reasonCodes': x['reasonCodes'],
                         'reasons': [_reason_edges(adj, x['payer'], t, r) for r in x['reasonCodes']],
                         'evidenceSubgraph': {**sub, 'minLinkConfidence': ratio(min(link_conf)) if link_conf else None}})
    n_lab = len(labelled)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'riskEstimate': 'not_supported_uncalibrated_rule_points_only', 'escalation': 'not_supported_research_only',
            'tenantId': tenant, 'splitAt': c['splitAt'], 'evaluationEnd': c['evaluationEnd'],
            'currency': c['currency'], 'minorDigits': c['minorDigits'], 'alertBudgets': budgets,
            'admission': admission, 'sliceOne': {'modelVersion': base['modelVersion'], 'withheld': base['withheld'],
                                                 'componentLeakage': base['componentLeakage'],
                                                 'ruleBaseline': base['ruleBaseline']},
            'ranking': [{k: x[k] for k in ('transactionId', 'rank', 'ruleScore', 'label', 'payerHistory', 'amountMinor')}
                        for x in ranked],
            'precisionRecallCurve': curve,
            'averagePrecision': {'value': ratio(ap) if ap is not None else None,
                                 'tieLowerBound': ratio(ap_lo) if ap_lo is not None else None,
                                 'tieUpperBound': ratio(ap_hi) if ap_hi is not None else None,
                                 'labelledTransactions': n_lab, 'labelledFraud': len(fraud),
                                 'prevalence': ratio(F(len(fraud), n_lab)) if n_lab else None},
            'evidence': evidence,
            'thresholdSelection': 'caller-declared ruleBaseline, alertBudgets, minLinkConfidence and deviceAccountCap only',
            'latency': 'not_measured', 'limitations': 'rule-point ranking with many ties; household vs mule '
                       'separation is not claimed; a device cap below a ring size also hides that ring',
            'utilityClaim': 'none: synthetic-fixture arithmetic only'}
