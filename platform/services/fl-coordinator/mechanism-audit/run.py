"""Retain exact-source public coordinator mechanism evidence; no private release."""
import argparse
import hashlib
import importlib.metadata
import io
import json
import platform
from pathlib import Path
import subprocess
import sys
import time
import unittest

HERE = Path(__file__).resolve().parent
SERVICE = HERE.parent
sys.path.insert(0, str(SERVICE))
import coordinator


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    root = Path(subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], cwd=HERE, text=True).strip())
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    paths = [SERVICE / name for name in ['coordinator.py', 'flower_app.py', 'test_mechanism_path.py', 'test_simulation_boundary.py', 'mechanism-audit/run.py']]
    dirty = subprocess.check_output(['git', 'status', '--porcelain', '--', *[str(p.relative_to(root)) for p in paths]], cwd=root, text=True)
    if dirty.strip() or sys.flags.optimize:
        raise SystemExit('committed audit source and enabled assertions required')
    args.out.mkdir(parents=True, exist_ok=False)
    stream = io.StringIO()
    started = time.monotonic()
    suite = unittest.TestSuite([unittest.defaultTestLoader.discover(str(SERVICE), pattern='test_mechanism_path.py'), unittest.defaultTestLoader.discover(str(SERVICE), pattern='test_simulation_boundary.py')])
    result = unittest.TextTestRunner(stream=stream, verbosity=2).run(suite)
    (args.out / 'tests.txt').write_text(stream.getvalue())
    observed = coordinator.run_round(simulation=True)
    (args.out / 'public-simulation.json').write_text(json.dumps(observed, indent=2, allow_nan=False) + '\n')
    report = {
        'sourceRevision': source, 'status': 'passed' if result.wasSuccessful() and not result.skipped and result.testsRun == 12 else 'failed',
        'testsRun': result.testsRun, 'failures': len(result.failures), 'errors': len(result.errors), 'skipped': len(result.skipped),
        'runtime': {'python': platform.python_version(), 'numpy': importlib.metadata.version('numpy'), 'platform': platform.platform()},
        'elapsedWallSeconds': time.monotonic() - started,
        'sourceSha256': {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths},
        'mechanism': observed['mechanism'], 'privacy': observed['privacy'],
        'observations': {'publicSeed': 42, 'clients': 3, 'rowsPerClient': 180, 'heldOutSyntheticRows': 400, 'syntheticAccuracy': observed['accuracy']},
        'limitations': [
            'One process on one host; all public synthetic updates, masks and seeds are available in that process.',
            'Participant means are jointly clipped before participant-local seeded perturbation and learning-rate scaling.',
            'Equal-client mean, including unequal-row-count oracle; no sample-weighted aggregation.',
            'Noise is generated per participant using the shared seeded generator after mask generation. The hypothesized central Gaussian accountant mechanism was not executed.',
            'Public seed permits reconstruction of perturbation; clipping and numerical normal samples do not establish differential privacy.',
            'Synthetic held-out accuracy is descriptive; it does not validate a real financial model or approve payments.',
            'No private exposure, durable ledger dispatch or production sampler is exercised.'],
    }
    (args.out / 'report.json').write_text(json.dumps(report, indent=2, allow_nan=False) + '\n')
    artifacts = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in args.out.iterdir() if p.is_file()}
    (args.out / 'artifacts.sha256.json').write_text(json.dumps(artifacts, indent=2) + '\n')
    print(json.dumps({'sourceRevision': source, 'status': report['status'], 'tests': result.testsRun, 'skipped': len(result.skipped)}))
    return 0 if report['status'] == 'passed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
