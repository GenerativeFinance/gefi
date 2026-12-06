"""Public parameter-only projection review; never a release or policy authority.

Run in the pinned mechanism environment with a separate pinned accountant
interpreter. Reuse S01's private-stdin adapter and the existing RDP orders.
No noise is sampled, participant data read, or ledger transition performed.
"""
import argparse
from copy import deepcopy
from dataclasses import asdict
from fractions import Fraction
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import subprocess
import sys

from mechanism import GaussianPolicy, VERSION, measurement, radius
from gefi_privacy_accountant import ACCOUNTANT, ORDERS, AccountingError, CapabilityUnavailable

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parents[2]
ADAPTER = PLATFORM / 'apps/api/scripts/accountant-reference.py'
SCOPE = 'public-discrete-projection-review'


def owner_account(policies, python, *, without_site=False):
    request = {'protected_scope_id': SCOPE, 'delta': 1e-5, 'exposures': [
        {'exposure_id': f'public-release-{i}', 'protected_scope_id': SCOPE,
         'model_id': f'public-model-{i % 2}',
         'artifact_digest': hashlib.sha256(f'public-parameter-fixture-{i}'.encode()).hexdigest(),
         'policy': asdict(p)} for i, p in enumerate(policies)]}
    child = subprocess.run([str(python), *(['-S'] if without_site else []), str(ADAPTER)],
                           input=json.dumps(request, allow_nan=False), capture_output=True,
                           text=True, timeout=15, env={**os.environ,
                               'PYTHONPATH': str(HERE.parent), 'PYTHONNOUSERSITE': '1',
                               'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1'})
    if child.returncode or child.stderr:
        raise CapabilityUnavailable('owner_accountant_unavailable')
    return json.loads(child.stdout)


def compare(policies, result):
    """Compare actual backend bounds, not a claimed rho supplied by a caller.

    zCDP rho bounds RDP by alpha*rho. Fractions compare the returned floats
    exactly, with no tolerance that could accept an underbound. This review
    establishes selected parameter cases only, not all continuous parameters.
    """
    if (result.get('protected_scope_id') != SCOPE or result.get('delta') != 1e-5
            or result.get('accountant') != ACCOUNTANT
            or result.get('assurance') != 'conditional_accounting_only'
            or result.get('exposure_count') != len(policies)
            or result.get('duplicate_deliveries') != 0
            or result.get('orders') != list(ORDERS)
            or len(result.get('rdp', [])) != len(ORDERS)):
        raise AccountingError('projection_result_identity_mismatch')
    numbers = [result.get('epsilon'), *result['rdp']]
    if any(type(x) not in (int, float) or not math.isfinite(x) or x < 0 for x in numbers):
        raise AccountingError('projection_result_invalid_number')
    components = []
    total_rho = Fraction(0)
    for policy in policies:
        _, scale, rho = measurement(policy, allow_contrib=True)
        total_rho += Fraction.from_float(rho)
        components.append({'policy': asdict(policy), 'clippingRadiusUnits': radius(policy),
                           'noiseScaleUnits': scale, 'actualOpenDPRhoUpperBound': rho})
    margins = [Fraction(value) - Fraction(order) * total_rho
               for order, value in zip(ORDERS, result['rdp'])]
    if any(margin < 0 for margin in margins):
        raise AccountingError('accountant_curve_does_not_dominate_actual_component_bound')
    return {'components': components, 'composedRhoUpperBoundExact': str(total_rho),
            'orders': list(ORDERS), 'rdpMarginsExact': [str(x) for x in margins],
            'accountantResult': result}


