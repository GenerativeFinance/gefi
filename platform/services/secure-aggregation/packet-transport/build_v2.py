"""Build an explicit, unmerged upstream HPKE candidate; never change the v1 pin."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

REVISION = '90c4bc94edbd48db827f4af1bbe33813e01f180a'
PROFILE = 'gefi.upstream-hpke-candidate.v1'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--upstream', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    source = args.upstream.resolve(strict=True)
    def git(*command):
        return subprocess.check_output(['git', *command], cwd=source, text=True).strip()
    if git('rev-parse', 'HEAD') != REVISION or git('status', '--porcelain'):
        parser.error('exact clean upstream candidate required')
    spec = json.loads((source/'specs/packet-encoding-v1.json').read_text())
    if spec['frame']['sealed_bytes'] != 115 or spec['implementation']['reviewed'] is not False:
        parser.error('candidate packet contract changed; review integration explicitly')
    args.out.mkdir(parents=True, exist_ok=False)
    subprocess.run(['cargo', '+1.85.1', 'build', '--release', '--locked', '-p', 'fzkml-run',
                    '-p', 'fzkml-core', '--bin', 'fzkml-run', '--bin', 'fzkml-verify'], cwd=source, check=True)
    target = Path(os.environ.get('CARGO_TARGET_DIR', source/'target'))
    if not target.is_absolute(): target = source/target
    binaries = {}
    for name in ('fzkml-run', 'fzkml-verify'):
        shutil.copy2(target/'release'/name, args.out/name)
        binaries[name] = sha(args.out/name)
    notices = args.out/'notices'; notices.mkdir()
    shutil.copy2(source/'LICENSE', notices/'FZKML-LICENSE')
    shutil.copytree(source/'bindings/python/fzkml_native/licenses/rust', notices/'rust')
    paths = ['Cargo.lock', 'rust-toolchain.toml', 'specs/aggregation-v2.json',
             'specs/packet-encoding-v1.json', 'crates/fzkml-core/src/aggregation/wire.rs',
             'crates/fzkml-run/src/roles.rs', 'crates/fzkml-run/src/keys.rs']
    report = {'profile': PROFILE, 'revision': REVISION, 'repository': 'https://github.com/FZKML/fzkml',
              'unmergedCandidate': True, 'cryptographicReview': 'not_established',
              'productionRelease': 'unavailable', 'binarySha256': binaries,
              'sourceSha256': {p: sha(source/p) for p in paths},
              'rustc': subprocess.check_output(['rustc', '+1.85.1', '--version'], text=True).strip(),
              'noticeSha256': {str(p.relative_to(args.out)): sha(p) for p in notices.rglob('*') if p.is_file()},
              'softwareNotices': 'upstream Apache-2.0 and locked dependency notices copied; no data/model permissions inferred',
              'trust': 'operator-controlled local build provenance, not remote attestation'}
    (args.out/'provenance.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps(report))


if __name__ == '__main__':
    main()
