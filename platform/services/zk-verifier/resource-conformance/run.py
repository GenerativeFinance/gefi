"""Required Linux native resource gate; missing support/backend cannot pass."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import time
from runtime_identity import hardware


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--toolchain', default='1.91.1')
    parser.add_argument('--expected-source')
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    if platform.system() != 'Linux' or sys.maxsize <= 2**32:
        (out / 'capability.json').write_text(json.dumps({
            'status': 'blocked', 'requiredGateSatisfied': False,
            'reason': '64-bit Linux OS resource enforcement unavailable',
            'actualRuntime': platform.platform()}) + '\n')
        raise SystemExit(2)
    here = Path(__file__).resolve().parent
    root = Path(subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], cwd=here, text=True).strip())
    manifest = here.parent / 'Cargo.toml'
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    if args.expected_source and source != args.expected_source:
        raise SystemExit('checked-out source does not match expected candidate')
    if subprocess.check_output(['git', 'status', '--porcelain', '--', 'platform/services/zk-verifier'], cwd=root, text=True).strip():
        raise SystemExit('commit service source before retaining conformance evidence')
    observations = []
    hardware_observation = hardware()
    (out / 'hardware.json').write_text(json.dumps(hardware_observation, indent=2) + '\n')
    cargo = ['cargo', '+' + args.toolchain]
    environment = {**os.environ, 'CARGO_TERM_COLOR': 'never',
                   'GEFI_NATIVE_RESOURCE_EVIDENCE_DIR': str(out / 'native')}

    def run(label, command, timeout=600):
        started = time.perf_counter()
        result = subprocess.run(command, cwd=root, env=environment, capture_output=True, timeout=timeout)
        (out / (label + '.stdout.txt')).write_bytes(result.stdout)
        (out / (label + '.stderr.txt')).write_bytes(result.stderr)
        observations.append({'label': label, 'argv': command, 'exitCode': result.returncode,
                             'wallSeconds': time.perf_counter() - started})
        (out / 'commands.json').write_text(json.dumps(observations, indent=2) + '\n')
        if result.returncode:
            print(result.stderr.decode(errors='replace')[-12000:], file=sys.stderr)
            raise SystemExit(result.returncode if result.returncode > 0 else 1)
        return result

    run('rustc', ['rustc', '+' + args.toolchain, '--version', '--verbose'])
    run('cargo', cargo + ['--version'])
    run('format', cargo + ['fmt', '--manifest-path', str(manifest), '--', '--check'])
    run('production-build', cargo + ['build', '--release', '--locked', '--manifest-path', str(manifest), '--bin', 'gefi-zk-verifier'])
    target = Path(environment.get('CARGO_TARGET_DIR', str(manifest.parent / 'target')))
    if not target.is_absolute():
        target = root / target
    production = out / 'production-worker'
    shutil.copy2(target / 'release/gefi-zk-verifier', production)
    environment['GEFI_PRODUCTION_WORKER'] = str(production)
    run('existing-genuine-tests', cargo + ['test', '--release', '--locked', '--manifest-path', str(manifest),
                                          '--lib', '--bin', 'gefi-zk-verifier', '--', '--nocapture'], timeout=180)
    run('strict-clippy', cargo + ['clippy', '--locked', '--manifest-path', str(manifest), '--all-targets',
                                  '--features', 'resource-conformance', '--', '-D', 'warnings'])
    run('linux-resource-gate', cargo + ['test', '--release', '--locked', '--manifest-path', str(manifest),
                                       '--features', 'resource-conformance', '--test', 'linux_native_limits',
                                       '--', '--nocapture', '--test-threads=1'], timeout=180)
    run('root-executable-conformance', [sys.executable, str(manifest.parent / 'recovery_conformance.py'),
                                      '--binary', str(production), '--mode', 'research_linux_process',
                                      '--out', str(out / 'executable')], timeout=180)
    executable = json.loads((out / 'executable/report.json').read_text())
    if executable['sourceRevision'] != source or executable['status'] != 'passed' or len(executable['cases']) != 10 or executable['skipped'] != 0:
        raise SystemExit('source-bound root executable cases failed')
    report = json.loads((out / 'native/report.json').read_text())
    names = [case['name'] for case in report['cases']]
    required = {'production_build_genuine_positive', 'production_build_genuine_recovery',
                'actual_deadline_kills_worker', 'address_space_exhaustion_enomem',
                'enforced_cpu_limit', 'enforced_cpu_ignore_soft_limit', 'caller_task_cancellation',
                'lease_loss_cancellation', 'descendant_group_cleanup',
                'actual_http_lease_after_native_verification', 'actual_http_deadline_after_native_verification',
                'actual_http_client_cancel_after_native_verification',
                'old_admission_rejected_before_actual_http_genuine_recovery_after_lease',
                'old_admission_rejected_before_actual_http_genuine_recovery_after_deadline',
                'old_admission_rejected_before_actual_http_genuine_recovery_after_client_cancel',
                'actual_production_service_http_numeric_positive',
                'actual_parent_sigkill_terminates_and_reaps_worker'}
    if (report['sourceRevision'] != source or report['skipped'] != 0 or len(names) != len(set(names))
            or not required.issubset(names) or not all(case['expectedOutcomeSatisfied'] for case in report['cases'])):
        raise SystemExit('required source-bound native resource cases missing or not satisfied')
    hashes = {str(p.relative_to(out)): hashlib.sha256(p.read_bytes()).hexdigest()
              for p in out.rglob('*') if p.is_file() and p.name != 'production-worker'}
    receipt = {'status': 'passed', 'requiredGateSatisfied': True, 'sourceRevision': source,
               'upstreamRevision': '1a8192fb1552ae4e124ef305841e81f540079d43',
               'cargoLockSha256': hashlib.sha256((manifest.parent / 'Cargo.lock').read_bytes()).hexdigest(),
               'productionWorkerSha256': hashlib.sha256(production.read_bytes()).hexdigest(),
               'actualLinuxCases': len(names), 'actualRootExecutableCases': len(executable['cases']), 'skipped': 0, 'python': platform.python_version(),
               'runtime': platform.platform(), 'artifacts': hashes,
               'hardwareObservation': hardware_observation,
               'scope': 'Actual Linux enforcement and public numeric proof recovery; no private pilot, DP or application acceptance.'}
    (out / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({k: receipt[k] for k in ['status', 'sourceRevision', 'actualLinuxCases', 'skipped']}))


if __name__ == '__main__':
    main()
