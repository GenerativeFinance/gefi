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
lease-buy versions are not dispatchable on `main`: lease-buy is in the open #704 stack, and
development and acquisition have no declaration.

- Exact input on a passed run gives `exact`, equal digests and the frozen output.
- A historical input with a null estate cost, a zero recovery and an extra asset reports
  `missing_term`, `value` and `absent_in_result`, and leaves the selected output unchanged.
- A blocked run gives `diagnostic`. A failed run gives `unavailable` with a `null` value.
- Selecting another version is refused with `model_identity`; an unknown version is refused with
  `declaration_unavailable`.
- Another project, a removed `evidence:read` right and a deleted grant are all refused. Restoring the
  grant reads identically.

## Not established here

- Dispatch of the development, acquisition and lease-buy versions.
- The UI. #890, #908 and #793 are excluded.
- Any real scenario history.
