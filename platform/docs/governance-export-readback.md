# Scoped governance artifact readback · #83

On main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`, the documented export path is `GET /v1/governance/reviews/:id/artifacts/:artifactId`. It returns the reviewed artifact bytes and digest. The assigned reviewer can fetch the separate review record at `GET /v1/governance/reviews/:id`. Neither response provides a decision-time role or a scoped audit-event export. This check uses the established handlers without adding an endpoint or broadening access.

## Observed on PostgreSQL 17.12

| Criterion | Observed evidence after restart |
| --- | --- |
| Decision and approved scope | Review GET returned 200 and effective status `approved`. Decision `9591fcd9-8537-4e03-8928-912d6c1bf4c1` retained its actor and time `2026-12-08T02:26:41.434Z`. The decision and review matched scope SHA-256 `928b740d35dffcdf3ddf85f1bbdf63a36a150b438c947a25d5f57dc06593578e` and intended use “Synthetic fixture paper research.” |
| Exact artifact revision | The scoped GET returned 200, `private, no-store`, and the same 38 bytes for artifact `780ba0a0-c0db-4f27-a275-fdf4cb6c0f7e`, model version 1. The response header, computed digest and reviewed digest all matched `c9f390e7c6f51ab0c9d95bf9055834d2e973246cc1014941b6fd5aadaa88f439`. |
| Stored audit lineage | Direct fixture DB read joined the decision event to audit row `df32f679-dec2-42c9-9d52-877b034071b0` by tenant and `payload.eventId`. The actor, timestamp and review UUID matched. The reviewer received HTTP 403 from the broad audit route. Support received HTTP 403 from the scoped artifact route. |
| Decision-time role | The current fixture membership was `reviewer`. The immutable decision event stores actor ID, decision, scope hash and time. The corresponding audit payload stores its event ID. A current role lookup cannot attest which role was recorded when the decision was made. |

A complete reviewer-visible decision export would require an immutable role-at-decision binding and an authorized evidence reference from the review to its stored audit row. The scoped artifact route supplies neither. The fixture DB query demonstrates the join for an operator and grants no equivalent reviewer access. Approval invalidation and deployment promotion are separate scopes. The fixture uses synthetic evidence and an injected identity verifier. No real release or deployment was executed.

## Reproduce

Use a new disposable PostgreSQL database ending in `_test`. The primary suite resets the public and migration schemas, so run it only on that database. In the platform workspace with locked dependencies installed:

```sh
export TEST_GOVERNANCE_DATABASE_URL='postgres://postgres@127.0.0.1:55483/governance_export_test'
pnpm --dir packages/db exec vitest run tests/governance.test.ts -t 'durable scoped governance'
pnpm --dir apps/api exec tsx ../../packages/db/scripts/governance-export-readback.mts > before.json
# Restart the dedicated PostgreSQL instance before launching a fresh readback process.
pnpm --dir apps/api exec tsx ../../packages/db/scripts/governance-export-readback.mts > after.json
cmp before.json after.json
sha256sum after.json
```

The primary run passed 24 cases. Its separate dump/restore case was excluded. Two fresh readback processes at script revision `999a2bc109d1274df3cd6c98f704e3e73b0d1de9` returned byte-identical reports across an actual PostgreSQL restart. The readback report SHA-256 was `ee63c5bdde7dccf8160349a8b36286a8a6c9a4398b665a9fc23e39e3d30261bf`. Reseeding produces new fixture IDs and timestamps.
