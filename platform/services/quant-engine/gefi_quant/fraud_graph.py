"""GF-M10 point-in-time transaction graph features, rule-score baseline and time-split evaluation.

Deterministic graph arithmetic only: no graph model is trained, no calibrated risk
estimate is produced and no transaction is blocked or escalated.
"""
from datetime import datetime, timezone
from fractions import Fraction as F
import re
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import amount, format_money

VERSION = 'fraud-graph-1.0.0'
MAX_EDGES = 50000
ENTITY_TYPES = ('account', 'device', 'merchant')
EDGE_KINDS = {'payment': ('account', ('account', 'merchant')), 'uses_device': ('account', ('device',)),
              'account_link': ('account', ('account',))}
LABELS = ('fraud', 'legit')
FEATURES = ('sharedDevice', 'sharedAccount', 'fanOut', 'fanIn', 'componentSize')
FEATURE_FIELDS = {'sharedDevice': 'sharedDeviceLinks', 'sharedAccount': 'sharedAccountLinks', 'fanOut': 'fanOut',
                  'fanIn': 'fanIn', 'componentSize': 'componentSize'}
UNITS = {'timestamps': 'UTC, YYYY-MM-DDTHH:MM:SSZ', 'amounts': 'minor currency units (integer string)',
         'degree': 'distinct neighbouring entities (undirected, all edge kinds)', 'counts': 'integers',
         'ruleScore': 'integer points', 'rates': 'exact ratios in [0,1]'}
RULES = {'admission': 'an edge is admitted iff at < decisionCutoff; later edges are withheld and counted',
         'labelAdmission': 'a label is admitted iff labelledAt < cutoff (its transaction then is too); later labels withheld and counted',
         'tenant': 'every edge and label must carry the request tenantId; any other tenant raises CROSS_TENANT_ACCESS',
         'degree': 'distinct neighbours over admitted edges of every kind, undirected',
         'sharedDeviceLinks': 'distinct other accounts using any device this account uses',
         'sharedAccountLinks': 'distinct accounts joined to this account by account_link edges',
         'fanOut': 'distinct payees of payment edges from the entity', 'fanIn': 'distinct payers of payment edges to the entity',
         'componentSize': 'entities in the undirected connected component (1 for an unseen entity)',
         'ruleScore': 'sum over features k of weights[k] * [feature_k >= thresholds[k]] for the payer account',
         'transactionScoring': 'a payment is scored from the payer features over edges with at strictly before the payment',
         'alertBudget': 'rank test payments by (-ruleScore, at, id); the first alertBudget are alerted',
         'componentLeakage': 'components of the graph over all admitted edges that contain both a training-period '
                             'entity (edge at < splitAt) and a test-period entity are reported as leaking'}


