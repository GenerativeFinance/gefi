"""GF-M33 follow-up: gross-to-net LP bridge from recorded fee/carry entries, plus experiment outputs.

Wraps the unchanged ``vc-portfolio-1.0.0`` reconciliation and embeds its complete output under
``gross``. Nothing here changes its cash, NAV, gross metrics or receipts. Fee, expense and carry
amounts are only ever read from dated, sourced ledger entries; nothing is computed from an LPA.

Declared bridge (``recorded_entries_lp_perspective_v1``), all exact minor units of fund currency:
  net paid-in      = gross LP paid-in + management fees + fund expenses
                     (recorded as paid by LPs in addition to the slice-1 investment ledger)
  net distributions = gross LP distributions - carried interest + carry clawback
                     (carry is withheld from LP distributions; clawback is returned to LPs)
  net NAV          = gross fund NAV (slice-1 fund cash excludes fees, so NAV is unchanged)
"""
from fractions import Fraction as F
from .reference_common import fields, identity, nonnegative, ratio, metadata, blocked, day, integer, NumericalError
from .vc_portfolio import vc_portfolio

VERSION = 'vc-portfolio-net-1.0.0'
BRIDGE_POLICY = 'recorded_entries_lp_perspective_v1'
FEE_KINDS = ('management_fee', 'fund_expense', 'carried_interest', 'carry_clawback')
EFFECTS = {'management_fee': 'increase_net_paid_in', 'fund_expense': 'increase_net_paid_in',
           'carried_interest': 'decrease_net_distributions', 'carry_clawback': 'increase_net_distributions'}
CASH_KINDS = ('invest', 'sell', 'dividend')
UNITS = {'amounts': 'integer_minor_units_of_portfolio_currency', 'multiples': 'exact_ratio_times_paid_in',
         'shares': 'exact_ratio_fraction_0_to_1', 'bridgeComponents': 'exact_ratio_tvpi_multiple',
         'dates': 'ISO_8601_calendar_date', 'markAge': 'calendar_days'}


def _fee_ledger(entries, currency, start, asof):
    """Validate recorded fee/carry entries; return totals by kind and a sorted trace."""
    if not isinstance(entries, list) or len(entries) > 2000:
        raise NumericalError('FEE_LEDGER_LIMIT', 'feeLedger')
    totals = {kind: 0 for kind in FEE_KINDS}
    seen, trace = set(), []
    for e in entries:
        fields(e, 'id date kind amountMinor currency sourceRef', 'feeLedger.entry')
        entry_id = identity(e['id'], 'feeLedger.id')
        if entry_id in seen:
            raise NumericalError('DUPLICATE_FEE_ENTRY', 'feeLedger.id')
        seen.add(entry_id)
        when = day(e['date'], 'feeLedger.date')
        if when > asof:
            raise NumericalError('LOOK_AHEAD', 'feeLedger.date')
        if when < start:
            raise NumericalError('FEE_BEFORE_START', 'feeLedger.date')
        if e['kind'] not in FEE_KINDS:
            raise NumericalError('FEE_KIND', 'feeLedger.kind')
        if e['currency'] != currency:
            raise NumericalError('FEE_CURRENCY_MISMATCH', 'feeLedger.currency')
        identity(e['sourceRef'], 'feeLedger.sourceRef')
        value = nonnegative(e['amountMinor'], 'feeLedger.amountMinor')
        totals[e['kind']] += value
        trace.append({'id': entry_id, 'date': e['date'], 'kind': e['kind'], 'amountMinor': str(value),
                      'sourceRef': e['sourceRef'], 'effect': EFFECTS[e['kind']]})
    trace.sort(key=lambda row: (row['date'], row['id']))
    return totals, trace


