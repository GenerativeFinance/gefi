"""Extract untouched #797 records for presentation; no admission or financial calculation."""
from hashlib import sha256
import json
from pathlib import Path
PLATFORM=Path(__file__).resolve().parents[1]
PLAN=PLATFORM/'evaluation/fixtures/allowance-bridge-view-v1.json'
def encode(value):return json.dumps(value,ensure_ascii=False,indent=2)+'\n'
def blob(raw):return {'json':raw,'sha256':sha256(raw.encode()).hexdigest()}
def build():
    raw=PLAN.read_text();plan=json.loads(raw);cases=[]
    for case in plan['cases']:
        path=plan['sourceDirectory']+'/'+case+'.json'
        cases.append({'id':case,'source':path,'record':blob((PLATFORM/path).read_text())})
    paths=['apps/api/src/model-results/ecl-readback.ts','services/quant-engine/declarations/ecl-1.0.0.json',
           'services/quant-engine/gefi_quant/ecl.py','services/quant-engine/tests/reference_studies/ecl-2026-12-04-observed.json',
           'evaluation/gfm_protocols/GF-M81.json']
    return {'schema':'gefi.public.allowance-bridge-view.v1','scope':plan['scope'],'baselineRevision':plan['baselineRevision'],
            'plan':blob(raw),'pins':{p:sha256((PLATFORM/p).read_bytes()).hexdigest() for p in paths},'cases':cases}
if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',type=Path,required=True);a=p.parse_args();a.output.write_text(encode(build()));print(sha256(a.output.read_bytes()).hexdigest())
