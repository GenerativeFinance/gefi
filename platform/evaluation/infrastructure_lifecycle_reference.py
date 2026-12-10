"""Public synthetic lifecycle reference; no tariff, covenant or cash engine changes."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
QUANT = PLATFORM / 'services/quant-engine'
sys.path.insert(0, str(QUANT))
from gefi_quant.infrastructure import infrastructure

STUDY = QUANT / 'tests/reference_studies/infrastructure-2026-12-04-observed.json'
STUDY_SHA = '5ab348bcee39f5b8accc0e3437dec550b1f190029214d633aef0a6c4c78fcfa0'


def build():
    raw = STUDY.read_bytes()
    if sha256(raw).hexdigest() != STUDY_SHA:
        raise ValueError('original reference receipt changed')
    reference = json.loads(raw)
    prior = next(x for x in reference['cases'] if x['id'] == 'reference-capped-toll-handback')
    base = prior['input']
    population = []
    for case_id in ('reference', 'major-maintenance', 'early-termination', 'default-before-handback', 'zero-final-use'):
        config = deepcopy(base)
        if case_id == 'major-maintenance':
            config['project']['periods'][1]['maintenanceCapexMinor'] = '30'
        if case_id == 'early-termination':
            config.update(terminationDate='2028-01-01', terminationCompensationMinor='40')
            config['project']['periods'][1]['debtActions'][0]['scheduledPrincipalMinor'] = '80'
            config['project']['periods'][2]['maintenanceCapexMinor'] = '7'
        if case_id == 'default-before-handback':
            config['project']['periods'][1]['maintenanceCapexMinor'] = '100'
            config['project']['periods'][2]['maintenanceCapexMinor'] = '7'
        if case_id == 'zero-final-use':
            config['operatingDrivers'][2]['utilizationPpm'] = 0
        untouched = deepcopy(config)
        output = infrastructure(config)
        if config != untouched:
            raise ValueError('producer mutated input')
        if case_id == 'reference' and output != prior['observed']:
            raise ValueError('original full observation changed')
        population.append({'id': case_id, 'origin': 'original_frozen_case' if case_id == 'reference' else 'synthetic_development_conformance', 'input': config, 'output': output})
    paths = ['services/quant-engine/gefi_quant/infrastructure.py', 'services/quant-engine/gefi_quant/project_finance.py', 'evaluation/infrastructure_lifecycle_reference.py', 'docs/financial/infrastructure-lifecycle-plan.md']
    return {'schema': 'gefi.public.infrastructure-lifecycle-reference.v1',
            'scope': 'public_synthetic_development_readback_not_shared_run',
            'modelSourceRevision': '6625746095e8f4ce96f0085d9c2d002ed41f4d4f',
            'preregisteredPlanCommit': '26ba8d192bcdcc1fac550b98c21123bff039c3ee',
            'python': sys.version,
            'sourceSha256': {p: sha256((PLATFORM / p).read_bytes()).hexdigest() for p in paths},
            'originalStudy': {'path': str(STUDY.relative_to(PLATFORM)), 'sha256': STUDY_SHA,
                              'sourceRevision': reference['sourceRevision'], 'scope': reference['scope'],
                              'status': reference['status'], 'experimentStatus': reference['experimentStatus']},
            'cases': population}


def render():
    return json.dumps(build(), indent=2, ensure_ascii=False) + '\n'


if __name__ == '__main__':
    import argparse
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output', type=Path)
    p.add_argument('--web-assets', action='store_true', help='Write the public reference and its build-bound identity manifest')
    args = p.parse_args()
    if not args.output and not args.web_assets:
        p.error('--output or --web-assets is required')
    payload = render().encode('utf-8')
    artifact_sha = sha256(payload).hexdigest()
    if args.output:
        args.output.write_bytes(payload)
    if args.web_assets:
        web = PLATFORM / 'apps/web'
        (web / 'public/infrastructure-lifecycle-reference.json').write_bytes(payload)
        data = json.loads(payload)
        manifest = {'assetSha256': artifact_sha, 'originalStudySha256': data['originalStudy']['sha256'], 'modelSourceRevision': data['modelSourceRevision']}
        (web / 'src/lib/m8/infrastructure-lifecycle-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(artifact_sha)
