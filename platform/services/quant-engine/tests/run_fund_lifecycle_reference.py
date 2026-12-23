"""Retain the preregistered authored GF-M39 reference population, never a holdout.

Expected values use whole-minor/Fraction equations and a closed-form dated
two-flow return, not any producer calculation. Existing 22-case study is separate.
"""
from copy import deepcopy
from datetime import date,datetime,timezone
from decimal import Decimal,localcontext
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import platform,resource,subprocess,sys,time
from jsonschema import Draft202012Validator
from test_fund_cash_model import config,oracle
from gefi_quant.fund_cash_model import fund_cash_model

ROOT=Path(__file__).resolve().parents[3]
PROTOCOL=ROOT/'evaluation/protocols/gfm39-fund-lifecycle-conformance.json'
QUANT=ROOT/'services/quant-engine'

def encode(v):return json.dumps(v,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def h(v):return sha256(v).hexdigest()
def stamp():return datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
def multiple(n,d):return {'status':'undefined','reason':'zero_paid_in','numerator':None,'denominator':None} if not d else {'status':'finite','numerator':str(F(n,d).numerator),'denominator':str(F(n,d).denominator)}

def run(out):
    if out.exists():raise SystemExit('Refusing to replace a retained attempt')
    paths=[QUANT/'gefi_quant/fund_cash_model.py',Path(__file__),QUANT/'tests/test_fund_cash_model.py',QUANT/'declarations/fund-cash-model-1.0.0.json',PROTOCOL]
    revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    dirty=subprocess.check_output(['git','status','--porcelain','--',*[str(p) for p in paths]],cwd=ROOT,text=True)
    if dirty:raise SystemExit('Reference source/protocol must be committed before measurement')
    started=stamp();wall=time.monotonic();cpu=time.process_time()
    d=json.loads((QUANT/'declarations/fund-cash-model-1.0.0.json').read_bytes())
    iv,ov=Draft202012Validator(d['inputSchema']),Draft202012Validator(d['outputSchema'])
    cases=[];checks=[]
    def check(group,label,expected,observed):
        checks.append({'criterion':group,'label':label,'expected':expected,'observed':observed,'matched':expected==observed})
    for profile in range(4):
        for fulfillment in (0,500000,1000000):
            for fee_method in ('explicit_amounts','original_commitment_ACT365F'):
                c=config();c['plan']['lps'][0]['callFulfillmentPpm']=fulfillment
                if fee_method!='explicit_amounts':c['feeTerms'].update(method=fee_method,annualRatePpm=20000,amountsMinor=None)
                c['postingDates'][1]=('2026-01-01','2026-04-07','2026-06-30','2026-12-31')[profile]
                if profile==1:c['minimumLiquidityMinor']=['100','200']
                if profile==2:c['valuation'].update(portfolioNavMinor='2500',otherAssetsMinor='400',accruedLiabilitiesMinor='300',accruedCarryMinor='200')
                if profile==3:c['plan']['periods'][1].update(portfolioDistributionsMinor='0',lpDistributionsMinor='0')
                identity=f'profile-{profile}-paid-{fulfillment}-fee-{fee_method}';before=deepcopy(c)
                rows,nav=oracle(c);r=fund_cash_model(c);iv.validate(c);ov.validate(r)
                check('reexecution-mismatches',identity+'/input-unchanged',before,c)
                check('reexecution-mismatches',identity+'/replay-sha256',h(encode(r)),h(encode(fund_cash_model(c))))
                for i,expected in enumerate(rows):
                    for k,v in expected.items():check('financial-reference-mismatches',f'{identity}/{i}/{k}',v,r['cashFlowTable'][i][k])
                check('financial-reference-mismatches',identity+'/nav',str(nav),r['navBridge']['netAssetValueMinor'])
                paid=sum(int(row['paidCallsMinor']) for row in rows)
                investments=sum(int(row['amountMinor']) for row in c['investmentDetails'])
                portfolio=sum(int(p['portfolioDistributionsMinor']) for p in c['plan']['periods'])
                distributions=sum(int(p['lpDistributionsMinor']) for p in c['plan']['periods'])
                for basis,a,b,n in [('gross',investments,portfolio,int(c['valuation']['portfolioNavMinor'])),('net',paid,distributions,nav)]:
                    for name,value in [('dpi',b),('rvpi',n),('tvpi',b+n),('moic',b+n)]:
                        expected=multiple(value,a)
                        if n<0 and name!='dpi' and a:expected={'status':'unavailable','reason':'negative_fund_nav_requires_liability_allocation','numerator':None,'denominator':None}
                        check('return-reference-mismatches',identity+'/'+basis+'/'+name,expected,r['returns'][basis][name])
                # Closed-form rate exists for these two portfolio flows only
                # when no terminal mark is supplied and an exit was included.
                if profile in (0,1):
                    with localcontext() as ctx:
                        ctx.prec=80;days=(date.fromisoformat(c['postingDates'][1])-date.fromisoformat(c['postingDates'][0])).days
                        rate=(Decimal('1.2').ln()*365/days).exp()-1
                    difference=abs(Decimal(str(r['returns']['gross']['irr']['annualRate']))-rate)
                    check('return-reference-mismatches',identity+'/analytical-rate-tolerance',True,difference<=Decimal('1e-12'))
                for i,(p,row) in enumerate(zip(c['plan']['periods'],r['cashFlowTable'])):
                    expected=int(row['openingCashMinor'])+int(row['paidCallsMinor'])+int(p['portfolioDistributionsMinor'])-int(row['investmentsMinor'])-int(row['feesMinor'])-int(p['expensesMinor'])-int(p['lpDistributionsMinor'])
                    check('invariant-violations',f'{identity}/{i}/cash',str(expected),row['closingCashMinor'])
                    check('invariant-violations',f'{identity}/{i}/distribution',p['lpDistributionsMinor'],str(sum(int(lp['distributionMinor']) for lp in r['lpPlan']['periods'][i]['lps'])))
                    check('invariant-violations',f'{identity}/{i}/unfunded',row['unfundedOriginalCommitmentMinor'],str(int(row['uncalledOriginalCommitmentMinor'])+int(row['unpaidCallsMinor'])))
                check('missing-state-violations',identity+'/forecast-error',{'status':'unavailable','reason':'no_permitted_realised_observations_in_this_run'},r['forecastError'])
                if fulfillment==0:check('missing-state-violations',identity+'/zero-paid-in','undefined',r['returns']['net']['tvpi']['status'])
                if nav<0:check('missing-state-violations',identity+'/negative-nav-irr','negative_fund_nav_requires_liability_allocation',r['returns']['net']['irr']['reason'])
                if profile==3:check('missing-state-violations',identity+'/missing-exit',True,int(r['liquidity']['maxFundingGapMinor'])>0)
                cases.append({'id':identity,'input':c,'inputSha256':h(encode(c)),'expected':{'cashRows':rows,'netNavMinor':str(nav)},'observed':r,'outputSha256':h(encode(r))})
    c=config();c.update(mode='seeded_timing',timing={'seed':'9007199254740993','scenarioCount':4,'investmentDelays':[{'delayPeriods':0,'weight':'1'}],'distributionDelays':[{'delayPeriods':1,'weight':'1'}],'quantiles':['0.5','1']})
    r=fund_cash_model(c);iv.validate(c);ov.validate(r)
    for row in r['scenarios']:
        check('financial-reference-mismatches','late-exit/dropped-'+str(row['scenarioIndex']),'12000',row['beyondTerm']['droppedPortfolioDistributionsMinor'])
        check('financial-reference-mismatches','late-exit/gap-'+str(row['scenarioIndex']),'500',row['liquidity']['maxFundingGapMinor'])
        check('missing-state-violations','late-exit/marks-'+str(row['scenarioIndex']),'terminal_marks_not_bound_to_timing_scenario',row['returns']['reason'])
    check('reexecution-mismatches','seeded/replay',h(encode(r)),h(encode(fund_cash_model(c))))
    counts={criterion['id']:sum(not x['matched'] for x in checks if x['criterion']==criterion['id']) for criterion in json.loads(PROTOCOL.read_bytes())['criteria']}
    report={'experimentId':'GF-M39','experimentVersion':'fund-lifecycle-v1','modelDefinitionId':'model-fund-cash-flow-modeler',
        'protocolSha256':h(PROTOCOL.read_bytes()),'sourceRevision':revision,'startedAt':started,'completedAt':stamp(),
        'scope':'authored_synthetic_numerical_conformance_not_predictive_or_blinded',
        'environment':{'python':sys.version,'executable':sys.executable,'executableSha256':h(Path(sys.executable).read_bytes()),'platform':platform.platform()},
        'command':[sys.executable,*sys.argv], 'sourceFiles':{str(p.relative_to(ROOT)):h(p.read_bytes()) for p in paths},
        'resources':{'wallSeconds':time.monotonic()-wall,'cpuSeconds':time.process_time()-cpu,'maxRssBytes':resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,'osCpuMemoryIsolation':False},
        'population':{'referenceCases':len(cases),'checks':len(checks),'seededPaths':len(r['scenarios'])},'criteria':counts,
        'status':'failed' if any(counts.values()) else 'passed','cases':cases,'seeded':{'input':c,'observed':r},'checks':checks,
        'limitations':['No Excel or LibreOffice execution: independent Python Fraction/80-digit Decimal references.','Authored development-visible synthetic cases, no empirical forecast or institutional-data performance claim.','The original passed22case report is unchanged and applies to its own producer versions.']}
    out.mkdir(parents=True);(out/'report.json').write_bytes(encode(report)+b'\n')
    print(json.dumps({k:report[k] for k in ('status','population','criteria','resources')},sort_keys=True))
    if report['status']!='passed':raise SystemExit(1)

if __name__=='__main__':run(Path(sys.argv[1]))
