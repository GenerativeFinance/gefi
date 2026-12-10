"""Independent synthetic quote-to-route reconciliation; no payment execution."""
from __future__ import annotations

import argparse
from copy import deepcopy
from datetime import datetime, timedelta
from decimal import Decimal, localcontext, ROUND_CEILING, ROUND_FLOOR
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
QUANT=HERE.parent/'services/quant-engine'
if str(QUANT) not in sys.path:sys.path.insert(0,str(QUANT))
from gefi_quant.payment_quote_decision import recommend_payment_quote, validate_payment_quote  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
import gfm14_payment_routing_experiment as retained  # noqa: E402

PLAN=HERE/'protocols/gfm14-quote-decision-v1.json'
FIXTURE=HERE/'fixtures/gfm14-quote-decision-v1.json'
RETAINED_HASHES={'development-attempt-1.json':'a7e68b77441616800b3fdc216a548a275fccbc38bee38e52f13888fd4652e387',
                 'final-attempt-1.json':'d5874a548ae842bb6b8f19ae53c61f6df3c1ca224b13e286ab7c872fb1119e57'}


def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def digest(value):return sha256(canonical(value)).hexdigest()
def fixture():return json.loads(FIXTURE.read_text())
def instant(text):return datetime.fromisoformat(text.replace('Z','+00:00'))
def ratio(r):return Decimal(r['numerator'])/Decimal(r['denominator'])


def retained_readback():
    protocol=json.loads(retained.PROTOCOL.read_text());rows=[]
    for name,expected in RETAINED_HASHES.items():
        raw=(retained.RESULTS/name).read_bytes();r=json.loads(raw)
        valid=sha256(raw).hexdigest()==expected and r['protocolSha256']==digest(protocol) and r['contract']==retained.to_contract(protocol,r)
        rows.append({'path':'results/gfm14-payment-routing/'+name,'fileSha256':sha256(raw).hexdigest(),
                     'unchangedAndContractConsistent':valid,'states':r['contract']['states'],
                     'comparablePayments':r['holdout']['comparable'],'meanRealisedSavingsBps':r['holdout']['meanRealisedSavingsBps'],
                     'scope':'original synthetic world only; no new final population or payment execution'})
    return rows


def invoke(c):
    try:return recommend_payment_quote(c)
    except NumericalError as e:return {'error':{'code':e.code,'field':e.field}}


