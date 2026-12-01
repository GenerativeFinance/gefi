# Exact cash API integration (#65 / #66)

This consumes Session03's unchanged numerical handoff at
2b5676e39506bdcbddedf26dc79450622fdbec73 (PR224) and Session02's unchanged
financial-cash-v1 contract at1e25835bfe64af9e74c498f255de40931963c7ee.
No calc/quant, shared contract, CI, UI or runtime-owner code is rewritten.

The authenticated PostgreSQL runtime accepts an optional sixth argument,
`{ cash: CashRunOptions }`, and passes it to the exact cash routes. The trusted
host supplies the current model/project Admission resolver, authoritative
currency/minor-digit metadata and a pinned CashRuntime.
`cashRuntimeFromCheckout(revision)` checks the numerical source bytes against
that commit and hashes the Node runtime identity. An authenticated runtime
without cash options returns `cash_context_adapter_unavailable` on the exact
cash routes. The production entry point still needs the host bindings from
its runtime owner.

POST /v1/financial/cash-runs or /v1/ai/tools/project_cash accepts strict modelId,
modelVersion, scenarioId, projectId, complete CashInputV1 and proofRequired with
Idempotency-Key. All cash/currency/timing fields are required. Current canonical
membership, project permission, owned scenario and retrievable current model
snapshot are checked before execution and again at commit. No frontend role or
caller-created trusted admission is accepted. Currency display does no conversion.

projectCash supplies the actual exact result; no financial math or Number money
coercion is implemented by the API. CashFlowArtifactV1 validates context, then
ManifestRepository checks the actual canonical JSON bytes and OutputReceipt.
Responses return real run/attempt/manifest/receipt/artifact IDs and an authorized
retrieval URI. Exact money stays Int64 strings; static runway is rational or
unbounded with null components, separate from projected observed/not_reached
crossings. Model-result output is never cast into old numeric metrics.

GET /v1/financial/cash-runs/:id returns its persisted identities/manifest/evidence.
GET its /artifact checks current project permission and exact byte/hash integrity.
Legacy generic artifact retrieval rejects cash artifacts to prevent bypassing the
project check. SQL enforces immutable artifact/run records, tenant/model ownership,
actual bytes and unique tenant request keys. Same-key concurrent API instances
return one committed run/output; changed input conflicts. Numerical failure and
unsupported proof outcomes remain persisted and survive restore; new attempts
need new keys. No output artifact is invented for blocked/failed execution.

Ordinary callers use the exact endpoints above. The legacy calculation and
validation routes and cash tools direct ordinary callers to the exact path
with `409 exact_cash_context_required`. Historical calculation retrieval
continues to return the stored legacy result.

The TypeScript prototype runs only with explicit demo composition. The runtime
sets that composition when `GEFI_DEMO_MODE=true` outside production. The demo
requires numeric `cash_on_hand`, `monthly_burn`, `monthly_revenue` and
`revenue_growth_mom` with their legacy units. The sensitivity tool also requires
an explicit supported parameter and deltas. Invalid or missing assumptions
return 400 before evaluation or storage. Successful responses identify the
legacy shape with `X-GeFi-Calculation-Mode: legacy_demo`.

The Python prototype HTTP service requires `GEFI_MODE=demo`, the same four
explicit inputs and numeric `revenue_vol`. Its first month uses the supplied
base revenue before growth or volatility. Both prototypes retain their legacy
response shapes. Exact money and tagged unavailable results use the shared
CashInputV1/CashFlowArtifactV1 endpoints above.

PR #214's Docker smoke fixture needs explicit `revenue_growth_mom` for both
demo calls and `revenue_vol` for the Python call when the branches are
composed. UI callers with legacy payloads likewise need explicit demo inputs
or migration to the exact endpoints.

The shared v1 Evidence envelope reports actual deterministic computation status.
It does not assert a GF predictive/credit/valuation experiment, human review, DP
or full-workload proof. A cash projection is not the resident FZKNUM relation;
proof-required runs persist blocked/UNSUPPORTED_CAPABILITY without executing cash.
No spend, private release, automatic external action or provider result is implied.
Declared resource ceilings are application bounds, not measured usage/OS sandbox.

## Actual-runtime checks

```
GEFI_PYTHON=/absolute/python3.11 pnpm --dir platform test
TEST_CASH_SOURCE_REVISION=2b5676e39506bdcbddedf26dc79450622fdbec73 \
  bash platform/scripts/test-cash-runs.sh
```

The dedicated PostgreSQL17 script executes all15 hand-reconciled engine fixtures
through the actual API adapter, compares stored typed bytes with independent
expected outputs, then checks tenant/project/scenario access, required context,
currency metadata, concurrent retries, restart, failure/proof blocking, snapshot
pinning, immutability, tool routing and dump/restore. Existing owner tests execute
full TypeScript/Python parity, independent Decimal/Fraction cases and100 seeded
cash identity/first-crossing cases. These are numerical evidence, not an empirical
GF model validation. UI migration, runtime composition, durable shared experiment
registry ingestion and complete source-policy adapters remain open acceptance gates.
