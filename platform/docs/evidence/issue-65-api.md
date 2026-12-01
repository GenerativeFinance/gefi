# Actual exact cash API evidence

Tested source `e81427a177c49d58981609a028bd4f1c6928b1bf`. Mathematical source unchanged from Session03/PR2242b5676e39506bdcbddedf26dc79450622fdbec73; receipt contract unchanged from Session021e25835bfe64af9e74c498f255de40931963c7ee. Dependencies are explicit commits in this branch, after the grounded-draft stack.

All platform types pass.379 actual collected platform unit/schema tests pass, including21 calc tests and actual TS/Python runtime conformance.19 focused exact cash tests also pass with actual observed JSON retained. Source report includes expected/observed outputs for15 hand fixtures, exact zero-minor-unit tolerance and actual Node/Python versions. Independent engine Python suite and100 seeded identity/first-crossing cases ran inside the owner suite; no numerical implementation changed.

Dedicated actual PostgreSQL tests:23 cash checks (15 golden engine cases plus8 authorization/idempotency/failure/proof/immutability/tool/restart/restore checks). Existing PostgreSQL persistence regression:110 checks pass. On this final schema, actual pinned Python accountant history:10 checks pass, and grounded draft/review/restore:13 checks pass. No mock accountant, synthetic financial implementation or zero-test required suite.

The API stores actual typed output bytes and manifest/attempt/receipt IDs, compares independent golden expected balances/crossings/static states, blocks mismatched currency/context/project access, prevents generic artifact-route bypass and persists failed/blocked attempts. Full production composition, shared registry ingestion and UI acceptance remain open. No language provider/evaluation, predictive utility, DP sampler or full cash-workload proof ran. These are explicitly not closure claims for #65/#66 or catalogue experiments. [Integration contract](../financial/cash-api.md).

PR publication is separately blocked by exact GitHub response Forbidden; no successful PR/claim is asserted.

Final catalogue identity correction tested at `a5c9c18d1d6b116f313b436b5258109ae3f7c849`: all23 actual cash PostgreSQL checks pass again. Every golden case now asserts the manifest definition equals the accepted GF-M38 catalogue ID. This remains a narrow numerical primitive, not completion or activation of the planned GF-M38 catalogue product.
