"""Explicit contract for the unchanged cross-sectional-reversion-1.0.0 producer (GF-M52); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.cross_sectional_reversion import STATUSES, VERSION, cross_sectional_reversion  # noqa: E402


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
MAP = lambda value, n=500: {'type': 'object', 'propertyNames': ID, 'additionalProperties': value, 'maxProperties': n}  # noqa: E731
NUM = {'type': 'number'}
RANK = {'type': 'string', 'pattern': '^[1-9][0-9]*(/2)?$'}
PAIR = {'lookbackDates': INT(1, 260), 'holdingDates': INT(1, 260)}


def build():
    asset = obj({'id': ID, 'group': ID, 'status': {'enum': list(STATUSES)}, 'returnSincePrior': nullable(DEC),
                 'borrowable': {'type': 'boolean'}, 'factorLoadings': MAP(DEC, 8)})
    inputs = obj({
        'returnPolicy': {'const': 'total_return_adjusted_simple_single_currency'},
        'panel': arr(obj({'date': DATE, 'assets': arr(asset, 0, 500)}), 3, 520), **PAIR,
        'signalToTradeLagDates': INT(1, 20), 'minimumGroupSize': INT(2, 500),
        'costBpsPerUnitTurnover': INT(0, 10000), 'borrowFeeBpsPerDate': INT(0, 10000),
        'neutralisation': {'const': 'group_demeaned_dollar_neutral_per_group'},
        'halfLife': nullable(obj({'minimumObservations': INT(10, 100000), 'tStatisticThreshold': DEC})),
        'walkForward': nullable(obj({'candidates': arr(obj(PAIR), 1, 12),
                                     'folds': arr(obj({'id': ID, 'trainEndIndex': INT(2, 518), 'testEndIndex': INT(3, 519)}), 1, 12)})),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M52'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    flag = {'oneOf': [obj({'group': ID, 'unborrowableShortsExcluded': arr(ID, 1, 500)}),
                      obj({'group': ID, 'state': {'const': 'no_neutral_pair'}})]}
    rebalance = obj({
        'formationDate': DATE, 'tradeDate': DATE, 'eligibleAssets': INT(0, 500), 'weights': MAP(OUT),
        'groupRelativeDeviations': MAP(OUT), 'ranks': MAP(RANK), 'grossExposure': OUT, 'netExposure': OUT,
        'groupNetExposure': MAP(OUT), 'factorExposure': MAP(OUT, 4000), 'factorLoadingsMissing': arr(ID, 0, 4000),
        'shortAvailability': obj({'shortCandidates': INT(0, 500), 'shortsHeld': INT(0, 500)}),
        'rankIc': nullable(NUM), 'flags': arr(flag, 0, 1000)})
    dated = obj({**{k: OUT for k in ('grossReturn', 'borrowFee', 'tradeCost', 'turnover', 'netReturn', 'netExposure', 'researchEquity')},
                 'date': DATE, 'delisted': arr(ID, 0, 500)})
    base = {'method': {'const': 'pooled_ar1_on_group_relative_log_level'}, 'observations': INT(0, 10**9), 'tStatisticThreshold': DEC}
    half_life = {'oneOf': [
        obj({'status': {'const': 'not_requested'}}),
        obj(base | {'status': {'enum': ['flagged_insufficient_observations', 'flagged_degenerate_levels']}, 'halfLifeDates': {'type': 'null'}}),
        obj(base | {'beta': NUM, 'tStatistic': nullable(NUM), 'status': {'const': 'flagged_unsupported_stationarity'},
                    'halfLifeDates': {'type': 'null'}}),
        obj(base | {'beta': NUM, 'tStatistic': NUM, 'status': {'const': 'estimated_conditional_on_declared_threshold'},
                    'halfLifeDates': {'type': 'number', 'exclusiveMinimum': 0}})]}
    walk = {'oneOf': [obj({'status': {'const': 'not_requested'}}),
                      obj({'status': {'const': 'computed'}, 'selection': {'const': 'train_net_return_then_candidate_order'},
                           'folds': arr(obj({'id': ID, 'selected': obj(PAIR), 'trainNetReturn': OUT, 'testNetReturn': OUT,
                                             'trainEnd': DATE, 'testEnd': DATE}), 1, 12)})]}
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'computationStatus': {'const': 'computed'}, 'output': {'const': 'research_simulation_no_orders'},
            'signalTiming': {'const': 'formation_close_then_lagged_trade'},
            'rankConvention': {'const': '1_is_most_negative_group_relative_deviation_average_ties'},
            'rebalances': arr(rebalance, 0, 520), 'dated': arr(dated, 0, 519),
            'strategy': obj({'netReturn': OUT, 'maxDrawdown': OUT, 'turnover': OUT, 'meanRankIc': nullable(NUM),
                             'rankIcObservations': INT(0, 520)}),
            'halfLife': half_life, 'walkForward': walk, 'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/cross_sectional_reversion.py'
    results = PLATFORM / 'evaluation/results/gfm52-nested-replay'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-cross-sectional-mean-reversion', 'experimentId': 'GF-M52',
        'issue': 164,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'cross-sectional-reversion-1_0_0',
                                     'module': 'gefi_quant.cross_sectional_reversion',
                                     'entry': 'gefi_quant.cross_sectional_reversion.cross_sectional_reversion',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'supplied_dated_return_panel_group_neutral_reversal_weights_lagged_trades_exact_research_accounting_no_orders',
        'units': {
            'returns': 'returnSincePrior is a caller-supplied total-return-adjusted simple return over (prior date, date] in one declared currency (returnPolicy); dimensionless.',
            'signal': 'Group-relative deviation = compounded lookback return minus the group mean; target weight is minus that deviation, scaled so each group is dollar neutral and total gross exposure is 1.',
            'ranks': 'ranks are 1 for the most negative group-relative deviation, average ranks for ties, written as an integer or n/2 string.',
            'costs': 'costBpsPerUnitTurnover is charged on summed |weight change| at the trade date; borrowFeeBpsPerDate is charged per date on gross short weight.',
            'exposures': 'grossExposure, netExposure, groupNetExposure and factorExposure are fractions of unit research equity; factorExposure uses caller-supplied loadings only.',
            'performance': 'netReturn, maxDrawdown, turnover and researchEquity are dimensionless fractions of a unit research equity curve starting at 1, not currency P&L. rankIc is a Spearman correlation in [-1, 1].'},
        'horizon': {
            'signalTiming': 'Formation at date t reads returns of dates t-lookbackDates+1..t only; trades execute signalToTradeLagDates later and the realised horizon for rankIc is holdingDates after the trade date.',
            'calendar': '3..520 strictly increasing calendar dates (YYYY-MM-DD) with no session clock; each date holds 0..500 assets.',
            'rebalancing': 'A new formation happens holdingDates after the previous one, only when its trade date precedes the last panel date.',
            'evaluation': 'Walk-forward folds are panel indexes; each candidate is scored on a panel truncated at trainEndIndex, so no test date is visible to selection. Half-life is a pooled AR(1) diagnostic over the whole panel.',
            'bounds': 'lookbackDates and holdingDates 1..260, <=12 walk-forward candidates and folds, <=8 factor loadings per asset. No network calls.'},
        'rounding': {
            'exact': 'Weights, deviations, returns, costs and equity are exact Fractions until reported.',
            'display': 'Exact quantities are reported as decimal strings rounded half-even to 12 places. rankIc, meanRankIc, beta and tStatistic are binary64 diagnostics rounded to 12, 12, 12 and 6 places; halfLifeDates to 6 places.'},
        'missingValues': {
            'returns': 'A null returnSincePrior is an unavailable return. An asset missing, inactive or null anywhere in its lookback window is excluded from that formation, never imputed.',
            'groups': 'Groups with fewer than minimumGroupSize eligible assets are skipped. A group that cannot be dollar neutral (no long or no borrowable short) is dropped and flagged no_neutral_pair; unborrowable shorts are excluded and flagged.',
            'delistings': 'A delisted asset needs its delisting return; it is booked once, the position moves to cash, and the asset cannot reappear. A held asset with a missing next return is an error (HELD_RETURN_MISSING).',
            'diagnostics': 'rankIc is null with fewer than 3 realised assets or tied-out ranks. Half-life is flagged with a null value when observations are insufficient, levels are degenerate or the declared t-statistic threshold is not met.'},
        'permittedUse': ['Caller-authorized offline research simulation only. No order, routing, trading recommendation, borrow locate or market-data rights; outputs are labelled research_simulation_no_orders.'],
        'limitations': [
            'Returns, groups, borrowability and factor loadings are caller-declared; no point-in-time universe, corporate-action, currency or borrow provenance is verified.',
            'Linear turnover cost and a flat per-date borrow fee only: no market impact, borrow recall, short rebate, margin or capacity.',
            'Factor exposure covers only supplied loadings; omitted factors are unmeasured. Half-life is a flagged diagnostic, not a stationarity proof.',
            'The registered GF-M52-NESTED attempt 1 passes mechanical criteria on four synthetic panels and is not admitted; the full GF-M52 experiment stays not_run. This declaration claims no performance.',
            'reversion_cost_sensitivity (cross-sectional-reversion-sensitivity-1.0.0) is a separate entry with its own version and is not covered here.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces policies, date order, asset ids and statuses, delisting rules, return floor of -1, integer ranges, factor limits, fold index order and the negative t-statistic threshold.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer; a non-positive research equity curve is refused (RESEARCH_EQUITY_EXHAUSTED).'],
        'evidence': {
            'independentInputs': pin(QUANT / 'tests/cross-sectional-reversion-fixtures.json'),
            'protocol': pin(PLATFORM / 'evaluation/protocols/gfm52-nested-replay-v1.json'),
            'finalAttempt': pin(results / 'attempt-1.json'),
            'finalOutcome': 'passed_mechanical_criteria', 'population': 'synthetic', 'productAvailability': 'planned',
            'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    fixtures = json.loads((QUANT / 'tests/cross-sectional-reversion-fixtures.json').read_text())
    c = copy.deepcopy(fixtures['cases'][1]['input'])
    c['halfLife'] = {'minimumObservations': 10, 'tStatisticThreshold': '-2'}
    c['walkForward'] = {'candidates': [{'lookbackDates': 1, 'holdingDates': 1}],
                        'folds': [{'id': 'fold-1', 'trainEndIndex': 2, 'testEndIndex': 3}]}
    example = {'scope': 'Observed public synthetic interface example from a hand-checked fixture, not an independent oracle, authorized run or trading signal.',
               'input': c, 'output': cross_sectional_reversion(c)}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
