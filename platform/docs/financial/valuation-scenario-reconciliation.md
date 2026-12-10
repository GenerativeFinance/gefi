# Reconciling a historical scenario input with a selected authorized valuation result

This covers reserve work for #157 (development), #158 (acquisition) and #159 (lease versus buy).

`apps/api/src/model-results/valuation-scenario-reconciliation.ts` exports
`reconcileValuationScenario(ports, { scope, resultId, modelVersionId, historicalInput })`. It reads
one result that already exists from the valuation-run entry point and compares the exact historical
scenario input with the input that result actually ran on. It is model-agnostic: the reviewed
declaration is found by `producer.modelVersionId`, so the reader works for any valuation version
once that version is dispatchable.

## What it checks

- **Lineage and identity.** Result, run, signed manifest, attempt, scope, provenance, model
  definition and version. The engine sha must equal the sha256 of the declared producer file, and of
  the declared `producer.sha256` where one is present. The declaration bytes are recorded as the
  run configuration.
- **Input.** Returns `match: "exact" | "differs"`, both canonical input digests, and each difference
  by path. A difference has one of four kinds:
  - `absent_in_result`: the term is only in the historical input;
  - `absent_in_history`: the term is only in the recorded input;
  - `missing_term`: one side is `null` and the other is a value, including `null` against `"0"`
    or `0`;
  - `value`: two different values, including `"0"` against `0`.
- **Output availability.**
  - `available`: a `passed` result with a `valuation_result` receipt, whose bytes are verified.
  - `diagnostic`: a `blocked` result with a `valuation_diagnostic` receipt, whose bytes are verified.
  - `unavailable`: no receipt. `receiptId`, `artifactSha256` and `value` are all `null`, never a
    zero.
- **Current rights.** The ports are bound to the existing authorized `evidence.get`, `runs.run` and
  `evidence.retrieveArtifact`. The result is read again after the byte read.

## Evidence

`packages/db/tests/valuation-scenario-reconciliation.test.ts` runs against real PostgreSQL and the
real producer. It uses the GF-M19 liquidation version, because the development, acquisition and
lease-buy versions are not dispatchable on `main`. Lease-buy (GF-M47) has a declaration pinned to
the producer bytes and an admitted lane bundle, but no entry in the valuation catalogue
(`valuation-producer.ts`). Adding one is deferred while #704, #736, #775 and #777 edit that file
(see #159). Development and acquisition (GF-M45, GF-M46) have no declaration.

- Exact input on a passed run gives `exact`, equal digests and the frozen output.
- A historical input with a null estate cost, a zero recovery and an extra asset reports
  `missing_term`, `value` and `absent_in_result`, and leaves the selected output unchanged.
- A blocked run gives `diagnostic`. A failed run gives `unavailable` with a `null` value.
- Selecting another version is refused with `model_identity`; an unknown version is refused with
  `declaration_unavailable`.
- Another project, a removed `evidence:read` right and a deleted grant are all refused. Restoring the
  grant reads identically.

### Across a database restart

`packages/db/tests/valuation-scenario-restart.test.ts`, run with
`bash scripts/test-valuation-scenario-restart.sh`, has two phases in separate processes, with
`pg_ctl restart` between them. It uses the same GF-M19 version and admission bundle. The script needs
`TEST_SCENARIO_PYTHON` and an absolute `TEST_SCENARIO_BUNDLE`.

**Writer phase.** Records results in two projects, each with its own adoption and activation:
- project A: the seniority scenario, the surplus scenario and a failing scenario;
- project B: the seniority scenario.

**Reader phase.** Confirms the server restarted (`pg_postmaster_start_time`), then reads through the
shared reader as a read-only project member:
- Each passed result returns its own run, attempt, manifest, receipt and artifact digest. The match
  is `exact` and the output is the frozen one. The same scenario in A and B stays two separately
  bound results.
- **Mismatches:**
  - another historical scenario reports `differs` and leaves the output unchanged;
  - a result read under the other project's scope gives `not_found`;
  - another version gives `model_identity`;
  - an unknown version gives `declaration_unavailable`.
- **Missing results:**
  - the failed run gives `unavailable` with a `null` value;
  - an id that was never recorded, or a run, attempt or receipt id used as a result id, gives
    `not_found` and adds no attempt.
- **Refresh:** re-running a scenario after the restart creates a new result. The earlier selected
  result stays bound to its own attempt and receipt.
- **Access:** removing the reader's grant on B refuses B's result on the next read, and A is
  unaffected. Restoring the grant reads B again.

## Not established here

- Dispatch of the development, acquisition and lease-buy versions.
- CI wiring of either PostgreSQL test (Session 02 owns `ci/run.py`); the GF-M19 bundle is built by the financial lane.
- The UI. #890, #908 and #793 are excluded.
- Any real scenario history.