def audit(row,out):
    issues=[]
    def eq(a,b,field):
        if a!=b:issues.append({'field':field,'expected':b,'actual':a})
    if 'expectedError' in row:
        eq(out,{'error':row['expectedError']},'typedRefusal');return issues
    if 'error' in out:return [{'field':'unexpectedError','actual':out}]
    c,e=row['input'],row['expected'];router=c['router'];p=router['payment'];hops={h['hopId']:h for h in router['hops']}
    eq(out['result'],e['result'],'result')
    eq(None if out['recommendedRoute'] is None else out['recommendedRoute']['routeId'],e['recommendedRouteId'],'recommendedRouteId')
    eq(None if out['recommendedRoute'] is None else out['recommendedRoute']['landedAmountMinor'],e['landedAmountMinor'],'landedAmountMinor')
    eq([r['routeId'] for r in out['feasibleRoutes']],e['feasibleRouteIds'],'feasibleRouteIds')
    eq({r['routeId']:sorted({x['reason'] for x in r['rejectionReasons']}) for r in out['rejectedRoutes']},e['rejectedReasons'],'rejectedReasons')
    for k,v in {'configurationSha256':digest(c),'baseRouterConfigurationSha256':digest(router),
                'modelVersion':'payment-quote-decision-1.0.0','routerVersion':'payment-router-1.0.0',
                'availabilityVersion':'payment-route-eval-1.0.0','decisionAt':p['requestTime'],
                'paymentId':p['paymentId'],'amountMinor':p['amountMinor'],'sourceCurrency':p['sourceCurrency'],
                'destinationCurrency':p['destinationCurrency'],'declaredOutages':c['outages'],'declaredQuoteTerms':router['hops'],
                'quoteAuthenticity':'not_assessed','executionStatus':'not_requested',
                'paymentInitiation':'not_supported_recommendation_only','feeTierSelection':'caller_selected_flat_quote_terms_only'}.items():eq(out.get(k),v,k)
    eq(out['recommendedRoute'],out['feasibleRoutes'][0] if out['feasibleRoutes'] else None,'selectedFirstFeasible')
    feasible_ids={r['routeId'] for r in out['feasibleRoutes']}
    eq(bool(feasible_ids & {r['routeId'] for r in out['rejectedRoutes']}),False,'disjointFeasibleRejected')
    if 'callerSelectedFeeTier' in row:
        tier=row['callerSelectedFeeTier'];a=int(p['amountMinor']);hop=router['hops'][0]
        eq(int(tier['minAmountMinor'])<=a<=int(tier['maxAmountMinor']),True,'callerTier.amountRange')
        eq((hop['fixedFeeMinor'],hop['percentageFee']),(tier['fixedFeeMinor'],tier['percentageFee']),'callerTier.terms')
    for route in [*out['feasibleRoutes'],*out['rejectedRoutes']]:
        successful=route['routeId'] in feasible_ids
        with localcontext() as ctx:
            ctx.prec=60
            amount=Decimal(p['amountMinor']);t=instant(p['requestTime']);currency=p['sourceCurrency'];node=p['sourceNode'];fees={};reasons=[];seen={node}
            for leg in route['hops']:
                h=hops[leg['hopId']];fx=h['fxQuote'];start=t;arrival=start+timedelta(minutes=h['settlementMinutes'])
                eq((leg['provider'],leg['fromNode'],leg['toNode'],leg['fromCurrency'],leg['toCurrency']),
                   (h['provider'],node,h['toNode'],currency,h['toCurrency']),'identity.hopTerms')
                eq(h['toNode'] in seen,False,'identity.simplePath');seen.add(h['toNode'])
                eq((leg['startTime'],leg['arrivalTime']),(start.strftime('%Y-%m-%dT%H:%M:%SZ'),arrival.strftime('%Y-%m-%dT%H:%M:%SZ')),'identity.hopTime')
                for flag,reason in [('available','hop_unavailable'),('complianceEligible','ineligible_compliance'),('sanctionsCleared','ineligible_sanctions')]:
                    if not h[flag]:reasons.append(reason)
                if start.strftime('%H:%M:%S')>h['cutoffTime']+':00':reasons.append('missed_cutoff')
                valid_fx=h['fromCurrency']==h['toCurrency'];rate=Decimal(1)
                if not valid_fx:
                    if fx is None:reasons.append('no_quote')
                    else:
                        for k,v in fx.items():eq(leg['quote'].get(k),v,'quote.'+k)
                        rate=Decimal(fx['rate']) if fx['baseCurrency']==h['fromCurrency'] else Decimal(1)/Decimal(fx['rate'])
                        eq(ratio(leg['quote']['effectiveRate']),rate,'arithmetic.conversionDirection')
                        if instant(fx['quotedAt'])>instant(p['requestTime']):reasons.append('quote_withheld_after_request')
                        elif start>=instant(fx['expiresAt']):reasons.append('expired_quote')
                        else:valid_fx=True
                else:eq(leg['quote'],None,'quote.sameCurrency')
                if amount is not None:
                    if h['maxAmountMinor'] is not None and amount>Decimal(h['maxAmountMinor']):reasons.append('insufficient_liquidity')
                    fee=Decimal(h['fixedFeeMinor'])+(Decimal(h['percentageFee'])*amount).to_integral_value(rounding=ROUND_CEILING)
                    net=amount-fee
                    eq((leg['amountInMinor'],leg['feeMinor'],leg['netMinor']),(str(int(amount)),str(int(fee)),str(int(net))),'arithmetic.principalFeeNet')
                    fees[currency]=fees.get(currency,0)+int(fee)
                    if net<=0:reasons.append('fees_exceed_amount');amount=None
                    elif not valid_fx:amount=None
                    else:
                        exact=net*rate*(Decimal(10)**(router['currencies'][h['toCurrency']]-router['currencies'][currency]))
                        landed=exact.to_integral_value(rounding=ROUND_FLOOR)
                        eq(leg['amountOutMinor'],str(int(landed)),'arithmetic.convertedAmount')
                        eq(ratio(leg['fxRoundingResidualMinor']),exact-landed,'arithmetic.roundingResidual')
                        amount=landed
                    if amount is None:
                        eq((leg['amountOutMinor'],leg['fxRoundingResidualMinor']),(None,None),'arithmetic.unavailableConversion')
                else:eq(leg['amountInMinor'],None,'arithmetic.unavailablePriorLeg')
                for o in c['outages']:
                    target=h['hopId'] if o['targetKind']=='hop' else h['provider']
                    if target==o['target'] and start<instant(o['endsAt']) and arrival>=instant(o['startsAt']):reasons.append('declared_outage')
                node,currency,t=h['toNode'],h['toCurrency'],arrival
            eq((node,currency),(p['destinationNode'],p['destinationCurrency']),'identity.destination')
            if p['deadline'] and t>instant(p['deadline']):reasons.append('misses_deadline')
            if successful:
                eq(sorted(set(reasons)),[],'infeasible.success')
                eq(route.get('rejectionReasons',[]),[],'infeasible.rejectionFlag')
                eq(route['landedAmountMinor'],str(int(amount)) if amount is not None else None,'arithmetic.landed')
                ref=Decimal(p['amountMinor'])*Decimal(p['referenceRate'])*(Decimal(10)**(router['currencies'][currency]-router['currencies'][p['sourceCurrency']]))
                eq(ratio(route['referenceLandedMinor']),ref,'arithmetic.referenceLanded')
                eq(ratio(route['totalCostDestinationMinor']),ref-amount if amount is not None else None,'arithmetic.destinationCost')
                eq(route['feesByCurrency'],{k:str(v) for k,v in sorted(fees.items())},'arithmetic.feeCurrencies')
    return issues


