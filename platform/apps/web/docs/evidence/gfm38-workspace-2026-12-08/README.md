# GF-M38 workspace run and receipt verification

Issue [#113](https://github.com/GenerativeFinance/gefi/issues/113) · Tested consumer `b2d109c4fec69bc3803c9ae2805ae0c6955fc4dd` · 8 December 2026

The model registry opens the run panel for the exact GF-M38 `runway-1_0_0` declaration. A current deterministic activation and configured service enable submission through the existing [#726 route](https://github.com/GenerativeFinance/gefi/pull/726). The operator supplies the current local model snapshot and complete request JSON. The service remains authoritative for scopes, grants, eligibility and the computation. An unchanged retry within the panel keeps its idempotency key.

The consumer retrieves project-scoped receipt metadata and artifact bytes. Before display it checks the receipt's run, attempt, manifest, model version, tenant and project, then verifies the byte count and SHA-256. It reconciles dated postings and period totals with integer minor units and checks the producer's first at-or-below-zero point. A receipt link requests that exact result anew and labels it historical. It still requires current read access and does not assert that new execution is enabled.

## Observed on the authorized fixture

The fixture used a real authenticated-mode Hono API, real project grants on disposable PostgreSQL 18.6, and the pinned Python worker. Chromium used a fixture bearer identity. This exercise used public synthetic inputs and did not exercise production sign-in or empirical forecasting.

| Case | Browser result |
| --- | --- |
| Delayed collection | January opened at USD 1,000.00 with no inflow, USD 460.00 out and USD 540.00 closing. The delayed USD 100.00 posted February 15. Month closings were USD 540.00, USD 468.00 and USD −70.00 with zero reconciliation residual. The first zero-or-below point was March 31. |
| Zero burn | Static runway was unbounded. Both date fields said “Not reached within the horizon.” |
| Exact zero before a negative balance | The zero-cash crossing was January 31, when cash equaled zero. The strict below-zero threshold crossed February 28. |
| Stale source | The allowed case displayed a 31-day-old observation against a seven-day limit. The blocked case showed a retained `STALE_INPUT` attempt and cleared the result. |
| Current and historical | Each viewport created a distinct fresh receipt, then reopened the exact receipt under its historical label. The 390px check additionally reopened the receipt created before the PostgreSQL restart and verified its actual bytes. |
| Alert delivery | The workspace displayed “Alert delivery unavailable.” The producer emits `not_measured` and the run route only persists the calculation attempt, receipt and audit event. The repo contains no GF-M38 threshold-event-to-notification dispatcher or persisted delivery attempt and acknowledgement to inspect. |

Keyboard submission and exact receipt reopen passed at **1440, 1024 and 390px** with zero document overflow and page errors. The 390px case exercised the additional burn and stale controls. [Browser observations](browser.json)

Two separate authorized API test processes, with PostgreSQL stopped and restarted between them, retrieved the same **2,552 bytes** for receipt `8b875115-f766-454a-a589-5d9f75a99318`, SHA-256 `e65c08ca13c33a420ab157d33cc82074195252307eba37610d17ae45a700dad9`. Wrong-project read/run returned 404/404, and revoked access returned 403/404 without creating attempts or receipts. Restored access returned 200 and identical bytes. The browser proxy also returned those exact bytes. [Write and receipt](write.json) · [Exact artifact](api-artifact.json) · [Restart readback](readback.json)

## Reproduce

From `platform/`, use the lockfile dependencies and Node 24.22.3:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web build
```

**328 web tests passed**, including 13 collected GF-M38 checks. Focused ESLint, web type checking and the production build passed. The fixture variants retain outputs from the unchanged Python calculation with no holdout scoring.

Use an empty, disposable loopback PostgreSQL database. Export `TEST_RUNWAY_DATABASE_URL`, `TEST_RUNWAY_PYTHON` (the absolute interpreter path) and `TEST_RUNWAY_EVIDENCE` (a new writable output path). Run the two [existing #726 test phases](../../../../../docs/financial/evidence/runway-execution-2026-12-07/README.md):

```sh
pnpm --filter @gefi/db exec vitest run tests/runway-runs.test.ts
# Restart the same disposable PostgreSQL instance.
TEST_RUNWAY_PHASE=read pnpm --filter @gefi/db exec vitest run tests/runway-runs.test.ts
```

With the restored fixture running, start the authenticated fixture server and then the built web app in separate processes. In the browser command, inherit `TEST_RUNWAY_EVIDENCE`; set `CHROMIUM_EXECUTABLE_PATH` if using an already installed executable.

```sh
TEST_RUNWAY_API_PORT=48250 pnpm --filter @gefi/api exec tsx ../web/scripts/fixtures/gfm38-authorized-owner.mts
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:48250 pnpm --filter @gefi/web start -p 48251
WEB_TEST_URL=http://127.0.0.1:48251 node apps/web/scripts/runway-workspace-browser-check.mjs
```

## Remaining #113 acceptance

A provisioned deployment still needs production identity and project activation for the exact worker-bound version. Existing protocol-only registry rows cannot execute the worker. The bounded panel accepts caller-supplied request JSON, so product-level assumption editing and current snapshot discovery remain outside this slice. Connected bank/payroll ingestion remains unevidenced. Real alert acceptance needs a threshold event dispatcher, configured recipient/channel, persisted delivery attempt and an observable delivery outcome. The original registered and receipt-timing studies remain separate. This work produced no new empirical forecasting or alert-delivery measurement.
