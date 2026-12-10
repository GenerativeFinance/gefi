"""Explicit contract for the unchanged trend-following-1.0.0 producer (GF-M51); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.trend_following import RULES, VERSION, trend_following  # noqa: E402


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
BARS = {'type': 'integer', 'minimum': 1, 'maximum': 250}
COUNT = {'type': 'integer', 'minimum': 0, 'maximum': 1000}
PARAMS = obj({'rule': {'enum': list(RULES)}, 'fastBars': BARS, 'slowBars': BARS})
SUMMARY = {**{k: OUT for k in ('grossReturn', 'netReturn', 'maxDrawdown', 'turnover')},
           'averageAbsoluteExposure': nullable(OUT), 'averageNetExposure': nullable(OUT), 'intervals': COUNT}


def build():
    bar = obj({'date': DATE, 'contractId': ID, 'close': DEC, 'rollFromClose': nullable(DEC)})
    fold = obj({'id': ID, 'trainStart': DATE, 'trainEnd': DATE, 'testStart': DATE, 'testEnd': DATE})
    inputs = obj({
        'priceAdjustmentPolicy': {'const': 'explicit_roll_closes'}, 'bars': arr(bar, 3, 1000), 'parameters': PARAMS,
        'executionLagBars': {'type': 'integer', 'minimum': 1, 'maximum': 20},
        'exposurePolicy': {'enum': ['long_short_unit', 'long_only_unit']},
        'breakoutHoldPolicy': {'enum': ['hold_until_opposite', 'signal_bar_only']},
        'costBpsPerUnitTurnover': {'type': 'integer', 'minimum': 0, 'maximum': 10000},
        'regimes': arr(obj({'id': ID, 'startDate': DATE, 'endDate': DATE}), 0, 24),
        'sensitivityGrid': arr(PARAMS, 0, 40),
        'walkForward': nullable(obj({'selectionCriterion': {'const': 'train_net_return_then_grid_order'},
                                     'candidates': arr(PARAMS, 1, 20), 'folds': arr(fold, 1, 20)})),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M51'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    computed_fold = obj({'id': ID, 'selected': PARAMS, 'trainNetReturn': OUT, 'testNetReturn': nullable(OUT),
                         'testIntervals': COUNT, 'testOutcome': {'enum': ['loss', 'gain_or_flat', None]}})
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'computationStatus': {'const': 'computed'}, 'output': {'const': 'research_simulation_no_orders'},
            'signalTiming': {'const': 'closed_bar_then_lagged_exposure'},
            'executionLagBars': {'type': 'integer', 'minimum': 1, 'maximum': 20},
            'bars': arr(obj({'date': DATE, 'signal': {'enum': [-1, 0, 1, None]}, 'exposureOverNextInterval': OUT,
                             'researchEquity': OUT}), 3, 1000),
            'strategy': obj(SUMMARY), 'costTotal': OUT, 'baseline': obj({'id': {'const': 'buy_and_hold_unit'}, **SUMMARY}),
            'regimes': arr(obj({'id': ID, 'intervals': COUNT, 'netReturn': nullable(OUT), 'buyAndHoldNetReturn': nullable(OUT)}), 0, 24),
            'sensitivity': obj({'scope': {'const': 'in_sample_full_series_descriptive_only'},
                                'rows': arr(obj({'parameters': PARAMS, **SUMMARY}), 0, 40)}),
            'walkForward': {'oneOf': [obj({'status': {'const': 'not_requested'}}),
                                      obj({'status': {'const': 'computed'},
                                           'foldsRetainedIncludingLosses': {'type': 'integer', 'minimum': 1, 'maximum': 20},
                                           'folds': arr(computed_fold, 1, 20)})]},
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/trend_following.py'
    results = PLATFORM / 'evaluation/results/gfm51-trend-following'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-trend-following-engine', 'experimentId': 'GF-M51',
        'issue': 163,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'trend-following-1_0_0', 'module': 'gefi_quant.trend_following',
                                     'entry': 'gefi_quant.trend_following.trend_following',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'supplied_explicit_roll_closes_closed_bar_signals_lagged_unit_exposure_exact_research_accounting_no_orders',
        'units': {
            'prices': 'close and rollFromClose are caller-supplied settlement or close prices of the held contract, in that contract\'s price units; only ratios are used, so no currency or multiplier is applied.',
            'returns': 'Dimensionless simple returns of the held contract over (t-1, t]; on a roll bar the outgoing contract\'s rollFromClose supplies the return and the incoming close becomes the next base, so a roll gap is never P&L.',
            'signal': 'Dimensionless -1, 0 or 1 from bars up to and including t; null while the rule window is incomplete.',
            'exposure': 'exposureOverNextInterval is a unit notional fraction (-1, 0 or 1) held over (t, t+1]; long_only_unit maps -1 to 0.',
            'costs': 'costBpsPerUnitTurnover is an integer basis-point charge on |change in exposure|, deducted in the interval the change is held.',
            'performance': 'grossReturn, netReturn, maxDrawdown, turnover, costTotal and researchEquity are dimensionless fractions of a unit research equity curve starting at 1, not currency P&L.'},
        'horizon': {
            'signalTiming': 'A signal uses only bars 0..t (closed bars). Exposure over (t, t+1] comes from the signal closed at t - executionLagBars + 1, so executionLagBars = 1 trades on the next interval.',
            'bars': '3..1000 strictly increasing calendar dates (YYYY-MM-DD), no time zone or session clock; the first bar cannot be a roll.',
            'windows': 'fastBars and slowBars are 1..250 bar counts; moving_average_crossover requires fastBars < slowBars; channel_breakout uses the slowBars prior bars and ignores fastBars.',
            'evaluation': 'Regimes and walk-forward folds are inclusive date windows over interval end dates. Sensitivity rows are in-sample, full-series and descriptive only.',
            'bounds': '<=24 regimes, <=40 sensitivity rows, <=20 walk-forward candidates and folds. No network calls.'},
        'rounding': {
            'exact': 'All accounting is exact Fraction arithmetic; nothing is rounded before reporting.',
            'display': 'Every reported return, exposure and equity value is a decimal string rounded half-even to 12 places from the exact Fraction; consumers must not re-derive cash amounts from these strings.'},
        'missingValues': {
            'bars': 'Every bar needs date, contractId, close and rollFromClose. rollFromClose is null unless the contract changes, and required when it does. Missing, non-positive, off-pattern or out-of-order values are errors (NumericalError), never filled.',
            'warmup': 'Before the rule window is complete the signal is null and exposure is 0; the warm-up is not reported as a flat signal.',
            'windows': 'A regime with no intervals reports intervals 0 and null returns. A walk-forward fold with no test intervals reports a null testNetReturn and testOutcome; an empty training window is an error.',
            'exposureStatistics': 'averageAbsoluteExposure and averageNetExposure are null when there are no intervals.'},
        'permittedUse': ['Caller-authorized offline research simulation only. No order, routing, trading recommendation or market-data rights; outputs are labelled research_simulation_no_orders.'],
        'limitations': [
            'Prices are caller-declared. No point-in-time universe, adjustment provenance, venue session or roll policy is verified beyond explicit contract changes with a same-day outgoing close.',
            'Unit exposure only: no position sizing, volatility targeting, margin, financing, slippage beyond the declared turnover cost, or capacity.',
            'Sensitivity rows are in-sample and descriptive; walk-forward selection uses training net return then grid order and keeps losing folds. Neither is evidence of future returns.',
            'The registered GF-M51 study is synthetic: its final attempt 1 is inconclusive (Sharpe difference interval spans zero) and not admitted. This declaration claims no performance.',
            'trend_cost_sensitivity (trend-cost-sensitivity-1.0.0) is a separate entry with its own version and is not covered here.',
            'Full empirical GF-M51 stays not_run; no registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces dates, ordering, roll closes, positive decimals, window and lag ranges, rule and policy enums, regime terms, fold order and grid limits.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer; a non-positive research equity curve is refused (RESEARCH_EQUITY_EXHAUSTED).'],
        'evidence': {
            'independentInputs': pin(QUANT / 'tests/trend-following-fixtures.json'),
            'protocol': pin(PLATFORM / 'evaluation/protocols/gfm51-trend-following-v1.json'),
            'developmentAttempt': pin(results / 'development-attempt-1.json'),
            'finalAttempt': pin(results / 'final-attempt-1.json'),
            'finalOutcome': 'inconclusive', 'population': 'synthetic', 'productAvailability': 'planned', 'sharedAdmission': 'not_admitted'},
        'inputSchema': inputs, 'outputSchema': outputs}
    fixtures = json.loads((QUANT / 'tests/trend-following-fixtures.json').read_text())
    c = copy.deepcopy(fixtures['cases'][0]['input'])
    c['sensitivityGrid'] = [{'rule': 'channel_breakout', 'fastBars': 1, 'slowBars': 2}]
    c['walkForward'] = {'selectionCriterion': 'train_net_return_then_grid_order',
                        'candidates': [{'rule': 'time_series_momentum', 'fastBars': 1, 'slowBars': 1},
                                       {'rule': 'channel_breakout', 'fastBars': 1, 'slowBars': 2}],
                        'folds': [{'id': 'fold-1', 'trainStart': '2027-01-05', 'trainEnd': '2027-01-06',
                                   'testStart': '2027-01-07', 'testEnd': '2027-01-08'}]}
    example = {'scope': 'Observed public synthetic interface example from the hand-checked fixture, not an independent oracle, authorized run or trading signal.',
               'input': c, 'output': trend_following(c)}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