def negative_controls(rows):
    cases={r['id']:r for r in fixture()['cases']};by_id={r['caseId']:r['observed'] for r in rows}
    changes=[('base-nested-fees',['recommendedRoute','landedAmountMinor'],'7961'),
             ('base-nested-fees',['recommendedRoute','hops',0,'feeMinor'],'19'),
             ('base-nested-fees',['recommendedRoute','hops',0,'netMinor'],'9981'),
             ('base-nested-fees',['recommendedRoute','hops',1,'amountInMinor'],'4989'),
             ('base-nested-fees',['recommendedRoute','feesByCurrency'],{'USD':'35'}),
             ('inverse-quote',['recommendedRoute','hops',0,'quote','effectiveRate'],{'numerator':'5','denominator':'4'}),
             ('forward-quote',['recommendedRoute','hops',0,'quote','quoteId'],'another-quote'),
             ('forward-quote',['recommendedRoute','hops',0,'quote','expiresAt'],'2026-03-02T08:59:00Z'),
             ('fee-tier-9999',['recommendedRoute','hops',0,'fxRoundingResidualMinor'],{'numerator':'0','denominator':'1'}),
             ('base-nested-fees',['configurationSha256'],'0'*64),
             ('base-nested-fees',['paymentId'],'different-payment'),
             ('base-nested-fees',['executionStatus'],'executed'),
             ('base-nested-fees',['quoteAuthenticity'],'verified'),
             ('base-nested-fees',['declaredQuoteTerms',0,'fixedFeeMinor'],'0'),
             ('truncated-no-survivor',['result'],'route_recommended')]
    controls=[]
    for cid,path,replacement in changes:
        changed=deepcopy(by_id[cid]);target=changed
        for k in path[:-1]:target=target[k]
        before=target[path[-1]];target[path[-1]]=replacement
        try:validate_payment_quote(cases[cid]['input'],changed);rejected=False
        except ValueError:rejected=True
        controls.append({'caseId':cid,'path':path,'before':before,'after':replacement,'rejected':rejected})
    for cid in ('quote-expiry-at-request','partial-hop-outage','all-liquidity-insufficient'):
        changed=deepcopy(by_id[cid]);promoted=deepcopy(changed['rejectedRoutes'][0]);promoted.pop('rejectionReasons',None);promoted['rank']=1
        changed.update(result='route_recommended',recommendedRoute=promoted,feasibleRoutes=[promoted],rejectedRoutes=[])
        try:validate_payment_quote(cases[cid]['input'],changed);rejected=False
        except ValueError:rejected=True
        controls.append({'caseId':cid,'mutation':'promote rejected route to successful result','rejected':rejected})
    return controls


