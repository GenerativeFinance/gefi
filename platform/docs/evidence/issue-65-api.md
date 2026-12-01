# Actual exact cash API evidence

Tested source `e81427a177c49d58981609a028bd4f1c6928b1bf`. Mathematical source unchanged from Session03/PR2242b5676e39506bdcbddedf26dc79450622fdbec73; receipt contract unchanged from Session021e25835bfe64af9e74c498f255de40931963c7ee. Dependencies are explicit commits in this branch, after the grounded-draft stack.

All platform types pass.379 actual collected platform unit/schema tests pass, including21 calc tests and actual TS/Python runtime conformance.19 focused exact cash tests also pass with actual observed JSON retained. Source report includes expected/observed outputs for15 hand fixtures, exact zero-minor-unit tolerance and actual Node/Python versions. Independent engine Python suite and100 seeded identity/first-crossing cases ran inside the owner suite; no numerical implementation changed.

Dedicated actual PostgreSQL tests:23 cash checks (15 golden engine cases plus8 authorization/idempotency/failure/proof/immutability/tool/restart/restore checks). Existing PostgreSQL persistence regression:110 checks pass. On this final schema, actual pinned Python accountant history:10 checks pass, and grounded draft/review/restore:13 checks pass. No mock accountant, synthetic financial implementation or zero-test required suite.

The API stores actual typed output bytes and manifest/attempt/receipt IDs, compares independent golden expected balances/crossings/static states, blocks mismatched currency/context/project access, prevents generic artifact-route bypass and persists failed/blocked attempts. Full production composition, shared registry ingestion and UI acceptance remain open. No language provider/evaluation, predictive utility, DP sampler or full cash-workload proof ran. These are explicitly not closure claims for #65/#66 or catalogue experiments. [Integration contract](../financial/cash-api.md).

PR publication is separately blocked by exact GitHub response Forbidden; no successful PR/claim is asserted.

Final catalogue identity correction tested at `a5c9c18d1d6b116f313b436b5258109ae3f7c849`: all23 actual cash PostgreSQL checks pass again. Every golden case now asserts the manifest definition equals the accepted GF-M38 catalogue ID. This remains a narrow numerical primitive, not completion or activation of the planned GF-M38 catalogue product.

## Authenticated runtime composition

At `8f3824a10b10ebb4fa0b990fcfe094e061299174`, the API typecheck, all three runtime-selection checks and
all 23 PostgreSQL checks passed across the primary and restore phases.
The numerical fixture used the merged `main` revision
`427e31967a1e25de2418f7724368e446018307f2`. The TypeScript and Python cash
engine files are byte-identical to `main`. The ordinary financial route and
the exact calculation tool ran through `createRuntime` with authenticated
PostgreSQL and fixture project/currency bindings. The artifact retained
`9007199254740993` as a decimal string and `unbounded` and `not_reached`
as tagged results with null fields. Missing exact inputs returned 400 and
the legacy authenticated calculation returned 409.
[PostgreSQL and restore transcript](issue-65-runtime-postgres.txt).

Production activation still requires the host's real identity and project
admission bindings, currency metadata and pinned runtime identity.

## Legacy route and demo boundary

At `201edf9debddbd08241d2f4b923c1e4ff22e1356`, API typecheck plus 92 API checks passed, with the existing
conditional live verifier suite skipped. All nine Python service checks,
21 calc checks including exact TypeScript/Python parity and all 23 cash
PostgreSQL checks passed. The primary and restore runs select complementary
PostgreSQL checks. [Combined transcripts](issue-65-explicit-demo-checks.txt).

The API tests cover missing growth with no saved calculation or audit record,
explicit demo mode, missing sensitivity inputs and successful labeled demo
responses. The Python routes also require volatility and use base revenue in
month one. The exact numerical engine files match `main` and continue to
return canonical minor-unit strings and tagged unavailable values. Production
activation still needs trusted host bindings and caller migration as described
in the [API handoff](../financial/cash-api.md).
