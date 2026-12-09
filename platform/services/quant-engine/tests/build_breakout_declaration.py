"""Explicit contract for the unchanged breakout-1.0.0 producer (GF-M53); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.breakout import VERSION, breakout_signals  # noqa: E402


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
METRICS = {'events': INT(0, 10000), 'resolved': INT(0, 10000), 'pending': INT(0, 10000), 'precision': None, 'falseBreakoutRate': None,
           'meanConfirmationDelayBars': None, 'outcomesObserved': INT(0, 10000), 'meanCostAdjustedReturn': None}
METRICS = {k: v if v is not None else nullable(OUT) for k, v in METRICS.items()}


def build():
    bar = obj({'date': DATE, 'high': DEC, 'low': DEC, 'close': DEC, 'volume': DEC})
    inputs = obj({
        'priceAdjustmentPolicy': {'const': 'single_instrument_or_caller_adjusted'}, 'bars': arr(bar, 3, 5000),
        'lookbackBars': INT(2, 500), 'confirmationBars': INT(1, 100), 'outcomeHorizonBars': INT(1, 500),
        'duplicatePolicy': {'const': 'suppress_same_direction_while_unresolved'}, 'minimumVolumeRatio': nullable(DEC),
        'costBpsRoundTrip': INT(0, 10000), 'volatilityRegimeUpperBounds': arr(DEC, 0, 8), 'asOfIndex': nullable(INT(0, 4999)),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M53'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    event = obj({
        'eventDate': DATE, 'direction': {'enum': ['up', 'down']}, 'levelPrice': OUT, 'closePrice': OUT, 'distance': OUT,
        'volumeRatio': nullable(OUT), 'volumeQualified': nullable({'type': 'boolean'}),
        'signalState': {'enum': ['pending', 'failed', 'confirmed']}, 'stateObservedAt': nullable(DATE),
        'volatilityRegimeIndex': nullable(INT(0, 8)),
        'outcome': nullable(obj({'availableAt': DATE, 'directionalReturn': OUT, 'costAdjustedReturn': OUT}))})
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'computationStatus': {'const': 'computed'}, 'output': {'const': 'research_event_replay_no_orders'}, 'asOf': DATE,
            'levelPolicy': {'const': 'prior_bars_only_frozen_at_event'},
            'duplicatePolicy': {'const': 'suppress_same_direction_while_unresolved'},
            'events': arr(event, 0, 10000), 'suppressedDuplicateCrossings': INT(0, 10000),
            'metrics': obj({'all': obj(METRICS), 'volumeQualified': nullable(obj(METRICS)),
                            'byVolatilityRegime': arr(obj({'regimeIndex': nullable(INT(0, 8)), **METRICS}), 0, 10)}),
            'confirmationScore': obj({'status': {'const': 'unavailable'}, 'reason': {'const': 'NO_CALIBRATED_TARGET_OR_TRAINED_MODEL'}}),
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/breakout.py'
    results = PLATFORM / 'evaluation/results/gfm53-event-replay'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-breakout-signal-engine', 'experimentId': 'GF-M53',
        'issue': 165,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'breakout-1_0_0', 'module': 'gefi_quant.breakout',
                                     'entry': 'gefi_quant.breakout.breakout_signals',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'supplied_ohlcv_bars_prior_only_breakout_events_timed_confirmation_deferred_outcomes_no_orders',
        'units': {
            'prices': 'high, low and close are caller-supplied prices of one instrument (or caller-adjusted series) in its price units; levelPrice and closePrice are reported in the same units.',
            'volume': 'volume is a caller-supplied nonnegative quantity in consistent units; volumeRatio is event-bar volume over the mean volume of the lookback bars (dimensionless).',
            'returns': 'distance is (close - level) / level, so it is negative for down breakouts. directionalReturn and costAdjustedReturn are dimensionless fractions signed by breakout direction (down events gain when price falls).',
            'costs': 'costBpsRoundTrip is an integer basis-point round-trip cost subtracted once from each observed directional return.',
            'rates': 'precision and falseBreakoutRate are fractions of resolved events; meanConfirmationDelayBars is in bars.',
            'volatility': 'volatilityRegimeUpperBounds are per-bar return standard deviations; an event is assigned to the first bound whose square is at least the sample variance of lookback-plus-event close returns.'},
        'horizon': {
            'levels': 'Resistance and support are the high and low of the lookbackBars bars strictly before the event bar, frozen at the event.',
            'confirmation': 'An event is confirmed when each of the next confirmationBars closes stays beyond the level, failed at the first close that does not, and pending otherwise; stateObservedAt is the bar where that became known.',
            'outcome': 'The outcome is reported only when outcomeHorizonBars bars have elapsed (availableAt); outcomeHorizonBars must be at least confirmationBars.',
            'asOf': 'asOfIndex truncates the bars before any detection, replaying exactly what was knowable at that close; null means the last bar.',
            'bounds': '3..5000 strictly increasing calendar dates (YYYY-MM-DD); lookbackBars 2..500, confirmationBars 1..100, outcomeHorizonBars 1..500, <=8 volatility bounds. No network calls.'},
        'rounding': {
            'exact': 'Levels, distances, ratios, returns and rates are exact Fractions until reported.',
            'display': 'Every reported number is a decimal string rounded half-even to 12 places; regime assignment uses the exact variance.'},
        'missingValues': {
            'bars': 'Every bar needs date, high, low, close and volume with low <= close <= high, positive prices and nonnegative volume. Missing or invalid values are errors (NumericalError), never filled.',
            'volume': 'volumeRatio and volumeQualified are null when lookback volume is zero (or no ratio threshold is declared for volumeQualified); metrics.volumeQualified is null without a threshold.',
            'pending': 'Unresolved events stay pending with null stateObservedAt; events without an elapsed horizon have a null outcome. Neither is counted as success or failure.',
            'regime': 'volatilityRegimeIndex is null when fewer than two returns exist; the index equal to the number of bounds means above every bound.',
            'metrics': 'precision, falseBreakoutRate, mean delay and mean return are null when their denominators are zero.',
            'duplicates': 'A same-direction crossing while that direction is unresolved is suppressed and only counted (suppressedDuplicateCrossings).'},
        'permittedUse': ['Caller-authorized offline event research only. No order, routing, alert delivery, trading recommendation or market-data rights; outputs are labelled research_event_replay_no_orders.'],
        'limitations': [
            'Bars and adjustments are caller-declared; no point-in-time universe, corporate-action, session or venue provenance is verified.',
            'One fixed event definition: precision and false-breakout rates are not calibrated probabilities, and no learned confirmation score exists (confirmationScore unavailable).',
            'A single round-trip cost only: no slippage, gap risk, borrow or capacity.',
            'The registered GF-M53 event-replay attempt 1 passes mechanical criteria on synthetic panels and is not admitted; the full GF-M53 experiment stays not_run. This declaration claims no performance.',
            'breakout_sensitivity (breakout-sensitivity-1.0.0) is a separate entry with its own version and is not covered here.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces the price policy, bar ranges and order, integer ranges, horizon >= confirmation, the duplicate policy, increasing positive volatility bounds and the asOf index.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer.'],
        'evidence': {
            'independentInputs': pin(QUANT / 'tests/breakout-fixtures.json'),
            'protocol': pin(PLATFORM / 'evaluation/protocols/gfm53-event-replay-v1.json'),
            'finalAttempt': pin(results / 'attempt-1.json'),
            'finalOutcome': 'passed_mechanical_criteria', 'population': 'synthetic', 'productAvailability': 'planned',
            'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    fixtures = json.loads((QUANT / 'tests/breakout-fixtures.json').read_text())
    c = copy.deepcopy(fixtures['cases'][0]['input'])
    example = {'scope': 'Observed public synthetic interface example from a hand-checked fixture, not an independent oracle, authorized run or trading signal.',
               'input': c, 'output': breakout_signals(c)}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
