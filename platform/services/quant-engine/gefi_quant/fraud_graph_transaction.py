"""GF-M10 per-transaction entry: score one payment point-in-time, and time each payment's decision.

fraud-graph-1.0.0 scores payments only inside `evaluate_time_split`, and fraud-graph-latency-1.0.0
times whole replay calls, so no per-transaction latency existed. This module adds:

* `score_transaction`: one payment scored from its payer's features over edges strictly before the
  payment, with the unchanged fraud-graph-1.0.0 graph, features and rule (`_Graph`, `_score`). Its score,
  reasons and payer history equal what `evaluate_time_split` reports for the same payment.
* `measure_transaction_latency`: on the declared synthetic graphs of fraud-graph-latency-1.0.0, a graph
  maintained in time order; each test payment's decision (payer features + rule) is timed on its own, and
  each edge update is timed separately. Every timed score is checked against `evaluate_time_split`.

Timings are environment-dependent wall-clock measurements: no service-level objective is claimed and no
timing is asserted in tests. No transaction is blocked or escalated, and no calibrated risk is produced.
"""
import time

from .reference_common import fields, identity, integer, metadata, blocked, NumericalError
from . import fraud_graph as fg
from . import fraud_graph_latency as fgl
from . import latency_probe as lp

VERSION = 'fraud-graph-transaction-1.0.0'
UNITS = {**fg.UNITS, **lp.UNITS}
RULES = {'transactionScoring': fg.RULES['transactionScoring'] + '; an edge at the same instant as the payment is '
                               'not admitted (strictly before), exactly as in evaluate_time_split',
         'ruleScore': fg.RULES['ruleScore'],
         'payerHistory': 'established iff the payer appears in an admitted edge, else new (features of an unseen '
                         'entity: zero links, componentSize 1)',
         'labels': 'validated as in fraud-graph-1.0.0 (tenant, known payment, not before the event) but never used '
                   'in scoring',
         'decisionTiming': 'perf_counter_ns around payer features + rule for one test payment, on a graph holding '
                           'exactly the edges strictly before it; graph updates are excluded and timed per edge',
         'syntheticGraph': 'fraud-graph-latency-1.0.0 synthetic_config (declared sizes, split at half the edges)',
         'agreement': 'every timed score, reason list and payer history must equal evaluate_time_split on the same '
                      'config, else SCORE_MISMATCH',
         'percentile': lp.UNITS['percentile'],
         'computeBound': 'sum over sizes of edges * (repetitions + warmup) <= %d, else COMPUTE_BOUND before anything '
                         'runs; a size stops early, and says so, after %d ns of timed work' % (fgl.MAX_EDGE_EVALUATIONS,
                                                                                               lp.MAX_TOTAL_NS),
         'serviceLevel': 'none claimed: timings depend on machine, load and Python build and are never asserted'}


def _scored(graph, payment, base):
    f = graph.features(payment['from'])
    points, reasons = fg._score(f, base)
    return f, points, reasons


def score_transaction(c):
    """Rule score of one payment from its payer's features over edges strictly before the payment."""
    meta, parsed = fg._common(c, 'tenantId currency minorDigits edges labels ruleBaseline transactionId '
                                 'requestedAssurance', 'fraudTransaction')
    if parsed is None:
        return blocked(meta)
    tenant, edges, _, base = parsed
    tid = identity(c['transactionId'], 'transactionId')
    payment = next((e for e in edges if e['id'] == tid), None)
    if payment is None:
        raise NumericalError('UNKNOWN_TRANSACTION', 'transactionId')
    if payment['kind'] != 'payment':
        raise NumericalError('NOT_A_PAYMENT', 'transactionId')
    graph = fg._Graph()
    admitted = [e for e in edges if e['at'] < payment['at']]
    for e in admitted:
        graph.add(e)
    f, points, reasons = _scored(graph, payment, base)
    return {**fg._envelope(meta), 'modelVersion': VERSION, 'scoringKernelVersion': fg.VERSION,
            'units': dict(UNITS), 'rules': dict(RULES), 'tenantId': tenant, 'currency': c['currency'],
            'minorDigits': c['minorDigits'], 'ruleBaseline': base,
            'transaction': {'transactionId': tid, 'at': payment['atText'], 'payer': payment['from'],
                            'payee': payment['to'], 'amountMinor': str(payment['amount'])},
            'admittedEdges': len(admitted), 'withheldEdgesAtOrAfterPayment': len(edges) - len(admitted),
            'payerFeatures': f, 'ruleScore': points, 'reasonCodes': reasons,
            'payerHistory': 'established' if f['seen'] else 'new',
            'decision': 'none: uncalibrated rule points for review ordering only'}


