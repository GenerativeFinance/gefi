"""Re-executable, versioned model-local studies with independent reference checks."""
import copy
import hashlib
import importlib
import json
import math
import sys
from pathlib import Path
from gefi_quant.cash import NumericalError

ROOT = Path(__file__).parent


def execute(spec):
    if sys.flags.optimize:
        raise RuntimeError("reference studies require Python assertions")
    module = importlib.import_module('gefi_quant.' + spec['module'])
    function = getattr(module, spec['entry'])
    rows = []
    for case in spec['cases']:
        supplied = copy.deepcopy(case['input'])
        try:
            observed = function(supplied)
        except NumericalError as error:
            observed = {'errorCode': error.code, 'field': error.field}
        assert supplied == case['input'], (case['id'], 'mutated input')
        for check in case['checks']:
            actual = observed
            for part in check['path'].split('.'):
                actual = actual[int(part)] if isinstance(actual, list) else actual[part]
            expected = check['expected']
            if 'absoluteTolerance' in check:
                assert type(actual) in (int, float) and math.isfinite(actual)
                assert abs(actual - expected) <= check['absoluteTolerance'], (case['id'], check, actual)
            else:
                assert actual == expected, (case['id'], check, actual)
        rows.append({'id': case['id'], 'input': case['input'], 'reference': case['reference'],
                     'checks': case['checks'], 'observed': observed, 'inputUnchanged': True})
    assert rows
    return rows


def replay(name):
    data = json.loads((ROOT / 'reference_studies' / (name + '-observed.json')).read_text())
    spec_path = ROOT / 'reference_studies' / (name + '-inputs.json')
    assert hashlib.sha256(spec_path.read_bytes()).hexdigest() == data['inputSha256']
    rows = execute(json.loads(spec_path.read_text()))
    assert rows == data['cases'], 'changed complete observations'
    return rows
