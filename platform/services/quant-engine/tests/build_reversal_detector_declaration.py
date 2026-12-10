"""Explicit contract for the unchanged reversal-detector-1.0.0 producer (GF-M54); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.reversal_detector import DIRECTIONS, VERSION, reversal_detector  # noqa: E402


def obj(p):
    return {'type': 'object', 'additionalProperties': False, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=16):
    return {'type': 'array', 'items': s, 'minItems': lo, 'maxItems': hi}


def nullable(s):
    return {'oneOf': [s, {'type': 'null'}]}


DEC = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
OUT = {'type': 'string', 'pattern': r'^-?[0-9]+\.[0-9]{12}$'}
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DATE = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
INT = lambda lo, hi: {'type': 'integer', 'minimum': lo, 'maximum': hi}  # noqa: E731
NUM = {'type': 'number'}
BAR = INT(0, 20000)
DIR = {'enum': list(DIRECTIONS)}
MEAN = obj({'count': BAR, 'mean': nullable(NUM), 'standardError': nullable(NUM)})
SUMMARY = obj({'signals': BAR, 'turningPoints': BAR, 'precision': nullable(NUM), 'recall': nullable(NUM), 'missedReversals': BAR,
               'completeTrades': BAR, 'incompleteTrades': BAR, 'netReturn': MEAN, 'cumulativeNetReturn': NUM, 'maxDrawdown': NUM})


def build():
    inputs = obj({
        'prices': arr(DEC, 8, 20000), 'regimes': arr(ID, 8, 20000),
        'event': obj({'minimumMove': DEC, 'priorBars': INT(1, 500), 'horizonBars': INT(1, 500)}),
        'features': obj({'lookbackBars': INT(2, 500)}),
        'partitions': arr(obj({'id': ID, 'role': {'enum': ['train', 'test']}, 'start': BAR, 'end': BAR}), 2, 50),
        'embargoBars': INT(0, 500),
        'signals': arr(nullable(obj({'direction': DIR, 'probability': DEC})), 8, 20000),
        'evaluation': obj({'threshold': DEC, 'matchToleranceBars': INT(0, 100), 'signalDelayBars': INT(0, 100), 'costPerTrade': DEC,
                           'calibrationBins': INT(2, 50)}),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M54'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    common = meta | {
        'units': obj({'prices': {'const': 'caller_declared_price_units'}, 'bars': {'const': 'index'}, 'returns': {'const': 'fraction'},
                      'probability': {'const': 'unitless_0_1'}, 'leadLag': {'const': 'bars_signal_minus_turning_point'}}),
        'eventDefinition': obj({'minimumMove': NUM, 'priorBars': INT(1, 500), 'horizonBars': INT(1, 500),
                                'labelUsableFrom': {'const': 'confirmationBar'}, 'targetWindow': {'const': '[t-priorBars, t+horizonBars]'}}),
        'missingValuePolicy': {'const': 'null_signal_is_abstention; bars_before_lookback_abstain'},
        'permittedUse': {'const': 'research_evaluation_of_supplied_signals_only_not_a_trading_instruction'},
        'separation': obj({'featureLeakageBars': arr(BAR, 0, 20000), 'overlappingTargetWindows': BAR,
                           'labelFeatureSeparation': {'enum': ['passed', 'failed']}})}
    trade = {'oneOf': [
        obj({'signalBar': BAR, 'direction': DIR, 'status': {'const': 'incomplete_beyond_series'}, 'regime': ID}),
        obj({'signalBar': BAR, 'direction': DIR, 'status': {'const': 'complete'}, 'regime': ID, 'entryBar': BAR, 'exitBar': BAR,
             'matched': {'type': 'boolean'}, 'grossReturn': NUM, 'netReturn': NUM})]}
    evaluation = obj({
        'threshold': NUM, 'overall': SUMMARY,
        'byRegime': {'type': 'object', 'propertyNames': ID, 'additionalProperties': SUMMARY},
        'brierScore': NUM,
        'baselines': obj({'trainingBaseRateBrier': nullable(NUM),
                          'noSignal': obj({'signals': {'const': 0}, 'recall': nullable({'const': 0}), 'missedReversals': BAR,
                                           'netReturn': {'const': 0}})}),
        'calibration': arr(obj({'lower': NUM, 'upper': NUM, 'count': BAR, 'meanProbability': nullable(NUM),
                                'observedFrequency': nullable(NUM)}), 2, 50),
        'leadLag': obj({'values': arr({'type': 'integer', 'minimum': -100, 'maximum': 100}, 0, 20000),
                        'median': nullable({'type': 'integer', 'minimum': -100, 'maximum': 100}),
                        'early': BAR, 'onTime': BAR, 'late': BAR}),
        'trades': arr(trade, 0, 20000)})
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(common | {'computationStatus': {'const': 'failed_separation'}, 'evaluation': {'type': 'null'}}),
        obj(common | {'computationStatus': {'const': 'abstained_insufficient_data'}, 'abstainedBars': BAR,
                      'trainingBaseRate': nullable(NUM), 'evaluation': {'type': 'null'}}),
        obj(common | {
            'computationStatus': {'const': 'computed_provisional'},
            'labels': arr(obj({'bar': BAR, 'direction': DIR, 'confirmationBar': BAR,
                               'targetWindow': arr({'type': 'integer', 'minimum': -500, 'maximum': 20500}, 2, 2)}), 0, 40000),
            'partitions': arr(obj({'id': ID, 'role': {'enum': ['train', 'test']}, 'start': BAR, 'end': BAR, 'purgedBars': BAR,
                                   'embargoedBars': BAR, 'usableBars': BAR}), 2, 50),
            'trainingBaseRate': nullable(NUM), 'abstainedBars': BAR, 'scoredBars': BAR, 'evaluation': evaluation,
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/reversal_detector.py'
    studies = QUANT / 'tests/reference_studies'
    results = PLATFORM / 'evaluation/results/gfm54-purged-replay'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-reversal-detector', 'experimentId': 'GF-M54',
        'issue': 166,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'reversal-detector-1_0_0', 'module': 'gefi_quant.reversal_detector',
                                     'entry': 'gefi_quant.reversal_detector.reversal_detector',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'supplied_price_series_turning_point_labels_purged_partitions_evaluation_of_supplied_probabilities_no_predictions_no_orders',
        'units': {
            'prices': 'prices are caller-declared positive price levels in one unit (units.prices = caller_declared_price_units).',
            'bars': 'All positions, windows, partitions, delays and lead/lag values are bar indexes (0-based); partitions are half-open [start, end).',
            'probability': 'signals carry a caller-supplied probability in [0, 1] for a top or bottom at that bar; the module produces no probabilities of its own.',
            'returns': 'Trade gross and net returns are dimensionless fractions; tops are evaluated short, bottoms long; costPerTrade is a fraction charged on entry and exit (2x).',
            'scores': 'brierScore and trainingBaseRateBrier are mean squared probability errors; precision, recall and calibration frequencies are fractions.'},
        'horizon': {
            'labels': 'A top (bottom) at bar i is a strict new high (low) over the priorBars bars before i, confirmed by a close at or beyond minimumMove within horizonBars with no higher (lower) close first. A label is knowable only from its confirmationBar.',
            'features': 'Features read prices[t-lookbackBars..t] only; a leakage trap recomputes every feature on the series truncated at its decision bar.',
            'partitions': 'Training bars whose target window [t-priorBars, t+horizonBars] intersects a test target window are purged, and embargoBars after each test partition are embargoed; the base rate counts only labels confirmed inside their own training partition.',
            'trades': 'A signal at or above threshold enters signalDelayBars later and exits horizonBars after entry; trades past the series end are kept as incomplete.',
            'bounds': '8..20000 bars, 2..50 partitions, priorBars and horizonBars 1..500, lookbackBars 2..500, <=100 bars of tolerance and delay, 2..50 calibration bins. No network calls.'},
        'rounding': {
            'binary64': 'Inputs are parsed exactly and then evaluated in IEEE binary64; every reported number is an unrounded binary64 value.',
            'display': 'No decimal rounding is applied; consumers must not treat trade returns as posted money.'},
        'missingValues': {
            'signals': 'A null signal is an abstention; bars before lookbackBars abstain. Abstained test bars are counted (abstainedBars) and never scored.',
            'evaluation': 'With no scored bar the status is abstained_insufficient_data and evaluation is null; with separation failures the status is failed_separation and evaluation is null.',
            'statistics': 'precision, recall, calibration means and frequencies, base rate, mean and standard error are null when their denominators are zero.',
            'inputs': 'Lengths of regimes and signals must equal prices; missing fields, non-positive prices, overlapping or role-incomplete partitions are errors (NumericalError), never filled.'},
        'permittedUse': ['Caller-authorized offline research evaluation of supplied signals only (permittedUse research_evaluation_of_supplied_signals_only_not_a_trading_instruction). No order, alert delivery or market-data rights.'],
        'limitations': [
            'The module evaluates supplied probabilities against a declared event definition; it does not predict reversals and claims no market utility.',
            'Regime labels, prices and signals are caller-declared; no point-in-time provenance is verified.',
            'Trade returns use a fixed holding period and a flat cost; no slippage, gap risk, borrow or capacity.',
            'The registered GF-M54 purged-replay attempt 1 passes mechanical criteria on synthetic inputs and is not admitted; the full GF-M54 experiment stays not_run. This declaration claims no performance.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces positive prices, matching lengths, value ranges (minimumMove in (0, 0.9], threshold in (0, 1], cost in [0, 0.1]), partition ids, overlap and roles, and signal directions.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer.'],
        'evidence': {
            'independentInputs': pin(studies / 'reversal-detector-2026-12-04-inputs.json'),
            'archivedObservations': pin(studies / 'reversal-detector-2026-12-04-observed.json'),
            'protocol': pin(PLATFORM / 'evaluation/protocols/gfm54-purged-replay-v1.json'),
            'finalAttempt': pin(results / 'attempt-1.json'),
            'finalOutcome': 'passed_mechanical_criteria', 'population': 'synthetic', 'productAvailability': 'planned',
            'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    study = json.loads((studies / 'reversal-detector-2026-12-04-inputs.json').read_text())
    c = copy.deepcopy(next(case['input'] for case in study['cases'] if case['id'] == 'hand_labels_purge_and_trade'))
    example = {'scope': 'Observed public synthetic interface example from the frozen reference study, not an independent oracle, authorized run or trading signal.',
               'input': c, 'output': reversal_detector(c)}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
