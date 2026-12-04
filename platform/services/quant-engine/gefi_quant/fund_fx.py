"""GF-M40 dated currency conversion ahead of fund-performance-1.0.0.

Flows and residual values recorded in other currencies are converted into the
reporting currency with caller-supplied dated rates on the exact record date
(no interpolation, no carry of an earlier rate, no inverse quotes), rounded
half-even per amount with every rounding residual reported, and then passed to
the unchanged slice-1 engine. A missing rate makes the result unavailable.
"""

from __future__ import annotations

from datetime import date
from fractions import Fraction

from .fund_performance import fund_performance
from .reference_common import (
    NumericalError, blocked, checked, day, decimal, fields, format_money, identity,
    metadata, ratio, round_even,
)

VERSION = 'fund-fx-1.0.0'
QUOTE_CONVENTION = 'reporting_major_per_source_major'
RESIDUAL_RATE_DATES = ('as_of_date', 'mark_date')
MAX_RATES = 20000
MAX_CURRENCIES = 50
PERFORMANCE_FIELDS = 'currency minorDigits asOfDate maxMarkAgeDays stalePolicy markPolicy gross net'
SERIES_FIELDS = 'basis residualValueMinor residualCurrency markDate flows'
FLOW_FIELDS = 'id date contributionMinor distributionMinor currency'


def _currencies(declared: dict, reporting: str) -> dict:
    """Validate {currency: minorDigits} for every non-reporting currency."""
    if not isinstance(declared, dict) or len(declared) > MAX_CURRENCIES:
        raise NumericalError('FX_CURRENCY_LIMIT', 'sourceCurrencies')
    for code, digits in declared.items():
        format_money('0', code, digits)
        if code == reporting:
            raise NumericalError('FX_REPORTING_CURRENCY', 'sourceCurrencies')
    return declared


def _rates(fx: dict, digits: dict, reporting: str, asof: date) -> tuple[dict, dict]:
    """Validate the rate table; return {(currency, date): (Fraction, text)} and a summary."""
    fields(fx, 'sourceId quoteConvention rates', 'fx')
    identity(fx['sourceId'], 'fx.sourceId')
    if fx['quoteConvention'] != QUOTE_CONVENTION:
        raise NumericalError('FX_QUOTE_CONVENTION', 'fx.quoteConvention')
    rows = fx['rates']
    if not isinstance(rows, list) or len(rows) > MAX_RATES:
        raise NumericalError('FX_RATE_LIMIT', 'fx.rates')
    table, ignored = {}, []
    for row in rows:
        fields(row, 'currency date rate', 'fxRate')
        if row['currency'] not in digits:
            if row['currency'] == reporting:
                raise NumericalError('FX_REPORTING_CURRENCY', 'fxRate.currency')
            raise NumericalError('FX_CURRENCY_UNDECLARED', 'fxRate.currency')
        when = day(row['date'], 'fxRate.date')
        rate = decimal(row['rate'], 'fxRate.rate')
        if rate <= 0:
            raise NumericalError('NONPOSITIVE_FX_RATE', 'fxRate.rate')
        key = (row['currency'], when)
        if key in table or key in ignored:
            raise NumericalError('DUPLICATE_FX_RATE', 'fxRate')
        if when > asof:
            ignored.append(key)
        else:
            table[key] = (rate, row['rate'])
    summary = {
        'sourceId': fx['sourceId'], 'quoteConvention': QUOTE_CONVENTION,
        'ratesSupplied': len(rows), 'ratesThroughAsOf': len(table),
        'ignoredAfterAsOf': [{'currency': c, 'date': d.isoformat()} for c, d in sorted(ignored)],
    }
    return table, summary


def _amount(minor: int, rate: Fraction, scale: Fraction) -> tuple[dict, Fraction, int]:
    """Exact converted minor units, half-even rounded value and its residual."""
    exact = minor * rate * scale
    rounded = checked(round_even(exact.numerator, exact.denominator), 'convertedMinor')
    return ({'sourceMinor': str(minor), 'exactMinor': ratio(exact), 'roundedMinor': str(rounded),
             'roundingResidualMinor': ratio(rounded - exact),
             'nonzeroRoundedToZero': minor > 0 and rounded == 0}, exact, rounded)