def _benchmark(b):
    """Comparability flags only; no peer statistic is ever produced in this version."""
    fields(b, 'cohortId vintage valuationPolicy dataPermission', 'benchmark')
    flags = []
    if b['cohortId'] is None:
        flags.append('cohort_missing')
    else:
        identity(b['cohortId'], 'benchmark.cohortId')
    if b['vintage'] is None:
        flags.append('vintage_missing')
    else:
        integer(b['vintage'], 1900, 9999, 'benchmark.vintage')
    if b['valuationPolicy'] is None:
        flags.append('valuation_policy_missing')
    else:
        identity(b['valuationPolicy'], 'benchmark.valuationPolicy')
    if b['dataPermission'] not in ('approved', 'none', None):
        raise NumericalError('BENCHMARK_PERMISSION', 'benchmark.dataPermission')
    if b['dataPermission'] is None:
        flags.append('data_permission_missing')
    elif b['dataPermission'] == 'none':
        flags.append('data_permission_not_approved')
    return {'status': 'comparable_flags_only_no_peer_statistics' if not flags else 'unavailable_no_approved_cohort',
            'flags': flags, 'cohortId': b['cohortId'], 'vintage': b['vintage'],
            'valuationPolicy': b['valuationPolicy'], 'dataPermission': b['dataPermission'],
            'peerStatistics': None}


def _multiples(paid, distributed, nav):
    if not paid:
        return {'status': 'unavailable_zero_paid_in', 'dpi': None, 'rvpi': None, 'tvpi': None,
                'decompositionResidual': None}
    dpi, rvpi, tvpi = F(distributed, paid), F(nav, paid), F(distributed + nav, paid)
    return {'status': 'computed_provisional', 'dpi': ratio(dpi), 'rvpi': ratio(rvpi), 'tvpi': ratio(tvpi),
            'decompositionResidual': ratio(dpi + rvpi - tvpi)}


def _coverage(portfolio, positions):
    """A position's cash-flow record is complete when it has at least one invest event and every
    cash-bearing event (invest, sell, dividend) carries a positive base-currency amount."""
    rows = []
    for source, out in zip(portfolio['positions'], positions):
        reasons = [] if any(e['kind'] == 'invest' for e in source['events']) else ['no_invest_event']
        for e, t in zip(source['events'], out['trace']):
            if e['kind'] in CASH_KINDS and int(t['baseAmountMinor']) == 0:
                reasons.append('zero_amount_' + e['kind'] + ':' + t['eventId'])
        rows.append({'positionId': out['id'], 'complete': not reasons, 'reasons': reasons})
    complete = sum(r['complete'] for r in rows)
    return {'rule': 'invest_present_and_all_cash_events_positive',
            'status': 'computed' if rows else 'unavailable_no_positions',
            'completePositions': complete, 'positionCount': len(rows),
            'share': ratio(F(complete, len(rows))) if rows else None, 'positions': rows}


