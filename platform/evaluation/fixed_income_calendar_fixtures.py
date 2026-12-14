"""GF-M60 exact regular-coupon contract checks; no curve/funding study replay.

Reference dates/counts are frozen independently in the fixture. This harness
observes the accepted producer; it does not implement a settlement calendar,
price an irregular stub, or add conventions to the model's closed contract.
"""
import argparse
from copy import deepcopy
from datetime import date, datetime, timezone
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import platform
import subprocess
import sys
from jsonschema import Draft202012Validator, FormatChecker
from gefi_quant.fixed_income_arb import fixed_income_arb, bond_state, _bond, DAY_COUNTS, VERSION
from gefi_quant.cash import NumericalError

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / 'platform/evaluation/fixtures/gfm60-accrual-calendar-v1.json'
DECLARATION = ROOT / 'platform/services/quant-engine/declarations/fixed-income-arb-1.0.0.json'

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()

def sha(value):
    return hashlib.sha256(value).hexdigest()

def validators():
    d = json.loads(DECLARATION.read_bytes())
    return tuple(Draft202012Validator(d[k], format_checker=FormatChecker()) for k in ('inputSchema', 'outputSchema'))

def configuration(fixture, case):
    c = deepcopy(fixture['baseInput'])
    c['long'] = deepcopy(case['bond']); c['short'] = {**deepcopy(case['bond']), 'id':'SYN-GFM60-short'}
    c['settlement'] = case['settlement']
    c['paths'] = [{'id':'coupon-calendar-only','marks':[
        {'date':d,'longYield':'0.06','shortYield':'0.06','repoRate':'0','reverseRepoRate':'0','longHaircut':'0','shortHaircut':'0'}
        for d in case['markDates']]}]
    return c

def fraction(value):
    if type(value) is not dict or set(value) != {'numerator','denominator'}:
        raise ValueError('rational_shape')
    a, b = value['numerator'], value['denominator']
    if type(a) is not str or type(b) is not str:
        raise ValueError('rational_strings_required')
    result = F(int(a), int(b))
    if str(result.numerator) != a or str(result.denominator) != b:
        raise ValueError('rational_not_normalized')
    return result

def compare(case, c, out):
    expected = case['expected']; checks = []
    def check(path, want, actual):
        checks.append({'path':path,'expected':want,'observed':actual,'matches':want==actual})
    check('modelVersion', 'fixed-income-arb-1.0.0', out['modelVersion'])
    check('experimentStatus', 'not_run', out['experimentStatus'])
    check('configurationSha256', sha(canonical(c)), out['configurationSha256'])
    coupon = F(case['bond']['couponRate'])*100/case['bond']['frequency']
    ref_fraction = F(expected['elapsedCount'], expected['periodCount'])
    check('reference.couponPer100', str(coupon), expected['couponPer100'])
    check('reference.accruedFraction', str(ref_fraction), expected['accruedFraction'])
    check('reference.accruedPer100', str(coupon*ref_fraction), expected['accruedPer100'])
    if case['bond']['dayCount'] == 'ACT/ACT_ICMA':
        start, settle, end = map(date.fromisoformat, (expected['previousCoupon'],c['settlement'],expected['nextCoupon']))
        check('reference.actualDays', expected['elapsedCount'], (settle-start).days)
        check('reference.actualPeriodDays', expected['periodCount'], (end-start).days)
    for leg in ('long','short'):
        item = out['legs'][leg]; state = bond_state(_bond(c[leg],leg), date.fromisoformat(c['settlement']))
        check(leg+'.previousCoupon', expected['previousCoupon'], state['previousCoupon'].isoformat())
        check(leg+'.nextCoupon', expected['nextCoupon'], item['nextCoupon'])
        check(leg+'.couponPer100', expected['couponPer100'], str(state['couponPer100']))
        check(leg+'.accruedFraction', expected['accruedFraction'], str(fraction(item['accruedFraction'])))
        check(leg+'.accruedPer100', expected['accruedPer100'], str(fraction(item['accruedPer100'])))
        check(leg+'.face', 100000.0, item['face'])
        check(leg+'.cashFlowSign', 1 if leg=='long' else -1, item['cashFlowSign'])
        check(leg+'.cleanDirtyResidualWithinDeclaredTolerance', True,
              math.isclose(item['dirtyPrice']-item['cleanPrice'],float(F(expected['accruedPer100'])),rel_tol=0,abs_tol=1e-10))
        check(leg+'.maturityRetained', case['bond']['maturity'], state['futureCoupons'][-1].isoformat())
    flows = [{'date':r['date'],'leg':r['leg'],'amount':str(F(str(r['amount'])))} for r in out['paths'][0]['cashFlows']]
    check('couponFlows', expected['couponFlows'], flows)
    # An actual coupon reset is verified through the model, not inserted as an
    # assumed zero in the fixture. Equal long/short faces make cash conservation
    # independently known, but do not measure strategy performance.
    check('matchedCouponCash', '0', str(sum((F(r['amount']) for r in flows), F(0))))
    return checks