def _series(series: dict, reporting: str, rep_digits: int, digits: dict,
            table: dict, asof: date, residual_rule: str) -> dict:
    """Coverage, per-record conversion and exact totals for one series."""
    def lookup(currency, when):
        if currency == reporting:
            return Fraction(1), None, Fraction(1)
        scale = Fraction(10) ** (rep_digits - digits[currency])
        rate = table.get((currency, when))
        return (rate[0], rate[1], scale) if rate else (None, None, scale)

    mark = day(series['markDate'], 'markDate')
    residual_date = asof if residual_rule == 'as_of_date' else mark
    items = [(f['id'], f['currency'], day(f['date'], 'date'), int(f['contributionMinor']),
              int(f['distributionMinor'])) for f in series['flows']]
    keys = {(cur, when) for _, cur, when, _, _ in items if cur != reporting}
    if series['residualCurrency'] != reporting:
        keys.add((series['residualCurrency'], residual_date))
    missing = sorted(k for k in keys if k not in table)
    as_rows = lambda ks: [{'currency': c, 'date': d.isoformat()} for c, d in sorted(ks)]
    coverage = {'requiredRates': as_rows(keys), 'requiredRateCount': len(keys),
                'coveredRateCount': len(keys) - len(missing), 'missingRates': as_rows(missing),
                'status': 'complete' if not missing else 'incomplete',
                'alignmentRule': 'exact_record_date_no_interpolation_no_inverse'}
    out = {'basis': series['basis'], 'rateCoverage': coverage}
    if missing:
        return {**out, 'status': 'unavailable_missing_fx_rate', 'records': None,
                'residualValue': None, 'totals': None, 'converted': None}
    records, residuals, zeroed, flows = [], [], [], []
    paid = dist = Fraction(0)
    for ident, cur, when, contribution, distribution in items:
        rate, text, scale = lookup(cur, when)
        c_row, c_exact, c_round = _amount(contribution, rate, scale)
        d_row, d_exact, d_round = _amount(distribution, rate, scale)
        paid, dist = paid + c_exact, dist + d_exact
        residuals += [c_round - c_exact, d_round - d_exact]
        zeroed += [ident] if c_row['nonzeroRoundedToZero'] or d_row['nonzeroRoundedToZero'] else []
        records.append({'id': ident, 'currency': cur, 'date': when.isoformat(),
                        'rateDate': None if text is None else when.isoformat(), 'rate': text,
                        'contribution': c_row, 'distribution': d_row})
        flows.append({'id': ident, 'date': when.isoformat(), 'contributionMinor': str(c_round),
                      'distributionMinor': str(d_round), 'currency': reporting})
    rate, text, scale = lookup(series['residualCurrency'], residual_date)
    nav_row, nav_exact, nav_round = _amount(int(series['residualValueMinor']), rate, scale)
    residuals.append(nav_round - nav_exact)
    zeroed += ['residualValue'] if nav_row['nonzeroRoundedToZero'] else []
    residual_value = {'currency': series['residualCurrency'], 'markDate': mark.isoformat(),
                      'rateDate': None if text is None else residual_date.isoformat(),
                      'rate': text, 'value': nav_row}
    totals = {'exactPaidInMinor': ratio(paid), 'exactDistributedMinor': ratio(dist),
              'exactResidualValueMinor': ratio(nav_exact),
              'roundingResidualTotalMinor': ratio(sum(residuals, Fraction(0))),
              'maxAbsRoundingResidualMinor': ratio(max(abs(r) for r in residuals)),
              'nonzeroRoundedToZero': zeroed}
    converted = {'basis': series['basis'], 'residualValueMinor': str(nav_round),
                 'markDate': series['markDate'], 'flows': flows}
    return {**out, 'status': 'converted', 'records': records, 'residualValue': residual_value,
            'totals': totals, 'converted': converted, '_exact': (paid, dist, nav_exact)}


def _rounding_effect(exact: tuple, reported: dict) -> dict:
    """Compare ratios from unrounded converted amounts with slice-1 reported ratios."""
    paid, dist, nav = exact
    effect = {}
    for key, numerator in (('dpi', dist), ('rvpi', nav), ('tvpi', dist + nav)):
        if paid == 0 or reported[key]['status'] != 'finite':
            reason = 'zero_paid_in' if paid == 0 else 'paid_in_rounded_to_zero'
            effect[key] = {'status': 'not_comparable', 'reason': reason, 'unroundedExact': None,
                           'reported': None, 'delta': None}
            continue
        shown = Fraction(int(reported[key]['numerator']), int(reported[key]['denominator']))
        value = numerator / paid
        effect[key] = {'status': 'compared', 'unroundedExact': ratio(value),
                       'reported': ratio(shown), 'delta': ratio(shown - value)}
    return effect


