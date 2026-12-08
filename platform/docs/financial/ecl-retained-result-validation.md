# GF-M81 retained output validation

Refs #193. This is **synthetic numerical validation**, not reviewed accounting
policy, credit calibration, realized-loss performance or regulatory certification.
The accepted `ecl-1.0.0` producer and #696 declaration are unchanged. #407's
registered GF-M81 v1 result remains passed: 8 frozen cases, 25 executions and
25 reference checks. No final population, threshold or historical outcome changes.

## Existing boundary and model-specific reader

The existing `ExperimentResult` holds provenance, observations, criteria and
receipt references; financial minor-unit values belong in the exact JSON
artifact, not its JavaScript-number metric fields. The existing
`ManifestRepository` / `EvidenceRepository` validate manifest identity, attempt
lineage, configuration/environment bindings, output digests and access.

`apps/api/src/model-results/ecl-readback.ts` consumes those records through
three **server-composed, authorized read ports**. It does not admit or activate a
model, issue credentials, persist a second result system or register a new study.
The caller selects `ecl-1_0_0` and explicitly `cecl` or `ifrs9`. The reader:

- Checks the shared envelope, run/attempt/receipt identities, selected project,
  exact model definition/version and accepted producer engine digest.
- Requires the existing declaration artifact identity and exact producer input in the
  manifest parameters (`configuration`, `input`), as current valuation runs do. The shared configuration
  digest binds all parameters; the producer's configuration SHA binds the input.
  Source/environment identities and dataset snapshot IDs must agree with the
  manifest. These are retained bindings, not a new assertion of registry review.
- Verifies actual JSON bytes/size/hash and the existing valuation artifact wrapper
  (`runId`, `attemptId`, `manifestId`, `modelVersionId`, `output`) before interpreting the financial fields;
  validates the **existing** output schema without dropping fields. A narrow
  private copy adds the parent-implied `type: object` to the declaration's three
  partial IFRS stage `oneOf` branches, which Zod 4 otherwise imports as
  unconstrained alternatives. The published declaration is not rewritten.
- Refuses framework swaps, fabricated CECL stages, lost IFRS stage/measurement
  fields, incorrect default horizons and missing provenance. Stage 1's horizon
  describes defaults within twelve months, not only twelve months of cash loss.
- Uses `BigInt` to recompute posted exposure totals, stage totals, original
  opening balances and every movement category from the retained input/current
  exposure identities. It checks the bridge independently of `residualMinor`.
  It does not recalculate supplied PD/LGD or establish policy correctness.
- Rechecks current evidence access after the potentially delayed byte read.
  The supplied read ports must already implement the platform's current grant
  and artifact-use checks; they must never come from HTTP request data.

The complete original payload is returned unchanged, with run/attempt/receipt/
artifact identities. Its `caller_declared_not_registry_verified`, unvalidated
calibration and unestablished accounting-policy labels remain intact. The
consumer is bounded to 4 MiB and the declaration's collection limits; 24-character
minor-unit strings cover sums of the permitted 2,000 signed-64-bit exposures.

## Executed cases and independent controls

The read-only `tests/export_ecl_readback_cases.py` reexecutes the accepted producer
against all eight frozen cases and requires exact archive agreement. Five are
computed outputs; the existing controlled refusals are preserved. Those five
computed outputs pass through actual shared manifest/attempt/receipt/evidence
admission, JSON serialization and reader retrieval without field loss.

Three additional authored serialization controls are separate from GF-M81 v1:

| Case | Independent expectation |
|---|---|
| CECL wide minor units | Unit PD/LGD, zero EIR, one period: allowance `9007199254740993`; no stages |
| IFRS 9 wide minor units | Same loss, supplied stage 2: stage-2 allowance `9007199254740993` |
| Both wide bridges | Opening `9007199254741095`, remeasurement or 1→2 transfer `-2`, derecognition `-100`, closing `9007199254740993`, residual `0` |
| Monthly IFRS 9 | 24 months, EAD100, marginal PD.001, LGD.5, zero EIR: stages1/2/3 have horizons12/24/0 and posted allowances1/1/50; total52; exact posting residual1/5 |

The wide amount exceeds JavaScript's safe integer range by two. Unsafe numeric
money is rejected by the shared canonical serializer; numeric values, even safe
ones, cannot replace monetary strings in the output contract.

