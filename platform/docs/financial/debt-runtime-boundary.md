# GF-M48 construction runtime boundary

Refs #160. Checked main `30a57b04b3b7045d7fe30e714bc4148eb21fdf20`;
tested source `52de8329651fa1718206dbe01b136d9a642075e3`.
[Evidence index](evidence/debt-runtime-boundary-2026-12-08/index.json).

> **Update, 27 December 2026.** The text below describes 8 December. `debt-1.0.0` now has a declaration, and a project can
> run it once the project holds its evidence and an activation (see [valuation-api.md](valuation-api.md)). The separate
> construction version is still not admitted and still cannot run.

## Outcome

The separate construction producer from merged [#692](https://github.com/GenerativeFinance/gefi/pull/692)
cannot execute through the current accepted project path. Its producer tag is
`debt-construction-capitalization-1.0.0`; the derived candidate registry ID is
`debt-construction-capitalization-1_0_0`. This is a producer identity, **not an
approved registry declaration**. No debt declaration exists in the current
`services/quant-engine/declarations/` directory. The reviewed executable loader
configures liquidation, real-options and runway only.

The live test used real PostgreSQL 18.6, migrated with the existing migrations,
two independent repository connections and the canonical API's `app.request`
dispatch. It configured the reviewed executable loader with Python 3.12.14;
all three existing runtime entries passed source/declaration/interpreter checks.
The identity verifier was a clearly synthetic server fixture and the inputs
were the existing invented contractual cases. No HTTP listener, browser,
production sign-in, deployment, database restart or restore was exercised.

| Executed operation | Observed result | Rejection/read stage |
| --- | --- | --- |
| Adopt original #802/#407 v1 bundle | HTTP 201, original experiment IDs; scope-projected manifest | Existing project evidence adoption |
| Read original v1 report through another repository | HTTP 200; exact original report digest | Authorized receipt artifact retrieval |
| Append construction candidate using v1 evidence | `model_version_evidence_unavailable` | Existing registry evidence binding; no version appended |
| Request v1 execution with a valid synthetic input | HTTP 409 `valuation_version_unsupported` | Execution eligibility |
| Request construction execution with its valid synthetic input | HTTP 404 `not_found` | Registry lookup; candidate was not admitted |
| Retrieve v1 again after both refused requests | HTTP 200, identical bytes | Original receipt remains independently readable |

Neither debt producer executed in these requests. The loader did execute its
Python identity probe. Attempts and receipts remained **1 and 1**, comprising
the adopted historical experiment; the refused run requests created neither.
The historical v1 registry descriptor names its frozen experiment protocol;
it is not an execution declaration, activation or approved construction policy.

## Preserved identities and numerical checks

[#802](https://github.com/GenerativeFinance/gefi/pull/802) merged at
`2ce20d1289ae90a8d06ae560b4c7b82205870b7f`, head
`6cc6bf55fb2ca36cab2c4246aa307489df9a3b2a`. The original bundle remains
`debt-1_0_0` / `debt-1.0.0`, attempt `GF-M48-attempt-1`, receipt
`GF-M48-receipt-1`, original manifest
`a090de0dcfe84ee05712148fd7c93f8223ebb69f2e42b307b515abea1bde8b98`.
Scope projection produces a different manifest and retains the original
reference in the adoption response; it does not rewrite the archived bundle.

- Original v1 bundle SHA-256:
  `68b4c2ff8b33667ba4e14570bdb3133ec03c709d9dde752dbefdc4a23fa1be33`.
- Original v1 report SHA-256, also the retrieved bytes:
  `4a6cc2b22f88fca779f577f3ac0f17cf11cb43a03e380e6210b3c72d559acbd9`.
- Construction numerical archive SHA-256:
  `46e3eec2db70dad408453ff681f9d1f73a7bbe3f20d800d9be08793bde5f02fe`.
- Construction producer SHA-256:
  `230183f76f1dcbe349478ad783cc4ee548b4ff358d07ab876f9b42eececa2865`.

#692 merged at `9b9d66dcf7e5165950596da69cd5ce54de6af5b5`, head
`f9b4154aaf1976b9aa2febe84cc2c5592dc233f2`. Its three construction observations
remain separate, readable, configuration-pinned numerical records, with
per-call `experimentStatus: not_run`. They are **not service receipts** or an
admitted construction experiment. The shared bundle verifier rejects this
record as `gfm_bundle_view`.

The unchanged owner tests replayed compounding close 367236 minor units,
commitment-limited 1000 capitalized plus 2600 cash-paid interest, and the
blocked 4110 funding gap. Existing v1 source, construction source, #802 result
checks and #802 admission/substitution tests are byte-identical to base.
The frozen v1 experiment replay remains passed: 7 cases, 17 executions,
7 passing criterion outcomes, 13 metrics. This is contractual synthetic
conformance; no new statistical population, holdout score, performance or
lender-policy approval was created.

## Validation and replay

Use locked Node 24.22.3, pnpm 10.33.3, Python 3.12.14; the live fixture used
PostgreSQL 18.6 on macOS arm64. From `platform/`:

```sh
pnpm --filter @gefi/db exec vitest run tests/debt-runtime-boundary.test.ts

# Fresh disposable database, existing migrations only. Required variables
# are explicit; the live case is not collected without the database variable.
TEST_DEBT_DATABASE_URL=postgres://USER@127.0.0.1:PORT/FRESH_DATABASE \
TEST_DEBT_PYTHON=/absolute/path/to/reviewed/python \
TEST_DEBT_SOURCE_REVISION=52de8329651fa1718206dbe01b136d9a642075e3 \
TEST_DEBT_OBSERVATION=/absolute/writable/path/observed.json \
pnpm --filter @gefi/db exec vitest run tests/debt-runtime-boundary.test.ts

PYTHONPATH=services/quant-engine python -m unittest discover \
  -s services/quant-engine/tests -p 'test_debt*.py' -v
PYTHONPATH=services/quant-engine python -m unittest discover \
  -s evaluation/tests -p test_gfm_s03_venture.py -v
pnpm --filter @gefi/api exec node --import tsx --test \
  ../../ci/tests/gfm-admission-bundle.test.mts ../../ci/tests/model-declarations.test.mts
pnpm --filter @gefi/db typecheck
```

Actual focused results: **2 live / 18 debt / 2 venture / 5 admission / 4
declaration tests passed**, zero skips in those executions. Ordinary DB suite:
**13 passed, 327 existing environment-gated skips**; this does not stand in
for the separately executed live test. Ordinary isolated-file probe collects
one archived-readback test. DB typecheck and explicit strict typecheck of the
new test file passed. All logs are retained in the evidence directory.

Initial failures are retained: the first synthetic bearer/subject used a shape
the existing verifier rejects (401), Node types were missing from a reused
dependency installation, and the `tsx` CLI IPC listener was sandbox-denied.
The fixture now follows the existing credential schema, the missing installed
types were linked only in this worktree, and Node's `--import tsx` entry works.
An initial local database setup placed a log inside the requested empty data
directory; after correcting it, sandbox shared-memory denial required the
authorized local-process execution route. No product authorization was relaxed.

## Owner handoff and issue criteria

[Project-runtime owner coordination](https://github.com/GenerativeFinance/gefi/issues/81#issuecomment-7532639881)
was posted before integration work. No owner branch or shared runtime,
schema, migration, producer, UI or CI wiring was edited. A response/approved
runtime candidate has not been received. This additive diagnostic records the
current refusal; when support is approved its live assertions must be extended
to genuine execution and new/historical receipt readback.

The runtime owner needs:

1. A reviewed exact construction input/output declaration, complete source/import
   closure and version-specific evidence, admission and activation. The old
   v1 numerical result must not approve the separate construction producer.
2. Reviewed dispatch to `gefi_quant.debt_construction.construction_capitalization`.
   The current generic runner assumes a function named like its module, which
   does not describe this entry point.
3. Output admission for this producer's `computed` / `blocked` and
   `CONSTRUCTION_FUNDING_REQUIRED` diagnostic, exact configuration/money context
   and null handoff. Current generic output admission recognizes a different
   blocked status. A denied funding path cannot become a passing run.
4. An authorized successful new run and its shared attempt/result/artifact
   receipt, then historical retrieval, retry/failure/revocation and access-loss
   checks through that same durable route. Current source rights and model
   snapshot must remain authoritative.

| Original #160 criterion | Current evidence / remaining gate |
| --- | --- |
| Version schemas/units/horizon/rounding/missingness/use | Numerical handoff exists; reviewed registry declaration remains absent |
| Authorized versioned runs and artifacts | Historical experiment adopted/retrieved through real PostgreSQL API; construction execution unavailable |
| Distinct collected GF-M48 checks | Existing accepted checks preserved and executed; original experiment remains passed |
| Every attempt shared envelope, retry retains history | Historical envelope preserved; no construction service attempt/receipt exists |
| Numerical CI/tier bounds, truthful utility scope | Existing collected checks remain unchanged; local evidence is not a new hosted CI or utility claim |
| Shared UI availability/failure and evidence links | Existing maturity view preserved; authorized construction consumer remains dependent on runtime admission |

Keep #160 open. The remaining assignment gate is **new-version accepted
execution and receipt generation**, not a capitalization arithmetic defect.
Lender-specific covenant/default definitions also remain outside these invented
contract cases. Evidence collection does not assess broader production use.
