"""Declarations for three versions merged without one: basel-rwa-1.0.1, kyb-graph-1.1.0 and
fraud-graph-transaction-1.0.0.

basel-rwa-1.0.1 and kyb-graph-1.1.0 keep their parents' input and output contracts, so their
declarations are the parents' with the producer pin, modelVersion, rules and scope text replaced.
fraud-graph-transaction-1.0.0 is a new entry over the unchanged fraud-graph-1.0.0 kernel; its
schemas reuse the parent's $defs. Each producer is a separate module from its parent. The declaration
gate classes basel-rwa-1.0.1 as a separate_producer of the admitted GF-M84 producer, and the other two
as no_registered_experiment, as their parents are (GF-M15 and GF-M10 have no gate protocol). No GF-M
result is claimed for any of them, and each experimentStatus is not_run. The worked examples are observed outputs on the parents'
authored synthetic inputs, not an independent oracle.

Run from anywhere: python3 platform/services/quant-engine/tests/build_s11_version_declarations.py
"""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
DECLARATIONS = QUANT / 'declarations'
sys.path.insert(0, str(QUANT))

from gefi_quant import basel_rwa_101, fraud_graph as fg, fraud_graph_latency as fgl  # noqa: E402
from gefi_quant import fraud_graph_transaction as fgt, kyb_graph as kyb_100, kyb_graph_110, latency_probe as lp  # noqa: E402

_spec = importlib.util.spec_from_file_location('s11_closure', PLATFORM / 'ci/import_closure.py')
_closure = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_closure)


def load(name):
    return json.loads((DECLARATIONS / name).read_bytes())


def pin(path):
    return {'path': path.relative_to(PLATFORM).as_posix(), 'sha256': sha256(path.read_bytes()).hexdigest()}


def producer(module, version, entry):
    path = QUANT / 'gefi_quant' / f'{module}.py'
    return pin(path) | {'version': version, 'modelVersionId': version.replace('.', '_'),
                        'module': f'gefi_quant.{module}', 'entry': f'gefi_quant.{module}.{entry}',
                        'dependencies': [pin(QUANT / p) for p in _closure.closure(QUANT, path)]}


def replaced(value, old, new):
    """Every occurrence of `old` (a string or a dict const) inside `value`, replaced by `new`."""
    if value == old:
        return deepcopy(new)
    if isinstance(value, dict):
        return {k: replaced(v, old, new) for k, v in value.items()}
    if isinstance(value, list):
        return [replaced(v, old, new) for v in value]
    return value


def historical(parent):
    return {'version': parent, 'declaration': pin(DECLARATIONS / f'{parent}.json'),
            'meaning': f'{parent} is the unchanged parent module. Its registered result is about {parent} '
                       'and is not evidence for this version.'}


def revised(tests, scope):
    return {'experimentStatus': 'not_run', 'scope': scope,
            'tests': [pin(QUANT / 'tests' / t) for t in tests],
            'meaning': 'Model-local unit tests only. No registered protocol, attempt or admission covers this version.'}


NOT_ACTIVATED = ('No authorised project execution, dataset permission, catalogue activation, API allowlist entry, '
                 'registry version or complete-workload proof is provided by this declaration; the version is '
                 'not activated by being declared.')


TYPE_ERROR = ('A rule pack with more than one null maxLtv is outside the declared schema; the producer then fails '
              'with an unmapped TypeError instead of LTV_BANDS.')
NULL_EDGE = ('A rule pack with a null maxLtv anywhere but the last band, including more than one null, is refused '
             'as LTV_BANDS.')


