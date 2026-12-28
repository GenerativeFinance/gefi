# Historical failure and repair receipts

Refs #1599, #1635 and #1636.

The CI intelligence owner supplies a closed manifest from #1609 and the normalized lane report.
The backfill or collector owner supplies trusted repository, revision, run, attempt, job and job
conclusion. The repair catalog operator supplies a registered lane check, assertion identity,
repository path and symbol. A catalog target is selected independently of the artifact.

`history.observe` verifies the bundle, rechecks the exact report bytes, and derives one observation.
Cancellation and missing evidence have no failure fingerprint. An observed failure has a coarse
symptom digest over the registered target and a bounded failure class. Two events can share a symptom
and still have distinct receipts and reviewed causes. The receipt carries the underlying report
digest, manifest digest and run attribution. Test messages, filenames from failure output, runtime
environment values, and unknown reason text stay outside the receipt. Treat report and artifact
digests as identifiers, with artifact retrieval subject to the original access rules.

The isolated replay executor records the exact revision, fixed regression fixture digest, execution
environment digest, structured evidence digest, and test counts. An independent reviewer supplies
a controlled causal category and an evidence digest when the cause is reviewed. A repair binds
the same target, fixture and environment to the failing and fixing revisions. A proposal and an
observed merge have their own states. A failed candidate records an unsuccessful repair. An
independently reproduced correction requires a strict pass, an independent reviewer and before/after
executors who differ from the proposal author. For a merge, reproduce at the merge commit itself.
Incomplete evidence remains a proposal or merge. It earns no correction state.

The v1 documents use the existing canonical SHA-256 encoding. A digest checks consistency. Trust
in actors, governance records, and the merge record comes from the caller's provenance verification.
The component is an offline schema and decision layer. The ingestion owner remains responsible for
artifact redaction and access control upstream, human decisions, receipt retention, authenticated
GitHub identities, and a sealed evidence store. The observer caps its normalized lane input at 16 MiB.
The package contains no generic command execution.

From `platform/ci` run:

```sh
PYTHONDONTWRITEBYTECODE=1 python -m unittest discover -s tests -p 'test_intelligence_repair_history.py' -v
```

Fixtures cover attribution and byte substitution, cancellation, absent or skipped evidence,
stable symptoms, withheld log text, merge-only evidence, a failed repair, changed fixture or
environment and non-independent review. With no durable migration, rollback removes the sidecar
and its tests. Retain previously issued receipts as historical evidence.

## Historical replay and retrieval

Refs #1637 and #1638. The fixed oracle replay extracts a bounded allowlist of Git-tracked
test and fixture bytes from two public revisions. Its test subprocess runs the preregistered
unittest identifiers in both orders, for 10 seconds per order, with a minimal environment.
It retains structured outcomes and counts. The replay covers the fixture-builder import
collision fixed by #1701. Reversing discovery order is retained as an unsuccessful approach
because the other fixture still fails. The closed, unmerged sibling #1702 is a separate
proposal record and has no inferred outcome.

From `platform/ci`, using a repository with the pinned Git objects:

```sh
out=$(mktemp -d)
PYTHONDONTWRITEBYTECODE=1 python -m intelligence.repair.oracle_replay \
  --repo ../.. --reviewer gefi-session25 --out "$out/oracle.json"
PYTHONDONTWRITEBYTECODE=1 python -m intelligence.repair.benchmark --out "$out/benchmark.json"
PYTHONDONTWRITEBYTECODE=1 python -m unittest discover -s tests -p 'test_intelligence_repair_*.py' -v
```

`retrieval.retrieve` accepts a catalog admission set, a current revocation set and a trusted
symbol locator. `git_locator` implements that locator with the INT-06 source index.
A lesson applies to the recorded failing revision and its exact symbol. Later bytes or
another symbol require a new catalog admission. Retrieval labels each lifecycle state and
chooses a correction only from an independently reproduced recipe. The result can expose an
unsuccessful repair as negative evidence without recommending it. Revoking a digest that a
repair rests on (either replay, its evidence, fixture or environment, the merge record or the
reviewed cause) withholds the lesson. A correction is listed under `contested` and not chosen
when another admitted lesson records the same fix revision failing: a failed attempt, a follow-up
repair that starts from it, or an observed CI failure of the same target. In the result, `omitted` counts the
lessons past the limit. Missing authorization
or symbol evidence yields an empty, explicitly blocked response. Document digests provide
integrity. Catalog admission and revocation remain external controls.

The synthetic held-out plan freezes the eight populations, order, one-result budget and
expected outcomes before scoring. The recency baseline takes the newest candidate. The
receipt-aware arm evaluates the same candidates through the actual retrieval function.
The cases measure correct selections or abstentions, wrong suggestions, known failed
suggestions and unresolved repair decisions. Their constructed outcomes test the
evidence policy. Human resolution time and reduction in repeated failures on live
engineering work remain unmeasured.

The reproducible retained documents are under `fixtures/results/`. They contain no
test logs or incident narratives. Hosted run and artifact metadata are separate from
the offline replay. Full historical ingestion requires authorized readback of artifact
bytes, an authenticated catalog with revocation and a controlled historical evaluation.
