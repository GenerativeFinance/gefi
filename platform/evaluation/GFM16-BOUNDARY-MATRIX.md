# GF-M16 independently expected synthetic boundary matrix

Refs #129. This additive research conformance study replays the merged #390,
#396 and #412 tax-rule work without changing its producers or prior receipts.
The 36 input/expected rows and protocol were committed at `825bc6c1` before the
first execution. Labels are authored arithmetic and hypothetical decision-table
expectations, **not independently expert-reviewed legal labels**. AA/BB/ZZ are
fictional. No personal data or actual jurisdiction/treaty text is included.

The scope is 27 expected results and nine expected validation errors, each
through `classify_tax_residency` (`tax-residency-1.0.0`) and
`classify_with_domestic_tests` (`tax-residency-tests-1.0.0`) with empty additional
domestic tests. This does not expand validation of weighted, ties-count or
split-year tests. Their existing tests remain collected separately. The #412
boundary generator is not an oracle for this matrix. Calendar expectations are
hand-derived in each row and cross-checked by independent month/day enumeration
using `calendar.monthrange`, without producer day-count helpers.

## Registered checks

- 182/183/184-day edges, inclusive versus strict-interior endpoints, shared
  travel day, clipping stays across year/assessment boundaries.
- Leap versus common years, including Gregorian 1900/2000 century behavior.
- Missing decisive days, nondecisive gaps, empty history, malformed/missing date
  fields, cutoff-equal and future-recorded facts.
- Both-home declarations, absent vital-interest evidence, ordered different
  tests pointing to different states, mutual agreement, dual residency without
  a declared treaty, conflicting overlapping presence, duplicate home entry.
- Selected exact rule version/body, unknown/duplicate identity, inclusive
  effective endpoints, open end, and dates outside the effective interval.
- Exact outcome, resident state, decisive rule, calendar counts, ordered trace,
  source-fact references, withheld IDs, missing-fact reasons/date ranges,
  configuration digest, selected rule body, version, period and cutoff.
- Full coverage and negative readback controls. A stored `passed` flag cannot
  override a substituted result, input identity, population, or inflated count.

The effective-date contract in the existing producers selects against
`asOfDate`, **not** the historical travel period. Pre-recorded stays are permitted
caller declarations, not independently verified observations. An approved pack
must specify the intended legal assessment date and any historical/rule-change
handling before real use. Single-valued fact fields do not implement resolution
of competing source declarations for that same fact; overlapping travel records
are rejected. Both-home facts can remain nondecisive and require further facts.
These distinctions are preserved, not relabeled as legal conclusions.

## Replay and tests

Use the supported pinned Python environment (`platform/ci/requirements.lock`).
From `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m tax_residency_boundary_matrix --out /tmp/gfm16-matrix-new.json
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_tax_residency_boundary_matrix.py -v
PYTHONPATH=services/quant-engine:services/quant-engine/tests python -m unittest discover -s services/quant-engine/tests -p 'test_tax*.py' -v
```

The normal `Platform / Python` evaluation selector is already `test_*.py`; no
shared CI edits are needed. The recorder invokes its actual `run_python_suite`
worker for the 14 new tests and three existing 12/10/11-test suites. It requires
committed, clean source, records exact source/plan SHAs and file digests, retains
full output and observed counts, rejects empty/skipped/failing collection, and
never overwrites an attempt. From a clean checkout, use a fresh directory:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m record_tax_residency_boundary_matrix --out /tmp/gfm16-record-new
```

Raw CLI output is a research report; it is not an authorized application receipt.
A record's top-level conformance status is separate from the unchanged producer
`experimentStatus: not_run` and `reportability: not_assessed`. No runtime cost,
peak child RSS or enforced resource claim is inferred from elapsed time.

## Original issue criteria and owner gates

| #129 criterion | Evidence supplied here | Still outstanding |
|---|---|---|
| Versioned model declaration and inputs/units/missing policy | Exact producer/version/config/selected-rule body and trace readback; days/dates explicit | Approved jurisdiction/treaty pack, legal effective-date semantics, qualified review, canonical declared permitted-use contract |
| Authorized version/config/snapshot/provenance/artifact | Immutable synthetic fixture/protocol/source hashes, full results and counted receipt | Authorized dataset/version/config/run and shared result-artifact admission; source rights/legal approval |
| Meaningful counted validation | Independent 36-case matrix, original 33 tests, mutation controls | Timestamped independent expert labels and real accepted population; no real-world agreement claim |
| Shared per-attempt envelope and retained retries | Append-only model-local research attempts, strict observed-result coverage | Shared authorized experiment/attempt envelope and durable product retry acceptance |
| PR and broader CI evidence | Existing canonical Python collector; focused receipt | Hosted PR checks after publication; applicable broader accepted experiment gate |
| UI availability/failure/evidence | No UI work or claims | Shared workspace authorization, actual execution, evidence review and unavailable/abstention presentation |

**Production reportability is unassessed.** No CRS/FATCA determination, legal
certification, or issue closure follows. Keep #129 open. Existing catalogue
claims and original study statuses are not promoted by this study. FZKML and
live execution are outside this patch.

## Executed outcome

Qualifying source: `c6130e3021361f7b62b2570cb297a6f23c6c1f2c`.
Python **3.12.14**, local macOS process (exact platform string and commands in
`results/gfm16-boundary-matrix/attempt-1/receipt.json`). All **47** focused tests
were collected and passed by the canonical worker: 14 new, plus the preserved
12/10/11 tax suites. No failures or skips. This is local counted evidence;
hosted checks are assessed separately on the PR revision.

All **72/72** producer calls matched their expected readback: **54** computed
results (27 cases × two versions) and **18** expected input rejections (nine ×
two). All **12/12** expected abstentions matched (six cases × two), including
named missing facts/reasons and exact date ranges where applicable. All **42**
corrupted-result controls were rejected. The day-count-only baseline matched
**18/27** expected result labels and abstained **0/27** times. These are fixed
matrix counts, not population accuracy estimates or a claim of improvement
against tax law. The additional unresolved mutual-agreement case retains its
own state rather than becoming a residency conclusion.

Retained qualifying artifacts (SHA-256 of file bytes):

| Artifact under `results/gfm16-boundary-matrix/attempt-1/` | SHA-256 |
|---|---|
| `result.json` | `496a36eceacfe6227bbc735a4564d020dae67cd96356ecba4db8c638f921e4e6` |
| `negative-controls.json` | `63c85531de44fceb0347657c870a8f408d9d72b2406b901d00513cf63c0d3765` |
| `receipt.json` | `ec9f7a464d0973d08f2010a8578b8913f3eb3af03e2454dafd8e9487bcaf9ae3` |

Protocol bytes: `ce468ac969af61f562aa5844dbeb4ba06cf53a046faab097b3089e6fad41d681`.
Fixture bytes: `12870e9ffafd0036990ff5836198fdf601e1a9b9b97b4d549c3e664bd2da2e0b`.
`reportCanonicalSha256` in the receipt hashes sorted compact JSON; the table
above hashes the archived pretty-printed bytes. Both identities are explicit.

The first development replay is also retained under `development-attempt-1/`.
Its outputs match, but exact uncommitted source contents were not archived at
execution, so it is explicitly **nonqualifying** evidence. The committed-source
attempt replaces it for qualification without rewriting it. The recorder
appends source/receipt history; it does not alter the original model's
`not_run` status or any previous study outcome.
