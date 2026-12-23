"""GF-M27 recapitalization-before-after-1.0.0: financing cost and coverage if the old debt is kept, and after refinancing.

recapitalization-1.1.0 reports only the new debt. This runs the supplied old facilities through the same debt-1.0.0
schedule over the same dates and operating cash flows, then compares the two sides. Both producers are unchanged.
"""
from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, day
from .debt import debt_schedule
from .recapitalization import recapitalization_funding_priority
from .reference_common import blocked, fields, metadata, ratio

VERSION = 'recapitalization-before-after-1.0.0'


def _over(value, base):
    return ratio(Fraction(value, base)) if base else None


def _maturities(facilities, closing):
    """Opening principal by maturity date, the largest share, and the principal-weighted term in days."""
    buckets, weighted = {}, 0
    for f in facilities:
        principal, maturity = int(f['openingPrincipalMinor']), day(f['maturityDate'], 'maturityDate')
        if principal:
            buckets[f['maturityDate']] = buckets.get(f['maturityDate'], 0) + principal
            weighted += principal * (maturity - closing).days
    total = sum(buckets.values())
    return {'ladder': [{'maturityDate': d, 'principalMinor': str(v)} for d, v in sorted(buckets.items())],
            'largestMaturityShare': _over(max(buckets.values(), default=0), total),
            'weightedAverageTermDays': _over(weighted, total)}


def _side(schedule, facilities, closing):
    rows, interest, charges = [], 0, 0
    for p in schedule['periods']:
        def total(key): return sum(int(f[key]) for f in p['facilities'])
        operating = int(p['operatingCashFlowMinor'])
        # Refinanced arrears are settled at closing, outside every period, so neither side's coverage counts them.
        carrying = total('accruedInterestMinor') + total('accruedFeesMinor')
        arrears = total('interestDueMinor') + total('feesDueMinor') - carrying
        service = carrying + total('mandatoryPrincipalDueMinor')
        interest += total('accruedInterestMinor')
        charges += total('accruedFeesMinor')
        rows.append({'startDate': p['startDate'], 'endExclusive': p['endExclusive'],
                     'operatingCashFlowMinor': str(operating), 'accruedInterestMinor': str(total('accruedInterestMinor')),
                     'accruedFeesMinor': str(total('accruedFeesMinor')), 'scheduledDebtServiceMinor': str(service),
                     'openingArrearsDueMinor': str(arrears),
                     'interestAndFeeCoverage': _over(operating, carrying), 'debtServiceCoverage': _over(operating, service),
                     'closingPrincipalMinor': str(total('closingPrincipalMinor')), 'closingCashMinor': p['closingCashMinor'],
                     'fundingShortfallMinor': p['fundingShortfallMinor']})
    covers = [Fraction(int(r['debtServiceCoverage']['numerator']), int(r['debtServiceCoverage']['denominator']))
              for r in rows if r['debtServiceCoverage']]
    last = rows[-1]
    return {'fundingStatus': schedule['fundingStatus'], 'scheduleStatus': schedule['computationStatus'], 'periods': rows,
            'accruedInterestMinor': str(interest), 'accruedFeesMinor': str(charges),
            'lowestDebtServiceCoverage': ratio(min(covers)) if covers else None,
            'openingMaturities': _maturities(facilities, closing),
            'endingPrincipalMinor': last['closingPrincipalMinor'], 'endingCashMinor': last['closingCashMinor'],
            'endingNetDebtMinor': str(int(last['closingPrincipalMinor']) - int(last['closingCashMinor']))}


