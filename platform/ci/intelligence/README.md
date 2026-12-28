# CI intelligence sidecar (#1594)

Versioned evidence about a CI run, written **next to** the lane reports that `platform/ci/run.py` already produces.
Everything here is a sidecar:

- Platform CI publishes separate, informational artifacts from the TypeScript, Python, Rust, Live contracts and Financial lanes.
- The existing normalized artifact names and the inputs consumed by `Platform / Required` retain their existing contract.
- The publisher uses the Python standard library. It reads the normalized report and stages its bundle locally. The existing pinned GitHub artifact action handles upload.

| Issue | Module | Contract |
|---|---|---|
| #1609 | `manifest.py` | `gefi-ci-artifact-manifest/v2` (v1 is still read): closed artifact manifest and exact run attribution |
| #1610 | `assertions.py` | stable assertion identities and test mapping |
| #1611 | `adapters/` | financial-conformance and browser-journey evidence adapters |
| #1612 | `fingerprints.py` | versioned coverage and failure receipts |
| #1594 | `publish.py` | stage and verify a closed bundle for a normalized lane |

## #1609: closed artifact manifest (`gefi-ci-artifact-manifest/v2`)

`manifest.py build --dir D --lane L` writes `D/artifact-manifest.json`. The manifest lists **every** regular file in
`D` with its path, role, SHA-256 and size, and records the attribution: `repository`, `sha`, `run_id`, `run_attempt`,
`job` and, when the job passes `CI_CHECK_RUN_ID`, `job_id`. `manifest_sha256` is the SHA-256 of the canonical JSON of
every other field. The JSON Schemas in `schemas/` document the same contract; `manifest.py` enforces it, and a test
keeps them in step.

**Version 2 adds `workflow`**, the path of the workflow file that started the run, taken from `GITHUB_WORKFLOW_REF`.
Two workflows can use the same job name, and a run ID names its workflow only through GitHub's API, which stops
answering once the run is deleted. Manifests already written as v1 keep verifying and are never rewritten. If the
consumer expects a workflow, a v1 manifest gives `evidence_missing` (`workflow_unrecorded`), not `verified`.

**Build fails closed.** It writes nothing, and exits 2, when any of these holds:

- an attribution variable is missing or malformed (`GITHUB_REPOSITORY`, `GITHUB_SHA`, `GITHUB_RUN_ID`,
  `GITHUB_RUN_ATTEMPT`, `GITHUB_JOB`, `GITHUB_WORKFLOW_REF`), or the workflow belongs to another repository;
- `GITHUB_SHA` is not the checked-out `HEAD`;
- the directory is empty, or holds a symlink or a file with an unsafe name;
- a file is larger than 64 MiB, or the directory holds more than 4,096 files.

