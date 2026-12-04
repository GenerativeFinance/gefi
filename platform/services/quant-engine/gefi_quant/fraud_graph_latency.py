"""GF-M10 slice 3: environment-dependent scoring latency on declared synthetic graphs, and a
disconnected-holdout check.

Latency is measured only with the shared `latency-probe-1.0.0` over slice 1's point-in-time
scoring (`fraud-graph-1.0.0` evaluate_time_split, unchanged) on deterministic synthetic graphs of
caller-declared sizes. The numbers describe one environment at one moment: no service-level
objective is claimed and no timing is a conformance value. The holdout check verifies that
declared holdout entities share no admitted path with declared training entities.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from . import fraud_graph as fg
from . import latency_probe as lp

VERSION = 'fraud-graph-latency-1.0.0'
MAX_SIZES = 10
MAX_EDGE_EVALUATIONS = 2_000_000  # declared compute bound: sum over sizes of edges * (repetitions + warmup)
MAX_ENTITIES = 50000
BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)
UNITS = {**lp.UNITS, 'edges': 'integer edge count of the synthetic graph',
         'pathLength': 'admitted undirected edges on the reported shortest path'}
RULES = {'probe': 'every timing comes from latency-probe-1.0.0 measure(): wall-clock perf_counter_ns per call after '
                  'declared warmup passes, nearest-rank p50/p95/p99; the probe stops at its own 30 s bound per size',
         'measuredCall': 'fraud-graph-1.0.0 evaluate_time_split on the synthetic config (unchanged slice-1 scoring: '
                         'strictly-before payer features, ranking, budget metrics, component leakage)',
         'syntheticGraph': 'edge k (0-based) at 2026-01-01T00:00:00Z + k seconds; first `accounts` uses_device edges '
                           'account:a<i> -> device:d<i mod devices>; then `accountLinks` account_link edges account:a<i> '
                           '-> account:a<(i+1) mod accounts>; then `payments` payment edges j: account:a<(7j+3) mod '
                           'accounts> -> merchant:m<j mod merchants>, amount 100 + (j mod 97) minor units',
         'syntheticSplit': 'splitAt = base + floor(E/2) s, evaluationEnd = base + E s for E edges',
         'syntheticLabels': 'payment j labelled fraud iff j mod 10 = 0, else legit; labelledAt = base + (E-1) s',
         'computeBound': 'sum over sizes of edges * (repetitions + warmup) <= 2000000 evaluated edges, else '
                         'COMPUTE_BOUND before anything runs; each size also stops at the probe 30 s bound',
         'outputDigest': 'sha256 of the canonical JSON of one evaluate_time_split result per size (deterministic)',
         'serviceLevel': 'none claimed: timings depend on machine, load and Python build and are never asserted',
         'holdoutAdmission': 'an edge is admitted iff tenant matches (else CROSS_TENANT_ACCESS) and at < admissionCutoff '
                             '(slice-1 rule); later edges are withheld and counted',
         'holdoutCheck': 'a holdout entity violates iff it is a training entity or an admitted undirected path joins '
                         'it to any training entity; the shortest such path is reported (BFS from sorted training '
                         'entities, edges in (at, id) order)',
         'withheldConnection': 'holdout entities joined to training entities only when withheld edges are added are '
                               'listed separately; they are not violations at the cutoff',
         'holdoutStatus': 'disconnected_holdout_verified iff no violation, else holdout_connected_to_training'}


def _ts(seconds):
    return (BASE + timedelta(seconds=seconds)).strftime('%Y-%m-%dT%H:%M:%SZ')


def _sizes(ss):
    if not isinstance(ss, list) or not 1 <= len(ss) <= MAX_SIZES:
        raise NumericalError('SIZE_COUNT', 'graphSizes')
    out, ids = [], set()
    for s in ss:
        fields(s, 'id accounts devices merchants accountLinks payments', 'graphSizes')
        sid = identity(s['id'], 'graphSizes.id')
        if sid in ids:
            raise NumericalError('DUPLICATE_SIZE_ID', 'graphSizes.id')
        ids.add(sid)
        a = integer(s['accounts'], 2, fg.MAX_EDGES, 'graphSizes.accounts')
        size = {'id': sid, 'accounts': a, 'devices': integer(s['devices'], 1, fg.MAX_EDGES, 'graphSizes.devices'),
                'merchants': integer(s['merchants'], 1, fg.MAX_EDGES, 'graphSizes.merchants'),
                'accountLinks': integer(s['accountLinks'], 0, a, 'graphSizes.accountLinks'),
                'payments': integer(s['payments'], 1, fg.MAX_EDGES, 'graphSizes.payments')}
        if a + size['accountLinks'] + size['payments'] > fg.MAX_EDGES:
            raise NumericalError('EDGE_COUNT', 'graphSizes')
        out.append(size)
    return out


def synthetic_edges(size, tenant):
    """Deterministic synthetic edge list and labels for one validated size (declared in RULES)."""
    a, edges, k = size['accounts'], [], 0
    for i in range(a):
        edges.append({'id': 'u%d' % i, 'tenantId': tenant, 'at': _ts(k), 'kind': 'uses_device',
                      'from': 'account:a%d' % i, 'to': 'device:d%d' % (i % size['devices']), 'amountMinor': None})
        k += 1
    for i in range(size['accountLinks']):
        edges.append({'id': 'l%d' % i, 'tenantId': tenant, 'at': _ts(k), 'kind': 'account_link',
                      'from': 'account:a%d' % i, 'to': 'account:a%d' % ((i + 1) % a), 'amountMinor': None})
        k += 1
    for j in range(size['payments']):
        edges.append({'id': 'p%d' % j, 'tenantId': tenant, 'at': _ts(k), 'kind': 'payment',
                      'from': 'account:a%d' % ((7 * j + 3) % a), 'to': 'merchant:m%d' % (j % size['merchants']),
                      'amountMinor': str(100 + j % 97)})
        k += 1
    labels = [{'transactionId': 'p%d' % j, 'tenantId': tenant, 'label': 'fraud' if j % 10 == 0 else 'legit',
               'labelledAt': _ts(k - 1)} for j in range(size['payments'])]
    return edges, labels, _ts(k // 2), _ts(k)


def synthetic_config(c, size):
    edges, labels, split, end = synthetic_edges(size, c['tenantId'])
    return {'tenantId': c['tenantId'], 'splitAt': split, 'evaluationEnd': end, 'currency': c['currency'],
            'minorDigits': c['minorDigits'], 'edges': edges, 'labels': labels, 'ruleBaseline': c['ruleBaseline'],
            'alertBudget': c['alertBudget'], 'requestedAssurance': 'none'}


def _digest(result):
    return sha256(json.dumps(result, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def measure_scoring_latency(c):
    """Probe slice-1 scoring latency on declared synthetic graph sizes; environment-dependent, never asserted."""
    fields(c, 'tenantId currency minorDigits ruleBaseline alertBudget graphSizes repetitions warmup requestedAssurance',
           'fraudGraphLatency')
    meta = metadata(c, 'GF-M10', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    identity(c['tenantId'], 'tenantId')
    sizes = _sizes(c['graphSizes'])
    reps = integer(c['repetitions'], 1, lp.MAX_REPETITIONS, 'repetitions')
    warm = integer(c['warmup'], 0, 10, 'warmup')
    work = sum((s['accounts'] + s['accountLinks'] + s['payments']) * (reps + warm) for s in sizes)
    if work > MAX_EDGE_EVALUATIONS:
        raise NumericalError('COMPUTE_BOUND', 'graphSizes')
    rows = []
    for s in sizes:
        cfg = synthetic_config(c, s)
        reference = fg.evaluate_time_split(cfg)  # validates the config (baseline, budget, currency) before timing
        probe = lp.measure(fg.evaluate_time_split, [cfg], reps, warm)
        rows.append({'sizeId': s['id'], 'declaredSize': {k: s[k] for k in ('accounts', 'devices', 'merchants',
                                                                           'accountLinks', 'payments')},
                     'edges': len(cfg['edges']), 'testTransactions': reference['metrics']['testTransactions'],
                     'outputSha256': _digest(reference), 'probe': probe})
    return {**meta, 'computationStatus': 'measured_environment_dependent', 'units': dict(UNITS), 'rules': dict(RULES),
            'sliceOneVersion': fg.VERSION, 'probeVersion': lp.VERSION, 'environment': lp.environment(),
            'measuredOperation': 'fraud_graph.evaluate_time_split',
            'measurementUnit': 'one complete evaluate_time_split call per sample (builds the graph and scores every '
                               'test payment of the synthetic size); not per-transaction decision latency, for which '
                               'slice 1 has no separate entry point',
            'computeBound': {'maxEdgeEvaluations': MAX_EDGE_EVALUATIONS, 'declaredEdgeEvaluations': work,
                             'probeComputeBoundNsPerSize': lp.MAX_TOTAL_NS},
            'repetitions': reps, 'warmup': warm, 'sizes': rows,
            'serviceLevelObjective': 'none_claimed',
            'latencyClaim': 'single-environment wall-clock measurement on synthetic graphs; not comparable across '
                            'machines, not a production latency and not asserted in tests',
            'riskEstimate': 'not_supported_uncalibrated_rule_points_only', 'escalation': 'not_supported_research_only',
            'utilityClaim': 'none: synthetic graphs carry no fraud signal'}


def _entities(xs, field):
    if not isinstance(xs, list) or not 1 <= len(xs) <= MAX_ENTITIES:
        raise NumericalError('ENTITY_COUNT', field)
    out = set()
    for x in xs:
        if fg._entity(x, field) in out:
            raise NumericalError('DUPLICATE_ENTITY', field)
        out.add(x)
    return out


def _reach(edges, sources):
    """Multi-source BFS: entity -> (training source, path entities, path edge ids), shortest, deterministic."""
    adj = {}
    for e in edges:
        adj.setdefault(e['from'], []).append((e['to'], e['id']))
        adj.setdefault(e['to'], []).append((e['from'], e['id']))
    prev, frontier = {}, []
    for s in sorted(sources):
        if s in adj:
            prev[s] = None
            frontier.append(s)
    while frontier:
        nxt = []
        for x in frontier:
            for y, eid in adj[x]:
                if y not in prev:
                    prev[y] = (x, eid)
                    nxt.append(y)
        frontier = nxt
    return prev


def _path(prev, x):
    nodes, eids = [x], []
    while prev[nodes[-1]] is not None:
        y, eid = prev[nodes[-1]]
        nodes.append(y)
        eids.append(eid)
    return nodes[::-1], eids[::-1]


def check_disconnected_holdout(c):
    """Verify holdout entities share no admitted path with training entities; report shortest violating paths."""
    fields(c, 'tenantId admissionCutoff edges trainingEntities holdoutEntities requestedAssurance', 'fraudHoldout')
    meta = metadata(c, 'GF-M10', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    tenant = identity(c['tenantId'], 'tenantId')
    cutoff = fg._ts(c['admissionCutoff'], 'admissionCutoff')
    edges = fg._edges(c['edges'], tenant)  # slice-1 validation, tenant isolation, (at, id) order
    train = _entities(c['trainingEntities'], 'trainingEntities')
    hold = _entities(c['holdoutEntities'], 'holdoutEntities')
    admitted = [e for e in edges if e['at'] < cutoff]
    seen = {x for e in admitted for x in (e['from'], e['to'])}
    prev, prev_all = _reach(admitted, train), _reach(edges, train)
    violations, unseen, via_withheld = [], [], []
    for h in sorted(hold):
        if h in train:
            violations.append({'holdoutEntity': h, 'kind': 'shared_entity', 'trainingEntity': h,
                               'pathEntities': [h], 'pathEdgeIds': [], 'pathLength': 0})
        elif h in prev:
            nodes, eids = _path(prev, h)
            violations.append({'holdoutEntity': h, 'kind': 'admitted_path', 'trainingEntity': nodes[0],
                               'pathEntities': nodes, 'pathEdgeIds': eids, 'pathLength': len(eids)})
        else:
            if h not in seen:
                unseen.append(h)
            if h in prev_all:
                nodes, eids = _path(prev_all, h)
                via_withheld.append({'holdoutEntity': h, 'trainingEntity': nodes[0], 'pathEdgeIds': eids})
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'sliceOneVersion': fg.VERSION, 'tenantId': tenant, 'admissionCutoff': c['admissionCutoff'],
            'status': 'holdout_connected_to_training' if violations else 'disconnected_holdout_verified',
            'admittedEdges': len(admitted), 'withheld': {'edgesAtOrAfterCutoff': len(edges) - len(admitted)},
            'trainingEntities': len(train), 'holdoutEntities': len(hold),
            'violations': violations, 'violatingHoldoutEntities': len(violations),
            'unseenHoldoutEntities': unseen, 'connectedOnlyViaWithheldEdges': via_withheld,
            'limitations': 'structural check over caller-declared entity sets and admitted edges only; link confidence, '
                           'replay and device-cap filters (fraud-graph-eval-1.0.0) are not applied here'}
