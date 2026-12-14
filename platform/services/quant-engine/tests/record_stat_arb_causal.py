"""Record this version's numerical evidence; never register a market experiment.

Run from a committed source tree. Expected ledger entries below are independently
specified rational arithmetic, not answers read from the producer or its archive.
"""
import copy
from datetime import datetime, timezone
from fractions import Fraction as F
import hashlib
import importlib.metadata
import json
from pathlib import Path
import platform
import subprocess
import sys

QUANT = Path(__file__).resolve().parents[1]
ROOT = QUANT.parents[2]
EVALUATION = ROOT / 'platform/evaluation'
sys.path[:0] = [str(QUANT), str(QUANT/'tests'), str(EVALUATION)]
from gefi_quant.stat_arb import stat_arb
from gefi_quant.stat_arb_causal import stat_arb_causal, simulate_causal
from test_stat_arb_causal import config
from s07_model_references import STUDIES as OWNER_PROFILES, run_s07_model_reference
from portable_reference_replay import run_profile, execute, STUDIES as ARCHIVES


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, sort_keys=True, indent=2, allow_nan=False)+'\n')


def main():
    dest = QUANT/'tests/reference_studies/stat-arb-causal-2026-12-07'
    dest.mkdir(exist_ok=True)
    source = subprocess.check_output(['git','rev-parse','HEAD'], cwd=ROOT, text=True).strip()
    if subprocess.check_output(['git','diff','HEAD','--',str(QUANT/'gefi_quant'),str(QUANT/'tests'),str(EVALUATION/'tests/test_stat_arb_causal_declaration.py')],cwd=ROOT):
        raise RuntimeError('Commit source/tests before binding this execution')
    env = __import__('os').environ.copy()
    env['PYTHONPATH'] = ':'.join([str(QUANT),str(QUANT/'tests'),str(EVALUATION),str(EVALUATION/'tests')])
    command = [sys.executable,'-m','unittest','test_stat_arb_causal','test_stat_arb_causal_declaration','-v']
    tests = subprocess.run(command, cwd=ROOT, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    (dest/'tests.log').write_text(tests.stdout)
    if tests.returncode:
        raise RuntimeError(tests.stdout)

    # Rational hand-ledger, short a=-1/2 and long c=1/2. Signal returns .2,0,-.2.
    # Following held returns .1,0,.2 => gross 1/20; drift -.55,+.60.
    # Entry turnover1; next rebalance3/20; terminal unwind23/20.
    args = dict(fits={k:{'alpha':0.,'beta':0.,'residualStd':1.} for k in 'abc'},
        rets={'a':[None,.2,.2,.1,.1],'b':[None,0.,0.,0.,0.],'c':[None,-.2,-.2,.2,.2]},
        market=[None,0.,0.,0.,0.],delist={k:None for k in 'abc'},
        borrow_available={k:[True]*5 for k in 'abc'},start=1,end=5,window=1,threshold=0.,
        delay=1,cost=.01,borrow=.002,max_weight=1.,max_beta=10.)
    references=[]
    for funding in (F(0),F(1,250)):
        actual=simulate_causal(**args,funding=float(funding))
        expected=[{'grossPnl':F(0),'rebalanceTurnover':F(0),'terminalTurnover':F(0),'transactionCost':F(0),'borrowCost':F(0),'fundingCost':F(0),'netPnl':F(0)},
                  {'grossPnl':F(1,20),'rebalanceTurnover':F(1),'terminalTurnover':F(0),'transactionCost':F(1,100),'borrowCost':F(1,1000),'fundingCost':funding/2,'netPnl':F(39,1000)-funding/2},
                  {'grossPnl':F(1,20),'rebalanceTurnover':F(3,20),'terminalTurnover':F(23,20),'transactionCost':F(13,1000),'borrowCost':F(1,1000),'fundingCost':funding/2,'netPnl':F(36,1000)-funding/2}]
        comparisons=[]
        for i,row in enumerate(expected):
            for field,value in row.items():
                delta=actual[i][field]-float(value)
                comparisons.append({'row':i,'field':field,'expectedRational':str(value),'observed':actual[i][field],
                                    'observedMinusExpected':delta,'absoluteTolerance':1e-14,'passed':abs(delta)<=1e-14})
        references.append({'fundingPerBar':str(funding),'inputs':args,'observedRows':actual,'comparisons':comparisons})
    if not all(c['passed'] for r in references for c in r['comparisons']):
        raise AssertionError('rational ledger mismatch')
    write(dest/'rational-ledger.json',references)

    original=config(); original['folds']=original['folds'][:1]
    altered=copy.deepcopy(original)
    altered['assets'][0]['prices'][120:]=[None]*120
    altered['assets'][0]['delistingReturn']='-0.3'
    outputs=[stat_arb_causal(c) for c in (original,altered)]
    causal_keys=['innerFormationNames','outerFormationNames','innerFits','fits','candidateScores','selectedThreshold']
    checks={k:outputs[0]['folds'][0][k]==outputs[1]['folds'][0][k] for k in causal_keys}
    if not all(checks.values()):raise AssertionError('heldout data changed formation')
    write(dest/'causal-replay.json',{'scope':'Synthetic causal perturbation, not market utility.','inputs':[original,altered],
                                    'outputs':outputs,'exactTrainingComparisons':checks})
    # Reexecute the legacy reproduction without changing its producer or retained receipts.
    legacy_inputs=json.loads((dest/'inputs.json').read_bytes())
    legacy=[stat_arb(legacy_inputs[k])['folds'][0] for k in ('formationUnchanged','heldOutDelisting')]
    write(dest/'legacy-reexecution.json',{'scope':'Synthetic bug reproduction, not acceptance of legacy causality.',
        'outputs':legacy,'fittedNames':[len(f['fits']) for f in legacy],
        'candidateScoresChanged':legacy[0]['candidateScores']!=legacy[1]['candidateScores'],
        'selectedThresholds':[f['selectedThreshold'] for f in legacy]})
    owner=[]
    for profile in OWNER_PROFILES:
        try:
            owner.append(run_s07_model_reference(profile))
        except (AssertionError,ValueError) as error:
            owner.append({'profile':profile,'status':'failed','errorType':type(error).__name__,'error':str(error),
                          'observations':[],'scope':'Pre-existing frozen archive replay; producer and policy unchanged.'})
    write(dest/'legacy-owner-replay.json',owner)
    portable_profile='stat-arb-deterministic-2026-12-04'
    try:
        portable=run_profile(portable_profile)
        portable['status']='passed'
    except ValueError as error:
        # Preserve full before/observed outputs when current portability policy refuses.
        portable={'status':'failed','error':str(error),
            'archived':json.loads((ARCHIVES/f'{portable_profile}-observed.json').read_bytes()),
            'fresh':execute(json.loads((ARCHIVES/f'{portable_profile}-inputs.json').read_bytes()))}
    write(dest/'legacy-portable-replay.json',portable)

    manifest={'scope':'Numerical causality and rational accounting conformance only. GF-M57 empirical experiment not_run.',
        'sourceCommit':source,'legacyReproductionBaseCommit':'353347822e65c34f2ae53a3539e332fa2fc37aa0',
        'recordedAtUTC':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
        'pythonBinarySha256':sha(Path(sys.executable).resolve().read_bytes()),
        'packages':{d.metadata['Name']:d.version for d in importlib.metadata.distributions()},
        'commands':[command,[sys.executable,str(Path(__file__).relative_to(ROOT))]],'unitCommandExit':tests.returncode,
        'rationalComparisons':sum(len(r['comparisons']) for r in references),
        'maxAbsoluteRationalDifference':max(abs(c['observedMinusExpected']) for r in references for c in r['comparisons']),
        'causalTrainingComparisons':checks,'legacyOwnerProfiles':[{'profile':r['profile'],'status':r['status'],'observations':len(r['observations'])} for r in owner],
        'legacyPortableReplayStatus':portable['status'],
        'files':{p.relative_to(ROOT).as_posix():sha(p.read_bytes()) for p in sorted(dest.iterdir()) if p.is_file() and p.name!='manifest.json'},
        'sourcePins':json.loads((QUANT/'declarations/stat-arb-causal-1.0.0.json').read_bytes())['producer']}
    write(dest/'manifest.json',manifest)
    print(json.dumps({k:manifest[k] for k in ['sourceCommit','unitCommandExit','rationalComparisons','maxAbsoluteRationalDifference','legacyOwnerProfiles']},indent=2))


if __name__=='__main__':main()