def basel():
    parent = 'basel-rwa-1.0.0'
    d = replaced(load(f'{parent}.json'), parent, basel_rwa_101.VERSION)
    d['producer'] = producer('basel_rwa_101', basel_rwa_101.VERSION, 'basel_rwa')
    d['evidence'] = {'historical': historical(parent), 'revised': revised(
        ['test_basel_rwa_101.py'],
        'basel-rwa-1.0.1 equals 1.0.0 on every input 1.0.0 computes or refuses, apart from modelVersion; a rule '
        'pack with a null maxLtv before its last LTV band is refused as LTV_BANDS instead of raising an '
        'unmapped TypeError.')}
    d['limitations'] = [
        'basel-rwa-1.0.1 changes one refusal only: a null maxLtv before the last LTV band is LTV_BANDS. '
        'Every other result is 1.0.0\'s with modelVersion basel-rwa-1.0.1. The GF-M84 registered result was '
        'produced by basel-rwa-1.0.0 and is not re-run here; this version\'s experimentStatus is not_run.',
        *[t.replace(TYPE_ERROR, NULL_EDGE) for t in d['limitations'] if not t.startswith('No authorised')],
        'Consumers pinned to basel-rwa-1.0.0 (for example a stored modelVersionId basel-rwa-1_0_0) keep 1.0.0; '
        'nothing here re-binds them.',
        NOT_ACTIVATED]
    example = replaced(load(f'{parent}-example.json'), parent, basel_rwa_101.VERSION)
    example['entry'] = d['producer']['entry']
    example['output'] = basel_rwa_101.basel_rwa(example['input'])
    example['scope'] = ('Observed basel-rwa-1.0.1 output on the authored synthetic basel-rwa-1.0.0 example input; '
                        'the hand derivation is 1.0.0\'s and is unchanged by 1.0.1. Not an independent oracle.')
    return d, example


KYB_RULES_100 = ['registry_identifier_equal', 'registry_identifier_conflict', 'name_score_at_or_above_merge_threshold',
                 'jurisdiction_mismatch', 'name_score_in_review_band']


def kyb():
    parent = 'kyb-graph-1.0.0'
    d = replaced(load(f'{parent}.json'), parent, kyb_graph_110.VERSION)
    d = replaced(d, kyb_100.RULES, kyb_graph_110.RULES)
    d = replaced(d, {'enum': KYB_RULES_100}, {'enum': KYB_RULES_100 + ['tied_name_match_conflicting_identifiers']})
    d['producer'] = producer('kyb_graph_110', kyb_graph_110.VERSION, 'analyse_kyb_graph')
    for entry in d.get('additionalEntries', []):
        entry['entry'] = entry['entry'].replace('gefi_quant.kyb_graph.', 'gefi_quant.kyb_graph_110.')
    d['evidence'] = {'historical': historical(parent), 'revised': revised(
        ['test_kyb_graph_110.py'],
        'When a record\'s equal-score name merges reach two clusters holding different identifiers in one '
        'registry, kyb-graph-1.1.0 routes both candidates to review and merges neither; 1.0.0 let the smaller '
        'record id decide. Without such a tie the merge order, and every result, is 1.0.0\'s.')}
    d['limitations'] = [
        'kyb-graph-1.1.0 changes tie handling only. The GF-M15 registered pair F1 0.743 is a result of '
        'kyb-graph-1.0.0 and is not re-run here. In an unregistered scratch replay of the GF-M15 synthetic '
        'populations (PR #1191), 1.1.0 removed 29 to 55 false-positive pairs per population, lost slightly more '
        'true pairs, and pair F1 fell by 0.004 to 0.010. This version\'s experimentStatus is not_run.',
        *[t for t in d['limitations'] if not t.startswith('No authorised')],
        'A review-routed tie is not a merge: downstream consumers that only read merged entities will see two '
        'entities where 1.0.0 showed one.',
        NOT_ACTIVATED]
    example = replaced(load(f'{parent}-example.json'), parent, kyb_graph_110.VERSION)
    example['entry'] = d['producer']['entry']
    example['output'] = kyb_graph_110.analyse_kyb_graph(example['input'])
    example['scope'] = ('Observed kyb-graph-1.1.0 output on the authored synthetic kyb-graph-1.0.0 example input, '
                        'which holds no equal-score tie, so every value but modelVersion and rules is 1.0.0\'s. '
                        'Not an independent oracle.')
    return d, example