def exercise(accountant_python):
    def policy(**changes):
        return GaussianPolicy(**({'clip_norm': 1, 'noise_multiplier': 2,
                                  'dimensions': 2, 'roster_size': 3} | changes))

    cases = []
    positives = [
        ('minimum_noise_multiplier', [policy(noise_multiplier=.01)]),
        ('half_noise_multiplier', [policy(noise_multiplier=.5)]),
        ('ordinary_component', [policy()]),
        ('maximum_noise_multiplier', [policy(noise_multiplier=1000)]),
        ('mixed_model_composition', [policy(), policy(noise_multiplier=4, query='sum')]),
        ('minimum_grid_radius', [policy(clip_norm=1/65536, dimensions=1, roster_size=1)]),
        ('maximum_shape_radius', [policy(clip_norm=1024, dimensions=64, roster_size=64)]),
    ]
    for name, policies in positives:
        observation = compare(policies, owner_account(policies, accountant_python))
        cases.append({'name': name, 'outcome': 'dominated_at_all_declared_orders', **observation})

    original = owner_account([policy()], accountant_python)
    def reject(name, operation, expected):
        try:
            operation()
        except expected:
            cases.append({'name': name, 'outcome': 'rejected'})
        else:
            raise RuntimeError(name + ': required rejection absent')

    changed = deepcopy(original)
    changed['rdp'][0] = 0
    reject('understated_curve', lambda: compare([policy()], changed), AccountingError)
    reject('changed_noise_requires_reaccounting',
           lambda: compare([policy(noise_multiplier=.5)], original), AccountingError)
    for name, field, value in [('wrong_protected_scope', 'protected_scope_id', 'other'),
                               ('wrong_accountant_version', 'accountant', 'unapproved'),
                               ('lost_composed_release', 'exposure_count', 0)]:
        forged = {**original, field: value}
        reject(name, lambda: compare([policy()], forged), AccountingError)
    reject('unsupported_component_shape',
           lambda: compare([policy(dimensions=65)], original), AccountingError)
    reject('actual_accountant_backend_absent',
           lambda: owner_account([policy()], accountant_python, without_site=True), CapabilityUnavailable)
    absent = subprocess.run([sys.executable, '-S', str(HERE / 'mechanism.py')],
                            input=json.dumps({'policy': asdict(policy()), 'vectors': [[0, 0]]*3,
                                              'allowContrib': True}),
                            capture_output=True, text=True, timeout=15)
    if (absent.returncode != 2 or absent.stderr
            or json.loads(absent.stdout) != {'status': 'rejected', 'code': 'mechanism_unavailable_or_invalid'}):
        raise RuntimeError('actual_sampler_backend_absent: required rejection absent')
    cases.append({'name': 'actual_sampler_backend_absent', 'outcome': 'rejected'})
    return cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--accountant-python', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if sys.flags.optimize or platform.python_version() != '3.11.14':
        parser.error('declared CPython3.11.14 with assertions enabled required')
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE, text=True).strip()
    if subprocess.check_output(['git', 'status', '--porcelain', '--', str(HERE.parent), str(ADAPTER)], cwd=HERE, text=True).strip():
        parser.error('commit component/accountant source before retaining evidence')
    args.out.mkdir(parents=True, exist_ok=False)
    cases = exercise(args.accountant_python.absolute())
    import opendp._lib as native
    library = Path(native.lib._name)
    sources = [Path(__file__), HERE/'mechanism.py', HERE/'requirements.lock', ADAPTER,
               HERE.parent/'requirements.lock', HERE.parent/'gefi_privacy_accountant/__init__.py']
    report = {'sourceRevision': source, 'status': 'passed', 'cases': cases, 'skipped': 0,
              'python': platform.python_version(), 'platform': platform.platform(),
              'mechanismVersion': VERSION, 'opendpVersion': importlib.metadata.version('opendp'),
              'opendpLibrarySha256': hashlib.sha256(library.read_bytes()).hexdigest(),
              'sourceSha256': {str(p.relative_to(PLATFORM)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources},
              'scope': 'public parameter-only projection review; seven configurations, thirteen existing RDP orders each',
              'samplerExecution': 'not_run_by_this_review', 'durableLedger': 'not_run_by_this_review',
              'projectionApproval': 'requires_owner_review', 'productionRelease': 'blocked_sampler_unavailable',
              'limitations': ['Selected cases do not exhaust continuous parameters.',
                             'No protected-unit enrollment, policy approval, legacy-counter switch or release authorization.',
                             'OpenDP contrib and clipping/composition assumptions still require review.']}
    (args.out/'report.json').write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    print(json.dumps({'sourceRevision': source, 'status': 'passed', 'cases': len(cases), 'skipped': 0}))


if __name__ == '__main__':
    main()
