"""Explicit contract for the unchanged pairs-trading-1.0.0 producer (GF-M58); the example is observed only.

`python3 build_pairs_trading_declaration.py` writes the declaration and its example; `--check` rebuilds both in memory and
exits non-zero when either committed file differs. The schemas are written from the producer's validation code, never
inferred from its answers.
"""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.pairs_trading import VERSION, pairs_trading  # noqa: E402


def obj(p):
    return {'type': 'object', 'additionalProperties': False, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=20000):
    return {'type': 'array', 'items': s, 'minItems': lo, 'maxItems': hi}


def nullable(s):
    return {'anyOf': [s, {'type': 'null'}]}


DEC = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
NNDEC = {'type': 'string', 'pattern': r'^(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
ID = {'type': 'string', 'pattern': r'^[A-Za-z0-9_.:-]{1,128}$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
NUM = {'type': 'number'}
NN = {'type': 'number', 'minimum': 0}
BOOL = {'type': 'boolean'}
BAR = {'type': 'integer', 'minimum': 0, 'maximum': 20000}
COUNT = {'type': 'integer', 'minimum': 0, 'maximum': 20000}
RANGE = obj({'start': BAR, 'end': BAR})
MEAN = obj({'count': COUNT, 'mean': nullable(NUM), 'standardError': nullable(NN)})
INPUTS = Path('services/quant-engine/tests/reference_studies/pairs-trading-2026-12-04-inputs.json')
EXAMPLE_CASE = 'spike_short_spread_delayed_fill'


def schemas():
    inputs = obj({
        'y': arr(NNDEC, 10), 'x': arr(NNDEC, 10), 'formation': RANGE, 'evaluation': RANGE,
        'lookbackBars': {'type': 'integer', 'minimum': 5, 'maximum': 1000},
        'thresholds': obj({k: NNDEC for k in ('entryZ', 'exitZ', 'stopZ')}),
        'fillDelayBars': {'type': 'integer', 'minimum': 1, 'maximum': 20},
        'costPerUnitGross': NNDEC, 'adfCriticalValue': DEC,
        'controlPairs': arr(obj({'id': ID, 'y': arr(NNDEC, 10), 'x': arr(NNDEC, 10)}), 0, 100),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M58'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    trade = obj({'decisionBar': BAR, 'entryBar': BAR, 'direction': {'enum': ['long_spread', 'short_spread']},
                 'hedgeRatio': NUM, 'entryGrossNotional': {'type': 'number', 'exclusiveMinimum': 0}, 'entryCost': NN,
                 'exitBar': BAR, 'exitReason': {'enum': ['exit', 'stop', 'forced_end_of_evaluation']}, 'exitCost': NN,
                 'grossPnl': NUM, 'netPnl': NUM, 'netReturnOnEntryGross': NUM, 'barsHeld': COUNT})
    consts = lambda values: obj({k: {'const': v} for k, v in values.items()})  # noqa: E731
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'computationStatus': {'const': 'computed_provisional'},
            'units': consts({'pnl': 'price_units_per_one_unit_of_y', 'returns': 'fraction_of_entry_gross_notional', 'bars': 'index'}),
            'timing': consts({'hedgeFitWindow': '[t-lookbackBars, t-1]', 'decisionClose': 't', 'fill': 't+fillDelayBars'}),
            'missingValuePolicy': {'const': 'degenerate_rolling_fit_skips_decision'},
            'permittedUse': {'const': 'research_replay_only_not_execution'},
            'formation': obj({'intercept': nullable(NUM), 'hedgeRatio': nullable(NUM), 'adfStatistic': nullable(NUM),
                              'declaredCriticalValue': {'type': 'number', 'minimum': -20, 'maximum': 0}, 'rejectsUnitRoot': BOOL,
                              'statistic': {'const': 'engle_granger_residual_dickey_fuller_no_constant_lag0'}}),
            'relationshipStability': obj({'decisions': COUNT, 'meanHedgeRatio': nullable(NUM), 'hedgeRatioStd': nullable(NN),
                                          'minHedgeRatio': nullable(NUM), 'maxHedgeRatio': nullable(NUM)}),
            'heldOut': obj({'bars': {'type': 'integer', 'minimum': 3, 'maximum': 20000},
                            'timeInPosition': {'type': 'number', 'minimum': 0, 'maximum': 1}, 'trades': arr(trade),
                            'costs': NN, 'netPnl': NUM, 'perBarNetPnl': MEAN, 'maxDrawdown': NN}),
            'falseDiscovery': obj({'controls': arr(obj({'id': ID, 'adfStatistic': nullable(NUM), 'rejectsUnitRoot': BOOL}), 0, 100),
                                   'controlRejectionRate': nullable({'type': 'number', 'minimum': 0, 'maximum': 1})}),
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'
    return inputs, outputs


def pin(p):
    return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}


def build():
    inputs, outputs = schemas()
    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)
    producer = QUANT / 'gefi_quant/pairs_trading.py'
    studies = QUANT / 'tests/reference_studies'
    frozen = PLATFORM / 'evaluation/results/gfm58-frozen-pairs'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-pairs-trading-engine', 'experimentId': 'GF-M58',
        'issue': 170,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'pairs-trading-1_0_0', 'module': 'gefi_quant.pairs_trading',
                                     'entry': 'gefi_quant.pairs_trading.pairs_trading',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'supplied_two_asset_close_series_strictly_prior_rolling_hedge_spread_replay_delayed_fills_no_orders',
        'units': {
            'prices': 'y and x are caller-supplied close price levels per asset unit, positive, in one unstated common currency; no FX, split or dividend adjustment is inferred.',
            'hedgeRatio': 'hedgeRatio is units of x per one unit of y, from OLS y = a + b x; the spread is y - a - b x in price units of y.',
            'zScore': 'The z-score is dimensionless: the current spread residual divided by the rolling residual sample standard deviation (divisor lookbackBars - 2). entryZ, exitZ and stopZ are in the same units.',
            'costs': 'costPerUnitGross is a fraction of gross notional |y| + |hedgeRatio * x| at each fill, charged at entry and at exit.',
            'pnl': 'grossPnl, netPnl, costs, perBarNetPnl and maxDrawdown are price units for one unit of y and the locked hedge of x (price_units_per_one_unit_of_y), not currency P&L on a capital base.',
            'returns': 'netReturnOnEntryGross is netPnl divided by entryGrossNotional, a dimensionless fraction. timeInPosition is a fraction of held-out bars.',
            'statistics': 'adfStatistic is the no-constant lag-0 Dickey-Fuller t-statistic of formation-window OLS residuals; the critical value is caller-declared.'},
        'horizon': {
            'bars': '10..20000 closes per leg addressed by index; no calendar, session clock or bar duration is read.',
            'formation': 'The Engle-Granger diagnostic uses bars [formation.start, formation.end) only; evaluation.start must be at or after formation.end and at least lookbackBars.',
            'decisions': 'At decision bar t the hedge is fitted on bars [t-lookbackBars, t-1]; only the close at t enters the z-score. Decisions run on [evaluation.start, evaluation.end - fillDelayBars) and none is taken while a fill is pending.',
            'fills': 'Entries and exits fill at the close fillDelayBars (1..20) after the decision, with the decision-time hedge ratio locked for the trade. An open position is force-closed at evaluation.end - 1.',
            'stops': 'After a stop no new entry is taken until |z| falls back below entryZ.'},
        'rounding': {
            'arithmetic': 'Decimal inputs are parsed exactly and then converted to binary64; every computation and output number is binary64 with no rounding or money posting.',
            'reconciliation': 'The producer asserts that the sum of trade net P&L equals the sum of per-bar net P&L within 1e-9 times max(1, |sum|).',
            'portability': 'The observed example replays with rel 1e-12 / abs 1e-13 on numbers; discrete bars, directions, reasons and identities are exact.'},
        'missingValues': {
            'prices': 'Every close is required. Null, non-string, zero or negative closes are refused (INVALID_DECIMAL, NONPOSITIVE_PRICE); nothing is interpolated and no delisting is modelled.',
            'fits': 'A rolling fit with too little history, no x variation or residual standard deviation <= 1e-12 skips that decision (degenerate_rolling_fit_skips_decision).',
            'diagnostics': 'A degenerate formation fit gives null intercept, hedgeRatio and adfStatistic with rejectsUnitRoot false; stability fields are null without decisions; controlRejectionRate is null without control pairs.'},
        'permittedUse': ['Caller-authorized offline synthetic numerical research replay only. No order, routing, trading recommendation, borrow locate, financing or market-data rights; outputs are labelled research_replay_only_not_execution.'],
        # #1278 inline accountability: no owner is decided until #1255; the prohibited uses restate the limitations.
        'owner': 'unassigned: no accountable owner is recorded until the #1255 model-owner decision',
        'prohibitedUses': [
            'Placing, routing or recommending any order, or sizing a live position, from these outputs: they are labelled research_replay_only_not_execution.',
            'Treating the DF statistic as a cointegration conclusion without a declared critical value and multiple-testing control across pairs.',
            'Claiming empirical or out-of-sample performance: the GF-M58 frozen-pairs synthetic attempt is inconclusive and the full GF-M58 experiment is not_run.',
            'Use on real, licensed or customer market, borrow or funding data, or in a production workflow: no API producer, registry activation or data rights exist.'],
        'dataRequirement': 'none',
        'limitations': [
            'The DF statistic is a diagnostic against a caller-declared critical value; no critical value is supplied and no multiple-testing correction across pairs is applied.',
            'Close-price fills with a declared delay; no queue, partial fill, borrow, recall, funding or market-impact model. Financing and recall are the separate pairs-financing-ledger-1.0.0 declaration.',
            'Binary64 arithmetic: results are not exact rationals and are not posted to a cash ledger.',
            'Every output carries assurance unsupported_complete_workload; requestedAssurance proof_required is blocked with UNSUPPORTED_CAPABILITY.',
            'The GF-M58 frozen-pairs synthetic attempt 1 is inconclusive under the strict > 0 interval rule; the full GF-M58 experiment stays not_run. This declaration claims no empirical performance.',
            'No permitted pair, borrow or funding data, out-of-sample protocol, registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces positive prices, equal leg lengths, range order, evaluation after formation, lookback history, threshold order exitZ < entryZ < stopZ, entryZ in (0, 20], exitZ in [0, 20], stopZ in (0, 100], costPerUnitGross in [0, 0.1], adfCriticalValue in [-20, 0] and an evaluation longer than fillDelayBars + 1.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer. The producer accepts extra keys in formation and evaluation ranges; this declaration does not.'],
        'evidence': {
            'referenceInputs': pin(PLATFORM / INPUTS),
            'referenceObservations': pin(studies / 'pairs-trading-2026-12-04-observed.json'),
            'unwindReceipt': pin(PLATFORM / 'evaluation/fixtures/gfm58-unwind-receipt-v1.json'),
            'frozenPairsProtocol': pin(PLATFORM / 'evaluation/protocols/gfm58-frozen-pairs-v1.json'),
            'frozenPairsAttempt': pin(frozen / 'attempt-1.json'),
            'frozenPairsContract': pin(frozen / 'attempt-1.contract.json'),
            'frozenPairsOutcome': 'inconclusive', 'population': 'synthetic', 'productAvailability': 'planned',
            'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    cases = json.loads((PLATFORM / INPUTS).read_bytes())['cases']
    c = copy.deepcopy(next(case['input'] for case in cases if case['id'] == EXAMPLE_CASE))
    example = {'scope': f'Observed public synthetic interface example from the committed {EXAMPLE_CASE} reference input; not an independent oracle, market result, authorized run or registered attempt.',
               'input': c, 'output': pairs_trading(copy.deepcopy(c))}
    return {VERSION + '.json': declaration, VERSION + '-example.json': example}


def render(value):
    return json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n'


def main(argv):
    built = {name: render(value) for name, value in build().items()}
    if argv[1:] == ['--check']:
        stale = [name for name, text in built.items() if not (QUANT / 'declarations' / name).is_file()
                 or (QUANT / 'declarations' / name).read_text() != text]
        for name in stale:
            print(f'stale: declarations/{name}', file=sys.stderr)
        return 1 if stale else 0
    if argv[1:]:
        print('usage: build_pairs_trading_declaration.py [--check]', file=sys.stderr)
        return 2
    for name, text in built.items():
        (QUANT / 'declarations' / name).write_text(text)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