def fund_performance_fx(c: dict) -> dict:
    """Entry point: {performance, sourceCurrencies, fx, conversionPolicy, requestedAssurance}."""
    fields(c, 'performance sourceCurrencies fx conversionPolicy requestedAssurance', 'fundFx')
    meta = metadata(c, 'GF-M40', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    perf = c['performance']
    fields(perf, PERFORMANCE_FIELDS, 'performance')
    reporting, rep_digits = perf['currency'], perf['minorDigits']
    format_money('0', reporting, rep_digits)
    asof = day(perf['asOfDate'], 'asOfDate')
    policy = c['conversionPolicy']
    fields(policy, 'flowRateDate residualRateDate rounding', 'conversionPolicy')
    if (policy['flowRateDate'] != 'flow_date' or policy['rounding'] != 'half_even_per_amount'
            or policy['residualRateDate'] not in RESIDUAL_RATE_DATES):
        raise NumericalError('FX_CONVERSION_POLICY', 'conversionPolicy')
    digits = _currencies(c['sourceCurrencies'], reporting)
    table, fx_summary = _rates(c['fx'], digits, reporting, asof)
    allowed = set(digits) | {reporting}
    shadow = {k: v for k, v in perf.items() if k not in ('gross', 'net')}
    for name in ('gross', 'net'):
        series = perf[name]
        fields(series, SERIES_FIELDS, name)
        if series['residualCurrency'] not in allowed:
            raise NumericalError('FX_CURRENCY_UNDECLARED', name + '.residualCurrency')
        if not isinstance(series['flows'], list) or len(series['flows']) > 1000:
            raise NumericalError('FLOW_LIMIT', name)
        for f in series['flows']:
            fields(f, FLOW_FIELDS, 'flow')
            if f['currency'] not in allowed:
                raise NumericalError('FX_CURRENCY_UNDECLARED', name + '.flow.currency')
        shadow[name] = {'basis': series['basis'], 'residualValueMinor': series['residualValueMinor'],
                        'markDate': series['markDate'],
                        'flows': [{**f, 'currency': reporting} for f in series['flows']]}
    # Slice 1 validates ids, amounts, dates, bases and mark policy on source amounts
    # first, so invalid records raise even when a missing rate stops the conversion.
    fund_performance(shadow)
    outputs = {name: _series(perf[name], reporting, rep_digits, digits, table, asof,
                             policy['residualRateDate']) for name in ('gross', 'net')}
    available = all(o['status'] == 'converted' for o in outputs.values())
    converted_config = performance = None
    if available:
        converted_config = {**{k: v for k, v in perf.items() if k not in ('gross', 'net')},
                            'gross': outputs['gross']['converted'],
                            'net': outputs['net']['converted']}
        performance = fund_performance(converted_config)
    for name, out in outputs.items():
        exact = out.pop('_exact', None)
        out.pop('converted')
        out['ratioRoundingEffect'] = (_rounding_effect(exact, performance[name])
                                      if performance else None)
    return {
        **meta,
        'computationStatus': 'computed_provisional' if available else 'unavailable_missing_fx_rate',
        'reportingCurrency': reporting, 'reportingMinorDigits': rep_digits,
        'asOfDate': asof.isoformat(), 'sourceCurrencies': dict(sorted(digits.items())),
        'conversionPolicy': dict(policy), 'fx': fx_summary, **outputs,
        'convertedPerformanceConfig': converted_config,
        'fundPerformance': performance,
        'conversionDefinition': ('reportingMinor = sourceMinor * rate * 10**(reportingDigits'
                                 ' - sourceDigits); rounded half-even per amount'),
        'units': {
            'rate': 'reporting_currency_major_per_source_currency_major_decimal',
            'sourceMinor': 'source_currency_minor_units_int64',
            'exactMinor': 'reporting_currency_minor_units_exact_fraction',
            'roundedMinor': 'reporting_currency_minor_units_int64',
            'roundingResidualMinor': 'reporting_minor_units_rounded_minus_exact',
            'ratios': 'ratio_exact_fraction',
        },
    }
