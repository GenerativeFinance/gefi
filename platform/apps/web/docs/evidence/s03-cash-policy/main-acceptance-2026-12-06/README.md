# Bound policy: preserved implementation and fresh browser acceptance

Refs #101. Tested product `9b91758181c68fcebbe7e599f82d37adea5ecb2f`. The finishing branch contains both original #567 commits (`3cd28b79`, `c3eed53b`) intact, integrated with main `197d22cc` and #592 (`0a7f5212`). #567's successful merge targeted the former #444 branch and did not itself deliver those commits to main. No policy implementation was duplicated. The subsequent evidence commit changes no product code.

## Actual boundary

`/reviews/cash` in production Next15.5.29 on localhost, canonical Hono API with actual PostgreSQL18.6 and Python3.12 cash producer. Synthetic fixture identities and explicitly disposable grants/admissions are identified in [the cash workflow record](../../s03-authorized-cash/main-acceptance-2026-12-06/README.md). This extends that same owned fixture; it is not provisioned OAuth or a production deployment. The user explicitly authorized the temporary owner grant revoke/restore, and the grant was restored after each check.

The browser reads the actual owner metadata route, `GET /v1/projects/portfolio/datasets/fixture-data?snapshotId=snapshot-1`. C is the actual v2 run `4076c828-b313-434d-bc21-2715fbeb0d87`; A is historical v1 `cfc3ecf2-d175-40fb-b786-2ff5c93da32f`. Both bind snapshot digest `044e6c18f2882e07bb9e59b7d3e23b541c6395c2767c4aa172274fc80149fe04` and exact policy digest `60bff88e40cde66a621e2278ca2bc60d8abb9b9238268d4335fd2093179bec2a`.

## Executed browser checks

| Journey | Observed result |
| --- | --- |
| Open C, read policy with owner identity | Real metadata200; tenant/project/dataset/provider/snapshot and accepted policy digest match. Provider fixture / fixture-policy v1; derived_artifact permitted; training not listed; derived_artifact and aggregate_metrics outputs; dates and quarantine action shown as recorded terms |
| Success at measured1440×1000,1024×1000,390×1000 | Width asserted; document scroll width equals viewport; Enter reads terms; focus remains on the read button after loading and success |
| Metadata transport outage at all three widths | Explicit local proxy503 fault, not an actual provider outage claim. Earlier terms disappear; status explains retry and no substituted terms; button retains keyboard focus |
| Remove fault and retry at all three widths | Actual metadata200 and exact same policy digest recover; focus stays on the button |
| Actual fixture grant revoked before metadata consumption | Owner API404; prior terms cleared, current-access recovery instruction shown, no provider/terms fields retained. This is a genuine authorization refusal, separate from injected503 |
| Restore same grant and keyboard retry | Actual200; matching original run-bound policy returns |
| Hold actual C metadata response15seconds; Enter again, switch C→A→C | Only one held request is recorded; pending control is aria-disabled and keeps focus. A and newly reopened C show Unknown until their own explicit read. Old request is aborted; after its release no terms attach to C. A fresh C read recovers matched terms |

Exact last race: held request19:16:26.208Z; C→A→C completed19:16:26.831Z; release19:16:41.312Z reports `clientClosed:true`. Readback19:17:05.304Z still shows Unknown, then fresh actual metadata200 at19:17:05.522Z. `proxy-observations.json` retains request/release/status/cancellation observations. The first held-read attempt ended without switching because the locator correctly refused the aria-disabled control; that attempt is not counted as the race. The subsequent normal keyboard Enter used the control's actual pending guard, then normal run buttons completed the timed journey.

One actual UI defect was reproduced and fixed: the native disabled button dropped focus to BODY during a policy read and left it there after completion. `before-focus-fix.json` retains it. The finishing change keeps a focusable `aria-disabled` button, reports busy status, and uses a synchronous pending guard to refuse duplicate activation. It changes no permission or policy semantics.

Evidence: `matched-layouts.json`, `outage-layouts.json`, `recovered-layouts.json`, grant denial/restoration records, C→A→C immediate/readback records and JPEGs. Exact widths and focus are observed values, not requested viewport labels. The recorded policy action does not claim that deletion or quarantine occurred; training permission does not claim training happened. Recipients, audience and processing location remain Unknown. Policy matching grants no export permission and upgrades no privacy/proof assurance.

## Actual checks and reproduction

Pinned Node24.22.3 / pnpm10.33.3, from `platform`:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
```

**149/149 tests pass**, zero skips; typecheck and production build pass; lint0errors and one existing `pages-entry.mjs` default-export warning. These counts include current-main suites and the preserved six policy conformance tests. The earlier six standalone HTTP/PostgreSQL cases remain historical evidence in the parent record; they were not relabeled as a fresh execution here. The browser checks above consumed the actual owner metadata and performed a fresh grant denial/restoration.

Reuse the explicitly owned empty-database fixture setup in the cash workflow record. Serve this candidate at3886 with `API_INTERNAL_URL=http://127.0.0.1:3887`, keep the actual fixture proxy3888, then run:

```sh
node apps/web/scripts/cash-policy-acceptance-proxy.mjs
```

The local-only proxy3890 forwards real responses to3888. `/_policy_fixture/outage?enabled=1` injects only metadata503; enabled0 restores forwarding. `/_policy_fixture/delay?ms=15000` holds the next actual metadata response, without manufacturing terms. All browser interaction used the connected Chrome tool; no standalone browser automation ran.

## Remaining acceptance

Exact-head Pages preview and landing→dashboard readback remain pending publication of this finishing branch. #101's original public policy ownership/effective-date and broader imported/result evidence criteria are separate; this is a partial integration (`Refs #101`), not a full issue closure. S01 owns genuine current authorization and historical policy interfaces, S04 privacy semantics, S02 CI/Pages. Existing old evidence and producer versions are preserved.
