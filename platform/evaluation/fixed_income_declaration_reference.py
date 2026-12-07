"""Independent 60-digit GF-M60 example oracle; never imports a quant producer.

All expected prices, DV01, lot/face, coupon, funding, margin, cost and path-risk
outputs are derived from documented inputs. The observed macOS example is not
an oracle for libm-dependent values. Tolerances apply to the Decimal reference,
not to an archived floating answer. This is a bounded worked-case evaluator,
not a general bond library or a change to the accepted producer's domain.
"""
from calendar import monthrange
from datetime import date
from decimal import Decimal as D, localcontext, ROUND_HALF_EVEN
import math


def _dates(bond, settlement):
    maturity=date.fromisoformat(bond['maturity']);frequency=bond['frequency'];dates=[];i=0
    while True:
        month=maturity.year*12+maturity.month-1-i*(12//frequency)
        y,m=divmod(month,12);d=date(y,m+1,min(maturity.day,monthrange(y,m+1)[1]))
        dates.append(d)
        if d<=settlement:return sorted(dates)
        i+=1


def _bond(bond, settlement, y):
    dates=_dates(bond,settlement);prev=dates[0];future=dates[1:]
    if bond['dayCount']=='30/360':
        def days(a,b):
            first=min(a.day,30);last=30 if b.day==31 and first==30 else b.day
            return 360*(b.year-a.year)+30*(b.month-a.month)+last-first
        elapsed=D(days(prev,settlement))/D(days(prev,future[0]))
    else:elapsed=D((settlement-prev).days)/D((future[0]-prev).days)
    coupon=D(bond['couponRate'])*100/bond['frequency'];base=1+y/bond['frequency']
    dirty=D(0)
    for k in range(len(future)):
        power=1-elapsed+k;cf=coupon+(100 if k==len(future)-1 else 0)
        dirty+=cf*((-power*base.ln()).exp())
    return dirty,coupon*elapsed


def _price(b,settlement,y):return _bond(b,settlement,y)[0]
def _dv01(b,settlement,y):return (_price(b,settlement,y-D('.0001'))-_price(b,settlement,y+D('.0001')))/2


def expectations(c):
    with localcontext() as ctx:
        ctx.prec=60
        result={}
        def put(path,value):result[path]=+D(value)
        a,b=c['long'],c['short'];settle=date.fromisoformat(c['settlement']);e=c['entry']
        ya,yb=D(e['longYield']),D(e['shortYield']);fa,lot=D(e['longFace']),D(c['hedgeLotFace'])
        pa,aa=_bond(a,settle,ya);pb,ab=_bond(b,settle,yb);da,db=_dv01(a,settle,ya),_dv01(b,settle,yb)
        exact=fa*da/db;lots=(exact/lot).to_integral_value(rounding=ROUND_HALF_EVEN);fb=lots*lot
        for side,face,p,accrued,dv in [('long',fa,pa,aa,da),('short',fb,pb,ab,db)]:
            for key,value in [('face',face),('dirtyPrice',p),('cleanPrice',p-accrued),('dv01Per100',dv)]:put('legs.'+side+'.'+key,value)
        put('legs.short.exactHedgeFace',exact);put('hedge.residualDv01',(fa*da-fb*db)/100);put('hedge.lotFace',lot)
        spread0=(ya-yb)*10000;target=D(e['targetSpreadBps']);ha,hb=D(e['longHaircut']),D(e['shortHaircut'])
        ca,cb=fa*pa/100,fb*pb/100;margin0=ca*ha+cb*hb
        entry=(ca+cb)*D(c['costs']['entryBpsOfPrice'])/10000
        for key,value in [('entrySpreadBps',spread0),('targetSpreadBps',target),('initialMarginDemand',margin0),('entryCost',entry)]:put(key,value)
        for i,path in enumerate(c['paths']):
            prefix=f'paths.{i}.';previous=settle;repo,reverse=D(e['repoRate']),D(e['reverseRepoRate'])
            carry,fin=D(0),D(0);pnl=[-entry];margins=[];residuals=[];flows=[]
            for j,mark in enumerate(path['marks']):
                when=date.fromisoformat(mark['date']);days=D((when-previous).days)
                fin+=(-ca*(1-ha)*repo+cb*reverse)*days/360
                for bond,face,sign,leg in [(a,fa,1,'long'),(b,fb,-1,'short')]:
                    coupon=face*D(bond['couponRate'])/bond['frequency']
                    for coupon_date in _dates(bond,previous)[1:]:
                        if previous<coupon_date<=when:
                            carry+=sign*coupon;flows.append(sign*coupon)
                y1a,y1b=D(mark['longYield']),D(mark['shortYield']);p1a,p1b=_price(a,when,y1a),_price(b,when,y1b)
                value=(fa*(p1a-pa)-fb*(p1b-pb))/100;total=value+carry+fin-entry
                margin=(fa*p1a*D(mark['longHaircut'])+fb*p1b*D(mark['shortHaircut']))/100
                residual=(fa*_dv01(a,when,y1a)-fb*_dv01(b,when,y1b))/100
                fields={'spreadBps':(y1a-y1b)*10000,'dirtyLong':p1a,'dirtyShort':p1b,'dirtyValueChange':value,
                    'couponCashToDate':carry,'financingToDate':fin,'cumulativePnl':total,'marginDemand':margin,
                    'marginCall':margin-margin0,'residualDv01':residual}
                for key,number in fields.items():put(prefix+f'marks.{j}.'+key,number)
                margins.append(margin);residuals.append(abs(residual));pnl.append(total)
                previous=when;repo,reverse=D(mark['repoRate']),D(mark['reverseRepoRate'])
            exit_cost=(fa*p1a+fb*p1b)/100*D(c['costs']['exitBpsOfPrice'])/10000;net=total-exit_cost
            for j,number in enumerate(flows):put(prefix+f'cashFlows.{j}.amount',number)
            for key,number in {'dirtyPriceChange':value,'couponCarry':carry,'repoFinancing':fin,'entryCost':-entry,'exitCost':-exit_cost}.items():put(prefix+'decomposition.'+key,number)
            peak,worst=D(0),D(0)
            for number in [*pnl,net]:peak=max(peak,number);worst=max(worst,peak-number)
            for key,number in [('netOutcome',net),('maxDrawdown',worst),('peakMarginDemand',max(margins)),('maxAbsResidualDv01',max(residuals))]:put(prefix+key,number)
        return result


def compare(c,result):
    expected=expectations(c);observed={}
    def walk(v,path=''):
        if isinstance(v,dict):
            for key,value in v.items():walk(value,f'{path}.{key}' if path else key)
        elif isinstance(v,list):
            for i,value in enumerate(v):walk(value,f'{path}.{i}')
        elif type(v) is float:observed[path]=v
    walk(result)
    if set(expected)!=set(observed):raise ValueError('Independent floating population differs: '+str(set(expected)^set(observed)))
    rows=[]
    for path,want in expected.items():
        value=observed[path]
        if not math.isfinite(value):raise ValueError('Non-finite value at '+path)
        # Price precision is far below one tick; cash bounds far below one cent.
        # DV01 hedge face uses cancellation-prone bumped prices and has a distinct
        # face-unit bound; discrete rounded lots are still checked exactly.
        tolerance=D('.001') if path=='legs.short.exactHedgeFace' else D('1e-10') if any(path.endswith(k) for k in ('dirtyPrice','cleanPrice','dv01Per100','dirtyLong','dirtyShort')) else D('1e-7')
        diff=abs(D.from_float(value)-want)
        if diff>tolerance:raise ValueError('Independent Decimal reference exceeded at '+path+': '+str(diff))
        rows.append({'path':path,'expectedDecimal':str(want),'observed':value,'absoluteDifference':str(diff),'tolerance':str(tolerance)})
    return rows
