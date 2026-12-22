"""Exact research readback from dated, long-only paper valuation snapshots."""
from fractions import Fraction
from math import prod

from gefi_quant.cash import NumericalError, amount, checked, day, format_money, round_even
from gefi_quant.dated_returns import dated_irr
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import fields, identity, nonnegative, ratio

VERSION = 'paper-attribution-reference-1.0.0'
EFFECTS = ('allocation', 'selection', 'interaction')


def _side(periods, label):
    parsed = []
    for i, period in enumerate(rows(periods, label, 100, 1)):
        path = f'{label}.{i}'
        fields(period, 'start end snapshotId openingBoundaryFlowMinor groups', path)
        start, end = day(period['start'], f'{path}.start'), day(period['end'], f'{path}.end')
        if start >= end:
            raise NumericalError('PERIOD_ORDER', path)
        snapshot = identity(period['snapshotId'], f'{path}.snapshotId')
        flow = amount(period['openingBoundaryFlowMinor'], f'{path}.openingBoundaryFlowMinor')
        if (not parsed or label == 'benchmark') and flow:
            raise NumericalError('BOUNDARY_FLOW_NOT_SUPPORTED', path)
        groups = {}
        for j, group in enumerate(rows(period['groups'], f'{path}.groups', 100, 1)):
            field = f'{path}.groups.{j}'
            fields(group, 'id openingMinor closingMinor', field)
            key = identity(group['id'], f'{field}.id')
            if key in groups:
                raise NumericalError('DUPLICATE_ATTRIBUTION_GROUP', f'{field}.id')
            opening = nonnegative(group['openingMinor'], f'{field}.openingMinor')
            closing = nonnegative(group['closingMinor'], f'{field}.closingMinor')
            if opening == 0:
                raise NumericalError('GROUP_RETURN_WITHOUT_OPENING_VALUE', f'{field}.openingMinor')
            groups[key] = opening, closing
        opening = checked(sum(a for a, _ in groups.values()), f'{path}.openingMinor')
        closing = checked(sum(b for _, b in groups.values()), f'{path}.closingMinor')
        if parsed:
            prev = parsed[-1]
            if start < prev['end'] or (label == 'portfolio' and start != prev['end']):
                raise NumericalError('PERIOD_ORDER', path)
            if start == prev['end'] and opening != prev['closing'] + flow:
                raise NumericalError('OPENING_VALUE_NOT_RECONCILED', path)
            if prev['closing'] == 0:
                raise NumericalError('POST_EXHAUSTION_PERIOD', path)
        parsed.append({'start': start, 'end': end, 'snapshot': snapshot, 'flow': flow,
                       'opening': opening, 'closing': closing, 'return': Fraction(closing, opening) - 1,
                       'groups': groups})
    return parsed


def _bps_2dp(value):
    hundredths = round_even(value.numerator * 1_000_000, value.denominator)
    whole, fraction = divmod(abs(hundredths), 100)
    sign = '-' if hundredths < 0 else ''
    return f'{sign}{whole}.{fraction:02}', hundredths


def _effects(portfolio, benchmark, prior_portfolio_wealth, later_benchmark_wealth):
    results = {}
    for key, (p_open, p_close) in sorted(portfolio['groups'].items()):
        b_open, b_close = benchmark['groups'][key]
        wp, wb = Fraction(p_open, portfolio['opening']), Fraction(b_open, benchmark['opening'])
        rp, rb = Fraction(p_close, p_open) - 1, Fraction(b_close, b_open) - 1
        factor = prior_portfolio_wealth * later_benchmark_wealth
        results[key] = {
            'allocation': (wp - wb) * (rb - benchmark['return']) * factor,
            'selection': wb * (rp - rb) * factor,
            'interaction': (wp - wb) * (rp - rb) * factor,
        }
    return results


def read_paper_performance(config):
    """Attribute only aligned, fully priced, user-supplied valuation periods."""
    fields(config, 'currency minorDigits portfolio benchmark', 'paperPerformance')
    format_money('0', config['currency'], config['minorDigits'])
    portfolio = _side(config['portfolio'], 'portfolio')
    benchmark_input = rows(config['benchmark'], 'benchmark', 100)
    benchmark = _side(benchmark_input, 'benchmark') if benchmark_input else []
    asset_wealth = prod(1 + p['return'] for p in portfolio)
    withdrawal_sign_cash = {p['start']: -p['flow'] for p in portfolio}
    withdrawal_sign_cash[portfolio[0]['start']] = -portfolio[0]['opening']
    withdrawal_sign_cash[portfolio[-1]['end']] = portfolio[-1]['closing']
    result = {'modelVersion': VERSION, 'scope': 'paper_research', 'currency': config['currency'],
              'minorDigits': config['minorDigits'], 'portfolioTimeWeightedReturn': ratio(asset_wealth - 1),
              'investorMoneyWeightedAct365f': dated_irr(withdrawal_sign_cash)}
    portfolio_dates = [(p['start'], p['end']) for p in portfolio]
    benchmark_dates = [(b['start'], b['end']) for b in benchmark]
    if portfolio_dates != benchmark_dates:
        return {**result, 'benchmarkTimeWeightedReturn': None,
                'attribution': {'status': 'unavailable', 'reason': 'BENCHMARK_PERIODS_MISMATCH'}}
    bench_wealth = prod(1 + b['return'] for b in benchmark)
    result['benchmarkTimeWeightedReturn'] = ratio(bench_wealth - 1)
    if any(p['groups'].keys() != b['groups'].keys() for p, b in zip(portfolio, benchmark, strict=True)):
        return {**result, 'attribution': {'status': 'unavailable', 'reason': 'BENCHMARK_GROUPS_MISMATCH'}}

    # Difference-of-products linker. Each period gets portfolio wealth before
    # it and benchmark wealth after it, so the linked active effects telescope.
    benchmark_suffix = [Fraction(1)]
    for b in reversed(benchmark):
        benchmark_suffix.append(benchmark_suffix[-1] * (1 + b['return']))
    prior_wealth = Fraction(1)
    linked, periods, rounded_total = Fraction(0), [], 0
    for i, (p, b) in enumerate(zip(portfolio, benchmark, strict=True)):
        groups = []
        for group, effects in _effects(p, b, prior_wealth, benchmark_suffix[-i - 2]).items():
            linked += sum(effects.values())
            displayed = {}
            for key in EFFECTS:
                displayed[key], units = _bps_2dp(effects[key])
                rounded_total += units
            groups.append({'id': group, 'effects': {key: ratio(value) for key, value in effects.items()},
                           'displayBps': displayed})
        periods.append({'start': p['start'].isoformat(), 'end': p['end'].isoformat(),
                        'portfolioSnapshotId': p['snapshot'], 'benchmarkSnapshotId': b['snapshot'],
                        'groups': groups})
        prior_wealth *= 1 + p['return']
    active = asset_wealth - bench_wealth
    if linked != active:
        raise ArithmeticError('linked attribution failed to reconcile')
    active_display, active_units = _bps_2dp(active)
    residual, _ = _bps_2dp(Fraction(active_units - rounded_total, 1_000_000))
    return {**result, 'attribution': {'status': 'computed', 'method': 'brinson_fachler_difference_of_products',
                                      'activeReturn': ratio(active), 'activeReturnBps': active_display,
                                      'roundingResidualBps': residual, 'periods': periods}}
