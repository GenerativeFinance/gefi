"""Declaration of claim-anomaly-1.1.0, derived from claim-anomaly-1.0.0's.

Inputs, refusals and every output value are 1.0.0's. The declaration replaces the producer pin,
modelVersion and entry descriptions, and records that check_split_leakage and evaluate_screening
now state decisionAuthority human_investigator. 1.0.0 declares an output schema for screen_claims
only, and so does this version. gefi_quant.claim_anomaly_110 is a separate module from 1.0.0. The
declaration gate classes it, like 1.0.0, as no_registered_experiment (GF-M12 has no gate protocol), and
no GF-M12 result is claimed.
claim-image-eval-1.0.0 has no declaration, so claim-image-eval-1.1.0 gets none here either.

Run from anywhere: python3 platform/services/quant-engine/tests/build_claim_anomaly_110_declaration.py
"""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
DECLARATIONS = QUANT / 'declarations'
sys.path.insert(0, str(QUANT))

from gefi_quant import claim_anomaly_110 as v110  # noqa: E402

_spec = importlib.util.spec_from_file_location('claim_closure', PLATFORM / 'ci/import_closure.py')
_closure = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_closure)
PARENT = 'claim-anomaly-1.0.0'
AUTHORITY = ' 1.1.0 adds decisionAuthority human_investigator to its output; every other value is 1.0.0\'s.'


def pin(path):
    return {'path': path.relative_to(PLATFORM).as_posix(), 'sha256': sha256(path.read_bytes()).hexdigest()}


def replaced(value, old, new):
    if value == old:
        return deepcopy(new)
    if isinstance(value, dict):
        return {k: replaced(v, old, new) for k, v in value.items()}
    if isinstance(value, list):
        return [replaced(v, old, new) for v in value]
    return value


def declaration():
    parent = json.loads((DECLARATIONS / f'{PARENT}.json').read_bytes())
    d = replaced({k: v for k, v in parent.items() if k != 'evidence'}, PARENT, v110.VERSION)
    path = QUANT / 'gefi_quant/claim_anomaly_110.py'
    d['producer'] = pin(path) | {
        'version': v110.VERSION, 'modelVersionId': v110.VERSION.replace('.', '_'),
        'module': 'gefi_quant.claim_anomaly_110', 'entry': 'gefi_quant.claim_anomaly_110.screen_claims',
        'dependencies': [pin(QUANT / p) for p in _closure.closure(QUANT, path)]}
    for name in ('check_split_leakage', 'evaluate_screening'):
        d['entries'][name] += AUTHORITY
    d['evidence'] = {
        'productAvailability': parent['evidence']['productAvailability'],
        'historical': {'version': PARENT, 'declaration': pin(DECLARATIONS / f'{PARENT}.json'),
                       'meaning': f'{PARENT} is the unchanged parent module. The GF-M12 claim-image reuse study '
                                  f'measured {PARENT}; its failed final attempt is not re-run and is not evidence for '
                                  'this version.'},
        'revised': {'experimentStatus': 'not_run', 'tests': [pin(QUANT / 'declaration-tests/test_gfm12_decision_authority_110.py')],
                    'scope': 'Every 1.0.0 output of the three entries on the slice-1 fixtures is unchanged apart from '
                             'modelVersion and, on check_split_leakage and evaluate_screening, the added '
                             'decisionAuthority.',
                    'meaning': 'Model-local unit tests only. No registered protocol, attempt or admission covers this '
                               'version.'}}
    d['limitations'] = [
        'claim-anomaly-1.1.0 states decisionAuthority human_investigator on check_split_leakage and '
        'evaluate_screening, as screen_claims already did, and changes nothing else. The field says who decides; '
        'no screening, leakage check or evaluation result is a decision. This version\'s experimentStatus is not_run.',
        *d['limitations']]
    example = replaced(json.loads((DECLARATIONS / f'{PARENT}-example.json').read_bytes()), PARENT, v110.VERSION)
    example['output'] = v110.screen_claims(deepcopy(example['input']))
    example['description'] = ('Observed claim-anomaly-1.1.0 output on the authored synthetic claim-anomaly-1.0.0 example '
                              'input; equal to 1.0.0\'s apart from modelVersion. Not an independent oracle. '
                              + example['description'])
    return d, example


def build():
    d, example = declaration()
    for name, value in ((f'{v110.VERSION}.json', d), (f'{v110.VERSION}-example.json', example)):
        (DECLARATIONS / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
