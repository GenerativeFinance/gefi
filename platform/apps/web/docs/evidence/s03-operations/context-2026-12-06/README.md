# #105 selected-operation context finisher

The exact source is now deployed and browser-verified: [hosted acceptance](../hosted-2026-12-06/README.md). Earlier commands/observations and the original pending-gate chronology below remain preserved.

Continues #572; preserves implementation0fbce7e4, evidence7579c27a and merged #491 job semantics. Design source: issue #105 Claude Design brief, comment7411937136, and the user's6December deployment/job-recovery assignment. No new shared workbench or portfolio edits. Session1 confirmed ownership and the browser-script overlap with #460. Main integration e7e032f64eb2a83017abb9adf0e382b35ff8b0f3 merged without conflict; the final modules-browser-check diff contains only deployment-specific expectations, preserving the portfolio assertions.

Implementation3f56210a, environment-label correction904e0b8efce9c5b6247e4393dbf6c1cb50f268e7. Integrated candidate **c365f835b2c69e8de2a402b0874bb36be56c0e16**. This directory records actual connected Chrome/CUA walkthroughs against the Next production build at localhost3868 on6December2026. No separate Playwright browser script ran.

## Changed routes

- `/deployments?state=…` retains the chosen story across browser Back and contextual return. Review/evidence links no longer open generic pages containing a different default cash result.
- `/reviews/operation` and `/evidence/operation` carry the exact deployment/project/model/version/state and explicit **unavailable** run/artifact bindings; they display prerequisites and evidence gaps, not an approval action.
- `/deployments/jobs?example=…` carries its own job and compute-run identity to those destinations and back. A DEP-009 origin is explicitly navigation only; these synthetic jobs are **not** proven to belong to DEP-009/PRJ-011. Research job vs Paper deployment environments stay distinct.
- Repeated, missing, unknown or contradictory navigation identities are refused without a sample/default-result substitution. The real financial-run/artifact binding remains unavailable in this classifier fixture; no hash, grant, output receipt or service operation was invented.

## Actual success and recovery

All full walkthroughs passed at **1440,1024,390 ×1000** on904e0b8e. Integratedc365f835 reran both deployment and job round-trips at each width after Session1's main merges. JSON outputs and screenshots are retained here.

1. Empty reason: inline error, textarea focused/aria-invalid=true. Valid pause reason: exact PRJ-011/DEP-009/MDL-0012v0.5 impact review. Editing the reason removes the prior actionable review. Enter records SIM-DEP-009-1 only: **authorization:not_checked, acknowledgement:not_sent**, heading focused, no real Apply action enabled.
2. Paused example → scoped review → scoped evidence → return selects **paused**, URL includes that state, focus lands on `release-heading`. Tab proceeds to the technical disclosure summary. No page-level horizontal overflow at any tested width.
3. Select stale telemetry: cached metric table withheld, status unknown, operator next step explicit. Context links retain that exact stale story.
4. Stale deployment → pending cancellation sample → job evidence → job review → return preserves **sample-run-cancel-requested**, example and origin. Focus lands on `job-summary-heading`. The snapshot says request recorded, worker acknowledgement pending, lease expiry12:01:01Z; it does not claim execution stopped. Compute run is not a usable financial result without output receipt/binding.
5. Open Running after recovery: original attempt2/evaluating history retained. Browser Back returns to the exact pending-cancellation job. Open Resource limit exceeded: failed snapshot still has lease; supervisor must confirm stop before recovery. Back to deployments restores **stale** and focuses its release heading.
6. Rollback-failure story → proposed rollback: no eligible compatible immutable target, no target auto-selected/replaced, no simulation button. Refusal text receives focus at `dep-operation-error`; no healthy/current result is inferred. Original target rejection and schema-incompatibility evidence remains visible.
7. Local landing → visible footer Demo workspace link → `/home` passed at390. Conflicting `run=wrong-result` on the deployment review URL displayed Operation context unavailable, with no cash-result fallback. Chrome error logs were empty.

`browser-results.json` retains success/error/return focus, selected state, native Back and overflow observations for all widths. `integrated-browser-results.json` ties repeated scoped round-trips to c365f835/basee7e032f6. Screenshots cover simulation receipt, deployment evidence, job evidence, rollback refusal and landing/dashboard. Every journey remains visibly simulated; no runtime request, authorization, cancellation, monetary action or monitoring-success receipt was created.

## Actual verification

From `platform`, using `/private/tmp/s03-311-bin/pnpm` (repository-pinned pnpm10.33.3 wrapper), existing local dependencies:

```
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 3868
```

Integrated results: **124 passed,0 failed/skipped**, typecheck/build passed; lint0errors with one pre-existing pages-entry.mjs anonymous-default-export warning. Child test runtime reported Node26.8.1; CI separately uses its pinned runtime. Next15.5.29. Locked dependencies restored offline with pinned pnpm10 after the host's pnpm11 layout caused a tooling-only module mismatch. Initial direct Node testing exposed the existing job-contract class's strip-only import limitation; navigation metadata is now separate from the server-bound job fixture, without altering its schema or semantics. No shared test runner or contract was weakened. Full actual command outputs are retained here. No financial model behavior changed.

## Hosted acceptance

Pages publication and exact-revision hosted browser verification remain pending. Old #572 evidence is preserved, not relabeled as a new execution. A queued preview URL is not a published/pass result. #105 remains open until the design criteria are verified on main; live-service capabilities remain accurately unavailable rather than positive demo claims.
