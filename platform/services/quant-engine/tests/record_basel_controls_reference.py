"""Authored exact SA formulas, independent of the producer and accepted helpers."""
from copy import deepcopy
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import sys
from gefi_quant.basel_rwa import basel_rwa
from gefi_quant.basel_rwa_controls import basel_rwa_controls
from gefi_quant.cash import NumericalError
from test_basel_rwa_controls import config

QUANT=Path(__file__).resolve().parents[1];ROOT=QUANT.parents[1]/'evaluation/results/basel-controls-2026-12-07'


def q(f):return {'numerator':str(f.numerator),'denominator':str(f.denominator)}
def select(out,path):
    for key in path.split('.'):out=out[int(key)] if isinstance(out,list) else out[key]
    return out


def reference_cases():
    rows=[]
    for i in range(64):
        c=config();e=c['exposures'][0]
        on=[0,1,100,901][i%4];off=[0,3,40,115][i//4%4]
        col=[0,7,20,2000][i//16%4];cover=[0,1,30,999][(i//3)%4]
        mismatch=i%2==1;guarantor=F(1,5) if i%5 else F(2)
        gross=20-i;ded=i%7
        e['onBalanceMinor']=str(on);e['offBalance'][0]['amountMinor']=str(off)
        e['collateral'][0].update(valueMinor=str(col),currencyMismatch=mismatch)
        e['guarantee']['coveredMinor']=str(cover)
        c['rulePack']['saRiskWeights']['sovereign']['guarantor']='0.2' if guarantor<1 else '2.0'
        c['capital']['cet1GrossMinor']=str(gross);c['capital']['deductions'][0]['amountMinor']=str(ded)
        # Independent closed expressions from documented authored inputs. No
        # producer outputs, producer rounding, collateral or guarantee helpers.
        ead=F(on)+F(off,2);adjusted=F(col)*(F(9,10)-(F(1,20) if mismatch else 0))
        net=max(F(0),ead-adjusted);protected=min(net,F(cover)) if guarantor<1 else F(0)
        exact=protected*guarantor+(net-protected);posted=round(exact)
        capital=[gross-ded,gross-ded+3,gross-ded+5]
        expected={'exposures.0.eadMinor':str(round(ead)),
            'exposures.0.exposureAfterCollateral':q(net),'exposures.0.coveredByGuarantee':q(protected),
            'exposures.0.rwaExact':q(exact),'exposures.0.rwaMinor':str(posted),'totalRwaMinor':str(posted),
            'capitalBridgeMinor.cet1':str(capital[0]),'capitalBridgeMinor.tier1':str(capital[1]),
            'capitalBridgeMinor.total':str(capital[2]),
            'capitalArithmeticStatus':'negative_cet1_visible' if capital[0]<0 else 'nonnegative_cet1'}
        for key,value in zip(('cet1','tier1','total'),capital):
            expected['capitalRatios.'+key+'.'+('ratio' if posted else 'reason')]=q(F(value,posted)) if posted else 'zero_rwa'
        rows.append({'id':f'exact-sa-{i:02}','input':c,'expected':expected})
    return rows


def refusal_cases():
    rows=[]
    for key,value,code in [('coverage','-1','NEGATIVE_GUARANTEE_COVER'),('deduction','-1','NEGATIVE_DEDUCTION'),
        ('at1','-1','NEGATIVE_CAPITAL_COMPONENT'),('tier2','-1','NEGATIVE_CAPITAL_COMPONENT'),
        ('floor','1','IRB_PD_DOMAIN'),('lgd','1.01','IRB_PARAMETER_DOMAIN'),('maturity','0','IRB_PARAMETER_DOMAIN')]:
        c=config()
        if key=='coverage':c['exposures'][0]['guarantee']['coveredMinor']=value
        elif key=='deduction':c['capital']['deductions'][0]['amountMinor']=value
        elif key in ('at1','tier2'):c['capital'][key+'Minor']=value
        else:c['rulePack']['irbFoundationCorporate'][{'floor':'pdFloor','lgd':'lgdSeniorUnsecured','maturity':'maturityYears'}[key]]=value
        rows.append({'id':key,'input':c,'expectedCode':code})
    return rows


def record():
    rows=reference_cases();checks=0
    for row in rows:
        before=deepcopy(row['input']);out=basel_rwa_controls(row['input']);assert row['input']==before
        for path,expected in row['expected'].items():assert select(out,path)==expected,(row['id'],path);checks+=1
        row['observed']=out
    refused=refusal_cases()
    for row in refused:
        try:basel_rwa_controls(row['input'])
        except NumericalError as e:
            assert e.code==row['expectedCode'];row['observed']={'code':e.code,'field':e.field}
        else:raise AssertionError('missing refusal')
    legacy=[]
    for key in ('guarantee','deduction'):
        c=config()
        if key=='guarantee':c['exposures'][0]['guarantee']['coveredMinor']='-1'
        else:c['capital']['deductions'][0]['amountMinor']='-1'
        legacy.append({'id':key,'input':c,'observed':basel_rwa(c),'scope':'Historical upstream reproduction, not acceptable new output or a model oracle.'})
    return {'scope':'Authored synthetic independent exact SA checks, no predictive or regulatory experiment.',
        'oracle':'Fraction closed EAD, collateral, beneficial guarantee and deduction-only capital equations; Python round(Fraction) independent half-even. No producer helper or observed answer enters expected.',
        'tolerance':'0 exact strings, rationals and integers; no archived IRB float equality',
        'caseCount':len(rows),'checkCount':checks,'cases':rows,'refusals':refused,'legacyReproductions':legacy}


if __name__=='__main__':
    value=record();path=ROOT/'references.json';data=(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n').encode()
    if sys.argv[1:]==['--verify']:assert path.read_bytes()==data
    elif sys.argv[1:]:raise SystemExit('only --verify supported')
    else:
        ROOT.mkdir(parents=True,exist_ok=True)
        with path.open('xb') as stream:stream.write(data)
    print(json.dumps({'cases':value['caseCount'],'exactChecks':value['checkCount'],'refusals':len(value['refusals']),'sha256':sha256(data).hexdigest()}))
