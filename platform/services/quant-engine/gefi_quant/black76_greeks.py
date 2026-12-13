"""GF-M64 forward Greeks with direct complementary tails and fixed-context shocks.

Reuse the frozen quote-IV price off ATM; use its analytical erf limit at ATM.
This separately versioned component changes no legacy producer or outcome.
"""
import math
import re

from .reference_common import fields, identity, metadata, blocked, NumericalError
from .strategy_common import bounded
from .quote_iv import black_forward_price

VERSION='black76-forward-greeks-1.0.0'
GREEKS=('deltaForward','gammaForward','vegaPerUnitVol','thetaPerYearFixedForwardDiscount','discountFactorSensitivity')


def _price(f,k,d,t,vol,kind):
    # At F=K, subtracting two near-.5 CDF values loses relative precision for
    # small total volatility. Their exact difference is erf(std/(2*sqrt(2))).
    return d*f*math.erf(vol*math.sqrt(t)/(2*math.sqrt(2))) if f==k else black_forward_price(f,k,d,t,vol,kind)


def _greeks(f,k,d,t,vol,kind):
    """PV derivatives holding all other supplied variables fixed; theta=-dV/dT."""
    if t==0 or vol==0:
        return {name:None for name in GREEKS},'unavailable_at_zero_time_or_volatility',[]
    std=vol*math.sqrt(t)
    relative=(f-k)/k
    log_fk=math.log1p(relative) if relative>-.5 else math.log(f/k)
    d1=log_fk/std+std/2
    # Never subtract a rounded near-one CDF from1 for the OTM put delta.
    call_tail=.5*math.erfc(-d1/math.sqrt(2))
    put_tail=.5*math.erfc(d1/math.sqrt(2))
    pdf=math.exp(-d1*d1/2)/math.sqrt(2*math.pi)
    return {'deltaForward':d*call_tail if kind=='call' else -d*put_tail,
        'gammaForward':d*pdf/(f*std),'vegaPerUnitVol':d*f*pdf*math.sqrt(t),
        'thetaPerYearFixedForwardDiscount':-d*f*pdf*vol/(2*math.sqrt(t)),
        'discountFactorSensitivity':_price(f,k,d,t,vol,kind)/d},'computed',(
            ['binary64_normal_tail_underflow'] if call_tail==0 or put_tail==0 else [])


def black76_greeks(c):
    fields(c,'currency forward strike discountFactor yearFraction volatility optionType contractMultiplier quantity scenarios requestedAssurance','black76Greeks')
    meta=metadata(c,'GF-M64',VERSION)
    if c['requestedAssurance']=='proof_required':return blocked(meta)
    if not isinstance(c['currency'],str) or not re.fullmatch('[A-Z]{3}',c['currency']):raise NumericalError('INVALID_CURRENCY','currency')
    f=bounded(c['forward'],'forward',0,1e6,open_lower=True)
    k=bounded(c['strike'],'strike',0,1e6,open_lower=True)
    d=bounded(c['discountFactor'],'discountFactor',0,10,open_lower=True)
    t=bounded(c['yearFraction'],'yearFraction',0,50)
    vol=bounded(c['volatility'],'volatility',0,5)
    multiplier=bounded(c['contractMultiplier'],'contractMultiplier',0,1e6,open_lower=True)
    quantity=bounded(c['quantity'],'quantity',-1e6,1e6)
    kind=c['optionType']
    if kind not in ('call','put'):raise NumericalError('OPTION_TYPE','optionType')
    if not isinstance(c['scenarios'],list) or len(c['scenarios'])>16:raise NumericalError('SCENARIO_LIMIT','scenarios')
    inputs=[];ids=set()
    for sc in c['scenarios']:
        fields(sc,'id forwardShift volatilityShift costPerUnit','scenarios')
        sid=identity(sc['id'],'scenarios.id')
        if sid in ids:raise NumericalError('DUPLICATE_SCENARIO_ID','scenarios.id')
        ids.add(sid)
        shift=bounded(sc['forwardShift'],'scenarios.forwardShift',-.99,10)
        dv=bounded(sc['volatilityShift'],'scenarios.volatilityShift',-5,5)
        cost=bounded(sc['costPerUnit'],'scenarios.costPerUnit',0,1e6)
        if not 0<f*(1+shift)<=1e6 or not 0<=vol+dv<=5:raise NumericalError('SCENARIO_DOMAIN','scenarios')
        inputs.append((sid,f*(1+shift),vol+dv,cost))
    price=_price(f,k,d,t,vol,kind)
    greeks,status,warnings=_greeks(f,k,d,t,vol,kind)
    scale=quantity*multiplier
    position={key:0. if scale==0 else None if value is None else scale*value for key,value in greeks.items()}
    scenarios=[]
    for sid,f1,v1,cost in inputs:
        p1=_price(f1,k,d,t,v1,kind)
        option=scale*(p1-price)
        hedge=None if position['deltaForward'] is None else -position['deltaForward']*(f1-f)
        cash_cost=abs(scale)*cost
        scenarios.append({'id':sid,'forward':f1,'volatility':v1,'pricePerUnit':p1,'positionOptionPnl':option,
            'fixedInitialPvDeltaHedgePnl':hedge,'transactionCost':cash_cost,
            'hedgedNetPnl':None if hedge is None else option+hedge-cash_cost})
    return {**meta,'computationStatus':'computed_provisional','executionStatus':'simulated_only','currency':c['currency'],
        'method':'black76_forward_greeks_direct_complementary_normal_tails','pricePerUnit':price,'positionPv':scale*price,
        'greekStatus':status,'greeksPerUnit':greeks,'positionGreeks':position,'precisionWarnings':warnings,'scenarios':scenarios,
        'units':{'price':'common_currency_per_underlying_unit','position':'quantity_times_contractMultiplier_underlying_units',
            'delta':'pv_change_per_forward_currency_unit','gamma':'pv_change_per_squared_forward_currency_unit',
            'vega':'pv_change_per_unit_annualized_decimal_volatility','theta':'pv_change_per_calendar_year_at_fixed_forward_and_discount',
            'discountSensitivity':'pv_change_per_unit_discount_factor','scenarioPnl':'common_currency_present_value'},
        'permittedUse':'numerical_research_only',
        'limitations':['European Black76 with supplied forward, discount, annualized volatility and time; no calibration, quote or rights verification.',
            'Forward PV derivatives, not spot Greeks; theta holds forward/discount fixed and excludes curve or forward drift.',
            'Zero time/volatility returns intrinsic value with Greeks unavailable; no arbitrary derivative assigned at a payoff kink.',
            'Binary64 normal tails can underflow; any such event is labeled. No arbitrary precision or tail-relative guarantee outside references.',
            'Scenarios hold time and discount fixed; initial PV-delta hedge is a revaluation diagnostic, not an intertemporal cash/borrow/margin strategy.',
            'Declared adverse costs only; no measured liquidity, latency, partial fills, impact or executable options arbitrage.',
            'GF-M64 empirical experiment not_run; complete-workload proof unsupported.']}
