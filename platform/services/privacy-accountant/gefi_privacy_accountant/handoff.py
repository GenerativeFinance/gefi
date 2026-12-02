"""Conformance runner for Session01's existing private stdin adapter, not a ledger."""
import argparse
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import subprocess
import sys
import time

from . import ACCOUNTANT, ORDERS
from .reference import analytic_gaussian_epsilon, basic_rdp_epsilon, rdp_curve

HERE = Path(__file__).resolve().parent
CORPUS = HERE.parent / 'conformance/service-handoff.json'
OWNER_SOURCE = '0905e70a05bffb2b48ae082969ad913f659a4374'
ADAPTER_SHA256 = '7155a082acbe48ec601c9ada6bee10a2b85dfd48fdfda02259202158a53618e1'
RESULT_FIELDS = {'protected_scope_id', 'epsilon', 'delta', 'orders', 'rdp', 'optimal_order',
                 'exposure_count', 'duplicate_deliveries', 'accountant', 'assurance'}


def vectors():
    cases = json.loads(CORPUS.read_text())
    if not 1 <= len(cases) <= 32 or len({c['name'] for c in cases}) != len(cases):
        raise ValueError('invalid bounded conformance corpus')
    return cases


def approved_adapter(path):
    path = Path(path).resolve(strict=True)
    if hashlib.sha256(path.read_bytes()).hexdigest() != ADAPTER_SHA256:
        raise ValueError('Session01 adapter source mismatch; no alternative execution')
    return path


def verify_result(case, result):
    """Bind returned identity/curve to the explicit known complete input vector."""
    expected, request = case['expected'], case['request']
    if expected['status'] != 'passed' or not isinstance(result, dict) or set(result) != RESULT_FIELDS:
        raise ValueError('unexpected accountant result shape')
    sigmas = expected['unique_noise_multipliers']
    if (result['protected_scope_id'] != request['protected_scope_id'] or result['delta'] != request['delta']
        or result['accountant'] != ACCOUNTANT or result['assurance'] != 'conditional_accounting_only'
        or type(result['exposure_count']) is not int or result['exposure_count'] != len(sigmas)
        or type(result['duplicate_deliveries']) is not int
        or result['duplicate_deliveries'] != expected['duplicate_deliveries']
        or result['orders'] != list(ORDERS) or len(result['rdp']) != len(ORDERS)):
        raise ValueError('accountant result identity/composition mismatch')
    numbers = [result['epsilon'], result['delta'], result['optimal_order'], *result['orders'], *result['rdp']]
    if not all(type(v) in (float, int) and math.isfinite(v) for v in numbers):
        raise ValueError('invalid accountant result number')
    if result['optimal_order'] not in ORDERS:
        raise ValueError('unrecognized RDP order')
    independent = rdp_curve(sigmas)
    if any(not math.isclose(value, oracle, rel_tol=2e-14, abs_tol=1e-14)
           for value, oracle in zip(result['rdp'], independent)):
        raise ValueError('independent composed RDP mismatch')
    lower = analytic_gaussian_epsilon(sigmas, request['delta'])
    upper = basic_rdp_epsilon(sigmas, request['delta'])
    if not lower - 1e-10 <= result['epsilon'] <= upper + 1e-10 or result['epsilon'] < 0:
        raise ValueError('independent epsilon bounds mismatch')
    if not sigmas and result['epsilon'] != 0:
        raise ValueError('nonzero empty-history cost')
    return {'independentRdp': independent, 'analyticGaussianLowerBound': lower,
            'classicalRdpUpperBound': upper}


def run(adapter):
    adapter = approved_adapter(adapter)
    outcomes = []
    environment = {**os.environ, 'PYTHONPATH': str(HERE.parent), 'PYTHONDONTWRITEBYTECODE': '1',
                   'PYTHONNOUSERSITE': '1', 'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1'}
    for case in vectors():
        payload = json.dumps(case['request'], allow_nan=False).encode()
        started = time.perf_counter()
        process = subprocess.run([sys.executable, str(adapter)], input=payload, capture_output=True,
                                 env=environment, timeout=10)
        elapsed = time.perf_counter() - started
        result = json.loads(process.stdout)
        oracle = None
        if case['expected']['status'] == 'passed':
            if process.returncode != 0:
                raise RuntimeError(case['name'] + ': actual accountant unavailable or rejected')
            oracle = verify_result(case, result)
        elif process.returncode == 0 or result != {'status': 'blocked', 'reason': 'accountant_unavailable_or_invalid_history'}:
            raise RuntimeError(case['name'] + ': invalid input did not fail closed')
        outcomes.append({'case': case['name'], 'expectedOutcomeSatisfied': True,
                         'processExitCode': process.returncode, 'response': result, 'assumption': case['scope'],
                         'requestSha256': hashlib.sha256(payload).hexdigest(), 'wallSeconds': elapsed,
                         'independentReference': oracle})
    # Real missing dependency, even for an empty history: no zero-cost fallback.
    absent = subprocess.run([sys.executable, '-S', str(adapter)], input=json.dumps(vectors()[0]['request']).encode(),
                            capture_output=True, env=environment, timeout=10)
    value = json.loads(absent.stdout)
    if absent.returncode == 0 or value != {'status': 'blocked', 'reason': 'accountant_unavailable_or_invalid_history'}:
        raise RuntimeError('missing accountant backend yielded a result')
    outcomes.append({'case': 'real_backend_absent_even_for_empty_history', 'expectedOutcomeSatisfied': True,
                     'processExitCode': absent.returncode, 'response': value,
                     'method': 'CPython -S excludes installed site dependencies; the accountant source remains available'})
    return outcomes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--adapter', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if not platform.python_version().startswith('3.11.'):
        parser.error('declared CPython3.11 profile required')
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE, text=True).strip()
    dirty = subprocess.check_output(['git', 'status', '--porcelain', '--', str(HERE.parent)], cwd=HERE, text=True).strip()
    if dirty:
        parser.error('commit accountant source and corpus before retaining evidence')
    args.out.mkdir(parents=True, exist_ok=False)
    outcomes = run(args.adapter)
    sys.path.insert(0, str(HERE.parents[1] / 'contracts'))
    from gefi_contracts import VERSION, validate
    evidence = validate('Evidence', {'schemaVersion': VERSION, 'runId': 'accountant-service-handoff-public',
        'sourceRevision': source, 'status': 'passed',
        'reason': 'Actual private-stdin accountant conformance and independent references passed; no sampler or private release executed.'})
    report = {'sourceRevision': source, 'ownerAdapterSource': OWNER_SOURCE, 'ownerAdapterSha256': ADAPTER_SHA256,
              'corpusSha256': hashlib.sha256(CORPUS.read_bytes()).hexdigest(),
              'python': platform.python_version(), 'platform': platform.platform(),
              'dpAccounting': importlib.metadata.version('dp-accounting'), 'cases': outcomes,
              'mechanismExecution': 'not_run', 'productionRelease': 'blocked_sampler_unavailable',
              'durableHistoryCompleteness': 'owner responsibility; not established by these supplied input vectors',
              'measurementScope': 'Per-process wall time includes imports; no CPU/memory ceiling or privacy mechanism performance claim.'}
    for name, value in [('report.json', report), ('evidence.json', evidence)]:
        (args.out / name).write_text(json.dumps(value, indent=2, allow_nan=False) + '\n')
    print(json.dumps({'out': str(args.out), 'cases': len(outcomes), 'status': 'passed',
                      'productionRelease': 'blocked_sampler_unavailable'}))


if __name__ == '__main__':
    main()
