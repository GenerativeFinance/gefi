"""Extract known debt outputs for a dated public reference view; no financial execution."""
from hashlib import sha256
import json
from pathlib import Path
PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / 'evaluation/fixtures/debt-maturity-view-v1.json'

def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + '\n'

def blob(raw):
    return {'json': raw, 'sha256':sha256(raw.encode()).hexdigest()}

def build():
    raw=PLAN.read_text();plan=json.loads(raw);cases=[];sources={}
    for c in plan['cases']:
        path=PLATFORM/c['source'];source_raw=path.read_bytes();source=json.loads(source_raw)
        sources[c['source']]=sha256(source_raw).hexdigest()
        item=next(x for x in source['cases'] if x['id']==c['id'])
        cases.append({'id':c['id'],'source':c['source'],'sourceRevision':source['sourceRevision'],
                      'input':blob(encode(item['input'])),'output':blob(encode(item['observed']))})
    bundle_path=PLATFORM/'ci/fixtures/gfm-admission-GF-M48.json';bundle_raw=bundle_path.read_bytes();bundle=json.loads(bundle_raw)
    return {'schema':'gefi.public.debt-maturity-view.v1','scope':plan['scope'],'sourceRevision':plan['sourceRevision'],
            'plan':blob(raw),'sources':sources,'cases':cases,
            'debtProducerSha256':sha256((PLATFORM/'services/quant-engine/gefi_quant/debt.py').read_bytes()).hexdigest(),
            'admittedExperiment':{'path':'ci/fixtures/gfm-admission-GF-M48.json','sha256':sha256(bundle_raw).hexdigest(),
              'meaning':bundle['meaning'],'modelVersionId':bundle['producer']['modelVersionId'],'status':bundle['status'],
              'manifestId':bundle['manifest']['manifestId'],'receiptId':bundle['receipt']['id'],'reportSha256':bundle['report']['sha256'],
              'sourceRevision':bundle['source']['revision']}}

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',type=Path,required=True);args=p.parse_args()
    args.output.write_text(encode(build()));print(sha256(args.output.read_bytes()).hexdigest())
