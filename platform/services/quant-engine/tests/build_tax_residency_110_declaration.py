"""Declaration of tax-residency-1.1.0, derived from tax-residency-1.0.0's.

The input contract and every output value are 1.0.0's; the declaration replaces the producer pin,
modelVersion and rules, and adds `presenceOutsideDeclaredJurisdictions` to the computed output.
gefi_quant.tax_residency_110 is a separate module from 1.0.0. The declaration gate classes it, like
1.0.0, as no_registered_experiment (GF-M16 has no gate protocol). No GF-M16 result is claimed and
experimentStatus is not_run.

Run from anywhere: python3 platform/services/quant-engine/tests/build_tax_residency_110_declaration.py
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

from gefi_quant import tax_residency as v100, tax_residency_110 as v110  # noqa: E402

_spec = importlib.util.spec_from_file_location('tax_closure', PLATFORM / 'ci/import_closure.py')
_closure = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_closure)
PARENT = 'tax-residency-1.0.0'
FIELD = 'presenceOutsideDeclaredJurisdictions'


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


def obj(props):
    return {'type': 'object', 'additionalProperties': False, 'required': sorted(props), 'properties': props}


def declaration():
    parent = json.loads((DECLARATIONS / f'{PARENT}.json').read_bytes())
    d = replaced(replaced(parent, PARENT, v110.VERSION), v100.RULES, v110.RULES)
    path = QUANT / 'gefi_quant/tax_residency_110.py'
    d['producer'] = pin(path) | {
        'version': v110.VERSION, 'modelVersionId': v110.VERSION.replace('.', '_'),
        'module': 'gefi_quant.tax_residency_110', 'entry': 'gefi_quant.tax_residency_110.classify_tax_residency',
        'dependencies': [pin(QUANT / p) for p in _closure.closure(QUANT, path)]}
    for entry in d['additionalEntries']:
        entry['entry'] = entry['entry'].replace('gefi_quant.tax_residency.', 'gefi_quant.tax_residency_110.')
    computed = d['outputSchema']['oneOf'][0]
    days = {'type': 'integer', 'minimum': 0, 'maximum': 366}
    computed['properties'][FIELD] = obj({
        'status': {'enum': ['present', 'none']},
        'jurisdictions': {'type': 'array', 'items': obj({
            'jurisdiction': {'$ref': '#/$defs/id'}, 'stayIds': {'type': 'array', 'minItems': 1, 'items': {'$ref': '#/$defs/id'}},
            'coveredDays': {'type': 'integer', 'minimum': 1, 'maximum': 366},
            'coveredRanges': {'type': 'array', 'minItems': 1, 'items': obj({'start': {'$ref': '#/$defs/date'},
                                                                         'end': {'$ref': '#/$defs/date'}})}})},
        'coveredDays': days, 'countedTowardsResidence': {'const': False}, 'assessed': {'const': False}})
    computed['required'] = sorted(computed['required'] + [FIELD])
    d['evidence'] = {
        'historical': {'version': PARENT, 'declaration': pin(DECLARATIONS / f'{PARENT}.json'),
                       'meaning': f'{PARENT} is the unchanged parent module. Its registered result is about {PARENT} '
                                  'and is not evidence for this version.'},
        'revised': {'experimentStatus': 'not_run', 'tests': [pin(QUANT / 'declaration-tests/test_tax_residency_110.py')],
                    'scope': 'Every 1.0.0 output on the declared example and the 36-case boundary matrix is unchanged '
                             'apart from modelVersion, rules and the added field, which lists in-period stays in '
                             'jurisdictions the selected rule set does not declare.',
                    'meaning': 'Model-local unit tests only. No registered protocol, attempt or admission covers this '
                               'version.'}}
    d['limitations'] = [
        f'tax-residency-1.1.0 adds {FIELD} and changes no other output. With partialDaysCount false, a stay in a declared '
        'jurisdiction that arrives on 9999-12-31 or departs on 0001-01-01 is refused as DATE_RANGE (facts.presence), '
        'where 1.0.0 raises an untyped OverflowError. Presence it lists is reported, not assessed: it '
        'enters no day-count test, tie-breaker or outcome, and nothing is concluded about that jurisdiction. The GF-M16 '
        'registered result was produced by tax-residency-1.0.0 and is not re-run here; this version\'s '
        'experimentStatus is not_run.',
        *d['limitations']]
    d['errors']['modelCodes'] = sorted(d['errors']['modelCodes'] + ['DATE_RANGE'])
    d['issue'] = 129
    example = replaced(json.loads((DECLARATIONS / f'{PARENT}-example.json').read_bytes()), PARENT, v110.VERSION)
    example['entry'] = d['producer']['entry']
    example['output'] = v110.classify_tax_residency(deepcopy(example['input']))
    example['scope'] = ('Observed tax-residency-1.1.0 output on the authored synthetic tax-residency-1.0.0 example input; '
                        'the hand derivation is 1.0.0\'s and the added field is observed. Not an independent oracle.')
    return d, example


def build():
    d, example = declaration()
    for name, value in ((f'{v110.VERSION}.json', d), (f'{v110.VERSION}-example.json', example)):
        (DECLARATIONS / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
