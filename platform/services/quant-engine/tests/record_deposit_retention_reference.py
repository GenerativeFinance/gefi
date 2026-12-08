"""Retain complete independent seeded inputs, expected scans and observed curves."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from gefi_quant.deposit_retention import deposit_retention
from test_deposit_retention import seeded_cases

ROOT=Path(__file__).resolve().parents[3]/'evaluation/results/deposit-retention-2026-12-07'


def record():
    rows=seeded_cases();checks=0
    for row in rows:
        out=deposit_retention(row['input']);row['observed']=out
        for curve,e in row['expected'].items():
            actual=out['segments'][0][curve]
            for name in ('steps','atHorizons'):
                assert len(actual[name])==len(e[name]);checks+=1
                for a,b in zip(actual[name],e[name]):
                    for key,value in b.items():assert a[key]==value;checks+=1
    return {'scope':'Unregistered authored synthetic exact numerical supplement, not predictive or confidence-interval validation.',
        'seed':1952026,'oracle':'Direct raw-row scan of every risk set, event and horizon; exact Fraction equations; no grouped producer helper or produced expected values.',
        'tolerance':'0 rational/count/state equality','cases':rows,'caseCount':len(rows),'checkCount':checks}


if __name__=='__main__':
    value=record();data=(json.dumps(value,indent=2,sort_keys=True)+'\n').encode();p=ROOT/'references.json'
    if sys.argv[1:]==['--verify']:assert p.read_bytes()==data
    elif sys.argv[1:]:raise SystemExit('only --verify supported')
    else:
        ROOT.mkdir(parents=True,exist_ok=True)
        with p.open('xb') as stream:stream.write(data)
    print(json.dumps({'cases':value['caseCount'],'checks':value['checkCount'],'sha256':sha256(data).hexdigest()}))
