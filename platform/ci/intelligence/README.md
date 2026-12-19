# CI intelligence sidecar (#1594)

Versioned evidence about a CI run, written **next to** the lane reports that `platform/ci/run.py` already produces.
Everything here is a sidecar:

- nothing in this directory is read by `aggregate.py`, and nothing changes `Platform / Required`;
- `run.py` and `.github/workflows/platform-ci.yml` are not changed by the intelligence PRs. Wiring a step into the
  workflow belongs to the CI owner, and is offered as a patch (below);
- stdlib Python only. No network access, no credentials, no writes outside the directory given on the command line.

| Issue | Module | Contract |
|---|---|---|
| #1609 | `manifest.py` | `gefi-ci-artifact-manifest/v1`: closed artifact manifest and exact run attribution |
| #1610 | `assertions.py` (separate PR) | stable assertion identities and test mapping |
| #1611 | `adapters/` (separate PR) | financial-conformance and browser-journey evidence adapters |

## #1609: closed artifact manifest (`gefi-ci-artifact-manifest/v1`)

`manifest.py build --dir D --lane L` writes `D/artifact-manifest.json`. The manifest lists **every** regular file in
`D` with its path, role, SHA-256 and size, and records the attribution: `repository`, `sha`, `run_id`, `run_attempt`,
`job` and, when the job passes `CI_CHECK_RUN_ID`, `job_id`. `manifest_sha256` is the SHA-256 of the canonical JSON of
every other field. The JSON Schema in `schemas/artifact-manifest.v1.schema.json` documents the same contract;
`manifest.py` enforces it, and a test keeps the two in step.

**Build fails closed.** It writes nothing, and exits 2, when any of these holds:

- an attribution variable is missing or malformed (`GITHUB_REPOSITORY`, `GITHUB_SHA`, `GITHUB_RUN_ID`,
  `GITHUB_RUN_ATTEMPT`, `GITHUB_JOB`);
- `GITHUB_SHA` is not the checked-out `HEAD`;
- the directory is empty, or holds a symlink or a file with an unsafe name;
- a file is larger than 64 MiB, or the directory holds more than 4,096 files.

**Verify** (`manifest.py verify --dir D --sha S [--repository R --run-id N --run-attempt N --job J]`) compares three
things: the directory with its manifest, the manifest with the attribution the consumer knows independently (at least
the commit), and the lane report with both. The lane report must be this lane's, of this commit, clean, and written
by this run, attempt and job, according to the `producer` block from #1223 part A. It returns one verdict and every
finding:

| Verdict | Meaning | Exit | Finding codes |
|---|---|---|---|
| `verified` | everything listed is present and identical, nothing else is present, attribution matches | 0 | none |
| `evidence_missing` | nothing contradicts the manifest, but evidence it needs is absent. **Never success** | 3 | `manifest_missing`, `artifact_missing`, `lane_report_missing`, `producer_missing` |
| `rejected` | something present contradicts the manifest or the expectation | 1 | `manifest_malformed`, `manifest_digest_mismatch`, `digest_mismatch`, `size_mismatch`, `unlisted_artifact`, `unsafe_entry`, `unsafe_path`, `attribution_mismatch`, `lane_report_mismatch`, `lane_report_malformed`, `producer_mismatch`, `expectation_invalid` |

A rejected finding outranks a missing one. A report reused from an earlier attempt after "Re-run failed jobs" shows
up as `producer_mismatch:run_attempt`, which is the gap #1223 describes. Choosing a reuse rule is still the owner
decision #1223 part B. This verifier only reports what it finds.

### Threats and assumptions

| Threat | Handling |
|---|---|
| A file is edited, swapped or truncated after the manifest is written | `digest_mismatch` / `size_mismatch` |
| A file is added to, or removed from, the upload | `unlisted_artifact` / `artifact_missing` |
| The manifest is edited (for example, `run_attempt`) | `manifest_digest_mismatch`. If the digest is also recomputed, the lane report's producer or the consumer's expectation still disagrees |
| A report from another commit or attempt is relabelled | `lane_report_mismatch:revision`, `producer_mismatch:*`, `attribution_mismatch:*` |
| Path traversal or a symlink out of the directory | refused at build. At verify: `manifest_malformed` or `unsafe_entry`. Symlinks are never followed |
| Duplicate JSON keys, NaN, non-UTF-8 input or float digests | `manifest_malformed`. Canonical JSON refuses floats |
| An absent upload read as "no findings" | `manifest_missing` gives `evidence_missing`, never `verified` |

**Assumption:** the manifest is integrity evidence, not authenticity evidence. Anyone who can write the artifact
can write a consistent manifest. It is neither signed nor attested. Signed local releases are #1597.
Authenticity therefore rests on the consumer comparing the attribution with values it reads from GitHub itself:
the run, the attempt and the check-run id.

### Fixtures and how to reproduce them

`fixtures/manifest/make-fixtures.sh` builds the fixture cases with `jq` and `sha256sum` only, so `manifest.py` does
not produce its own fixtures. `fixtures/manifest/expected.json` gives each case's verdict and findings, written by
hand.

The tests check four things:

- every case gives its expected result;
- `manifest.build` reproduces the jq-built manifest exactly;
- the script regenerates the committed cases byte for byte;
- the unit and adversarial mutations are caught.

From `platform/ci`, run the tests:

```bash
python3 -m unittest tests.test_intelligence_manifest -v
```

From `platform/ci`, regenerate the fixtures into a new directory:

```bash
bash intelligence/fixtures/manifest/make-fixtures.sh /tmp/manifest-cases
```

The tests live in `platform/ci/tests`, so the existing `python-ci-tests` check collects them. The check name and the
`Platform / Required` rules are unchanged.

### Proposed workflow wiring (for the CI owner; not applied)

For each lane job, between "Report the first failure" and "Upload normalized results only", add:

```yaml
      - name: Artifact manifest (informational, #1609)
        if: always()
        continue-on-error: true
        working-directory: platform
        env:
          CI_CHECK_RUN_ID: ${{ job.check_run_id }}
        run: python3 ci/intelligence/manifest.py build --dir ci-results --lane <lane>
```

`job.check_run_id` must be confirmed on hosted runners before it is relied on. Without it, `job_id` is `null`, which
the contract allows. Because the step is `continue-on-error`, a failed build cannot fail the lane. The upload step's `path:` list must
also name `platform/ci-results/artifact-manifest.json`. Because the manifest is closed, it lists every file in
`ci-results` when it is built. A lane that uploads only some of those files therefore needs a dedicated upload
directory, or a verifier that runs on the uploaded artifact, which reports the files left out as `artifact_missing`.
Settling that choice is part of the wiring.

**Rollback:** remove the step, or delete `platform/ci/intelligence/`. No other file depends on it.

## Limits

- The manifest covers one directory as it is uploaded. It cannot see what GitHub does to the artifact afterwards:
  compression, retention or deletion.
- Lane-report checks apply only to the file named `<lane>.json`. Other evidence files are bound by digest alone.
- Tested locally with Python 3.13, jq 1.7 and GNU coreutils `sha256sum`. Not yet run on a hosted runner.
