# Authorized registry: actual API browser continuation

Refs #82, #113. Preserves existing #489 author head `86fe5ab186ac8ca2c7006da57592d596ad3c3818` (base main `d81efaf74675a405ac098b2d02c10cfae31778eb`). Tested product correction `d7f08b5c38f94de0697b62afdd2e559f6a045974`; later evidence changes no product code. No backend, schema, CI or execution implementation was added.

## Actual scope and reproduced correction

Route `/workspace/models`. Production Next15.5.29, Node24.22.3, pnpm10.33.3; actual canonical Hono API with PostgreSQL18.6 and Python3.12 cash fixture. The synthetic identity proxy3898 forwards Next3896 to the same owned API3887 used in [#592's cash workflow evidence](https://github.com/GenerativeFinance/gefi/blob/cde8839549739996c78ac2f494b822e69ae3ef18/platform/apps/web/docs/evidence/s03-authorized-cash/main-acceptance-2026-12-06/README.md). These are fixture identities and admissions, not provisioned OAuth or production deployment. The owner grant revoke/restore is the same explicitly user-approved disposable scope and was restored immediately.

The route and actual registry adapters worked against the real API. The reproduced UI defect was keyboard focus: opening a version replaced the focused list button with Loading, then left focus on BODY. The same risk applied to a removed retry button. `before-focus-fix.json` retains the failure. The correction sends settled reads to the exact version/list heading and failures to their alert. It withholds version details until the project registry also succeeds, avoiding duplicate alerts or a disconnected detail pane when the list fails.

## Executed journeys

| Case | Observed result |
| --- | --- |
| Current owner session | Actual identity/grants → portfolio → three stored registry versions; no object creation |
| Open exact v2 | `b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1-v2`; configuration `ab649076…`; `cashflow-1-0-0`; exact calendar cash Available; no capability activation fabricated |
| Keyboard open historical v1, native Back, reload | v1 reports cash_context_unavailable; native Back restores exact v2 URL and availability; reload retains project/version after renewed authority checks; focus on exact version heading |
| 1440×1000,1024×1000,390×1000 | Measured width equals document scroll width. Enter opens versions; Back restores v2; focused heading is visible. Success JPEGs and JSON retain exact version and identity |
| Registry outage at all three widths | Explicit local transport503 injection; prior detail withheld; one actionable alert receives focus. No actual provider-outage claim |
| Restore forwarding and keyboard retry | Real API responses restore the same exact v2 at every width; settled heading receives focus. Assertions wait for focus after the asynchronous read, rather than sampling an earlier still-visible element |
| Revoke disposable owner's project grant, check access | Real project discovery returns no grant; list/detail cleared; alert explains the project is outside current grants; focus on alert. Restoring original grant then Check access again recovers the same v2 |
| Ungranted deep link | `project=ungranted-fixture-project` rejected before a registry request; no private values |
| Actual missing version | `missing-fixture-version` returns404; specific explanation and keyboard Back-to-versions recovery, then reopen v2 |
| Invalid deep link | `project=a%2Fb` rejected before a registry request; native Back recovers v2 |
| Malformed wire body | Explicit local malformed200 injection is refused; detail withheld; focused alert; keyboard retry recovers with actual API data |
| Signed out | Actual workspace access401; no project/version data; synthetic owner identity setup then normal UI recovers |
| Held actual v2 read during project/versions switching | Request19:32:43.389Z; normal project clear/reselect → v1 blocked at19:32:43.666Z → v2 available at19:32:43.785Z; held release19:32:58.454Z has clientClosed:true. Later readback stays on exact v2 |

`proxy-observations.json` contains **88 actual read responses across reproduction and regression**, all GET; separately marked wire faults are excluded from that count. It records actual401/404 and the held-response cancellation. It contains no registry request for the ungranted or invalid project. `owner-registry.json` and `owner-version-v2.json` are additional actual HTTP readbacks after that browser trace; the production Zod adapters parse both successfully (92 definitions, three versions, exact v2 and engine). No org/model/result was recreated by the registry journey.

## Activation and execution boundary

The recovered unpublished activation work already shipped in #535 through #444. Its [four-state real API/Chrome evidence](../../s03-model-activation/README.md) retains available/revoked/unauthorized/superseded activation observations, all12 GF-M38 metrics, pinned admitted report/receipt and unsupported proof. That historical run is reused with its original revision and fixture classification; it is not relabeled as a fresh activation experiment here.

S01 confirmed during this continuation that main d81efaf7 has **no project-scoped `plan_runway` adapter**. The mounted registry execution allowlist supports liquidation and real options. The genuine read interface is `GET /v1/projects/:projectId/model-registry/runway-1_0_0` (deterministic capability returns the activation and authorized evidence). GF-M38 hiring/funding/freshness execution with a new durable attempt/receipt remains S01's gate. The exact cash producer is a different contract. This route remains read-only; no fabricated Run, activation or full #82/#113 closure is claimed.

## Actual commands

From `platform`, pinned toolchain:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
```

**159/159 tests pass**, zero skips; typecheck/build pass; lint0errors plus one existing `pages-entry.mjs` warning. Six existing registry adapter tests remain collected. The actual HTTP bodies additionally passed the production Zod adapters; see `actual-adapter.txt`. Logs and checksums are retained here. All browser actions used connected Chrome; the original standalone Playwright harness was not executed or claimed as passing.

Reproduce with the owned disposable API fixture, serve this web revision on3896 with `API_INTERNAL_URL=http://127.0.0.1:3887`, then run `node apps/web/scripts/registry-acceptance-proxy.mjs`. Its local controls set synthetic actors, explicit wire faults, or hold the next actual version response; no successful registry response is manufactured. Fault mode was restored to normal and fixture grant/actor restored to owner after testing.

Exact-head Pages, landing→dashboard and broader #82 mutation/scenario/history criteria remain separate acceptance gates. This evidence finishes a bounded read-only UI slice and supplies S01 actual identity/recovery observations.
