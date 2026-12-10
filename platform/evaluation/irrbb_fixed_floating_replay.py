"""Independent 80-digit periodic cash reference for a bounded GF-M82 book.

The oracle imports no producer, principal, discounting or rounding helpers.
The paired basis stress changes a supplied reset margin, not discount curves.
"""
from copy import deepcopy
from decimal import Decimal, localcontext, ROUND_HALF_EVEN
from hashlib import sha256
import json
from pathlib import Path
import re
import sys

QUANT=Path(__file__).resolve().parents[1]/'services/quant-engine'
if str(QUANT) not in sys.path:sys.path.insert(0,str(QUANT))
VERSION='irrbb-fixed-floating-replay-1.0.0'
TOLERANCE=Decimal('1e-50')
D=Decimal


def digest(value):return sha256(json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()
def posted(value):return str(int(value.quantize(D(1),rounding=ROUND_HALF_EVEN)))


def apply_reset_basis(c,stress):
    if set(stress)!={'id','unit','instrumentId','bps'} or stress['unit']!='annual_nominal_basis_points' or type(stress['bps']) is not int or abs(stress['bps'])>1000:
        raise ValueError('BASIS_UNIT_OR_SIZE')
    child=deepcopy(c)
    targets=[i for i in child['instruments'] if i['id']==stress['instrumentId']]
    if len(targets)!=1 or targets[0]['kind']!='floating':raise ValueError('BASIS_REQUIRES_ONE_FLOATING_INSTRUMENT')
    targets[0]['spreadPpm']+=100*stress['bps']
    # The supplied current coupon, zero curve, curve shocks and all principal
    # timings remain unchanged. This is not a new native shock kind.
    return child


def oracle(c):
    """Return unposted cash/PV/interest, using no accepted pricing helpers."""
    with localcontext() as context:
        context.prec=80
        if c['floorPpm'] is not None or c['requestedAssurance']!='none':raise ValueError('ORACLE_PROFILE')
        m=c['periodsPerYear'];h=c['niiHorizonPeriods'];n=len(c['baseCurvePpm'])
        if type(m) is not int or m not in (1,2,4,12) or not 1<=h<=n<=120:raise ValueError('ORACLE_GRID')
        if c['balanceSheetTreatment'] not in ('run_off','constant_balance_sheet'):raise ValueError('ORACLE_TREATMENT')
        scenarios=[('base',[0]*n)]
        for s in c['shocks']:
            if s['kind']=='parallel':shifts=[s['bps']]*n
            elif s['kind']=='tenor' and len(s['bps'])==n:shifts=s['bps']
            else:raise ValueError('ORACLE_SHOCK')
            if any(type(x) is not int or abs(x)>1000 for x in shifts):raise ValueError('ORACLE_SHOCK_UNIT')
            scenarios.append((s['id'],shifts))
        out=[]
        for sid,shifts in scenarios:
            rates=[z+100*b for z,b in zip(c['baseCurvePpm'],shifts)]
            factors=[D(1)]+[(D(1)+D(z)/(D(1_000_000)*m))**(-t) for t,z in enumerate(rates,1)]
            forwards=[D(0)]+[factors[t-1]/factors[t]-1 for t in range(1,n+1)]
            detail=[];eve=nii=D(0)
            for instrument in c['instruments']:
                kind=instrument['kind'];T=instrument['maturityPeriods'];N=D(instrument['notionalMinor'])
                if kind not in ('fixed','floating') or instrument['nmd'] is not None or instrument['amortisation'] not in ('bullet','linear') or not 0<T<=n:
                    raise ValueError('ORACLE_SUPPORTED_FIXED_FLOATING_ONLY')
                sign=D(1) if instrument['side']=='asset' else D(-1)
                # Derive opening exposure directly, rather than calling or
                # copying the accepted principal-scheduler output.
                cash=[];pv=income=D(0)
                for t in range(1,T+1):
                    opening=N if instrument['amortisation']=='bullet' else N*D(T-t+1)/T
                    principal=(N if t==T else D(0)) if instrument['amortisation']=='bullet' else N/T
                    rate=(D(instrument['couponPpm'])/D(1_000_000)/m if kind=='fixed' or t==1 else
                          forwards[t]+D(instrument['spreadPpm'])/D(1_000_000)/m)
                    interest=opening*rate
                    pv+=(interest+principal)*factors[t]
                    if t<=h:income+=interest
                    cash.append({'periodEnd':t,'yearsAfterValuation':f'{t}/{m}','openingPrincipalMinor':opening,
                                 'interestMinor':interest,'principalMinor':principal,'closingPrincipalMinor':opening-principal,
                                 'discountFactor':factors[t],'discountedCashMinor':(interest+principal)*factors[t]})
                replacement=[]
                if c['balanceSheetTreatment']=='constant_balance_sheet':
                    for t in range(1,h+1):
                        # Principal paid AT t earns nothing until t+1.
                        replaced=(N if t>T else D(0)) if instrument['amortisation']=='bullet' else N*D(min(t-1,T))/T
                        spread=instrument['spreadPpm'] if kind=='floating' else instrument['replacementSpreadPpm']
                        rate=forwards[t]+D(spread)/D(1_000_000)/m
                        interest=replaced*rate;income+=interest
                        replacement.append({'periodEnd':t,'openingReplacementPrincipalMinor':replaced,'interestMinor':interest})
                if sum(row['principalMinor'] for row in cash)!=N:raise ValueError('REFERENCE_PRINCIPAL_CONSERVATION')
                eve+=sign*pv;nii+=sign*income
                detail.append({'id':instrument['id'],'side':instrument['side'],'presentValue':sign*pv,'horizonInterest':sign*income,
                               'originalCash':cash,'replacementNiiOnly':replacement})
            out.append({'shockId':sid,'shockedCurvePpm':rates,'discountFactors':factors[1:],'eve':eve,'nii':nii,'instruments':detail})
        return out


def ratio_decimal(value):
    if not isinstance(value,dict) or set(value)!={'numerator','denominator'}:raise ValueError('RATIONAL_FIELDS')
    for k in value:
        if not isinstance(value[k],str) or not re.fullmatch(r'-?(?:0|[1-9][0-9]*)',value[k]):raise ValueError('RATIONAL_REPRESENTATION')
    if int(value['denominator'])<=0:raise ValueError('RATIONAL_DENOMINATOR')
    return D(value['numerator'])/D(value['denominator'])


def compare_result(c,actual,reference):
    with localcontext() as context:
        context.prec=80
        checks=[]
        def exact(path,expected,observed,kind='identity'):
            checks.append({'path':path,'kind':kind,'expected':expected,'observed':observed,
                           'matches':json.dumps(expected,sort_keys=True,allow_nan=False)==json.dumps(observed,sort_keys=True,allow_nan=False)})
        def near(path,expected,observed):
            actual_value=ratio_decimal(observed);residual=abs(actual_value-expected)
            checks.append({'path':path,'kind':'valuation_or_earnings','expected':str(expected),'observed':str(actual_value),
                           'absoluteResidualMinor':str(residual),'matches':residual<=TOLERANCE})
        try:
            exact('model','GF-M82',actual['model'])
            exact('modelVersion','irrbb-1.0.0',actual['modelVersion'])
            exact('computationStatus','computed',actual['computationStatus'])
            exact('configurationSha256',digest(c),actual['configurationSha256'])
            exact('currency',c['currency'],actual['currency'])
            exact('supervisoryOutlierTest','not_evaluated',actual['supervisoryOutlierTest'])
            exact('behaviouralAssumptions','supplied_not_estimated',actual['behaviouralAssumptions'])
            exact('balanceSheetTreatment',{'eve':'run_off','nii':c['balanceSheetTreatment']},actual['balanceSheetTreatment'])
            exact('measures',{'eve':'discounted_run_off_cash_flows_assets_minus_liabilities','nii':f"interest_over_{c['niiHorizonPeriods']}_periods_{c['balanceSheetTreatment']}"},actual['measures'])
            exact('scenarioCount',len(reference),len(actual['results']))
            for index,(expected,observed) in enumerate(zip(reference,actual['results'])):
                name=f'results.{index}.'
                exact(name+'shockId',expected['shockId'],observed['shockId'])
                exact(name+'shockedCurvePpm',expected['shockedCurvePpm'],observed['shockedCurvePpm'])
                for key in ('eve','nii'):
                    near(name+key,expected[key],observed[key])
                    exact(name+key+'Minor',posted(expected[key]),observed[key+'Minor'],'posted')
                    exact(name+'delta'+key.title()+'Minor',posted(expected[key]-reference[0][key]),observed['delta'+key.title()+'Minor'],'posted')
                exact(name+'instrumentCount',len(expected['instruments']),len(observed['instruments']))
                for k,(e,o) in enumerate(zip(expected['instruments'],observed['instruments'])):
                    exact(name+f'instruments.{k}.id',e['id'],o['id'])
                    for key in ('presentValue','horizonInterest'):near(name+f'instruments.{k}.'+key,e[key],o[key])
        except (KeyError,ValueError,TypeError,ZeroDivisionError,IndexError) as error:
            checks.append({'path':'readableResult','kind':'identity','matches':False,'error':type(error).__name__})
        return {'status':'passed' if all(c['matches'] for c in checks) else 'failed','checks':checks}


def plain(value):
    if isinstance(value,D):return str(value)
    if isinstance(value,list):return [plain(v) for v in value]
    if isinstance(value,dict):return {k:plain(v) for k,v in value.items()}
    return value


def replay_fixture(fixture):
    from gefi_quant.irrbb import irrbb  # Only the execution path imports the producer.
    with localcontext() as context:
        context.prec=80
        executions=[];paired=[]
        for case in fixture['cases']:
            c=case['input'];child=apply_reset_basis(c,case['basisStress'])
            outputs={}
            for tag,config in [('parent',c),('reset-basis',child)]:
                expected=oracle(config);actual=irrbb(deepcopy(config));outputs[tag]=(expected,actual)
                executions.append({'caseId':case['id'],'configurationRole':tag,'input':config,'inputSha256':digest(config),
                                   'observed':actual,'reference':plain(expected),'validation':compare_result(config,actual,expected)})
            base_ref,base_actual=outputs['parent'];basis_ref,basis_actual=outputs['reset-basis']
            rows=[]
            for p,b in zip(base_actual['results'],basis_actual['results']):
                rows.append({'shockId':p['shockId'],'resetBasisDeltaEveMinor':posted(ratio_decimal(b['eve'])-ratio_decimal(p['eve'])),
                             'resetBasisDeltaNiiMinor':posted(ratio_decimal(b['nii'])-ratio_decimal(p['nii'])),
                             'combinedDeltaEveFromOriginalBaseMinor':posted(ratio_decimal(b['eve'])-ratio_decimal(base_actual['results'][0]['eve'])),
                             'combinedDeltaNiiFromOriginalBaseMinor':posted(ratio_decimal(b['nii'])-ratio_decimal(base_actual['results'][0]['nii']))})
            paired.append({'caseId':case['id'],'stress':case['basisStress'],'parentInputSha256':digest(c),'basisInputSha256':digest(child),
                           'rows':rows,'scope':'Static supplied reset-margin stress; no independent projection/discount basis curves or regulatory claim'})
        return {'version':VERSION,'executions':executions,'pairedResetBasis':paired,
                'evidenceScope':'Synthetic fixed/floating arithmetic replay, separate from original GF-M82 and NMD/gap supplements',
                'unmeasured':{'behavioralModelError':None,'optionalityValue':None,'independentIndexBasisModel':None,
                              'reason':'No NMD/prepayment behavior or embedded options; reset-margin proxy is not a multi-curve index-basis model'}}