def obj(props, required=None):
    return {'type': 'object', 'additionalProperties': False, 'required': list(required or props), 'properties': props}


def const(v):
    return {'const': v}


def fraud():
    parent = load('fraud-graph-1.0.0.json')
    defs = deepcopy(parent['inputSchema']['$defs'])
    out_defs = deepcopy(parent['outputSchema']['$defs'])
    shared_in = parent['inputSchema']['properties']
    ref = lambda name: {'$ref': f'#/$defs/{name}'}  # noqa: E731
    envelope = {'model': const('GF-M10'), 'modelVersion': const(fgt.VERSION),
                'configurationSha256': {'type': 'string', 'pattern': '^[0-9a-f]{64}$'},
                'experimentStatus': const('not_run'), 'assurance': const('unsupported_complete_workload'),
                'sourceIdentityStatus': const('caller_declared_not_registry_verified')}
    blocked_out = obj(envelope | {'computationStatus': const('blocked'), 'code': const('UNSUPPORTED_CAPABILITY')})
    score_in = obj({k: deepcopy(v) for k, v in shared_in.items() if k != 'decisionCutoff'} | {'transactionId': ref('id')})
    score_in.update({'$schema': 'https://json-schema.org/draft/2020-12/schema', '$defs': defs})
    count = {'type': 'integer', 'minimum': 0}
    features = obj({'entity': ref('account'), 'entityType': const('account'), 'seen': {'type': 'boolean'},
                    'degree': count, 'sharedDeviceLinks': count, 'sharedAccountLinks': count, 'fanOut': count,
                    'fanIn': count, 'componentSize': {'type': 'integer', 'minimum': 1}, 'paymentsOut': count,
                    'outflowMinor': ref('nonnegativeMinor')})
    scored = obj(envelope | {
        'computationStatus': const('computed_provisional'), 'units': const(fgt.UNITS), 'rules': const(fgt.RULES),
        'riskEstimate': const('not_supported_uncalibrated_rule_points_only'),
        'escalation': const('not_supported_research_only'), 'scoringKernelVersion': const(fg.VERSION),
        'tenantId': ref('id'), 'currency': deepcopy(shared_in['currency']),
        'minorDigits': deepcopy(shared_in['minorDigits']), 'ruleBaseline': ref('ruleBaseline'),
        'transaction': obj({'transactionId': ref('id'), 'at': ref('timestamp'), 'payer': ref('account'),
                            'payee': ref('entity'), 'amountMinor': ref('positiveMinor')}),
        'admittedEdges': count, 'withheldEdgesAtOrAfterPayment': {'type': 'integer', 'minimum': 1},
        'payerFeatures': features, 'ruleScore': ref('ruleScore'), 'reasonCodes': ref('reasonCodes'),
        'payerHistory': {'enum': ['new', 'established']},
        'decision': const('none: uncalibrated rule points for review ordering only')})
    # As merged, a blocked score_transaction returns fraud-graph-1.0.0's metadata (fg._common builds it), so its
    # blocked branch declares that modelVersion; measure_transaction_latency's blocked output carries its own.
    blocked_score = deepcopy(blocked_out)
    blocked_score['properties']['modelVersion'] = const(fg.VERSION)
    score_out = {'$schema': 'https://json-schema.org/draft/2020-12/schema', '$defs': out_defs,
                 'oneOf': [scored, blocked_score]}

    positive = lambda hi: {'type': 'integer', 'minimum': 1, 'maximum': hi}  # noqa: E731
    size = obj({'id': ref('id'), 'accounts': {'type': 'integer', 'minimum': 2, 'maximum': fg.MAX_EDGES},
                'devices': positive(fg.MAX_EDGES), 'merchants': positive(fg.MAX_EDGES),
                'accountLinks': {'type': 'integer', 'minimum': 0, 'maximum': fg.MAX_EDGES},
                'payments': positive(fg.MAX_EDGES)})
    latency_in = obj({'tenantId': ref('id'), 'currency': deepcopy(shared_in['currency']),
                      'minorDigits': deepcopy(shared_in['minorDigits']), 'ruleBaseline': ref('ruleBaseline'),
                      'alertBudget': deepcopy(parent['additionalEntries'][0]['inputSchema']['properties']['alertBudget']),
                      'graphSizes': {'type': 'array', 'minItems': 1, 'maxItems': fgl.MAX_SIZES, 'items': size},
                      'repetitions': positive(lp.MAX_REPETITIONS),
                      'warmup': {'type': 'integer', 'minimum': 0, 'maximum': 10},
                      'requestedAssurance': {'enum': ['none', 'proof_required']}})
    latency_in.update({'$schema': 'https://json-schema.org/draft/2020-12/schema',
                       '$defs': deepcopy(parent['additionalEntries'][0]['inputSchema'].get('$defs', defs))})
    ns = {'oneOf': [{'type': 'null'}, {'type': 'integer', 'minimum': 0}]}
    summary = obj({'samples': count, 'p50Ns': ns, 'p95Ns': ns, 'p99Ns': ns, 'minNs': ns, 'maxNs': ns})
    row = obj({'sizeId': ref('id'), 'edges': positive(fg.MAX_EDGES), 'testTransactions': count,
               'outputSha256': {'type': 'string', 'pattern': '^[0-9a-f]{64}$'}, 'completedRepetitions': count,
               'truncatedAtComputeBound': {'type': 'boolean'}, 'scoresCheckedAgainstTimeSplit': count,
               'decisionPerTransaction': summary, 'graphUpdatePerEdge': summary})
    measured = obj(envelope | {
        'computationStatus': const('measured_environment_dependent'), 'units': const(fgt.UNITS),
        'rules': const(fgt.RULES), 'scoringKernelVersion': const(fg.VERSION),
        'syntheticGraphVersion': const(fgl.VERSION), 'probeVersion': const(lp.VERSION),
        'environment': obj({'python': {'type': 'string'}, 'implementation': {'type': 'string'},
                            'platform': {'type': 'string'}, 'machine': {'type': 'string'},
                            'cpuCount': {'oneOf': [{'type': 'null'}, {'type': 'integer', 'minimum': 1}]}}),
        'measurementUnit': {'type': 'string', 'minLength': 1},
        'computeBound': obj({'maxEdgeEvaluations': const(fgl.MAX_EDGE_EVALUATIONS),
                             'declaredEdgeEvaluations': {'type': 'integer', 'minimum': 1,
                                                         'maximum': fgl.MAX_EDGE_EVALUATIONS},
                             'timedNsPerSize': const(lp.MAX_TOTAL_NS)}),
        'repetitions': positive(lp.MAX_REPETITIONS), 'warmup': {'type': 'integer', 'minimum': 0, 'maximum': 10},
        'sizes': {'type': 'array', 'minItems': 1, 'maxItems': fgl.MAX_SIZES, 'items': row},
        'serviceLevelObjective': const('none_claimed'), 'latencyClaim': {'type': 'string', 'minLength': 1},
        'riskEstimate': const('not_supported_uncalibrated_rule_points_only'),
        'escalation': const('not_supported_research_only')})
    latency_out = {'$schema': 'https://json-schema.org/draft/2020-12/schema', '$defs': out_defs,
                   'oneOf': [measured, blocked_out]}

    model_codes = sorted(set(parent['errors']['modelCodes']) | {
        'COMPUTE_BOUND', 'DUPLICATE_SIZE_ID', 'EDGE_COUNT', 'NOT_A_PAYMENT', 'SCORE_MISMATCH', 'SIZE_COUNT'})
    d = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': parent['modelDefinitionId'],
        'experimentId': 'GF-M10', 'issue': 123,
        'producer': producer('fraud_graph_transaction', fgt.VERSION, 'score_transaction'),
        'evidence': {'historical': historical('fraud-graph-1.0.0'), 'revised': revised(
            ['test_fraud_graph_transaction.py'],
            'score_transaction equals evaluate_time_split for the same payment; measure_transaction_latency '
            'checks every timed score against evaluate_time_split and asserts no timing.')},
        'capability': 'deterministic_score_with_environment_dependent_timing',
        'operationScope': 'one payment scored point-in-time over the unchanged fraud-graph-1.0.0 kernel; '
                          'per-payment decision timing on declared synthetic graphs',
        'units': dict(fgt.UNITS),
        'horizon': 'Point in time, strict: a payment is scored from edges with at strictly before it; an edge at the '
                   'same instant is withheld and counted. Latency runs replay fraud-graph-latency-1.0.0 synthetic '
                   'graphs in (at, id) order.',
        'rounding': 'None for scores (integers). Timings are integer nanoseconds; percentiles are nearest-rank.',
        'missingValues': 'Every input key is required and none defaults. An unseen payer is scored from all-zero '
                         'features with componentSize 1 and payerHistory new. A size with no test payment reports '
                         'samples 0 and null percentiles.',
        'permittedUse': ['Research ordering of single payments for human review, and single-environment wall-clock '
                         'timing of that ordering on synthetic graphs. Not a fraud decision, block, escalation, '
                         'calibrated risk or service-level measurement.'],
        'limitations': [
            'The registered GF-M10 final attempt for fraud-graph-1.0.0 FAILED, and this entry uses the same rule. '
            'Nothing here shows the rule is useful; this version\'s experimentStatus is not_run.',
            'Timings depend on machine, load and Python build. No service-level objective is claimed, timings are '
            'never asserted in tests, and results are not comparable across machines.',
            'Rule points are uncalibrated; riskEstimate and escalation are always not supported. Labels are validated '
            'but never used in scoring.',
            'A proof_required call to score_transaction is blocked before any edge is read, but its blocked output '
            'reports modelVersion fraud-graph-1.0.0 and that version\'s configuration digest, not '
            'fraud-graph-transaction-1.0.0. measure_transaction_latency reports its own version. Correcting this '
            'needs a new version; this declaration records the producer as merged.',
            'fraud-graph-latency-1.0.0 and latency-probe-1.0.0 remain undeclared; they are pinned here only as '
            'dependencies of this producer.',
            NOT_ACTIVATED],
        'proof': 'unsupported_complete_workload',
        'errors': {'representation': parent['errors']['representation'], 'modelCodes': model_codes,
                   'sharedCodes': parent['errors']['sharedCodes']},
        'inputSchema': score_in, 'outputSchema': score_out,
        'additionalEntries': [{'entry': 'gefi_quant.fraud_graph_transaction.measure_transaction_latency',
                               'purpose': 'Per-payment decision latency and per-edge graph-update latency on '
                                          'declared synthetic graphs; environment-dependent, never asserted.',
                               'inputSchema': latency_in, 'outputSchema': latency_out}],
    }
    ex = load('fraud-graph-1.0.0-example.json')
    score_input = {k: v for k, v in ex['input'].items() if k != 'decisionCutoff'}
    payments = [e for e in score_input['edges'] if e['kind'] == 'payment']
    score_input['transactionId'] = payments[-1]['id']
    example = {'model': 'GF-M10', 'entry': d['producer']['entry'],
               'scope': 'Observed fraud-graph-transaction-1.0.0 output on the authored synthetic fraud-graph-1.0.0 '
                        'example edges, scoring their last payment. Not an independent oracle. No latency example is '
                        'stored because timings are environment-dependent.',
               'input': score_input, 'output': fgt.score_transaction(score_input)}
    return d, example


def build():
    for (d, example) in (basel(), kyb(), fraud()):
        version = d['producer']['version']
        for name, value in ((f'{version}.json', d), (f'{version}-example.json', example)):
            (DECLARATIONS / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
