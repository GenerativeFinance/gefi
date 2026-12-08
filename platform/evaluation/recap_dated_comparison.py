"""Reproduce a fixed public synthetic display fixture; no producer changes."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
PLATFORM = Path(__file__).resolve().parents[1]
QUANT = PLATFORM / 'services/quant-engine'
sys.path.insert(0, str(QUANT))
from gefi_quant.recapitalization import recapitalization_funding_priority
SPEC = PLATFORM / 'evaluation/fixtures/recap-dated-comparison-v1.json'
OWNER = QUANT / 'tests/reference_studies/recapitalization-rate-sweep-2026-12-07-observed.json'

def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + '\n'

def digest(raw):
    return sha256(raw).hexdigest()

def blob(value):
    raw = encode(value)
    return {'json': raw, 'sha256': digest(raw.encode())}

def build():
    plan_raw, owner_raw = SPEC.read_bytes(), OWNER.read_bytes()
    plan, owner = json.loads(plan_raw), json.loads(owner_raw)
    cases = []
    for c in plan['cases']:
        supplied = deepcopy(owner['input']['recapitalization'])
        supplied['covenantEbitdaMinor'] = c['ebitdaMinor']
        supplied['proposedDebt']['periods'][0]['operatingCashFlowMinor'] = c['operatingCashFlowMinor']
        supplied['proposedDebt']['facilities'][0]['maturityDate'] = c['maturityDate']
        untouched = deepcopy(supplied)
        output = recapitalization_funding_priority(supplied)
        assert supplied == untouched, 'Producer mutated input'
        cases.append({'id': c['id'], 'input': blob(supplied), 'output': blob(output)})
    paths = ['services/quant-engine/gefi_quant/'+x+'.py' for x in ('recapitalization','recapitalization_scenarios','debt','cash','discounting')]
    return {'schema':'gefi.public.recap-dated-comparison.v1', 'scope':plan['scope'],
            'sourceRevision':plan['sourceRevision'], 'protocol':{'json':plan_raw.decode(),'sha256':digest(plan_raw)},
            'ownerReceiptSha256':digest(owner_raw),
            'historicalStudySha256':digest((QUANT/'tests/reference_studies/recapitalization-2026-12-04-observed.json').read_bytes()),
            'sourceSha256':{p:digest((PLATFORM/p).read_bytes()) for p in paths}, 'cases':cases}

if __name__ == '__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args();args.output.write_text(encode(build()))
    print(digest(args.output.read_bytes()))
