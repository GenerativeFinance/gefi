"""GF-M63 signed contract marks and unit-neutral PnL; not a carry price model.

Negative and zero futures marks remain in exact spread and PnL arithmetic.
Logarithmic carry is unavailable outside its positive-price domain. Reuses
existing date, monetary rounding and metadata helpers; sends no orders.
"""
import math
from fractions import Fraction as F

from .reference_common import fields,identity,decimal,integer,day,metadata,blocked,ratio,posted,NumericalError
from .cash import format_money,checked

VERSION='futures-calendar-marks-1.0.0'
COSTS=('entryCrossingMajor','exitCrossingMajor','feesMajor','slippageMajor','marginFundingMajor','rollCostMajor')


def _positive(value,field):
    out=decimal(value,field)
    if out<=0:raise NumericalError('NONPOSITIVE_DOMAIN',field)
    return out


def _leg(raw,root,exit_day):
    fields(raw,'contractId underlyingId underlyingUnit currency multiplier quantity entryPrice exitPrice priceBasis sourceId expiryDate deliveryStart deliveryEnd exitBeforeDate','legs')
    for key in ('contractId','underlyingId','underlyingUnit','sourceId'):identity(raw[key],'legs.'+key)
    for key in ('underlyingId','underlyingUnit','currency'):
        if raw[key]!=root[key]:raise NumericalError('CONTRACT_CONTEXT_MISMATCH','legs.'+key)
    if raw['priceBasis']!='tradable_contract_price':raise NumericalError('CONTINUOUS_SERIES_NOT_TRADABLE','legs.priceBasis')
    multiplier=_positive(raw['multiplier'],'legs.multiplier')
    quantity=integer(raw['quantity'],-100000,100000,'legs.quantity')
    if quantity==0:raise NumericalError('ZERO_QUANTITY','legs.quantity')
    expiry,start,end,cutoff=(day(raw[k],'legs.'+k) for k in ('expiryDate','deliveryStart','deliveryEnd','exitBeforeDate'))
    if not exit_day<cutoff<=expiry<=start<=end:raise NumericalError('CONTRACT_EXIT_OR_DELIVERY_WINDOW','legs')
    return {'contractId':raw['contractId'],'sourceId':raw['sourceId'],'quantity':quantity,'units':quantity*multiplier,
            'entry':decimal(raw['entryPrice'],'legs.entryPrice'),'exit':decimal(raw['exitPrice'],'legs.exitPrice'),
            'expiry':expiry,'deliveryStart':start,'deliveryEnd':end}


def _curve(near,far,gap_days):
    positive=near>0 and far>0
    return {'spreadPerUnit':ratio(far-near),'priceSlopePerCalendarYear':ratio((far-near)*365/gap_days),
        'logCarry':{'status':'available' if positive else 'unavailable',
            'value':math.log(float(far/near))*365/gap_days if positive else None,
            'reason':None if positive else 'NONPOSITIVE_FUTURES_PRICE'}}


