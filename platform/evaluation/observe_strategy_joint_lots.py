"""Observe new public numerical fixtures; never generate or score a final study."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT/'services/quant-engine'),str(ROOT/'services/quant-engine/tests')]
from gefi_quant.strategy_joint_lots import construct_joint_lots
from test_strategy_joint_lots import config


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    if args.out.exists():parser.error('new output required; never overwrite an observation')
    c=config();k=c['construction'];k['portfolio'].update(navMinor='1000000',positions=k['portfolio']['positions'][:1])
    k['signals']=k['signals'][:1];k['targetGross']='1'
    k['riskModel']['annualisedVol'].pop('B');k['costModel']['advShares'].pop('B')
    k['constraints'].update(lower={'A':'-0.9999'},upper={'A':'1'},maxGross='1',minNet='-1',maxNet='1')
    c['jointPolicy']['maxTradeShares']={'A':'10000'}
    c['covarianceModel'].update(assetIds=['A'],covariance=[['0.04']])
    before=resource.getrusage(resource.RUSAGE_SELF);start=time.monotonic()
    output=construct_joint_lots(c)
    wall=time.monotonic()-start;after=resource.getrusage(resource.RUSAGE_SELF)
    declaration=json.loads((ROOT/'services/quant-engine/declarations/strategy-joint-lots-1.0.0.json').read_bytes())
    producer=declaration['producer']
    report={'scope':'public_numerical_resource_observation_not_registered_experiment','experimentStatus':'not_run',
            'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
            'sourceSha256':{p['path']:sha256((ROOT/p['path']).read_bytes()).hexdigest() for p in [producer,*producer['dependencies'],declaration['evidence']['independentNumericalTests']]},
            'toolSha256':sha256(Path(__file__).read_bytes()).hexdigest(),'input':c,'output':output,
            'independentReference':{'source':'positive_side_derivative_.1-.04-2*.04*w=0_and_negative_side_bound',
                                    'targetShares':7500,'netObjective':'0.0225','postCostCashMinor':'220000'},
            'environment':{'python':platform.python_version(),'platform':platform.platform(),
                           'pythonExecutableSha256':sha256(Path(sys.executable).resolve().read_bytes()).hexdigest()},
            'resources':{'wallSecondsObserved':wall,'userCpuSecondsObserved':after.ru_utime-before.ru_utime,
                         'systemCpuSecondsObserved':after.ru_stime-before.ru_stime,
                         'peakWholeProcessRSS':after.ru_maxrss,'rssUnits':'bytes' if sys.platform=='darwin' else 'KiB',
                         'cpuOrMemoryEnforcement':'not_established','searchWorkCeiling':20000},
            'proof':'not_run','proofScope':'unsupported_complete_workload','privacy':'not_run',
            'sharedAdmission':'not_executed_numerical_observation_only'}
    assert output['search']['enumeratedCandidates']==20000 and output['targets'][0]['targetShares']==7500
    with args.out.open('x') as destination:
        json.dump(report,destination,indent=2,allow_nan=False);destination.write('\n')
    print(json.dumps(report['resources']))


if __name__=='__main__':main()
