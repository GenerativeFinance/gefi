"""Build an explicit, unmerged upstream HPKE candidate; never change the v1 pin."""
import argparse
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

REVISION = '90c4bc94edbd48db827f4af1bbe33813e01f180a'
PROFILE = 'gefi.upstream-hpke-candidate.v1'
PREFLIGHT_PROFILE = 'gefi.upstream-hpke-preflight-candidate.v1'
PREFLIGHT_PATCH = Path(__file__).resolve().parent/'patches/credential-preflight.patch'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(source, out, preflight=False):
    """Build one exact base, optionally with the separately identified Rust overlay."""
    original = source
    with contextlib.ExitStack() as stack:
        if preflight:
            source = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix='gefi-preflight-'))).resolve()
            archive = subprocess.check_output(['git', 'archive', REVISION], cwd=original)
            with tarfile.open(fileobj=io.BytesIO(archive)) as files:
                files.extractall(source, filter='data')
            subprocess.run(['git', 'apply', '--check', str(PREFLIGHT_PATCH)], cwd=source, check=True)
            subprocess.run(['git', 'apply', str(PREFLIGHT_PATCH)], cwd=source, check=True)
        build_exact(source, original, out, preflight)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--upstream', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--credential-preflight', action='store_true',
                        help='explicit GeFi Rust overlay, distinct from the unchanged upstream candidate')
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
    build(source, args.out.resolve(), args.credential_preflight)


def build_exact(source, original, out, preflight):
    environment = os.environ.copy()
    flags = None
    if preflight:
        if environment.get('RUSTFLAGS') or environment.get('CARGO_ENCODED_RUSTFLAGS'):
            raise ValueError('custom compiler flags require a separately reviewed build profile')
        flags = '--remap-path-prefix='+str(source)+'=/fzkml/'+REVISION
        environment['CARGO_ENCODED_RUSTFLAGS'] = flags
        subprocess.run(['rustfmt', '+1.85.1', '--edition', '2024', '--check',
                        str(source/'crates/fzkml-run/src/roles.rs')], check=True)
        tested = subprocess.run(['cargo', '+1.85.1', 'test', '--release', '--locked',
                                 '-p', 'fzkml-run', '--lib', 'gefi_preflight_tests', '--', '--nocapture'],
                                cwd=source, env=environment, capture_output=True, text=True)
        (out/'preflight-native-tests.txt').write_text(tested.stdout+tested.stderr)
        tested.check_returncode()
    subprocess.run(['cargo', '+1.85.1', 'build', '--release', '--locked', '-p', 'fzkml-run',
                    '-p', 'fzkml-core', '--bin', 'fzkml-run', '--bin', 'fzkml-verify'],
                   cwd=source, env=environment, check=True)
    target = Path(os.environ.get('CARGO_TARGET_DIR', source/'target'))
    if not target.is_absolute(): target = source/target
    binaries = {}
    for name in ('fzkml-run', 'fzkml-verify'):
        shutil.copy2(target/'release'/name, out/name)
        binaries[name] = sha(out/name)
    notices = out/'notices'; notices.mkdir()
    shutil.copy2(source/'LICENSE', notices/'FZKML-LICENSE')
    shutil.copytree(source/'bindings/python/fzkml_native/licenses/rust', notices/'rust')
    paths = ['Cargo.lock', 'rust-toolchain.toml', 'specs/aggregation-v2.json',
             'specs/packet-encoding-v1.json', 'crates/fzkml-core/src/aggregation/wire.rs',
             'crates/fzkml-run/src/roles.rs', 'crates/fzkml-run/src/keys.rs']
    if preflight and [p for p in paths if sha(source/p) != sha(original/p)] != ['crates/fzkml-run/src/roles.rs']:
        raise ValueError('preflight must change only the native role implementation')
    report = {'profile': PREFLIGHT_PROFILE if preflight else PROFILE, 'revision': REVISION,
              'repository': 'https://github.com/FZKML/fzkml',
              'overlaySha256': sha(PREFLIGHT_PATCH) if preflight else None,
              'sourcePathRemap': '/fzkml/'+REVISION if preflight else None,
              'baseSourceSha256': {p: sha(original/p) for p in paths},
              'unmergedCandidate': True, 'cryptographicReview': 'not_established',
              'productionRelease': 'unavailable', 'binarySha256': binaries,
              'sourceSha256': {p: sha(source/p) for p in paths},
              'rustc': subprocess.check_output(['rustc', '+1.85.1', '--version'], text=True).strip(),
              'noticeSha256': {str(p.relative_to(out)): sha(p) for p in notices.rglob('*') if p.is_file()},
              'softwareNotices': 'upstream Apache-2.0 and locked dependency notices copied; no data/model permissions inferred',
              'trust': 'operator-controlled local build provenance, not remote attestation'}
    (out/'provenance.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({k: report[k] for k in ('profile', 'revision', 'overlaySha256', 'binarySha256')}))


if __name__ == '__main__':
    main()