def run():
    plan=json.loads(PLAN.read_text());rows=[]
    for case in fixture()['cases']:
        observed=invoke(case['input']);rows.append({'caseId':case['id'],'inputSha256':digest(case['input']),'observed':observed,'issues':audit(case,observed)})
    original=retained_readback();controls=negative_controls(rows)
    computed=[r for r in rows if 'error' not in r['observed']]
    values={'decision-mismatch-count':sum(bool(r['issues']) for r in rows),
            'arithmetic-mismatch-count':sum(any(i['field'].startswith('arithmetic.') for i in r['issues']) for r in rows),
            'infeasible-success-count':sum(any(i['field'].startswith('infeasible.') for i in r['issues']) for r in rows),
            'readback-escape-count':sum(not c['rejected'] for c in controls),
            'retained-study-change-count':sum(not r['unchangedAndContractConsistent'] for r in original)}
    metrics=[{'id':c['metricId'],'unit':c['unit'],'value':values[c['metricId']],
              'denominator':len(controls) if c['id']=='readback-escape' else len(original) if c['id']=='retained-study-change' else len(rows),
              'interval':None} for c in plan['criteria']]
    contract={'criteria':plan['criteria'],'metrics':metrics,'criterionOutcomes':{c['id']:retained.criterion_outcome(c,next(m for m in metrics if m['id']==c['metricId'])) for c in plan['criteria']},
              'states':{'computation':retained.contract_status(plan['criteria'],metrics),'proof':'not_run','privacy':'not_run','review':'unreviewed'},'limitations':plan['limitations']}
    baselines=[]
    for r in computed:
        out=r['observed'];direct=sorted((x for x in out['feasibleRoutes'] if x['hopCount']==1),key=lambda x:(-int(x['landedAmountMinor']),x['arrivalTime'],x['routeId']))
        baselines.append({'caseId':r['caseId'],'destinationCurrency':out['destinationCurrency'],
                          'chosenWithoutOutages':out['recommendationWithoutOutages'],
                          'chosenUnderOutages':None if out['recommendedRoute'] is None else out['recommendedRoute']['routeId'],
                          'cheapestFeasibleDirect':direct[0]['routeId'] if direct else None,
                          'quotedSavingsDestinationMinor':None if not direct or out['recommendedRoute'] is None else str(int(out['recommendedRoute']['landedAmountMinor'])-int(direct[0]['landedAmountMinor']))})
    return {'profile':plan['id'],'dataKind':'synthetic','protocolSha256':sha256(PLAN.read_bytes()).hexdigest(),'fixtureSha256':sha256(FIXTURE.read_bytes()).hexdigest(),
            'contract':contract,'counts':{'cases':len(rows),'computed':len(computed),'expectedRefusals':2,'exactReadbacks':sum(not r['issues'] for r in rows),
            'successfulRecommendations':sum(r['observed']['result']=='route_recommended' for r in computed),'mutationControls':len(controls)},
            'originalStudyReadback':original,'baseline':baselines,'negativeControls':controls,'rows':rows}


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path,required=True);args=parser.parse_args();r=run()
    with args.out.open('x') as f:json.dump(r,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'counts':r['counts'],'states':r['contract']['states'],'criteria':r['contract']['criterionOutcomes']}))
    raise SystemExit(0 if r['contract']['states']['computation']=='passed' else 1)


if __name__=='__main__':main()