def vc_portfolio_net(c):
    fields(c, 'portfolio feeLedger benchmark requestedAssurance', 'vcPortfolioNet')
    meta = metadata(c, 'GF-M33', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    gross = vc_portfolio(c['portfolio'])
    portfolio = c['portfolio']
    start, asof = day(portfolio['startDate'], 'startDate'), day(portfolio['asOfDate'], 'asOfDate')
    totals, trace = _fee_ledger(c['feeLedger'], portfolio['currency'], start, asof)
    benchmark = _benchmark(c['benchmark'])

    # Gross LP amounts exactly as slice 1 defines them (opening cash counts as paid-in).
    paid = int(portfolio['openingCashMinor']) + sum(int(e['amountMinor']) for e in portfolio['fundingEvents'])
    distributed = sum(int(e['amountMinor']) for e in portfolio['lpDistributions'])
    nav = int(gross['fundNavMinor'])
    fees, expenses = totals['management_fee'], totals['fund_expense']
    carry, clawback = totals['carried_interest'], totals['carry_clawback']

    if clawback > carry:
        status = 'infeasible_clawback_exceeds_recorded_carry'
    elif carry - clawback > distributed:
        status = 'infeasible_net_carry_exceeds_gross_distributions'
    else:
        status = 'computed_provisional' if trace else 'computed_provisional_empty_fee_ledger'
    feasible = status.startswith('computed')
    net_paid = paid + fees + expenses
    net_dist = distributed - carry + clawback
    amounts = {'grossPaidInMinor': str(paid), 'grossDistributedMinor': str(distributed),
               'grossNavMinor': str(nav), 'managementFeesMinor': str(fees), 'fundExpensesMinor': str(expenses),
               'carriedInterestMinor': str(carry), 'carryClawbackMinor': str(clawback),
               'netPaidInMinor': str(net_paid) if feasible else None,
               'netDistributedMinor': str(net_dist) if feasible else None,
               'netNavMinor': str(nav) if feasible else None,
               'paidInResidualMinor': str(net_paid - paid - fees - expenses) if feasible else None,
               'distributedResidualMinor': str(net_dist - distributed + carry - clawback) if feasible else None}
    net = _multiples(net_paid, net_dist, nav) if feasible else {
        'status': 'not_applicable_' + status, 'dpi': None, 'rvpi': None, 'tvpi': None, 'decompositionResidual': None}

    # TVPI bridge: gross TVPI + fee + expense + carry + clawback components = net TVPI, residual exact 0.
    if not feasible:
        bridge = {'status': 'not_applicable_' + status, 'components': None, 'residual': None}
    elif not paid:  # gross TVPI undefined; net_paid >= paid, so this is the only zero case
        bridge = {'status': 'unavailable_zero_gross_paid_in', 'components': None, 'residual': None}
    else:
        value = distributed + nav
        components = {'managementFees': F(-value * fees, paid * net_paid),
                      'fundExpenses': F(-value * expenses, paid * net_paid),
                      'carriedInterest': F(-carry, net_paid), 'carryClawback': F(clawback, net_paid)}
        gross_tvpi, net_tvpi = F(value, paid), F(net_dist + nav, net_paid)
        bridge = {'status': 'computed_provisional', 'grossTvpi': ratio(gross_tvpi), 'netTvpi': ratio(net_tvpi),
                  'components': {k: ratio(v) for k, v in components.items()},
                  'residual': ratio(net_tvpi - gross_tvpi - sum(components.values()))}

    positions = gross['positions']
    stale = sum(p['stale'] for p in positions)
    return {
        **meta,
        'computationStatus': 'computed_provisional',
        'units': UNITS,
        'currency': portfolio['currency'],
        'asOfDate': portfolio['asOfDate'],
        'gross': gross,
        'bridgePolicy': BRIDGE_POLICY,
        'feeLedger': trace,
        'amounts': amounts,
        'netStatus': status,
        'netMetrics': {**net, 'irr': {'status': 'not_computed_in_this_version'}},
        'tvpiBridge': bridge,
        'cashFlowCoverage': _coverage(portfolio, positions),
        'staleMarks': {'maxMarkAgeDays': portfolio['maxMarkAgeDays'], 'stalePolicy': portfolio['stalePolicy'],
                       'stalePositions': stale, 'positionCount': len(positions),
                       'countShare': ratio(F(stale, len(positions))) if positions else None,
                       'holdingNavShare': gross['staleHoldingNavShare']},
        'metricResiduals': {'grossCashResidualMinor': gross['cashResidualMinor'],
                            'grossNavResidualMinor': gross['navResidualMinor'],
                            'grossTvpiResidual': gross['fundMetrics']['tvpiResidual'],
                            'netPaidInResidualMinor': amounts['paidInResidualMinor'],
                            'netDistributedResidualMinor': amounts['distributedResidualMinor'],
                            'netTvpiDecompositionResidual': net['decompositionResidual'],
                            'tvpiBridgeResidual': bridge['residual']},
        'benchmark': benchmark,
    }
