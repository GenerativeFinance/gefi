"""Append a committed-source GF-M16 matrix receipt and counted focused test logs."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import time

import tax_residency_boundary_matrix as study

ROOT = study.HERE.parents[1]
SOURCE = [study.HERE / name for name in ('tax_residency_boundary_matrix.py', 'record_tax_residency_boundary_matrix.py',
          'tests/test_tax_residency_boundary_matrix.py', 'protocols/gfm16-boundary-matrix-v1.json',
          'fixtures/gfm16-boundary-matrix-v1.json')]
SOURCE += [study.QUANT / 'gefi_quant' / name for name in ('tax_residency.py', 'tax_residency_tests.py',
                                                        'tax_rule_coverage.py', 'reference_common.py', 'cash.py')]
SOURCE += [study.QUANT / 'tests' / name for name in ('test_tax_residency.py', 'test_tax_residency_tests.py',
                                                  'test_tax_rule_coverage.py')]
SOURCE += [study.HERE.parent / 'ci/run.py']


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def record(output):
    if output.exists():
        raise ValueError('attempt already exists; choose a new output directory')
    if git('status', '--porcelain'):
        raise ValueError('recording requires a clean committed source tree')
    source = git('rev-parse', 'HEAD')
    registered = git('log', '-1', '--format=%H', '--', str(study.PROTOCOL), str(study.FIXTURE))
    if subprocess.run(['git', 'merge-base', '--is-ancestor', registered, source], cwd=ROOT).returncode:
        raise ValueError('protocol is not an ancestor of the tested source')
    if registered == source:
        raise ValueError('commit implementation after preregistration before recording')
    started, wall = datetime.now(timezone.utc).isoformat(), time.perf_counter()
    report = study.score()
    controls = study.negative_controls(report)
    suites = []
    for folder, pattern, count in [('evaluation/tests', 'test_tax_residency_boundary_matrix.py', 14),
                                   ('services/quant-engine/tests', 'test_tax_residency.py', 12),
                                   ('services/quant-engine/tests', 'test_tax_residency_tests.py', 10),
                                   ('services/quant-engine/tests', 'test_tax_rule_coverage.py', 11)]:
        # Invoke the canonical counted runner, without editing shared CI configuration.
        worker = ("import json,sys; sys.path.insert(0,'platform/ci'); import run; "
                  f"code,counts=run.run_python_suite(run.ROOT/{folder!r},{pattern!r},"
                  "extra_paths=(run.ROOT/'services/quant-engine',)); "
                  "print('TAX_COUNTS:'+json.dumps({'exitCode':code,**counts})); sys.exit(code)")
        command = [sys.executable, '-c', worker]
        result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, env=os.environ.copy())
        lines = [line for line in result.stdout.splitlines() if line.startswith('TAX_COUNTS:')]
        counts = json.loads(lines[-1].split(':', 1)[1]) if lines else None
        expected = {'exitCode': 0, 'collected': count, 'passed': count, 'failed': 0, 'skipped': 0}
        suites.append({'folder': folder, 'pattern': pattern, 'command': command, 'exitCode': result.returncode,
                       'counts': counts, 'expectedCounts': expected, 'passed': result.returncode == 0 and counts == expected,
                       'stdout': result.stdout, 'stderr': result.stderr})
    readback = None
    try:
        study.validate_coverage(report)
    except ValueError as error:
        readback = str(error)
    passed = report['status'] == 'passed' and readback is None and all(c['rejected'] for c in controls) and all(s['passed'] for s in suites)
    if git('rev-parse', 'HEAD') != source or git('status', '--porcelain'):
        raise ValueError('source changed during recording; no qualifying receipt written')
    receipt = {'schema': 'gfm16-boundary-matrix-receipt-1', 'status': 'passed' if passed else 'failed',
               'sourceCommit': source, 'protocolCommit': registered, 'sourceTreeCleanAtStart': True,
               'sourceFilesSha256': {str(p.relative_to(ROOT)): sha256(p.read_bytes()).hexdigest() for p in SOURCE},
               'startedAt': started, 'finishedAt': datetime.now(timezone.utc).isoformat(),
               'runtime': {'python': sys.version, 'platform': platform.platform(), 'wallSecondsObserved': time.perf_counter()-wall,
                           'peakProcessRssBytes': None, 'cost': None, 'resourceEnforcement': 'not_measured'},
               'reportability': 'not_assessed', 'modelExperimentStatus': 'not_run',
               'reportCanonicalSha256': study.digest(report), 'negativeControlsCanonicalSha256': study.digest(controls),
               'readbackError': readback, 'suites': suites,
               'limitation': 'Synthetic author-labelled conformance. No qualified review, approved pack, legal accuracy, authorized service execution or product acceptance.'}
    output.mkdir(parents=True, exist_ok=False)
    for name, value in [('result.json', report), ('negative-controls.json', controls), ('receipt.json', receipt)]:
        with (output / name).open('x') as f:
            json.dump(value, f, indent=2, allow_nan=False)
            f.write('\n')
    print(json.dumps({'status': receipt['status'], 'sourceCommit': source, 'protocolCommit': registered,
                      'counts': report['counts'], 'controlsRejected': sum(c['rejected'] for c in controls),
                      'suites': [{k:s[k] for k in ('pattern','counts','passed')} for s in suites],
                      'artifactFilesSha256': {p.name: sha256(p.read_bytes()).hexdigest() for p in output.iterdir()}}))
    return 0 if passed else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    raise SystemExit(record(args.out.resolve()))


if __name__ == '__main__':
    main()
