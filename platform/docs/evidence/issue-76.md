# Session 01 durable acceptance returned evidence

Tested implementation: `f04ec9d9ec127a468d3724ae1b09623da5398b78`.
Base: `5afb964cce740b5562b87c448a6a380c428143bd` (#66 review stack).

- API/dependency typechecks passed.
- Full workspace test command: **204 actual tests passed**, optional integration
  fixtures skipped in that command. The separate database gate executes them.
- PostgreSQL 17.12 gate: **57 actual tests passed**: 3 repository, 21 authorization,
  5 signed admission, 11 tool lifecycle, 14 acceptance/exposure, 3 restored-state
  comparisons. It also typechecks integration code, restarts the database and
  prints hashes for all 7 ordered migrations.

The new live database tests exercise independent coordinators/repositories,
duplicate keys and original receipt reuse, one accepted proof and one charge,
failed/wrong-context verification, failed evaluation, and seven worker-loss points
around committed intent, possible disclosure, external effects and final commit.
Upload/publication acknowledgement loss retains expenditure; unknown outcomes do
not replay. Policy revocation prevents acceptance after an already published
effect. Another tenant cannot load operations/effects/events/exposures. SQL rejects
history/receipt tampering. A still-uncertain upload is retained alongside accepted
and failed operations through database restart and dump/restore.

Positive outputs are explicitly simulated provider fixtures, including synthetic
artifact bytes; **no native proof, live service, production DP guarantee or
deployment was tested here**. Fixture reconciliation uses its retained in-process
provider outcome map, while all GeFi transitions and reconnect/restore checks use
real PostgreSQL. An ordinary authenticated request without an approved driver
returns 503, persists a failed journal and creates neither accepted proof nor
external effect/spend. The native HTTP conformance test still needs its service
URL and was skipped; Session 04's native research results were read, not rerun.

During implementation, an old test expected a failed request to leave no journal;
it now asserts the deliberate persisted failure. Exposure accounting was moved
before preparation, since an upload may disclose information before verification.
Its rejection tests retain the charge instead of refunding it. A TypeScript error
in the new SQL CAS parameters was corrected with explicit previous-row field
types. The complete final checks then passed without disabling assertions.

[Types](issue-76-types.txt) · [Full suite](issue-76-unit.txt) ·
[PostgreSQL/recovery/restore](issue-76-postgres.txt) ·
[Contract and integration gates](../durable-acceptance.md).

Refs #76. This is the durable transition slice; the approved verifier/key context,
mechanism/accountant and #72/#73 run/evaluation integration gates remain open.