def _ts(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', value):
        raise NumericalError('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def _entity(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'(account|device|merchant):[A-Za-z0-9_.-]{1,64}', value):
        raise NumericalError('INVALID_ENTITY', field)
    return value


def _tenant(value, tenant, field):
    if identity(value, field) != tenant:
        raise NumericalError('CROSS_TENANT_ACCESS', field)


def _edges(es, tenant):
    if not isinstance(es, list) or not len(es) <= MAX_EDGES:
        raise NumericalError('EDGE_COUNT', 'edges')
    out, ids = [], set()
    for e in es:
        fields(e, 'id tenantId at kind from to amountMinor', 'edges')
        eid = identity(e['id'], 'edges.id')
        if eid in ids:
            raise NumericalError('DUPLICATE_EDGE_ID', 'edges.id')
        ids.add(eid)
        _tenant(e['tenantId'], tenant, 'edges.tenantId')
        if e['kind'] not in EDGE_KINDS:
            raise NumericalError('INVALID_EDGE_KIND', 'edges.kind')
        src, dst = _entity(e['from'], 'edges.from'), _entity(e['to'], 'edges.to')
        need_src, need_dst = EDGE_KINDS[e['kind']]
        if src.split(':')[0] != need_src or dst.split(':')[0] not in need_dst:
            raise NumericalError('EDGE_ENDPOINT_TYPE', 'edges.' + e['kind'])
        if src == dst:
            raise NumericalError('SELF_LOOP', 'edges.to')
        if e['kind'] == 'payment':
            value = amount(e['amountMinor'], 'edges.amountMinor')
            if value <= 0:
                raise NumericalError('NONPOSITIVE_AMOUNT', 'edges.amountMinor')
        elif e['amountMinor'] is not None:
            raise NumericalError('AMOUNT_NOT_ALLOWED', 'edges.amountMinor')
        else:
            value = None
        out.append({'id': eid, 'at': _ts(e['at'], 'edges.at'), 'atText': e['at'], 'kind': e['kind'],
                    'from': src, 'to': dst, 'amount': value})
    return sorted(out, key=lambda x: (x['at'], x['id']))


def _labels(ls, tenant, edges):
    if not isinstance(ls, list) or not len(ls) <= MAX_EDGES:
        raise NumericalError('LABEL_COUNT', 'labels')
    payments = {e['id']: e for e in edges if e['kind'] == 'payment'}
    out = {}
    for lab in ls:
        fields(lab, 'transactionId tenantId label labelledAt', 'labels')
        _tenant(lab['tenantId'], tenant, 'labels.tenantId')
        tid = identity(lab['transactionId'], 'labels.transactionId')
        if tid not in payments:
            raise NumericalError('UNKNOWN_TRANSACTION', 'labels.transactionId')
        if tid in out:
            raise NumericalError('DUPLICATE_LABEL', 'labels.transactionId')
        if lab['label'] not in LABELS:
            raise NumericalError('INVALID_LABEL', 'labels.label')
        at = _ts(lab['labelledAt'], 'labels.labelledAt')
        if at < payments[tid]['at']:
            raise NumericalError('LABEL_BEFORE_EVENT', 'labels.labelledAt')
        out[tid] = {'label': lab['label'], 'at': at}
    return out


def _baseline(b):
    fields(b, 'weights thresholds', 'ruleBaseline')
    fields(b['weights'], ' '.join(FEATURES), 'ruleBaseline.weights')
    fields(b['thresholds'], ' '.join(FEATURES), 'ruleBaseline.thresholds')
    return {'weights': {k: integer(b['weights'][k], 0, 1000, 'ruleBaseline.weights.' + k) for k in FEATURES},
            'thresholds': {k: integer(b['thresholds'][k], 1, 10 ** 6, 'ruleBaseline.thresholds.' + k) for k in FEATURES}}


class _Graph:
    """Append-only undirected graph with exact entity features and union-find components."""

    def __init__(self):
        self.nbr, self.payees, self.payers, self.links = {}, {}, {}, {}
        self.devices, self.users, self.parent, self.size = {}, {}, {}, {}
        self.paid, self.outflow = {}, {}

    def _find(self, x):
        root = x
        while self.parent[root] != root:
            root = self.parent[root]
        while self.parent[x] != root:
            self.parent[x], x = root, self.parent[x]
        return root

    def _node(self, x):
        if x not in self.parent:
            self.parent[x], self.size[x], self.nbr[x] = x, 1, set()

    def add(self, e):
        a, b = e['from'], e['to']
        self._node(a)
        self._node(b)
        self.nbr[a].add(b)
        self.nbr[b].add(a)
        ra, rb = self._find(a), self._find(b)
        if ra != rb:
            if (self.size[ra], rb) < (self.size[rb], ra):
                ra, rb = rb, ra
            self.parent[rb] = ra
            self.size[ra] += self.size[rb]
        if e['kind'] == 'payment':
            self.payees.setdefault(a, set()).add(b)
            self.payers.setdefault(b, set()).add(a)
            self.paid[a] = self.paid.get(a, 0) + 1
            self.outflow[a] = self.outflow.get(a, 0) + e['amount']
        elif e['kind'] == 'uses_device':
            self.devices.setdefault(a, set()).add(b)
            self.users.setdefault(b, set()).add(a)
        else:
            self.links.setdefault(a, set()).add(b)
            self.links.setdefault(b, set()).add(a)

    def features(self, x):
        shared = set()
        for d in self.devices.get(x, ()):
            shared |= self.users[d]
        shared.discard(x)
        return {'entity': x, 'entityType': x.split(':')[0], 'seen': x in self.parent,
                'degree': len(self.nbr.get(x, ())), 'sharedDeviceLinks': len(shared),
                'sharedAccountLinks': len(self.links.get(x, ())), 'fanOut': len(self.payees.get(x, ())),
                'fanIn': len(self.payers.get(x, ())), 'componentSize': self.size[self._find(x)] if x in self.parent else 1,
                'paymentsOut': self.paid.get(x, 0), 'outflowMinor': str(self.outflow.get(x, 0))}

    def components(self):
        groups = {}
        for x in sorted(self.parent):
            groups.setdefault(self._find(x), []).append(x)
        return sorted(groups.values(), key=lambda g: g[0])


def _score(features, base):
    fired = [k for k in FEATURES if features[FEATURE_FIELDS[k]] >= base['thresholds'][k]]
    return sum(base['weights'][k] for k in fired), ['rule:' + k for k in fired]


def _common(c, keys, name):
    fields(c, keys, name)
    meta = metadata(c, 'GF-M10', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return meta, None
    format_money('0', c['currency'], c['minorDigits'])
    tenant = identity(c['tenantId'], 'tenantId')
    edges = _edges(c['edges'], tenant)
    return meta, (tenant, edges, _labels(c['labels'], tenant, edges), _baseline(c['ruleBaseline']))


def _envelope(meta):
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'riskEstimate': 'not_supported_uncalibrated_rule_points_only', 'escalation': 'not_supported_research_only'}


def build_graph_features(c):
    """Entity features and payer rule scores from edges strictly before decisionCutoff."""
    meta, parsed = _common(c, 'tenantId decisionCutoff currency minorDigits edges labels ruleBaseline requestedAssurance',
                           'fraudGraph')
    if parsed is None:
        return blocked(meta)
    tenant, edges, labels, base = parsed
    cutoff = _ts(c['decisionCutoff'], 'decisionCutoff')
    graph, admitted = _Graph(), []
    for e in edges:
        if e['at'] < cutoff:
            graph.add(e)
            admitted.append(e['id'])
    rows = []
    for x in sorted(graph.parent):
        f = graph.features(x)
        if f['entityType'] == 'account':
            f['ruleScore'], f['reasonCodes'] = _score(f, base)
        rows.append(f)
    kept = {t: v['label'] for t, v in sorted(labels.items()) if v['at'] < cutoff}
    return {**_envelope(meta), 'tenantId': tenant, 'decisionCutoff': c['decisionCutoff'], 'currency': c['currency'],
            'minorDigits': c['minorDigits'], 'ruleBaseline': base,
            'admittedEdgeIds': admitted, 'withheld': {'edgesAtOrAfterCutoff': len(edges) - len(admitted),
                                                      'labelsAtOrAfterCutoff': len(labels) - len(kept)},
            'entities': rows, 'components': [{'componentId': g[0], 'size': len(g)} for g in graph.components()],
            'admittedLabels': kept, 'admittedLabelCounts': {k: sum(v == k for v in kept.values()) for k in LABELS}}


def evaluate_time_split(c):
    """Score test-period payments point-in-time with the rule baseline; report budget metrics and leakage."""
    meta, parsed = _common(c, 'tenantId splitAt evaluationEnd currency minorDigits edges labels ruleBaseline alertBudget '
                              'requestedAssurance', 'fraudSplit')
    if parsed is None:
        return blocked(meta)
    tenant, edges, labels, base = parsed
    split, end = _ts(c['splitAt'], 'splitAt'), _ts(c['evaluationEnd'], 'evaluationEnd')
    if not split < end:
        raise NumericalError('SPLIT_ORDER', 'evaluationEnd')
    budget = integer(c['alertBudget'], 1, MAX_EDGES, 'alertBudget')
    kept = [e for e in edges if e['at'] < end]
    graph, scored, i = _Graph(), [], 0
    while i < len(kept):
        j = i
        while j < len(kept) and kept[j]['at'] == kept[i]['at']:
            j += 1
        for e in kept[i:j]:  # score before any same-timestamp edge is added: strictly-before admission
            if e['kind'] == 'payment' and e['at'] >= split:
                f = graph.features(e['from'])
                points, reasons = _score(f, base)
                lab = labels.get(e['id'])
                scored.append({'transactionId': e['id'], 'at': e['atText'], 'payer': e['from'], 'amountMinor': str(e['amount']),
                               'ruleScore': points, 'reasonCodes': reasons, 'payerHistory': 'established' if f['seen'] else 'new',
                               'label': lab['label'] if lab is not None and lab['at'] < end else None, '_at': e['at']})
        for e in kept[i:j]:
            graph.add(e)
        i = j
    scored.sort(key=lambda s: (-s['ruleScore'], s['_at'], s['transactionId']))
    for rank, s in enumerate(scored, 1):
        s['rank'], s['alerted'] = rank, rank <= budget
        s.pop('_at')
    fraud = [s for s in scored if s['label'] == 'fraud']
    tp = [s for s in fraud if s['alerted']]
    fp = [s for s in scored if s['alerted'] and s['label'] == 'legit']
    fraud_value = sum(int(s['amountMinor']) for s in fraud)
    history = {}
    for h in ('new', 'established'):
        group = [s for s in scored if s['payerHistory'] == h]
        g_fraud = sum(s['label'] == 'fraud' for s in group)
        g_tp = sum(s['label'] == 'fraud' and s['alerted'] for s in group)
        history[h] = {'transactions': len(group), 'fraud': g_fraud, 'alerted': sum(s['alerted'] for s in group),
                      'truePositives': g_tp, 'recall': ratio(F(g_tp, g_fraud)) if g_fraud else None}
    train = {x for e in kept if e['at'] < split for x in (e['from'], e['to'])}
    test = {x for e in kept if e['at'] >= split for x in (e['from'], e['to'])}
    leaking = []
    for g in graph.components():
        members = set(g)
        if members & train and members & test:
            leaking.append({'componentId': g[0], 'size': len(g), 'trainEntities': len(members & train),
                            'testEntities': len(members & test), 'sharedEntities': sorted(members & train & test)})
    leak_members = {x for g in graph.components() if g[0] in {l['componentId'] for l in leaking} for x in g}
    n_alert = sum(s['alerted'] for s in scored)
    return {**_envelope(meta), 'tenantId': tenant, 'splitAt': c['splitAt'], 'evaluationEnd': c['evaluationEnd'],
            'currency': c['currency'], 'minorDigits': c['minorDigits'], 'ruleBaseline': base, 'alertBudget': budget,
            'withheld': {'edgesAtOrAfterEvaluationEnd': len(edges) - len(kept),
                         'labelsAtOrAfterEvaluationEnd': sum(v['at'] >= end for v in labels.values())},
            'testTransactions': scored,
            'metrics': {'testTransactions': len(scored), 'labelledFraud': len(fraud),
                        'labelledLegit': sum(s['label'] == 'legit' for s in scored),
                        'unlabelled': sum(s['label'] is None for s in scored), 'alerted': n_alert,
                        'alertedUnlabelled': sum(s['alerted'] and s['label'] is None for s in scored),
                        'truePositives': len(tp), 'falsePositiveReviewVolume': len(fp),
                        'precisionAtBudget': ratio(F(len(tp), len(tp) + len(fp))) if tp or fp else None,
                        'recallAtBudget': ratio(F(len(tp), len(fraud))) if fraud else None,
                        'fraudValueCapture': ratio(F(sum(int(s['amountMinor']) for s in tp), fraud_value)) if fraud_value else None,
                        'byPayerHistory': history},
            'componentLeakage': {'status': 'component_leakage_detected' if leaking else 'components_disjoint',
                                 'leakingComponents': leaking,
                                 'testTransactionsInLeakingComponents': sum(s['payer'] in leak_members for s in scored)},
            'evaluationRules': {'precision': 'alerted fraud / alerted labelled; unlabelled alerts reported separately',
                                'recall': 'alerted fraud / labelled fraud in the test period',
                                'labels': 'a test label counts only if labelledAt < evaluationEnd (delayed labels withheld)',
                                'training': 'none: the rule baseline uses no labels, so no label enters scoring'},
            'thresholdSelection': 'caller-declared ruleBaseline and alertBudget only',
            'utilityClaim': 'none: synthetic-fixture arithmetic only'}
