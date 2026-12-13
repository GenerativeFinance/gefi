"""Reproduce descriptive timings/digests; no performance threshold or hidden data."""
from datetime import date,timedelta
from hashlib import sha256
import json
from pathlib import Path
import resource
import sys
import time
from gefi_quant.deposit_behavior import _km
from gefi_quant.deposit_retention import deposit_retention
from test_deposit_retention import config


def run():
    c=config();cutoff=date.fromisoformat(c['informationCutoff']);opened=cutoff-timedelta(days=36500)
    c['retentionHorizonsDays']=[1,36500]
    c['accounts']=[{'id':f'a{i}','segment':'retail','openDate':opened.isoformat(),
        'exit':{'date':(opened+timedelta(days=i%36501)).isoformat(),'kind':'customer_closure'}} for i in range(50000)]
    start=time.perf_counter();out=deposit_retention(c)
    encoded=json.dumps(out,sort_keys=True,separators=(',',':')).encode();elapsed=time.perf_counter()-start
    inputs=json.dumps(c,sort_keys=True,separators=(',',':')).encode()
    maximum={'accounts':50000,'distinctAges':36501,'inputBytes':len(inputs),'inputSha256':sha256(inputs).hexdigest(),
        'outputBytes':len(encoded),'outputSha256':sha256(encoded).hexdigest(),'wallSecondsIncludingJson':elapsed,
        'processPeakRssBytes':resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*(1 if sys.platform=='darwin' else 1024),
        'expected':'For every step, exact S=remaining/50000 and nonterminal variance=S*(1-S)/50000; terminal uncertainty null. Independently asserted by test_maximum_account_book_closed_form.',
        'observed':{'first':out['segments'][0]['customerRetention']['steps'][0],'last':out['segments'][0]['customerRetention']['steps'][-1]}}
    start=time.perf_counter();old=_km([(i,True) for i in range(5000)],[1,36500]);old_time=time.perf_counter()-start
    small=config();opened=cutoff-timedelta(days=5000);small['retentionHorizonsDays']=[1,36500]
    small['accounts']=[{'id':f'a{i}','segment':'retail','openDate':opened.isoformat(),
        'exit':{'date':(opened+timedelta(days=i)).isoformat(),'kind':'customer_closure'}} for i in range(5000)]
    start=time.perf_counter();new=deposit_retention(small);new_time=time.perf_counter()-start
    assert [{k:r[k] for k in ('day','atRisk','events','survival')} for r in new['segments'][0]['customerRetention']['steps']]==old[0]
    return {'scope':'Observed local timings, not CI thresholds, service SLA, OS limit or statistical validation. Original kernel timed one curve; companion computes both curves and variance, so timings are not identical workloads.',
        'maximumBook':maximum,'comparison5000':{'oldOneCurveSeconds':old_time,'newTwoCurvesPlusVarianceSeconds':new_time,'commonCurveExactlyEqual':True},
        'initialBoundTest':'Initial2million cumulative ratio-character budget refused the50000-account complete case. Before freezing any source/declaration/observations, raised explicit profile to4million; exhaustion and4096bit controls remain tested. No old study or criterion changed.'}


if __name__=='__main__':print(json.dumps(run(),indent=2,sort_keys=True))
