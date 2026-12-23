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
