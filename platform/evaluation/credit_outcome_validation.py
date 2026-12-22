"""Fixed-horizon competing exits and dated cash recovery for research fixtures."""
from collections import Counter, defaultdict
from fractions import Fraction

from gefi_quant.cash import NumericalError, day, format_money
from gefi_quant.forecast_common import number, rows
from gefi_quant.reference_common import fields, identity, nonnegative, ratio


def competing_exits(config):
    """Separate the complete-cohort incidence from a hypothetical net default estimate."""
    fields(config, 'origin horizonEnd dataAsOf loans', 'competingExits')
    origin = day(config['origin'], 'origin')
    horizon = day(config['horizonEnd'], 'horizonEnd')
    as_of = day(config['dataAsOf'], 'dataAsOf')
    if not origin < horizon <= as_of:
        raise NumericalError('VINTAGE_NOT_MATURE', 'horizonEnd')

    history = defaultdict(Counter)
    ids = set()
    for i, loan in enumerate(rows(config['loans'], 'loans', 20000, 1)):
        path = f'loans.{i}'
        fields(loan, 'loanId followUpThrough followUpAvailableOn firstExit', path)
        key = identity(loan['loanId'], f'{path}.loanId')
        if key in ids:
            raise NumericalError('DUPLICATE_LOAN', f'{path}.loanId')
        ids.add(key)
        through = day(loan['followUpThrough'], f'{path}.followUpThrough')
        known = day(loan['followUpAvailableOn'], f'{path}.followUpAvailableOn')
        if not origin <= through <= known:
            raise NumericalError('FOLLOW_UP_ORDER', path)
        exit_event = loan['firstExit']
        if exit_event is not None:
            fields(exit_event, 'kind eventOn availableOn', f'{path}.firstExit')
            event = day(exit_event['eventOn'], f'{path}.firstExit.eventOn')
            available = day(exit_event['availableOn'], f'{path}.firstExit.availableOn')
            kind = exit_event['kind']
            if kind not in ('default', 'prepay') or not origin < event <= available:
                raise NumericalError('FIRST_EXIT_INVALID', f'{path}.firstExit')
            if event <= horizon and available <= as_of:
                history[event][kind] += 1
                continue
            if event <= min(through, horizon) and known <= as_of < available:
                raise NumericalError('FOLLOW_UP_INCONSISTENT_WITH_UNAVAILABLE_EXIT', f'{path}.firstExit')
        if known > as_of:
            history[origin]['censored'] += 1
        elif through >= horizon:
            history[horizon]['active'] += 1
        else:
            history[through]['censored'] += 1

    count = risk_set = len(ids)
    survival = Fraction(1)
    totals = Counter()
    timeline = []
    for date, events in sorted(history.items()):
        # Defaults on a day occur before removals for censoring in the net estimator.
        survival *= 1 - Fraction(events['default'], risk_set)
        timeline.append({'date': date.isoformat(), 'atRisk': risk_set, 'events': dict(events)})
        risk_set -= events.total()
        totals.update(events)
    complete = totals['censored'] == 0
    return {
        'scope': 'research_fixed_horizon', 'denominator': count, 'defaults': totals['default'],
        'prepayments': totals['prepay'], 'activeAtHorizon': totals['active'],
        'unknownAtHorizon': totals['censored'], 'riskSets': timeline,
        'observedDefaultIncidence': ratio(Fraction(totals['default'], count)) if complete else None,
        'incidenceStatus': 'complete' if complete else 'inconclusive_incomplete_follow_up',
        'hypotheticalNetDefaultUnderPrepaymentCensoring': ratio(1 - survival) if complete else None,
        'netDefaultAssumption': 'Prepayment censoring is treated as non-informative. This is a hypothetical net measure.',
    }


def dated_workout(config):
    """Discount source cash to default under a declared simple ACT/365 convention."""
    fields(config, 'currency minorDigits exposureAtDefaultMinor defaultOn asOf annualRate entries resolution', 'workout')
    format_money('0', config['currency'], config['minorDigits'])
    exposure = nonnegative(config['exposureAtDefaultMinor'], 'exposureAtDefaultMinor')
    if not exposure:
        raise NumericalError('POSITIVE_EXPOSURE_REQUIRED', 'exposureAtDefaultMinor')
    default = day(config['defaultOn'], 'defaultOn')
    as_of = day(config['asOf'], 'asOf')
    if default > as_of:
        raise NumericalError('DEFAULT_AFTER_AS_OF', 'defaultOn')
    annual_rate = number(config['annualRate'], 'annualRate', 0, 1)

    resolved_on, resolved_available = None, None
    if config['resolution'] is not None:
        resolution = config['resolution']
        fields(resolution, 'resolvedOn availableOn', 'resolution')
        resolved_on = day(resolution['resolvedOn'], 'resolution.resolvedOn')
        resolved_available = day(resolution['availableOn'], 'resolution.availableOn')
        if not default <= resolved_on <= resolved_available:
            raise NumericalError('RESOLUTION_ORDER', 'resolution')

    included, excluded, ids = [], [], set()
    nominal = {'recovery': 0, 'expense': 0}
    present = {'recovery': Fraction(0), 'expense': Fraction(0)}
    for i, entry in enumerate(rows(config['entries'], 'entries', 10000)):
        path = f'entries.{i}'
        fields(entry, 'id kind cashOn availableOn amountMinor', path)
        key = identity(entry['id'], f'{path}.id')
        if key in ids:
            raise NumericalError('DUPLICATE_WORKOUT_CASH', f'{path}.id')
        ids.add(key)
        kind = entry['kind']
        cash = day(entry['cashOn'], f'{path}.cashOn')
        available = day(entry['availableOn'], f'{path}.availableOn')
        value = nonnegative(entry['amountMinor'], f'{path}.amountMinor')
        if kind not in ('recovery', 'expense') or not default <= cash <= available or (resolved_on is not None and cash > resolved_on):
            raise NumericalError('WORKOUT_CASH_SCOPE', path)
        if available > as_of:
            excluded.append(key)
            continue
        discounted = value / (1 + annual_rate * Fraction((cash - default).days, 365))
        included.append({**entry, 'presentValueMinor': ratio(discounted)})
        nominal[kind] += value
        present[kind] += discounted
    net = present['recovery'] - present['expense']
    terminal = resolved_available is not None and resolved_available <= as_of and not excluded
    return {
        'currency': config['currency'], 'minorDigits': config['minorDigits'], 'basis': 'simple_act_365_at_default',
        'exposureAtDefaultMinor': str(exposure), 'included': included, 'excludedEntryIds': excluded,
        'nominalRecoveryMinor': str(nominal['recovery']), 'nominalExpenseMinor': str(nominal['expense']),
        'netPresentRecoveryMinor': ratio(net),
        'workoutStatus': 'resolved' if terminal else 'unresolved',
        'realizedLossMinor': ratio(exposure - net) if terminal else None,
        'realizedLgd': ratio((exposure - net) / exposure) if terminal else None,
    }
