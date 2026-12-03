"""Public numerical audit; empirical moments cannot validate a privacy sampler."""
import argparse
import hashlib
import importlib.metadata
import json
import math
from pathlib import Path
import platform
import statistics
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from gefi_privacy_accountant import (GaussianPolicy, Exposure, account,
                                    CapabilityUnavailable, require_production_release)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', type=Path, required=True)
    parser.add_argument('--tsx', type=Path, required=True, help='Existing tsx/dist/loader.mjs')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    root = Path(subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], cwd=HERE, text=True).strip())
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    if subprocess.check_output(['git','status','--porcelain','--',str(HERE.relative_to(root))],cwd=root,text=True).strip():
        raise SystemExit('commit audit source before retaining evidence')
    args.out.mkdir(parents=True, exist_ok=False)
    command = [str(args.node.resolve(strict=True)), '--import', str(args.tsx.resolve(strict=True)), str(HERE/'probe.mts')]
    probe = subprocess.run(command, cwd=root, capture_output=True, text=True, timeout=30)
    (args.out/'probe.stdout.json').write_text(probe.stdout)
    (args.out/'probe.stderr.txt').write_text(probe.stderr)
    probe.check_returncode()
    observed = json.loads(probe.stdout)
    cases = []

    def check(name, condition):
        if not condition:
            raise AssertionError(name)
        cases.append(name)

    for row in observed['clipping']:
        norm = math.hypot(*row['input'])
        scale = min(1., row['bound']/norm) if norm else 1.
        expected = [v*scale for v in row['input']]
        check('clip_'+row['name'],
              math.hypot(*row['output']) <= row['bound']*(1+2e-15)
              and all(math.isclose(a,b,rel_tol=2e-15,abs_tol=1e-300) for a,b in zip(expected,row['output'])))
    for row in observed['errors']:
        check('reject_'+row['name'],row['error']!='DID_NOT_REJECT')
        if row['name'].startswith('production_') or row['name']=='legacy_accountant':
            check('unavailable_'+row['name'],row['status']==503)
    p=observed['perturbation']
    check('known_seed_repeat_is_identical',p['samples']==p['repeat'])
    check('noise_scale_is_linear',all(b==2*a for a,b in zip(p['samples'],p['scaled'])))
    check('zero_sigma_is_unperturbed_public_input',p['zeroSigma']==[3,4])
    recovered=[a-b for a,b in zip(p['released'],p['knownSeedNoise'])]
    recovery_error=max(abs(a-b) for a,b in zip(recovered,p['clipped']))
    check('public_seed_recovers_clipped_input',recovery_error<1e-14)
    check('privacy_capability_stays_unavailable',observed['assurance']['differentialPrivacy']=='unavailable')
    mean=GaussianPolicy(1.,1.1,2,4,'mean')
    total=GaussianPolicy(1.,1.1,2,4,'sum')
    check('fixed_denominator_scales_sensitivity_and_noise',
          mean.sensitivity==total.sensitivity/4 and mean.noise_standard_deviation==total.noise_standard_deviation/4)
    # Actual accountant invocation is deliberately separate from executed fixture noise.
    conditional=account('public_audit',[Exposure('conditional_only','public_audit','model','a'*64,mean)],1e-6)
    try:
        require_production_release()
    except CapabilityUnavailable:
        check('accountant_does_not_authorize_release',True)
    else:
        raise AssertionError('production release unexpectedly available')
    files=[HERE/'probe.mts',HERE/'run.py',HERE.parent/'gefi_privacy_accountant/__init__.py',
           root/'infrastructure/cloudflare/packages/federation/src/dp.ts',
           root/'infrastructure/cloudflare/packages/federation/src/prng.ts',
           root/'infrastructure/cloudflare/packages/federation/src/reference-assurance.ts']
    report={'sourceRevision':source,'status':'passed','cases':cases,'skipped':0,
      'runtime':{'python':platform.python_version(),'platform':platform.platform(),'node':observed['node'],
                 'dp-accounting':importlib.metadata.version('dp-accounting'),'tsxPackage':json.loads((args.tsx.resolve().parents[1]/'package.json').read_text())['version']},
      'command':command,'sourceSha256':{str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for f in files},
      'mechanism':observed['mechanisms']['differentialPrivacy'],'fixtureObservations':{
        'coordinates':len(p['samples']),'empiricalMean':statistics.mean(p['samples']),
        'empiricalVariance':statistics.variance(p['samples']),'declaredScaleSquared':1.1**2,
        'knownPublicSeedRecoveryMaxAbsoluteError':recovery_error},
      'conditionalAccounting':{'profile':mean.profile,'adjacency':mean.adjacency,'samplingRate':1,
        'fixedRosterSize':4,'dimensions':2,'clipNorm':1,'noiseMultiplier':1.1,
        'meanSensitivity':mean.sensitivity,'meanNoiseStandardDeviation':mean.noise_standard_deviation,
        'epsilon':conditional.epsilon,'delta':conditional.delta,'assurance':conditional.assurance},
      'capabilities':{'numericalAccountant':'conditional_accounting_only',
        'actualRandomizedMechanism':'unvalidated_seeded_simulation',
        'durableReleaseEnforcement':'owned_by_session01_not_executed_here',
        'productionRelease':'blocked_sampler_unavailable'},
      'limitations':['Public vectors only; fixed public seed deterministically reveals the perturbation.',
        'Empirical moments and clipping checks do not prove a Gaussian distribution or differential privacy.',
        'The reference perturbation is not an enforced central release/roster boundary. No private exposure or ledger write occurred.',
        'Conditional accounting assumes zeroing one entire participant slot, fixed public n, q=1, L2 bound C and independent Gaussian noise sigma*C before fixed-n scaling.',
        'A validated sampler, protected enrollment/observer boundary and owner durable release integration remain required.']}
    (args.out/'report.json').write_text(json.dumps(report,indent=2,allow_nan=False)+'\n')
    print(json.dumps({'sourceRevision':source,'status':'passed','cases':len(cases),'productionRelease':'blocked_sampler_unavailable'}))


if __name__=='__main__':
    main()