Controlled, freshly hashed artifacts cover altered stage/horizon/nullability,
totals, bridge attribution, stage totals, missing configuration/source identity,
wrong framework/version, missing manifest input/declaration/environment, changed
engine, corrupt bytes/receipt, cross-tenant/project selection and read permission
loss during byte retrieval. A valid hash alone cannot make the wrong financial
result acceptable. The new consumer-test envelope has its own
`ecl-output-readback/v1` identity; it never impersonates the registered GF-M81 v1
result or promotes numerical evidence into predictive performance.

## Reproduction and retained evidence

From `platform/apps/api`, with Python3.11+:

```sh
TEST_ECL_PYTHON=/absolute/path/to/python node_modules/.bin/vitest run src/model-results/ecl-readback.test.ts
node_modules/.bin/tsc --noEmit
```

Optional `TEST_ECL_EVIDENCE_DIR=/absolute/new/directory` retains the actual inputs,
outputs, source/environment hashes and eight shared readback records. The
directory must not exist: evidence is never overwritten. The parent must exist.
The retained runs are under
`platform/evaluation/results/ecl-retained-result-validation/`; raw command logs
and the precise source revision are recorded there. The frozen source/declaration
and fixture digests are checked again rather than relabeling historical results
as a fresh execution.

Initial local execution at `9a76f1264bb2259d9e548ee344c8cb23c1143fad`:
11/11 focused TypeScript methods, 22/22 existing Python declaration/producer/
banking-evaluation methods, API typecheck, and 148 API tests pass. One existing
optional service integration test is skipped because its service URL is not
configured. All eight positive readbacks are retained. The original synthetic
protocol replay remains passed with all five framework/timing/weighting/stage/
allowance criteria and reexecution mismatches at zero; the 25 reference checks
agree. No predictive or accounting-policy acceptance follows from those results.

That initial evidence under `readbacks/` preserves the first raw-output consumer
format. It is superseded for integration by `current-readbacks/`: the reader now
uses the existing `valuation_result` role, complete valuation wrapper and manifest
`configuration` artifact rather than requiring new production fields. The eight
financial inputs/outputs and original study are unchanged. Current source hashes,
records and `*-current.log` results are retained separately; earlier bytes are
never relabeled as a later execution. Freshly hashed wrapper identity substitutions
are also refused, independently of outer receipt checks.
The existing-wrapper source `ef1dd1c6eabfbd0f2612f92fc8cbb24eafdf2312` passes
11/11 focused methods, 148 full API methods (the same existing optional service
skip) and typecheck. All eight current wrapper readbacks, their full inner output,
four wrapper identities and three validation-source hashes verify. See
`validation-current.json` for exact commands and log digests. Unchanged Python
producer/declaration/evaluation evidence is reused with its original source label.

From repository root, run the existing independent/model checks:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests python -m unittest test_ecl_declaration test_ecl test_gfm_s03_banking -v
```

## Exact integration and acceptance gates

At inspected main `1d4b76c5`, `valuation-producer.ts`'s supported catalogue
allowlists liquidation/real-options, **not `ecl-1_0_0`**. No authorized ECL
activation/run is asserted by this patch. Tests exercise the real Python output
through the existing **in-memory reference admission/readback**, not PostgreSQL,
an authorized HTTP run, a hosted deployment or production current-data rights.

S01's remaining integration point is an approved ECL declaration/source/runtime
binding in the existing dispatch and retained receipt path. Once available,
compose the reader with the existing durable methods:

```ts
readEclResult({
  getResult: (scope, id) => evidence.get(scope, id),
  getRun: (scope, runId) => runs.run(scope, runId),
  retrieveArtifact: (scope, id, role) => evidence.retrieveArtifact(scope, id, role),
}, selection);
```

Use the existing `valuation_result` role and five-field valuation wrapper for the
computed versioned JSON, preserving `input` and the declaration artifact's
`configuration` identity in the existing manifest. That composition
must preserve S01's verified principal/current project permissions, dataset rights,
atomic attempt handling and byte-read authorization. The original registered
experiment report remains a different artifact, not a raw portfolio allowance.
S02 owns any new shared admission/promotion; no shared schema or CI change is
needed for these collected model-specific tests.

Reviewed effective CECL/IFRS 9 policies, jurisdictional applicability, validated
PD/LGD assumptions and permitted point-in-time exposure/realized-loss data remain
prerequisites for accounting use and empirical evaluation. Shared UI availability
and genuine authorized operator runs remain original issue gates. Use **Refs
#193**; this partial validation delivery cannot close the full issue.
