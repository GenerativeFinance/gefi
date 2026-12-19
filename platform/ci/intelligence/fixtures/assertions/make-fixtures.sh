#!/usr/bin/env bash
# Captures real reporter output for the #1610 fixtures from sample.case.mjs (node:test and Vitest) and sample_case.py
# (unittest). Absolute paths are replaced by /ROOT. Timings differ per run, so outputs are captured once and committed;
# the expected identities in expected.json do not depend on them.
# Usage: VITEST_MJS=/path/to/vitest.mjs make-fixtures.sh <new-directory>
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?usage: make-fixtures.sh <new-directory>}
[ ! -e "$out" ] || { echo "refusing: $out exists" >&2; exit 2; }
mkdir -p "$out/work/node_modules"
cp "$here/sample.case.mjs" "$here/hook.case.mjs" "$here/sample_case.py" "$out/work/"
ln -s "$(dirname "${VITEST_MJS:?set VITEST_MJS to vitest.mjs}")" "$out/work/node_modules/vitest"
printf 'export default { test: { include: ["*.case.mjs"] } };\n' > "$out/work/vitest.config.mjs"
work=$(cd "$out/work" && pwd)
(cd "$work" && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=vitest.raw.json >/dev/null 2>&1)
(cd "$work" && node --test --test-reporter=tap sample.case.mjs > node.raw.tap 2>/dev/null)
(cd "$work" && node --test --test-reporter=tap hook.case.mjs > hook.raw.tap 2>/dev/null)
(cd "$work" && python3 -m unittest -v sample_case > unittest.raw.txt 2>&1)
# Stack frames inside the runner name its install path; replace it too.
scrub() { sed -E -e "s|$work|/ROOT|g" -e 's#file:///[^ )"]*/node_modules/#file:///VITEST/node_modules/#g' "$1"; }
scrub "$work/vitest.raw.json" > "$out/vitest.json"
scrub "$work/node.raw.tap" > "$out/node.tap"
scrub "$work/hook.raw.tap" > "$out/node-hook-failure.tap"
sed "s|$work|/ROOT|g" "$work/unittest.raw.txt" > "$out/unittest.txt"
