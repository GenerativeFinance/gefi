"""GF-M92 exact annual-cohort chain-ladder / Bornhuetter–Ferguson references."""
from copy import deepcopy
from datetime import date
from fractions import Fraction as F
from .reference_common import fields, identity, decimal, nonnegative, ratio, posted, metadata, blocked, day, integer, checked, amount, format_money, NumericalError


def rationale(item):
    identity(item['authorId'], 'authorId'); identity(item['sourceId'], 'sourceId')
    if not isinstance(item['rationale'], str) or not 1 <= len(item['rationale'].strip()) <= 2048:
        raise NumericalError('ACTUARIAL_RATIONALE', 'rationale')


def reserving(c):
    fields(c, 'currency minorDigits valuationDate basis representation accidentYears developmentMonths triangle paidToDateMinor reportedToDateMinor aPrioriUltimateMinor recoveries tail overrides method requestedAssurance', 'reserving')
    meta = metadata(c, 'GF-M92', 'reserving-1.0.1')
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    format_money('0', c['currency'], c['minorDigits'])
    cutoff = day(c['valuationDate'], 'valuationDate')
    if c['basis'] not in ('paid', 'incurred') or c['representation'] not in ('cumulative', 'incremental') or c['method'] not in ('chain_ladder', 'bornhuetter_ferguson'):
        raise NumericalError('RESERVING_POLICY', 'basis/representation/method')
    years, ages = c['accidentYears'], c['developmentMonths']
    if not isinstance(years, list) or not 1 <= len(years) <= 50 or not isinstance(ages, list) or not 1 <= len(ages) <= 12:
        raise NumericalError('TRIANGLE_LIMIT', 'accidentYears/developmentMonths')
    for y in years: integer(y, 1900, cutoff.year, 'accidentYears')
    for age in ages:
        integer(age, 12, 1200, 'developmentMonths')
        if age % 12:
            raise NumericalError('ANNUAL_DEVELOPMENT_REQUIRED', 'developmentMonths')
    if years != sorted(set(years)) or ages != sorted(set(ages)):
        raise NumericalError('TRIANGLE_ORDER', 'accidentYears/developmentMonths')
    n, m = len(years), len(ages)
    tri = c['triangle']
    if not isinstance(tri, list) or len(tri) != n or any(not isinstance(row, list) or len(row) != m for row in tri):
        raise NumericalError('TRIANGLE_DIMENSION', 'triangle')
    balances = {}
    for key in ['paidToDateMinor', 'reportedToDateMinor', 'aPrioriUltimateMinor']:
        if not isinstance(c[key], list) or len(c[key]) != n:
            raise NumericalError('BALANCE_DIMENSION', key)
        balances[key] = [None if v is None else nonnegative(v, key) for v in c[key]]
    if not isinstance(c['recoveries'], list) or len(c['recoveries']) > n * m:
        raise NumericalError('RECOVERY_LIMIT', 'recoveries')
    recoveries = {}
    for item in c['recoveries']:
        fields(item, 'accidentYear developmentMonth amountMinor authorId sourceId rationale', 'recoveries')
        rationale(item)
        integer(item['accidentYear'],1900,9999,'accidentYear');integer(item['developmentMonth'],12,1200,'developmentMonth')
        key = (item['accidentYear'], item['developmentMonth'])
        if key in recoveries or key[0] not in years or key[1] not in ages:
            raise NumericalError('RECOVERY_CONTEXT', 'recoveries')
        recoveries[key] = nonnegative(item['amountMinor'], 'recoveries.amountMinor')
    cumulative, incremental, dates = [], [], []
    used_recoveries = set()
    for y, raw in zip(years, tri):
        vals = [None if v is None else amount(v, 'triangle') for v in raw]
        row_dates = []
        for age, value in zip(ages, vals):
            if y + age // 12 - 1 > 9999:
                raise NumericalError('DATE_RANGE', 'developmentMonths')
            when = date(y + age // 12 - 1, 12, 31)
            if value is not None and when > cutoff:
                raise NumericalError('FUTURE_TRIANGLE_CELL', 'triangle')
            row_dates.append(when.isoformat())
        if c['representation'] == 'cumulative':
            if any(v is not None and v < 0 for v in vals):
                raise NumericalError('NEGATIVE_CUMULATIVE', 'triangle')
            cum = vals[:]
            inc = [vals[0]] + [None if vals[j] is None or vals[j-1] is None else checked(vals[j]-vals[j-1]) for j in range(1,m)]
        else:
            inc, cum, running = vals[:], [], 0
            for v in vals:
                running = None if v is None or running is None else checked(running + v)
                if running is not None and running < 0:
                    raise NumericalError('NEGATIVE_CUMULATIVE', 'triangle')
                cum.append(running)
        for age, v in zip(ages, inc):
            if v is not None and v < 0:
                key = (y, age)
                if recoveries.get(key) != -v:
                    raise NumericalError('UNDOCUMENTED_RECOVERY', 'recoveries')
                used_recoveries.add(key)
        cumulative.append(cum);incremental.append(inc);dates.append(row_dates)
    if used_recoveries != set(recoveries):
        raise NumericalError('RECOVERY_CONTEXT', 'recoveries')
    overrides = {}
    if not isinstance(c['overrides'],list) or len(c['overrides']) > max(0,m-1):
        raise NumericalError('OVERRIDE_LIMIT','overrides')
    for item in c['overrides']:
        fields(item,'developmentMonth factor authorId sourceId rationale','overrides');rationale(item)
        integer(item['developmentMonth'],12,1200,'developmentMonth')
        age = item['developmentMonth']
        if age not in ages[:-1] or age in overrides:
            raise NumericalError('OVERRIDE_CONTEXT','overrides')
        value = decimal(item['factor'],'factor')
        if value < 0:raise NumericalError('NEGATIVE_FACTOR','factor')
        overrides[age]=value
    tail = None
    if c['tail'] is not None:
        fields(c['tail'],'factor authorId sourceId rationale','tail');rationale(c['tail'])
        tail=decimal(c['tail']['factor'],'tail.factor')
        if tail <= 0:raise NumericalError('TAIL_FACTOR','tail.factor')
    selected, factors = [], []
    for j in range(m-1):
        pairs=[(y,row[j],row[j+1]) for y,row in zip(years,cumulative) if row[j] is not None and row[j+1] is not None]
        denom=checked(sum(a for _,a,_ in pairs));numer=checked(sum(b for _,_,b in pairs))
        observed=F(numer,denom) if denom else None
        value=overrides.get(ages[j],observed)
        selected.append(value)
        factors.append({'fromMonth':ages[j],'toMonth':ages[j+1], 'pairedAccidentYears':[y for y,_,_ in pairs],
                        'denominatorMinor':str(denom),'numeratorMinor':str(numer),
                        'observedFactor':ratio(observed) if observed is not None else None,
                        'selectedFactor':ratio(value) if value is not None else None,
                        'status':'explicit_override' if ages[j] in overrides else 'observed' if observed is not None else 'unavailable_no_pairs' if not pairs else 'unavailable_zero_denominator'})
    rows=[]
    for i,(y,row) in enumerate(zip(years,cumulative)):
        paid,reported,prior=[balances[key][i] for key in ['paidToDateMinor','reportedToDateMinor','aPrioriUltimateMinor']]
        if paid is not None and reported is not None and paid>reported:
            raise NumericalError('PAID_REPORTED_ORDER','paidToDateMinor/reportedToDateMinor')
        known=[j for j,v in enumerate(row) if v is not None]
        latest=known[-1] if known else None
        base={'accidentYear':y,'developmentEndDates':dates[i],
              'cumulativeMinor':[None if v is None else str(v) for v in row],
              'incrementalMinor':[None if v is None else str(v) for v in incremental[i]],
              'latestDevelopmentMonth':ages[latest] if latest is not None else None,
              'paidToDateMinor':None if paid is None else str(paid),'reportedToDateMinor':None if reported is None else str(reported),
              'aPrioriUltimateMinor':None if prior is None else str(prior)}
        reason=None
        if latest is None:reason='unavailable_no_observed_maturity'
        elif c['representation']=='incremental' and any(incremental[i][j] is not None and row[j] is None for j in range(m)):reason='unavailable_incremental_gap'
        elif paid is None or reported is None:reason='unavailable_paid_or_reported_balance'
        elif row[latest] != (paid if c['basis']=='paid' else reported):raise NumericalError('BASIS_LATEST_MISMATCH','triangle/balances')
        elif tail is None:reason='unavailable_tail_assumption'
        elif any(v is None for v in selected[latest:]):reason='unavailable_development_factor'
        if reason:
            rows.append({**base,'status':reason,'ultimateMinor':None,'outstandingMinor':None,'ibnrMinor':None});continue
        cdf=tail
        for value in selected[latest:]:cdf*=value
        if c['method']=='bornhuetter_ferguson' and (prior is None or cdf<1):
            rows.append({**base,'status':'unavailable_prior_or_bf_cdf_below_one','ultimateMinor':None,'outstandingMinor':None,'ibnrMinor':None});continue
        raw=F(row[latest])*cdf if c['method']=='chain_ladder' else F(row[latest])+prior*(1-1/cdf)
        ultimate=posted(raw)
        outstanding,ibnr,case=checked(ultimate-paid),checked(ultimate-reported),checked(reported-paid)
        rows.append({**base,'status':'computed_provisional','developmentToUltimate':ratio(cdf),'rawUltimateMinor':ratio(raw),
                     'roundingAdjustmentMinor':ratio(F(ultimate)-raw),'ultimateMinor':str(ultimate),
                     'outstandingMinor':str(outstanding),'ibnrMinor':str(ibnr),'caseReserveMinor':str(case),
                     'claimPayableMinor':str(max(0,outstanding)),'netRecoveryReceivableMinor':str(max(0,-outstanding)),
                     'negativeIbnrReviewRequired':ibnr<0,'bridgeResidualMinor':str(checked(outstanding-case-ibnr))})
    computed=[r for r in rows if r['status']=='computed_provisional']
    totals=None
    if len(computed)==n:
        totals={k:str(checked(sum(int(r[k]) for r in rows))) for k in ['ultimateMinor','paidToDateMinor','reportedToDateMinor','outstandingMinor','ibnrMinor','caseReserveMinor']}
        totals['bridgeResidualMinor']=str(int(totals['outstandingMinor'])-int(totals['ibnrMinor'])-int(totals['caseReserveMinor']))
    return {**meta,'currency':c['currency'],'minorDigits':c['minorDigits'],'valuationDate':c['valuationDate'],
            'basis':c['basis'],'method':c['method'],'representation':c['representation'],
            'cohortPolicy':'annual_january1_cohorts_december31_development_grid_no_interpolation',
            'roundingPolicy':'half_even_each_cohort_then_aggregate_posted_values',
            'computationStatus':'computed_provisional' if len(computed)==n else 'computed_partial' if computed else 'unavailable',
            'factors':factors,'tail':deepcopy(c['tail']),'overrides':deepcopy(c['overrides']),'recoveries':deepcopy(c['recoveries']),
            'cohorts':rows,'totals':totals,'runoffBias':'not_run_permitted_historical_study_required','intervalCoverage':'not_run'}
