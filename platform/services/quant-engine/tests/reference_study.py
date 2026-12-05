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


def _revised(value, before, after, hits):
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if key == 'modelVersion' and item == before:
                hits.append(key)
                out[key] = after
            else:
                out[key] = _revised(item, before, after, hits)
        return out
    if isinstance(value, list):
        return [_revised(item, before, after, hits) for item in value]
    return value


def replay(name, revision=None):
    """Re-execute a frozen study and require its complete archived observations.

    ``revision=(archived, current)`` declares a producer version revision: every archived
    ``modelVersion`` equal to ``archived`` must now read ``current`` and nothing else may differ.
    The archive itself is never rewritten.
    """
    data = json.loads((ROOT / 'reference_studies' / (name + '-observed.json')).read_text())
    spec_path = ROOT / 'reference_studies' / (name + '-inputs.json')
    assert hashlib.sha256(spec_path.read_bytes()).hexdigest() == data['inputSha256']
    rows = execute(json.loads(spec_path.read_text()))
    archived = data['cases']
    if revision is not None:
        hits = []
        archived = _revised(archived, *revision, hits)
        assert hits, 'declared version revision matches no archived observation'
    assert rows == archived, 'changed complete observations'
    return rows