**Verify** (`manifest.py verify --dir D --sha S --repository R [--run-id N --run-attempt N --job J --workflow W]`) compares three
things: the directory with its manifest, the manifest with the attribution the consumer knows independently (at least
the commit and the repository: a fork's run builds the same commit, so a commit alone does not say whose run it was), and the lane report with both. The lane report must be this lane's, of this commit, clean, and written
by this run, attempt and job, according to the `producer` block from #1223 part A. It returns one verdict and every
finding:

| Verdict | Meaning | Exit | Finding codes |
|---|---|---|---|
| `verified` | everything listed is present and identical, nothing else is present, attribution matches | 0 | none |
| `evidence_missing` | nothing contradicts the manifest, but evidence it needs is absent. **Never success** | 3 | `manifest_missing`, `artifact_missing`, `lane_report_missing`, `producer_missing`, `workflow_unrecorded` |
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

### Normalized lane publication

Each base lane and the financial lane stage a dedicated bundle in the runner temporary directory after its ordinary upload.
The informational artifact is named `platform-intelligence-<lane>-attempt-<n>` and retained for seven days.
`Platform / Required` does not download it: it holds a copy of the lane report of its own attempt.
It contains the exact normalized `<lane>.json`, `coverage.json`, `failure-fingerprints.json`, and
`artifact-manifest.json`, `assertions.json` and one `assertions/<group>.<phase>.json` for each extracted check. The
publisher reads the normalized lane report, limited to 64 MiB, and the raw runner output that `run.py` kept for it.
Coverage uses the lane's existing required check names. Counted checks with missing counts, zero passes,
failures or skips cannot earn complete coverage. Line and branch coverage are unmeasured.

The manifest binds the repository, checked-out commit, workflow file, run, attempt, and workflow job key. When Actions
supplies a numeric check-run ID, the producer and publisher require the same ID. A verified bundle can
contain a failed run. Its verification means the retained bytes and provenance agree. The report, coverage,
and failure receipts carry the outcome.

The publisher exits 2 and leaves no upload directory if the report is missing, malformed, or bound to
another revision, run, attempt, or job. Staging uses a fresh directory and moves the verified bundle into
place. An informational step failure is recorded on the job while Required uses the existing normalized
artifacts. To roll back publication, remove the two informational steps in each of these lanes.

From `platform/ci`, verify a downloaded artifact with the repository, checked-out revision, run, attempt,
and job read independently from GitHub:

```sh
python3 intelligence/manifest.py verify --dir /path/to/download \
  --repository GenerativeFinance/gefi --sha "$REVISION" --run-id "$RUN_ID" \
  --run-attempt "$ATTEMPT" --job python
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_intelligence_publish.py'
```

`assertions.json` lists every check of the lane as `extracted`, `not_retained` or `refused`, with a reason. Extracted
records are kept only when the raw output has the recorded digest and its counts equal the lane's own counts. A title
that looks like a credential refuses the whole check. These states never change the lane's outcome.

| Lane | Extracted | Not yet retained |
| --- | --- | --- |
| typescript | five Vitest packages, PostgreSQL suites, single-file `node --test` checks and the web suite | |
| python | every `unittest` group and the pinned replays | |
| contracts | the live contract suite | other contract checks, which are not test suites |
| financial | the owner-evidence suite and every single-file `node --test` helper suite | `financial-typescript` and `financial-python`, whose cases are in the financial evidence adapter's documents |
| rust | every crate's `cargo test` | |

The web suite runs many files in one command, and TAP does not say which file a passing case came from. `web-cases.mjs` is an
extra reporter that writes one JSON line per test event. It holds no error text, and the `web-tests` check never reads it. The
Rust lane runs `cargo test` in its default format instead of the terse one, because terse output has no test names. The
summary lines that decide `<crate>-tests` are the same in both formats.

Sources are kept only while `run.py` runs a lane, so a unit test that calls a lane's functions cannot write into them.

The Python worker line-buffers standard output, so what a test prints stays before unittest's closing lines. Text after
those lines is refused as `unittest_truncated`, because it cannot be told apart from cut-off output. A test that echoes
another unittest run must capture that echo, or the whole group is refused.

The financial bundle adds `financial-conformance.json`, the financial adapter's record of `summary.json` or `not-run.json`.
It names each file by digest. The files are in the same job's `financial-conformance-summary` artifact and are not copied.
A study that fails its own gate is a `failed` item in a `passed` record, because the two outcomes are separate.

Raw output is not uploaded. No Platform CI job writes browser journey evidence, so the browser adapter runs only on
evidence supplied to it. The publisher does not read customer or source files. Authenticity, collector ingestion and historical backfill have separate contracts.

## #1610: stable assertion identities (`gefi-ci-assertions/v1`)

`assertions.py extract` reads one raw test report and writes one record per executed case. Each record holds:

- `id`: `ga1:` and the first 32 hex characters of the SHA-256 of the canonical JSON
  `[lane, group, file, path, ordinal]`;
- the repository-relative `file`;
- the title `path`, from the outermost suite or unittest class to the case;
- `ordinal`: 1, or 2 and up for a repeated title;
- `outcome`: `passed`, `failed`, `skipped` or `todo`;
- `declared`: the id `suite_inventory.py` (#1224) gives the same test statically.

Titles are NFC-normalised and whitespace-collapsed. Durations, line numbers, run ids and outcomes are never part of an
id. The document also records the attribution (validated as in #1609) and the SHA-256 and size of the raw report.

| Format | Source | Fails closed on |
|---|---|---|
| `vitest-json` | `vitest --reporter=json` | duplicate keys, unknown status, a file outside `--root`, a shape it does not know |
| `node-tap` | `node --test --test-reporter=tap` for **one** file (`--file`) | no header, a truncated stream (no top-level plan, or a plan that differs from the count), `Bail out!`, a point with no `# Subtest`, a `location` naming another file. Without `--file`, a case with no `location` cannot be attributed: node prints no file for a passing case |
| `node-events` | the JSON lines of `web-cases.mjs`, for many files | no final total, a file summary or total that differs from the cases read, a repeated file, a result without its start. This includes a file with a case titled like the file itself, followed by other cases: Node reports a crashed file the same way |
| `cargo-test` | `cargo test` in its default format | a result line that differs from the cases read, a target without a name or a result. `file` is the target's root file, because cargo does not name a module's own file |
| `unittest-verbose` | `unittest -v` output, including the closing `Ran N` and `OK`/`FAILED (...)` lines | no closing lines (truncated), a count that differs from the cases read (`unittest_count_mismatch`, which also catches a test that prints `ok` and then fails), a case with no result line, an unqualified name |

A failure outside every case is never dropped. Examples are a Vitest file that fails after its cases pass, a node
suite whose hook throws, or a file that fails to load. It becomes one `failed` case, at the suite path or at
`(failure outside any test case)`.

`assertions.py compare --observed A [--expected IDS]` returns one outcome per expected id. A `missing` outcome is
listed apart from `failed`. The verdict is one of:

| Verdict | When | Exit |
|---|---|---|
| `failed` | any case failed, including an unexpected one | 1 |
| `evidence_missing` | an expected id has no outcome, or nothing ran. Never success | 3 |
| `incomplete` | an expected case was skipped or todo | 4 |
| `passed` | otherwise | 0 |

### Fixtures

`fixtures/assertions/` holds captured, real reporter output:

- Vitest 4.1.12 JSON and node 22 TAP of the same file, `sample.case.mjs`. One file runs under both runners, so both
  must give the same ids;
- `unittest -v` output of `sample_case.py`;
- `unittest -v` output of `shapes_case.py` and `broken_import_case.py` (`unittest-shapes.txt`): a docstring on its
  own line, passing, failing and skipped subtests, an expected failure, an unexpected success, a test that prints
  before failing, a `setUpClass` error and a module that fails to import. Each is read as one case: a test with
  subtests is failed if any subtest failed, else skipped if any was skipped. A fixture error is a failed case at
  `[Class, setUpClass]`, and an import failure is a failed case at `(module failed to import)` in that module's file;
- `unittest-spoofed.txt`, from `spoof_case.py`, a test that prints `ok` where its result goes and then fails. It is
  refused, because the closing counts say one failure and the progress lines show none;
- a node load failure, and a node suite hook failure (`hook.case.mjs`).

`make-fixtures.sh` recaptures them and replaces absolute paths with `/ROOT` and `/VITEST`. The fixture sources are
named `*.case.mjs` and `*_case.py`, so no CI lane collects them.

`expected.json` gives each case's file, path, ordinal, outcome and declared id, written by hand. Its `id` fields are
computed by `expected-ids.mjs`, a second implementation using `node:crypto`. Adversarial variants (truncated, bail-out,
unknown status, outside root) are derived from the captures by small edits, and each is expected to be refused with
a named code.

### Known limits and handoffs

- **TAP escaping is lossy.** Node escapes a tab in a title as `\\t`, and a real backslash followed by `t` prints
  the same way. Both read as whitespace.
- **Handoff to #1224 (CI owner).** `suite_inventory.node_ids` keeps a JS escape such as `\t` in a declared title as
  written. The runner reports a tab. The fixture `spaced   title  with\ttab` therefore maps to the declared id
  `spaced title with\ttab`. The test pins this divergence, so a fix in `suite_inventory.py` shows up as that test
  failing.
- A test generated in a loop has run-time titles that the static inventory cannot see. Those cases have ids but no
  declared counterpart. `--runtime` listing (#1224) is the way to compare them.
- Renaming a `describe` block or moving a test changes its id. That is intended: the id is the test's identity, not
  its history. Linking renames is left to a later issue.
- `run.py` does not keep raw reports ("persist normalized results, never raw test payloads"). Producing assertion
  documents in CI therefore needs a run.py change, which belongs to the CI owner. Until then, `extract` runs on
  reports produced locally or by a sidecar step.

## #1611: financial and browser evidence adapters (`gefi-ci-evidence/v1`)

Each adapter reads one producer's evidence and writes one document. The document holds:

- the attribution (validated as in #1609, and checked before anything is read);
- `source`: the path, SHA-256 and size of each file read;
- `binding`: what ties the evidence to a commit;
- `state` and `reasons`;
- `items`, each with a `ga1:` id (#1610).

An adapter **never upgrades evidence**:

| State | Meaning | Exit |
|---|---|---|
| `passed` | present, bound to the expected commit, consistent, and says passed | 0 |
| `failed` | bound, and says something failed | 1 |
| `evidence_missing` | absent, partly absent, or a case was excluded. **Never success** | 3 |
| `rejected` | present but stale, unbound, inconsistent or tampered | 4 |

Precedence is rejected, then failed, then evidence_missing. Each reason is written `<state>|<code>[:<detail>]`, and
every reason is listed. A malformed command line or attribution exits 2.

- **`adapters/financial.py --dir ci-results/financial-conformance`** reads `summary.json` and `not-run.json` from
  `financial-conformance.mts`, and each admission bundle the summary lists.
  - Binding: `sourceRevision`, `sourceDigest` and `environmentDigest`.
  - Admission bundles must match their listed SHA-256 and size.
  - Items: the two suites, then each GF-M experiment, replay and admission.
  - Items keep the producer's words. A failing experiment (GF-M64 in the fixture) and an `inconclusive` replay
    (GF-M88) inside a passed run stay failing and inconclusive. They are admitted evidence of that outcome, not CI
    failures, and they are never shown as passed.
  - `modelVersionId` is copied as pinned. No amount is read.
  - Coverage: `gfmExperiments`, `gfmReplays` and `gfmAdmissions` must all be present, and every admitted experiment
    must have exactly one replay and one admission, as `financial-conformance.mts` writes them. An absent list, no
    admitted experiment, or an experiment without its replay or admission is `evidence_missing`. A replay or
    admission of an experiment that was not admitted is `rejected` (`summary_inconsistent`).
- **`adapters/browser.py --summary <journeys>/summary.json`** reads the `run-journeys.mjs` summary (#1230).
  - Each of the five journeys becomes an item. Its id is the `ga1:` identity of
    `platform/apps/web/scripts/<journey>-browser-check.mjs`.
  - The runner's own `passed` flag accepts an excluded journey. The adapter reports `evidence_missing` instead.
  - A leak names its file and never its value.
  - A `--force-failure` control run is never `passed`. A forced journey that passed is `rejected`.

The full situation tables are in each module's docstring.

### Fixtures

- **`fixtures/financial/cases/`** is built by `make-fixtures.py` from a real `python ci/run.py financial` output of
  main `8f29482d` (14 Dec). It keeps three experiments chosen for their outcomes, and copies their admission bundles
  byte for byte. Each negative case is one stated edit. The bundle digests were checked with `sha256sum`.
- **`fixtures/browser/cases/`** is built by `make-fixtures.py` in `run-journeys.mjs`'s exact summary shape. Its
  `recorded` case restates the 14 Dec run in `ci/browser/README.md`.
- **Expected results** are written by hand in each `expected.json`: 13 financial and 15 browser cases.

The tests also check that:

- the adapter passes exactly the summaries that `run.financial_report` binds with complete counts;
- the journey list equals `run-journeys.mjs`'s `JOURNEYS`, and each check script exists;
- browser item ids equal an independent restatement of the `ga1:` identity;
- symlinks, duplicate entries, injected identifiers and leak values are rejected or kept out.

### Limits

- The adapters read evidence; they do not run it. In CI they would run after the financial job and after a browser
  journey job. Neither is wired: the workflow belongs to the CI owner, and the browser journeys are not in any
  workflow yet (#1230 pilot).
- The financial adapter reads the fields listed in its docstring. A future `summary.json` field is ignored until
  the adapter version is raised.

## Binding documents to a verified manifest (`bundle.py`)

An adapter document and an assertions document each say what they read, and a manifest says what one job uploaded.
`bundle.bind(verification, document, base=..., source_path=..., lane_report=...)` checks that they describe the same
bytes from the same job:

- the manifest verdict must be `verified`;
- the document's attribution must equal the manifest's: repository, commit, run, attempt and job, and the job id
  when both carry one;
- each file the document read must be listed in the manifest, at `base/<path>`, with the same SHA-256 and size. An
  assertions document records no path, so the caller passes `source_path`;
- for the financial adapter, the lane report's `summary_sha256` (#1223) must be the digest of the summary it read.

| Verdict | When |
|---|---|
| `bound` | every check above holds |
| `evidence_missing` | the manifest is missing evidence, or the document read nothing (`manifest_evidence_missing`, `source_absent`). **Never success** |
| `rejected` | anything else: an unverified manifest, another attempt's document, a file not listed or with different bytes, a lane report naming another summary |

Binding says the document is this job's. It does not change the document's own outcome: a bound failed assertions
document is still failed. `test_intelligence_integration.py` builds one job directory with run.py's own
`write_report`, the financial and browser fixtures and captured unittest output, then checks each path end to end.

## Limits

- The manifest covers one directory as it is uploaded. It cannot see what GitHub does to the artifact afterwards:
  compression, retention or deletion.
- Lane-report checks apply only to the file named `<lane>.json`. Other evidence files are bound by digest alone.
- Tested locally with Python 3.13, jq 1.7 and GNU coreutils `sha256sum`. Not yet run on a hosted runner.
