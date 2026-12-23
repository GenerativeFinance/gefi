"""GF-M16 tax-residency indication, with presence outside the declared jurisdictions made explicit.

Research reference only and not tax advice. tax-residency-1.1.0 is tax-residency-1.0.0
(gefi_quant.tax_residency, left unchanged) with one added output field. 1.0.0 accepts a stay in a
jurisdiction the selected rule set does not declare: it covers those days, so they are not
unaccounted, but it enters no day-count test and no trace step. The only trace of it is the
difference staysInPeriod minus factsUsed. 1.1.0 reports that presence directly in
`presenceOutsideDeclaredJurisdictions`: which undeclared jurisdictions, which stays, and how many
period days they cover. Every other value, including the outcome, is 1.0.0's; the field never
changes a result and nothing is concluded about the undeclared jurisdiction.

With partialDaysCount false, 1.0.0 raises OverflowError for a stay in a declared jurisdiction that
arrives on 9999-12-31 or departs on 0001-01-01, because the day after or before it does not exist.
1.1.0 refuses that stay as DATE_RANGE (facts.presence).
"""
from . import tax_residency as tr
from .reference_common import NumericalError, fields, metadata, blocked
from .cash import day

VERSION = 'tax-residency-1.1.0'
UNITS = dict(tr.UNITS)
RULES = {**tr.RULES,
         'undeclaredPresence': 'a stay (recorded on or before asOfDate) in a jurisdiction the selected rule set does not '
                               'declare is listed with the period days it covers (arrival..departure inclusive, as for '
                               'unaccountedDays; a shared travel day counts for each jurisdiction); it enters no '
                               'day-count test, no tie-breaker and no outcome, and nothing is assessed for that '
                               'jurisdiction'}


def _in_calendar(function, *args):
    """1.0.0's result, with its calendar overflow at the ends of the date range as a typed refusal."""
    try:
        return function(*args)
    except OverflowError as error:
        raise NumericalError('DATE_RANGE', 'facts.presence') from error


def _outside(stays, rs, start, end):
    period = tr._dates(start, end)
    declared = set(rs['jurisdictions'])
    by_jurisdiction = {}
    for s in stays:
        if s['jurisdiction'] in declared:
            continue
        days = tr._dates(s['arrival'], s['departure']) & period
        if not days:
            continue
        row = by_jurisdiction.setdefault(s['jurisdiction'], {'stayIds': [], 'days': set()})
        row['stayIds'].append(s['id'])
        row['days'] |= days
    rows = [{'jurisdiction': j, 'stayIds': sorted(r['stayIds']), 'coveredDays': len(r['days']),
             'coveredRanges': tr._ranges(r['days'])} for j, r in sorted(by_jurisdiction.items())]
    every = set().union(*(r['days'] for r in by_jurisdiction.values()))
    return {'status': 'present' if rows else 'none', 'jurisdictions': rows, 'coveredDays': len(every),
            'countedTowardsResidence': False, 'assessed': False}


def classify_tax_residency(c):
    """1.0.0's indication and trace, plus the presence the selected rule set does not assess."""
    fields(c, 'asOfDate period ruleSets ruleSetRef facts requestedAssurance', 'taxResidency')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = day(c['asOfDate'], 'asOfDate')
    start, end = tr._period(c['period'])
    rs = tr._select(tr._rule_sets(c['ruleSets']), c['ruleSetRef'], as_of)
    result = _in_calendar(tr._classify, as_of, start, end, rs, c['facts'])
    result.pop('_counts')
    stays, _, _ = tr._facts(c['facts'], rs, as_of)  # the same validated, point-in-time stays _classify read
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': tr.LIMITATION, 'notTaxAdvice': True, 'reportability': 'not_assessed',
            'asOfDate': c['asOfDate'], 'period': {'start': c['period']['start'], 'end': c['period']['end']},
            'ruleSet': tr._rule_set_out(rs), **result,
            'presenceOutsideDeclaredJurisdictions': _outside(stays, rs, start, end)}


def evaluate_residency_cases(c):
    """1.0.0's case evaluation, unchanged apart from modelVersion and rules: the added field changes no outcome."""
    out = _in_calendar(tr.evaluate_residency_cases, c)  # validates first, so refusals are 1.0.0's in the same order
    out.update(metadata(c, 'GF-M16', VERSION))
    if out['computationStatus'] != 'blocked':
        out['rules'] = dict(RULES)
    return out
