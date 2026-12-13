"""Reproduce a fixed synthetic policy comparison; no baseline/producer changes."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
QUANT = PLATFORM / 'services/quant-engine'
sys.path.insert(0, str(QUANT))
from gefi_quant.carve_out import carve_out

SPEC = PLATFORM / 'evaluation/fixtures/carve-out-allocation-policies-v1.json'
STUDY = QUANT / 'tests/reference_studies/carve-out-2026-12-04-observed.json'


def text(value):
    return json.dumps(value, indent=2, ensure_ascii=False) + '\n'


def blob(value):
    raw = text(value)
    return {'json': raw, 'sha256': sha256(raw.encode()).hexdigest()}


def source_inputs(spec, study):
    frozen = next(x for x in study['cases'] if x['id'] == 'reference-ledger')['input']
    independent = deepcopy(frozen)
    terms = independent['separation']
    terms['history'].update(parentRevenueMinor='900', spinRevenueMinor='300', parentDirectCostMinor='400', spinDirectCostMinor='100', reportedRevenueMinor='1200', reportedCostMinor='580')
    terms['pools'][0].update(costMinor='80', parentDriver='900', spinDriver='300')
    period = terms['periods'][0]
    period.update(parentRevenueMinor='900', spinRevenueMinor='300', parentDirectCostMinor='400', spinDirectCostMinor='100', spinNewCostMinor='15', spinOneTimeCostMinor='5')
    period['poolOutcomes'][0].update(unseparatedCostMinor='80', parentCostMinor='50', spinCostMinor='20', eliminatedMinor='10', parentStrandedSubsetMinor='12')
    for line, value in zip(independent['ledgerLines'], ['900','300','400','100','80'], strict=True):
        line['amountMinor'] = value
    independent['dependencies'].append({'id':'tsa','kind':'contract','status':'unresolved'})
    unmapped = deepcopy(independent)
    unmapped['ledgerLines'].append({'id':'unknown','kind':'cost','perimeter':'unmapped','poolId':None,'amountMinor':'5'})
    return {'frozen-ledger': frozen, 'independent-ledger': independent, 'unmapped-ledger': unmapped}


def apply_policy(source, policy):
    output = deepcopy(source)
    for pool in output['separation']['pools']:
        pool['basis'] = policy['id']
        if policy['id'] == 'revenue':
            pool['parentDriver'] = source['separation']['history']['parentRevenueMinor']
            pool['spinDriver'] = source['separation']['history']['spinRevenueMinor']
        else:
            pool['parentDriver'], pool['spinDriver'] = policy['parentDriver'], policy['spinDriver']
    return output


def build():
    spec_raw = SPEC.read_bytes()
    spec = json.loads(spec_raw)
    study_raw = STUDY.read_bytes()
    if sha256(study_raw).hexdigest() != spec['sourceStudySha256']:
        raise ValueError('original frozen study changed')
    study = json.loads(study_raw)
    sources = source_inputs(spec, study)
    pairs = []
    for pair in spec['pairs']:
        source = sources[pair['id']]
        policies = []
        for policy in spec['policies']:
            supplied = apply_policy(source, policy)
            before = deepcopy(supplied)
            observed = carve_out(supplied)
            if supplied != before:
                raise ValueError('input mutated')
            if pair['id'] == 'frozen-ledger':
                old = next(x for x in study['cases'] if x['id'] == ('reference-ledger' if policy['id'] == 'revenue' else 'usage-allocation'))
                if supplied != old['input'] or observed != old['observed']:
                    raise ValueError('original case changed')
            policies.append({'id':policy['id'], 'revision':policy['revision'], 'input':blob(supplied), 'output':blob(observed)})
        pairs.append({'id':pair['id'], 'source':blob(source), 'policies':policies})
    paths = ['services/quant-engine/gefi_quant/carve_out.py','services/quant-engine/gefi_quant/spin_off.py','evaluation/carve_out_allocation_comparison.py']
    return {'schema':'gefi.public.carve-out-allocation-comparison.v1','scope':spec['scope'],
            'modelVersion':spec['modelVersion'], 'modelSourceRevision':'6625746095e8f4ce96f0085d9c2d002ed41f4d4f',
            'originalStudySha256':spec['sourceStudySha256'], 'fixturePolicySpecSha256':sha256(spec_raw).hexdigest(),
            'python':sys.version, 'sourceSha256':{p:sha256((PLATFORM/p).read_bytes()).hexdigest() for p in paths},
            'pairs':pairs}


if __name__ == '__main__':
    import argparse
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output', type=Path, required=True)
    args = p.parse_args()
    args.output.write_text(text(build()))
    print(sha256(args.output.read_bytes()).hexdigest())