def _check_kept_debt(recap, kept):
    proposed = recap['proposedDebt']
    if ((kept['currency'], kept['minorDigits'], kept['openingCashMinor'])
            != (recap['currency'], recap['minorDigits'], recap['openingCashMinor'])):
        raise NumericalError('KEPT_DEBT_CONTEXT', 'keptDebt')
    if ([(p['startDate'], p['endExclusive'], p['operatingCashFlowMinor']) for p in kept['periods']]
            != [(p['startDate'], p['endExclusive'], p['operatingCashFlowMinor']) for p in proposed['periods']]):
        raise NumericalError('KEPT_DEBT_PERIODS', 'keptDebt.periods')
    old = {f['id']: (f['principalMinor'], f['accruedInterestMinor'], '0') for f in recap['oldFacilities']}
    held = {f['id']: (f['openingPrincipalMinor'], f['openingUnpaidInterestMinor'], f['openingUnpaidFeesMinor'])
            for f in kept['facilities']}
    if old != held:
        raise NumericalError('KEPT_DEBT_FACILITIES', 'keptDebt.facilities')


def recapitalization_before_after(c):
    fields(c, 'recapitalization keptDebt requestedAssurance', 'recapitalizationBeforeAfter')
    meta = metadata(c, 'GF-M27', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    recap, kept = deepcopy(c['recapitalization']), deepcopy(c['keptDebt'])
    # Each producer validates its own input completely before anything here reads it.
    outcome = recapitalization_funding_priority(recap)
    kept_schedule = debt_schedule(kept)
    _check_kept_debt(recap, kept)
    closing = day(recap['closingDate'], 'closingDate')
    before = _side(kept_schedule, kept['facilities'], closing)
    refinanced = outcome['debtSchedule']
    after = _side(refinanced, recap['proposedDebt']['facilities'], closing) if refinanced else None
    prepayment = sum(int(f['prepaymentFeeMinor']) for f in recap['oldFacilities'])
    result = {**meta, 'currency': recap['currency'], 'minorDigits': recap['minorDigits'], 'closingDate': recap['closingDate'],
              'recapitalization': outcome, 'before': before, 'after': after,
              'coverageDefinition': 'operating_cash_flow_over_amounts_due_excluding_opening_arrears_not_a_covenant_definition'}
    unfunded = [name for name, side in (('before', before), ('after', after)) if side is None or side['fundingStatus'] != 'covered']
    if unfunded:
        return {**result, 'computationStatus': 'comparison_unavailable_unfunded', 'unfundedSides': unfunded, 'comparison': None}

    def change(key): return int(after[key]) - int(before[key])
    interest, charges, net_debt = change('accruedInterestMinor'), change('accruedFeesMinor'), change('endingNetDebtMinor')
    fees, paid, equity = (int(x) for x in (outcome['transactionFeesMinor'], outcome['distributionMinor'], recap['equityInjectionMinor']))
    low = [Fraction(int(s['lowestDebtServiceCoverage']['numerator']), int(s['lowestDebtServiceCoverage']['denominator']))
           if s['lowestDebtServiceCoverage'] else None for s in (before, after)]
    return {**result, 'computationStatus': 'computed', 'unfundedSides': [], 'comparison': {
        'basis': 'after_minus_before_over_the_supplied_periods_only',
        'interestChangeMinor': str(interest), 'recurringFeeChangeMinor': str(charges), 'oneTimeCostsMinor': str(fees + prepayment),
        'financingCostChangeMinor': str(interest + charges + fees + prepayment),
        # Paid by both sides: in the first period if kept, at closing if refinanced.
        'openingArrearsPaidMinor': str(sum(int(f['accruedInterestMinor']) for f in recap['oldFacilities'])),
        'lowestDebtServiceCoverageChange': ratio(low[1] - low[0]) if None not in low else None,
        # Cash paid to owners raises net debt one for one; it is a transfer, not a financing gain.
        'netDebtBridge': {'transactionFeesMinor': str(fees), 'prepaymentFeesMinor': str(prepayment), 'distributionMinor': str(paid),
                          'equityInjectionMinor': str(-equity), 'interestChangeMinor': str(interest),
                          'recurringFeeChangeMinor': str(charges), 'endingNetDebtChangeMinor': str(net_debt),
                          'residualMinor': str(net_debt - (fees + prepayment + paid - equity + interest + charges))}}}