def calendar_identity(c, out):
    iv, ov = validators(); iv.validate(c); ov.validate(out)
    # Neither a missing calendar nor an accepted literal date is a verified
    # business-day adjustment. The native model has no such identity fields.
    forbidden = {'calendarId','settlementCalendar','businessDayAdjustment','settlementLagDays','adjustedSettlement'}
    if forbidden.intersection(c) or forbidden.intersection(out):
        raise ValueError('unsupported_calendar_claim')
    return {'status':'unavailable_not_in_native_contract','suppliedSettlement':c['settlement'],
            'calendarId':None,'businessDayRule':None,'adjustedSettlement':None,
            'reason':'Native contract binds the supplied literal settlement date only; no calendar identity, holiday/ex-coupon rule or business-day adjustment is declared.'}

def control_input(fixture, spec):
    c = configuration(fixture, fixture['cases'][0]); obj = c
    for key in spec['path'][:-1]: obj=obj[key]
    if spec['operation']=='remove': del obj[spec['path'][-1]]
    else: obj[spec['path'][-1]]=deepcopy(spec['value'])
    return c

def run():
    started = datetime.now(timezone.utc).isoformat()
    fixture=json.loads(FIXTURE.read_bytes())
    for path,want in fixture['sourcePins'].items():
        if sha((ROOT/path).read_bytes())!=want: raise ValueError('source_pin:'+path)
    if VERSION != fixture['modelVersion'] or list(DAY_COUNTS)!=fixture['supportedDayCounts']:
        raise ValueError('unsupported_producer_or_convention')
    if (len(fixture['cases']),len(fixture['controls'])) != (fixture['criteria']['caseCount'],fixture['criteria']['controlCount']):
        raise ValueError('frozen_population_count')
    iv, ov = validators(); cases=[]; controls=[]; mismatches=[]
    for case in fixture['cases']:
        c=configuration(fixture,case); before=canonical(c); iv.validate(c)
        out=fixed_income_arb(c); ov.validate(out); wire=json.loads(json.dumps(out,allow_nan=False))
        checks=compare(case,c,wire)
        checks.append({'path':'inputUnchanged','expected':True,'observed':canonical(c)==before,'matches':canonical(c)==before})
        calendar=calendar_identity(c,wire)
        checks.append({'path':'calendarIdentityStatus','expected':case['expected']['calendarIdentityStatus'],
                       'observed':calendar['status'],'matches':calendar['status']==case['expected']['calendarIdentityStatus']})
        mismatches.extend(case['id']+':'+r['path'] for r in checks if not r['matches'])
        cases.append({'id':case['id'],'input':c,'reference':case['expected'],'observed':wire,'checks':checks,'calendarIdentity':calendar,
                      'calendarContext':case['calendarContext']})
    for spec in fixture['controls']:
        c=control_input(fixture,spec); before=canonical(c); schema_errors=sorted(e.message for e in iv.iter_errors(c))
        out=None; error=None
        try: out=fixed_income_arb(c)
        except NumericalError as e: error={'code':e.code,'field':e.field}
        actual=error['code'] if error else None
        matches=bool(schema_errors)==spec['schemaRefused'] and actual==spec['runtimeCode'] and canonical(c)==before
        if not matches: mismatches.append('control:'+spec['id'])
        controls.append({'id':spec['id'],'reference':deepcopy(spec),'input':c,'schemaRefused':bool(schema_errors),'schemaErrors':schema_errors,'runtimeError':error,
                         'observedOutput':out,'expectedRuntimeCode':spec['runtimeCode'],'inputUnchanged':canonical(c)==before,'matches':matches,
                         'stubAccrual':None if 'stub' in spec['id'] or 'schedule' in spec['id'] else 'not_requested'})
    return {'profile':fixture['profile'],'scope':fixture['scope'],'modelVersion':VERSION,
            'status':'failed' if mismatches else 'passed','primaryExperimentStatus':'not_run','calendarIdentityStatus':'unavailable_not_in_native_contract',
            'execution':{'startedAt':started,'completedAt':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
                         'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
                         'sourceDirty':bool(subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip()),'fixtureSha256':sha(FIXTURE.read_bytes())},
            'summary':{'cases':len(cases),'controls':len(controls),'checks':sum(len(c['checks']) for c in cases)+len(controls),'mismatches':len(mismatches)},
            'mismatches':mismatches,'cases':cases,'controls':controls,'referenceContext':fixture['referenceContext'],'limitations':fixture['referencePolicy']}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path);args=parser.parse_args()
    result=run();data=json.dumps(result,sort_keys=True,indent=2,allow_nan=False)+'\n'
    if args.out: args.out.write_text(data)
    else: print(data,end='')
    sys.exit(0 if result['status']=='passed' else 1)