def _replay(cfg, base, split, expected, budget_ns):
    """One pass: maintain the graph in (at, id) order; time each test payment's decision and each edge update."""
    edges = fg._edges(cfg['edges'], cfg['tenantId'])
    end = fg._ts(cfg['evaluationEnd'], 'evaluationEnd')
    kept = [e for e in edges if e['at'] < end]
    graph, decide, update, spent, i = fg._Graph(), [], [], 0, 0
    while i < len(kept):
        j = i
        while j < len(kept) and kept[j]['at'] == kept[i]['at']:
            j += 1
        for e in kept[i:j]:
            if e['kind'] == 'payment' and e['at'] >= split:
                start = time.perf_counter_ns()
                f, points, reasons = _scored(graph, e, base)
                elapsed = time.perf_counter_ns() - start
                decide.append(elapsed)
                spent += elapsed
                if expected[e['id']] != (points, reasons, 'established' if f['seen'] else 'new'):
                    raise NumericalError('SCORE_MISMATCH', e['id'])
        for e in kept[i:j]:
            start = time.perf_counter_ns()
            graph.add(e)
            elapsed = time.perf_counter_ns() - start
            update.append(elapsed)
            spent += elapsed
        if spent >= budget_ns:
            return decide, update, True
        i = j
    return decide, update, False


def _summary(samples):
    ordered = sorted(samples)
    if not ordered:
        return {'samples': 0, 'p50Ns': None, 'p95Ns': None, 'p99Ns': None, 'minNs': None, 'maxNs': None}
    return {'samples': len(ordered), 'p50Ns': lp._rank(ordered, 50), 'p95Ns': lp._rank(ordered, 95),
            'p99Ns': lp._rank(ordered, 99), 'minNs': ordered[0], 'maxNs': ordered[-1]}


def measure_transaction_latency(c):
    """Per-transaction decision latency on declared synthetic graphs; environment-dependent, never asserted."""
    fields(c, 'tenantId currency minorDigits ruleBaseline alertBudget graphSizes repetitions warmup requestedAssurance',
           'fraudTransactionLatency')
    meta = metadata(c, 'GF-M10', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    identity(c['tenantId'], 'tenantId')
    sizes = fgl._sizes(c['graphSizes'])
    reps = integer(c['repetitions'], 1, lp.MAX_REPETITIONS, 'repetitions')
    warm = integer(c['warmup'], 0, 10, 'warmup')
    work = sum((s['accounts'] + s['accountLinks'] + s['payments']) * (reps + warm) for s in sizes)
    if work > fgl.MAX_EDGE_EVALUATIONS:
        raise NumericalError('COMPUTE_BOUND', 'graphSizes')
    rows = []
    for s in sizes:
        cfg = fgl.synthetic_config(c, s)
        reference = fg.evaluate_time_split(cfg)  # validates baseline, budget and currency before timing
        expected = {t['transactionId']: (t['ruleScore'], t['reasonCodes'], t['payerHistory'])
                    for t in reference['testTransactions']}
        base, split = reference['ruleBaseline'], fg._ts(cfg['splitAt'], 'splitAt')
        for _ in range(warm):
            _replay(cfg, base, split, expected, lp.MAX_TOTAL_NS)
        decide, update, truncated, done, spent = [], [], False, 0, 0
        for _ in range(reps):
            d, u, stopped = _replay(cfg, base, split, expected, lp.MAX_TOTAL_NS - spent)
            decide += d
            update += u
            spent += sum(d) + sum(u)
            done += not stopped
            if stopped or spent >= lp.MAX_TOTAL_NS:
                truncated = True
                break
        rows.append({'sizeId': s['id'], 'edges': len(cfg['edges']), 'testTransactions': len(expected),
                     'outputSha256': fgl._digest(reference), 'completedRepetitions': done,
                     'truncatedAtComputeBound': truncated, 'scoresCheckedAgainstTimeSplit': len(decide),
                     'decisionPerTransaction': _summary(decide), 'graphUpdatePerEdge': _summary(update)})
    return {**meta, 'computationStatus': 'measured_environment_dependent', 'units': dict(UNITS), 'rules': dict(RULES),
            'scoringKernelVersion': fg.VERSION, 'syntheticGraphVersion': fgl.VERSION, 'probeVersion': lp.VERSION,
            'environment': lp.environment(),
            'measurementUnit': 'one test payment decision (payer features + rule) on a graph holding exactly the edges '
                               'strictly before it; graph updates are reported separately per edge',
            'computeBound': {'maxEdgeEvaluations': fgl.MAX_EDGE_EVALUATIONS, 'declaredEdgeEvaluations': work,
                             'timedNsPerSize': lp.MAX_TOTAL_NS},
            'repetitions': reps, 'warmup': warm, 'sizes': rows, 'serviceLevelObjective': 'none_claimed',
            'latencyClaim': 'single-environment wall-clock measurement on synthetic graphs; not comparable across '
                            'machines, not a production latency and not asserted in tests',
            'riskEstimate': 'not_supported_uncalibrated_rule_points_only', 'escalation': 'not_supported_research_only'}
