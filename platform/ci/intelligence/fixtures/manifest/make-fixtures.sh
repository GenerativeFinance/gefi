#!/usr/bin/env bash
# Builds the #1609 manifest fixtures with jq and sha256sum only, so the manifests are not produced by the code they
# test. The expected verdicts are written by hand in expected.json. Usage: make-fixtures.sh <new-directory>
set -euo pipefail
out=${1:?usage: make-fixtures.sh <new-directory>}
[ ! -e "$out" ] || { echo "refusing: $out exists" >&2; exit 2; }
SHA=1111111111111111111111111111111111111111
OTHER=2222222222222222222222222222222222222222

report() {  # report <dir> <revision> <producer-json-or-null>
  jq -n --arg rev "$2" --argjson producer "$3" '{lane: "python", revision: $rev, dirty: false,
    source_sha256: ("a" * 64), runtimes: {python: "3.13.0"}, status: "passed",
    checks: [{name: "python-ci-tests", status: "passed", exit_code: 0, counts: {collected: 3, passed: 3, failed: 0, skipped: 0}}]}
    + (if $producer == null then {} else {producer: $producer} end)' > "$1/python.json"
}

manifest() {  # manifest <dir> <run_attempt>: lists every file in <dir>, then digests the body
  local dir=$1 attempt=$2 entries="[]" path role
  while IFS= read -r path; do
    case $path in python.json) role=lane-report ;; first-failure.json) role=first-failure ;; *) role=evidence ;; esac
    entries=$(jq -c --arg p "$path" --arg r "$role" --arg s "$(sha256sum "$dir/$path" | cut -d' ' -f1)" \
      --argjson b "$(stat -c %s "$dir/$path")" '. + [{path: $p, role: $r, sha256: $s, bytes: $b}]' <<<"$entries")
  done < <(cd "$dir" && find . -type f ! -name artifact-manifest.json | sed 's|^\./||' | LC_ALL=C sort)
  local body
  body=$(jq -cS -n --argjson a "$entries" --arg sha "$SHA" --argjson attempt "$attempt" '{schema: "gefi-ci-artifact-manifest/v1",
    lane: "python", artifacts: $a, attribution: {repository: "GenerativeFinance/gefi", sha: $sha, run_id: "49000000001",
    run_attempt: $attempt, job: "python", job_id: "152000000001"}}')
  jq -S --arg d "$(printf '%s' "$body" | sha256sum | cut -d' ' -f1)" '. + {manifest_sha256: $d}' <<<"$body" > "$dir/artifact-manifest.json"
}

producer() { jq -cn --arg a "$1" '{run_id: "49000000001", run_attempt: $a, job: "python", job_id: "152000000001", created_at: "2026-12-19T00:00:00Z"}'; }

base() {  # base <dir> <revision> <producer-attempt>
  mkdir -p "$1/evidence"
  report "$1" "$2" "$(producer "$3")"
  printf 'synthetic evidence bytes\n' > "$1/evidence/notes.txt"
}

base "$out/valid" "$SHA" 1; manifest "$out/valid" 1

base "$out/manifest-missing" "$SHA" 1

base "$out/artifact-missing" "$SHA" 1; manifest "$out/artifact-missing" 1
rm "$out/artifact-missing/evidence/notes.txt"

base "$out/digest-tampered" "$SHA" 1; manifest "$out/digest-tampered" 1
printf 'SYNTHETIC evidence bytes\n' > "$out/digest-tampered/evidence/notes.txt"   # same size, other bytes

base "$out/unlisted-artifact" "$SHA" 1; manifest "$out/unlisted-artifact" 1
printf 'added after the manifest\n' > "$out/unlisted-artifact/evidence/extra.txt"

base "$out/manifest-edited" "$SHA" 1; manifest "$out/manifest-edited" 1
jq -S '.attribution.run_attempt = 2' "$out/manifest-edited/artifact-manifest.json" > "$out/manifest-edited/m" \
  && mv "$out/manifest-edited/m" "$out/manifest-edited/artifact-manifest.json"

base "$out/stale-report" "$OTHER" 1; manifest "$out/stale-report" 1

base "$out/reused-attempt" "$SHA" 1; manifest "$out/reused-attempt" 2

mkdir -p "$out/producer-absent/evidence"; report "$out/producer-absent" "$SHA" null
printf 'synthetic evidence bytes\n' > "$out/producer-absent/evidence/notes.txt"; manifest "$out/producer-absent" 1

base "$out/duplicate-key" "$SHA" 1; manifest "$out/duplicate-key" 1
sed -i 's/^{$/{\n  "lane": "python",/' "$out/duplicate-key/artifact-manifest.json"

base "$out/path-traversal" "$SHA" 1; manifest "$out/path-traversal" 1
sed -i 's|"evidence/notes.txt"|"../notes.txt"|' "$out/path-traversal/artifact-manifest.json"

base "$out/lane-report-unlisted" "$SHA" 1; mv "$out/lane-report-unlisted/python.json" "$out/lane-report-unlisted/evidence/python.json"
manifest "$out/lane-report-unlisted" 1
