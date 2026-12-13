"""Explicit contract for the unchanged carry-trade-1.0.0 producer (GF-M56); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.carry_trade import BASIS, VERSION, carry_trade  # noqa: E402


def obj(p):
    return {'type': 'object', 'additionalProperties': False, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=16):
    return {'type': 'array', 'items': s, 'minItems': lo, 'maxItems': hi}


DEC = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
AMOUNT = {'type': 'string', 'pattern': r'^(0|[1-9][0-9]{0,15})(\.[0-9]{1,6})?$'}
MINOR = {'type': 'string', 'pattern': '^-?[0-9]+$'}
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DATE = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
INT = lambda lo, hi: {'type': 'integer', 'minimum': lo, 'maximum': hi}  # noqa: E731
NUM = {'type': 'number'}
NONNEG = {'type': 'number', 'minimum': 0}
RATIO = obj({'numerator': MINOR, 'denominator': {'type': 'string', 'pattern': '^[1-9][0-9]*$'}})
DAYCOUNT = {'enum': sorted(BASIS)}


def build():
    inputs = obj({
        'pair': obj({'base': ID, 'quote': ID}),
        'dayCounts': obj({'base': DAYCOUNT, 'quote': DAYCOUNT}),
        'quote': obj({'asOf': DATE, 'quotedOn': DATE, 'maturity': DATE, 'spot': DEC, 'forwardOutright': DEC, 'baseRate': DEC,
                      'quoteRate': DEC, 'maxQuoteAgeDays': INT(0, 30), 'maxBasisBps': DEC}),
        'position': obj({'baseNotional': AMOUNT, 'capitalQuote': AMOUNT, 'maxLeverage': DEC, 'hedged': {'type': 'boolean'},
                         'hedgeCostBps': DEC, 'entryCostBps': DEC, 'exitCostBps': DEC}),
        'marks': arr(obj({'date': DATE, 'spot': DEC, 'baseRate': DEC, 'quoteRate': DEC}), 1, 2000),
        'scenarios': arr(obj({'id': ID, 'spotMove': DEC, 'baseRateShiftBps': DEC, 'quoteRateShiftBps': DEC, 'volatilityMultiplier': DEC}), 1, 20),
        'risk': obj({'annualVolatility': DEC, 'tailZ': DEC}),
        'minorDigits': INT(0, 6),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M56'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    common = meta | {
        'assetFamily': {'const': 'fx_forward_carry'},
        'pair': {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}/[A-Za-z0-9_.:-]{1,128}$'},
        'units': obj({'spot': {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}_per_[A-Za-z0-9_.:-]{1,128}$'}, 'amounts': ID,
                      'rates': {'const': 'annual_simple_fraction'}, 'carry': {'const': 'basis_points_of_quote_notional'},
                      'returns': {'const': 'fraction_of_capital'}}),
        'horizon': obj({'start': DATE, 'end': DATE, 'baseYearFraction': RATIO, 'quoteYearFraction': RATIO}),
        'roundingPolicy': {'type': 'string', 'pattern': '^exact_rational_internal; posted_[A-Za-z0-9_.:-]{1,128}_minor_half_even_[0-6]_digits$'},
        'permittedUse': {'const': 'research_signal_and_risk_only_not_execution'},
        'quoteAgeDays': INT(0, 100000), 'leverage': {'type': 'number', 'exclusiveMinimum': 0}}
    daily = obj({'date': DATE, 'spot': {'type': 'number', 'exclusiveMinimum': 0}, 'accruedCarry': NUM, 'fundingCost': NUM,
                 'markToMarket': NUM, 'pnl': NUM})
    scenario = obj({'id': ID, 'carry': NUM, 'markToMarket': NUM, 'netPnl': NUM, 'netReturn': NUM, 'tailLossAtDeclaredZ': NONNEG,
                    'netPnlMinor': MINOR})
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(common | {'computationStatus': {'const': 'unavailable_stale_quote'}, 'result': {'type': 'null'}}),
        obj(common | {'computationStatus': {'const': 'infeasible_leverage'}, 'maxLeverage': {'type': 'number', 'exclusiveMinimum': 0},
                      'result': {'type': 'null'}}),
        obj(common | {
            'computationStatus': {'const': 'computed_provisional'},
            'cip': obj({'theoreticalForward': NUM, 'quotedForward': NUM, 'basisBps': NUM, 'withinTolerance': {'type': 'boolean'}}),
            'expected': obj({'forwardImpliedCarryBps': NUM, 'annualisedCarryBps': NUM, 'carryQuote': NUM, 'volatilityAdjustedCarry': NUM}),
            'realised': obj({'accruedCarry': NUM, 'fundingCost': NUM, 'markToMarket': NUM, 'entryCost': NONNEG, 'exitCost': NONNEG,
                             'totalNetPnl': NUM, 'totalNetPnlMinor': MINOR, 'totalNetReturn': NUM, 'maxDrawdown': NONNEG,
                             'decompositionResidual': RATIO, 'daily': arr(daily, 1, 2000)}),
            'hedged': obj({'requested': {'type': 'boolean'}, 'netPnl': NUM, 'hedgeCost': NONNEG,
                           'note': {'const': 'locks quoted forward; residual equals CIP basis less costs'}}),
            'scenarios': arr(scenario, 1, 20),
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/carry_trade.py'
    studies = QUANT / 'tests/reference_studies'
    results = PLATFORM / 'evaluation/results/gfm56-carry-paper'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-carry-trade-optimizer', 'experimentId': 'GF-M56',
        'issue': 168,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'carry-trade-1_0_0', 'module': 'gefi_quant.carry_trade',
                                     'entry': 'gefi_quant.carry_trade.carry_trade',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'single_fx_forward_carry_position_supplied_quotes_and_marks_accrual_cip_check_paper_stress_no_orders',
        'units': {
            'spot': 'Spot and forward are quote-currency units per one base-currency unit (units.spot = <QUOTE>_per_<BASE>); the position is a base-currency deposit funded by a quote-currency loan.',
            'amounts': 'All P&L, carry, funding, cost, drawdown and tail amounts are in quote-currency major units (units.amounts); *Minor strings are posted minor units.',
            'rates': 'Rates are annual simple fractions (units.rates); cost and basis inputs are basis points of quote notional; spotMove is a fraction.',
            'returns': 'netReturn and totalNetReturn are fractions of capitalQuote (units.returns).',
            'dayCounts': 'Year fractions use ACT/360 or ACT/365F per currency and are reported as exact ratios in horizon.'},
        'horizon': {
            'window': 'From quote.asOf to quote.maturity (maturity > asOf; quotedOn <= asOf). Marks are strictly increasing dates in (asOf, maturity].',
            'accrual': 'Each mark interval (prev, d] accrues at the rates fixed at the interval start (the quote rates for the first interval, then the previous mark\'s rates).',
            'drawdown': 'realised.maxDrawdown is the largest running peak minus later trough of cumulative unhedged P&L, in quote major units, over the path [0, mark 1, ..., mark N]. The entry debit is netted into mark 1 and the exit debit is excluded. It is NOT the protocol\'s all-in path (start 0, immediate entry debit, marks, final exit debit). The GF-M56 paper attempt reports that path separately as allInDrawdownQuote with drawdownScopeGapQuote and does not overwrite this field.',
            'hedged': 'hedged.netPnl is a static entry illustration: deposit plus interest sold at the quoted outright less the quote loan with interest, the hedge fee and the entry cost. It is not a realised floating-funding comparator.',
            'scenarios': 'Each scenario is an instantaneous shock to the maturity spot and parallel rate shifts over the full horizon. tailLossAtDeclaredZ is quote notional x annualVolatility x sqrt(quote year fraction) x volatilityMultiplier x tailZ, a sensitivity rather than a forecast.',
            'bounds': '1..2000 marks, 1..20 scenarios, rates in [-0.1, 1], maxQuoteAgeDays 0..30, minorDigits 0..6. No network calls.'},
        'rounding': {
            'internal': 'Accrual, funding, mark-to-market, costs, hedged and scenario P&L are exact rationals; decompositionResidual is the exact rational residual of the currency-conversion identity (0 when it holds).',
            'posted': 'totalNetPnlMinor and netPnlMinor are rounded half-even to minorDigits quote minor units (roundingPolicy).',
            'binary64': 'Every other reported number is the binary64 conversion of its exact value; the volatility tail and volatilityAdjustedCarry are computed in binary64.'},
        'missingValues': {
            'staleQuote': 'If asOf - quotedOn exceeds maxQuoteAgeDays the status is unavailable_stale_quote and result is null; staleness is checked before leverage.',
            'leverage': 'If baseNotional x spot / capitalQuote exceeds maxLeverage the status is infeasible_leverage and result is null.',
            'inputs': 'Missing or extra fields, same-currency pairs, unknown day counts, non-positive spot, forward or volatility, negative costs, out-of-range rates and out-of-window marks are errors (NumericalError), never filled.'},
        'permittedUse': ['Caller-authorized offline research signal and risk evaluation only (permittedUse research_signal_and_risk_only_not_execution). No order, hedge execution, market-data or advice rights.'],
        'limitations': [
            'One FX forward carry position; bond, futures and multi-currency basket carry are not covered.',
            'Quotes, marks and rates are caller-supplied; no market-data or point-in-time provenance is verified.',
            'No margin calls, liquidation, idle-capital interest, intraday path, slippage or market impact.',
            'realised.maxDrawdown omits the separate entry-debit step and the exit debit; consumers needing the all-in drawdown must use the paper study\'s reported value.',
            'The registered GF-M56 carry paper attempt 1 passes six mechanical criteria on synthetic inputs and is not admitted; the full GF-M56 experiment stays not_run. This declaration claims no performance.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces identifiers, distinct currencies, day-count conventions, quote and mark dates, positive spot/forward/leverage/volatility/tailZ, rate range [-0.1, 1], non-negative costs, spotMove > -1 and amounts in (0, 1e15].',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer; amounts to 16 integer and 6 fractional digits.'],
        'evidence': {
            'independentInputs': pin(studies / 'carry-trade-2026-12-04-inputs.json'),
            'archivedObservations': pin(studies / 'carry-trade-2026-12-04-observed.json'),
            'protocol': pin(PLATFORM / 'evaluation/protocols/gfm56-carry-paper-v1.json'),
            'finalAttempt': pin(results / 'attempt-1.json'),
            'finalOutcome': 'passed_mechanical_criteria', 'population': 'synthetic', 'productAvailability': 'planned',
            'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    study = json.loads((studies / 'carry-trade-2026-12-04-inputs.json').read_text())
    c = copy.deepcopy(next(case['input'] for case in study['cases'] if case['id'] == 'aud_jpy_two_marks'))
    example = {'scope': 'Observed public synthetic interface example from the frozen reference study, not an independent oracle, authorized run or trading signal.',
               'input': c, 'output': carry_trade(copy.deepcopy(c))}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
