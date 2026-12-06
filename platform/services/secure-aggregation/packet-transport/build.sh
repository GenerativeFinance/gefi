#!/usr/bin/env bash
# Build the pinned upstream FZKML role processes used by pilot.py (#79).
#
#   bash build.sh OUT_DIR
#
# Fetches FZKML at exactly UPSTREAM_REVISION, refuses any other commit or a modified tree, and builds
# `fzkml-run` and `fzkml-verify` with upstream's own rust-toolchain.toml (1.85.1) and Cargo.lock (--locked).
# Writes OUT_DIR/provenance.json with the revision, toolchain, lockfile and binary hashes.
#
# This pin applies only to services/secure-aggregation/packet-transport. The native numeric verifier
# (services/zk-verifier) and the fzknum-1.0.0 relation stay on 1a8192fb1552ae4e124ef305841e81f540079d43.
set -euo pipefail
UPSTREAM_REPOSITORY=https://github.com/FZKML/fzkml.git
UPSTREAM_REVISION=301d56cbc97da6090a3755f90a954dce71c9e184
out=${1:?usage: build.sh OUT_DIR}
mkdir -p "$out"
out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -C "$work" init -q src
git -C "$work/src" fetch -q --depth 1 "$UPSTREAM_REPOSITORY" "$UPSTREAM_REVISION"
git -C "$work/src" checkout -q FETCH_HEAD
[[ "$(git -C "$work/src" rev-parse HEAD)" == "$UPSTREAM_REVISION" ]] || { echo "unexpected upstream revision" >&2; exit 1; }
[[ -z "$(git -C "$work/src" status --porcelain)" ]] || { echo "upstream tree modified" >&2; exit 1; }
cd "$work/src"
toolchain=$(sed -n 's/^channel = "\(.*\)"/\1/p' rust-toolchain.toml)
CARGO_TARGET_DIR="$work/target" cargo build --locked --release -p fzkml-run
CARGO_TARGET_DIR="$work/target" cargo build --locked --release -p fzkml-core --bin fzkml-verify
install -m 0755 "$work/target/release/fzkml-run" "$work/target/release/fzkml-verify" "$out/"
python3 - "$out" "$UPSTREAM_REPOSITORY" "$UPSTREAM_REVISION" "$toolchain" "$(rustc --version)" "$(cargo --version)" \
  "$(sha256sum Cargo.lock | cut -d' ' -f1)" <<'EOF'
import hashlib, json, sys
from pathlib import Path
out, repository, revision, toolchain, rustc, cargo, lock = sys.argv[1:]
binaries = {name: hashlib.sha256((Path(out) / name).read_bytes()).hexdigest() for name in ('fzkml-run', 'fzkml-verify')}
Path(out, 'provenance.json').write_text(json.dumps({
    'repository': repository, 'revision': revision, 'rustToolchainFile': toolchain, 'rustc': rustc, 'cargo': cargo,
    'cargoLockSha256': lock, 'build': 'cargo build --locked --release', 'binarySha256': binaries,
    'note': 'Binary hashes identify this build only; the build is not claimed to be reproducible.'}, indent=1) + '\n')
EOF
cat "$out/provenance.json"
