"""Record actual references, complete outputs, commands and artifact identities."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
from reference_study import execute

p = argparse.ArgumentParser()
p.add_argument('profile')
p.add_argument('--pattern', required=True)
a = p.parse_args()
if sys.flags.optimize:
    raise RuntimeError('reference studies require Python assertions')
assert re.fullmatch(r'[a-z0-9-]{1,90}', a.profile)
root = Path(__file__).parents[1]
folder = root / 'tests/reference_studies'
source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
path = folder / (a.profile + '-inputs.json')
spec = json.loads(path.read_text())
rows = execute(spec)
receipt_path = folder / (a.profile + '-observed.json')
if receipt_path.exists():
    raise ValueError('reference receipt already exists; retain it and version the next study')
receipt_path.write_text(json.dumps({'status':'running', 'inputSha256':hashlib.sha256(path.read_bytes()).hexdigest(), 'cases':rows}, indent=2)+'\n')
command = [sys.executable, '-m', 'unittest', 'discover', '-s', str(root / 'tests'), '-p', a.pattern, '-v']
r = subprocess.run(command, env={**os.environ, 'PYTHONPATH': str(root), 'PYTHONDONTWRITEBYTECODE': '1'}, capture_output=True, text=True, timeout=120)
log = r.stdout + r.stderr
(folder / (a.profile + '-tests.txt')).write_text(log)
if r.returncode != 0:
    receipt_path.write_text(json.dumps({'status':'failed','sourceRevision':source,'inputSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'cases':rows,'command':command,'exitCode':r.returncode},indent=2)+'\n')
    raise AssertionError(log)
count = re.search(r'Ran (\d+) tests', log)
assert count and int(count[1]) > 0 and 'OK' in log
result = {'profile': a.profile, 'scope': 'public_synthetic_numerical_reference', 'status': 'passed',
          'sourceRevision': source, 'sourceTreeSha256': hashlib.sha256(subprocess.check_output(['git','ls-tree','-r','HEAD','--','platform/services/quant-engine'])).hexdigest(), 'experimentStatus': 'not_run', 'python': sys.version, 'os': platform.platform(),
          'inputSha256': hashlib.sha256(path.read_bytes()).hexdigest(),
          'moduleSha256': hashlib.sha256((root / 'gefi_quant' / (spec['module'] + '.py')).read_bytes()).hexdigest(),
          'command': command, 'exitCode': r.returncode, 'collectedMethods': int(count[1]),
          'logSha256': hashlib.sha256(log.encode()).hexdigest(), 'cases': rows,
          'limitations': ['Numerical reference only; full GF-M experiment not_run', 'No regulatory, API availability or complete-workload proof acceptance']}
(folder / (a.profile + '-observed.json')).write_text(json.dumps(result, indent=2, allow_nan=False) + '\n')
print(json.dumps({'sourceRevision': source, 'sourceTreeSha256': hashlib.sha256(subprocess.check_output(['git','ls-tree','-r','HEAD','--','platform/services/quant-engine'])).hexdigest(), 'profile': a.profile, 'methods': int(count[1]), 'cases': len(rows)}))