def futures_calendar_marks(c):
    fields(c,'currency minorDigits underlyingId underlyingUnit entryDate exitDate near far maxAbsUnderlyingUnits costs requestedAssurance','futuresCalendarMarks')
    meta=metadata(c,'GF-M63',VERSION)
    if c['requestedAssurance']=='proof_required':return blocked(meta)
    format_money('0',c['currency'],c['minorDigits'])
    for key in ('underlyingId','underlyingUnit'):identity(c[key],key)
    entry_day,exit_day=day(c['entryDate'],'entryDate'),day(c['exitDate'],'exitDate')
    if entry_day>=exit_day:raise NumericalError('HOLDING_PERIOD','entryDate/exitDate')
    near,far=(_leg(c[key],c,exit_day) for key in ('near','far'))
    if near['contractId']==far['contractId']:raise NumericalError('DUPLICATE_CONTRACT','contractId')
    if near['expiry']>=far['expiry']:raise NumericalError('EXPIRY_ORDER','near/far')
    if near['deliveryEnd']>=far['deliveryStart']:raise NumericalError('DELIVERY_WINDOW_OVERLAP','near/far')
    if near['units']+far['units']!=0:raise NumericalError('UNIT_MISMATCH','quantity*multiplier')
    cap=_positive(c['maxAbsUnderlyingUnits'],'maxAbsUnderlyingUnits')
    if max(abs(near['units']),abs(far['units']))>cap:raise NumericalError('UNDERLYING_EXPOSURE_LIMIT','quantity*multiplier')
    fields(c['costs'],' '.join(COSTS),'costs')
    costs={k:decimal(c['costs'][k],'costs.'+k) for k in COSTS}
    if any(v<0 for v in costs.values()):raise NumericalError('NEGATIVE_COST','costs')
    scale=10**c['minorDigits']
    rows={}
    for name,leg in (('near',near),('far',far)):
        pnl=leg['units']*(leg['exit']-leg['entry'])
        rows[name]={'contractId':leg['contractId'],'sourceId':leg['sourceId'],'quantity':leg['quantity'],
            'underlyingUnits':ratio(leg['units']),'grossPnlMajor':ratio(pnl),'roundedPnlMinor':str(posted(pnl*scale))}
    gross=sum((leg['units']*(leg['exit']-leg['entry']) for leg in (near,far)),F(0))
    exact_cost=sum(costs.values(),F(0));net=gross-exact_cost
    rounded_gross=checked(sum(int(row['roundedPnlMinor']) for row in rows.values()))
    rounded_costs={k:posted(v*scale) for k,v in costs.items()}
    rounded_total=checked(sum(rounded_costs.values()))
    rounded_net=checked(rounded_gross-rounded_total)
    delta=(far['exit']-near['exit'])-(far['entry']-near['entry'])
    residual=gross-far['units']*delta
    if residual:raise NumericalError('SPREAD_PNL_IDENTITY','grossPnlMajor')
    days=(far['expiry']-near['expiry']).days
    return {**meta,'computationStatus':'computed_provisional','executionStatus':'simulated_only',
        'method':'signed_futures_marks_exact_unit_neutral_reconciliation','currency':c['currency'],'minorDigits':c['minorDigits'],
        'underlyingId':c['underlyingId'],'underlyingUnit':c['underlyingUnit'],'entryDate':c['entryDate'],'exitDate':c['exitDate'],
        'expiryGapDays':days,'holdingDays':(exit_day-entry_day).days,'dayCount':'ACT/365F',
        'direction':'long_far_short_near' if far['units']>0 else 'short_far_long_near',
        'entryCurve':_curve(near['entry'],far['entry'],days),'exitCurve':_curve(near['exit'],far['exit'],days),
        'spreadChangePerUnit':ratio(delta),'legs':rows,
        'costs':{k:{'exactMajor':ratio(v),'roundedMinor':str(rounded_costs[k])} for k,v in costs.items()},
        'summary':{'exactGrossMajor':ratio(gross),'exactCostsMajor':ratio(exact_cost),'exactNetMajor':ratio(net),
            'roundedGrossMinor':str(rounded_gross),'roundedCostsMinor':str(rounded_total),'roundedNetMinor':str(rounded_net),
            'roundingResidualMinor':ratio(F(rounded_net)-net*scale),'unitResidual':ratio(near['units']+far['units']),
            'grossIdentityResidualMajor':ratio(residual)},
        'roundingPolicy':'half_even_each_leg_pnl_and_each_cost_then_sum;residual_vs_exact_reported',
        'executionAvailability':'unavailable_contract_marks_only','marginAvailability':'unavailable_not_assessed',
        'permittedUse':'descriptive_signed_futures_research_only',
        'limitations':['Actual-contract basis, source identity, common currency/unit, marks and exclusive exit cutoffs are caller declarations, not verified market/rights evidence.',
            'Costs are explicit total-position scenario amounts; zeros are exclusions, not measured market costs.',
            'Exact signed spreads/PnL are descriptive, not a fair-price, carry forecast, investment return, roll yield or optimizer.',
            'Log carry exists only for two strictly positive marks; nonpositive marks remain in spread/PnL with unavailable log carry.',
            'Date-only cutoff checks do not verify first-notice, exchange/broker rules, intraday clocks or successful liquidation.',
            'No margin, funding feasibility, variation-margin path, queue, fill, liquidity or settlement model; no order may be inferred.',
            'GF-M63 empirical experiment not_run; complete-workload proof unsupported.']}
