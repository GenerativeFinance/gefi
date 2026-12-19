# Recapitalization: authorized runs through the valuation entry point (#140)

The admitted GF-M27 evidence names `recapitalization-1_0_0` (entry
`gefi_quant.recapitalization.recapitalization`). Before this change, `main` only declared 1.1.0
(the funding-priority revision), which cannot be activated against GF-M27's evidence because the
version binding would fail. This slice:

- adds `services/quant-engine/declarations/recapitalization-1.0.0.json`, the declaration of the
  admitted version. Its contract is checked by
  `evaluation/tests/test_recapitalization_admitted_declaration.py`, and the financial lane
  classifies it as `admitted_version`;
- lists `recapitalization-1_0_0` in the valuation producer catalogue, with its source revision,
  declaration digest and module hash;
- accepts the producer's own blocked statuses (`blocked_insufficient_refinancing`,
  `blocked_debt_funding`) in the output identity. Without this, an insufficient-refinancing request
  would fail instead of returning a blocked result with a diagnostic receipt;
- adds `ci/fixtures/gfm-admission-GF-M27.json`, a financial-lane admission bundle.

## What the PostgreSQL test proves

`scripts/test-recap-runs.sh` runs `packages/db/tests/recap-runs.test.ts` against a disposable
PostgreSQL server and the real Python producer, in two phases separated by a server restart. The
script uses the PostgreSQL server binaries it finds on the machine (`GEFI_RECAP_PG_BIN`,
`pg_config --bindir`, or the newest `/usr/lib/postgresql/*/bin`); it does not pin a version. Recorded
runs used PostgreSQL 16.15: the 13 Dec CI research and a local run on 14 Dec (S14, main `852df7d0`).
Which server version counts as evidence is an open owner decision on #140.

Since #1206, CI runs this script as the PostgreSQL check `postgres-recap` in the TypeScript job
(`platform/ci/run.py`, `POSTGRES_FIXTURES` and `POSTGRES_WITH_RESTORE`). The writer phase writes the
`postgres-recap` report and the reader phase the `postgres-recap-restore` report. Each phase runs
its own case and skips the other, and the check passes only when both cases have passed, each in
exactly one phase (`collected: 2, passed: 2`). The check counts toward `Platform / Required`;
whether it stays required is also open on #140.

**Writer phase**

- The bundle is adopted and appended to the registry.
- Before activation, a run returns 409 `valuation_activation_unavailable`.
- A viewer cannot activate the version; the owner can.
- A run returns 403 for a viewer without `runs:write` and 404 for a run against another project.
- The approved `reference-full-refinance` assumptions return 201 `passed`. The output carries the
  dated old-versus-new comparison: principal 100 becomes 200, the residual is 0, the schedule is
  covered and the sources-and-uses bridge holds. The envelope equals the frozen observed output.
- With nonpositive EBITDA, leverage and headroom are null, not zero.
- Insufficient refinancing returns `blocked` with a `valuation_diagnostic` receipt.
- A duplicate payoff returns `failed`, with no receipt.
- A request that requires a proof returns `blocked` with `UNSUPPORTED_CAPABILITY`.
- Reusing an idempotency key with a different request returns 409.
- After revocation, runs return 409 and the run counts do not change. Stored bytes stay
  readable.

**Reader phase (after the restart)**

- Replaying the stored run returns 200.
- Another project gets 404.
- When the grant is downgraded, reads return 403 and runs return 404, and the counts do not
  change. The grant is then restored.

## Not established here

- Shared admission and activation of 1.1.0 (the funding-priority revision).
- Approved lender and covenant terms. Everything here uses fixture terms.
- The web workspace (#805, owned by Session 04).
- Hosted acceptance beyond the one pull-request run of #1206; no complete push run on `main` has
  been recorded here.
