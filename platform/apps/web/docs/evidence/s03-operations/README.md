# S03 operations release and recovery evidence

Issue #105. Candidate0fbce7e47680b5a381970a9e97e5af9ead26f262, base5ff479024c663ce0b30f6a3cf3c5f1f4259e8388. Continues the original DEP-009 design and preserves merged #491 job-history implementation without editing its production component, contract, lease, attempt or cancellation semantics.

## Scope

Route `/deployments`, including public fragment `#h-slo`, now puts affected model/run, financial-result usability and next owner/action first. DEP-009/PRJ-011/MDL-0012v0.5 is a labelled paper fixture with no linked financial run/output receipt or complete artifact digest. Missing bindings remain unavailable. The original abbreviated digest is not expanded into a fabricated hash; generic review/evidence links explain their missing DEP-009 linkage at the action. Runtime, location, cost, inputs/outputs, current rights, policy, review, evaluation and supported verification constraints are inspectable independently.

New deployment-specific component/helper/CSS/tests; page composes it. The old shared ModuleWorkbench implementation remains untouched for other journeys. Its deployment-only browser expectations were updated to the new rollback refusal but that Playwright harness was not executed. The navigation source check now follows directly rendered imported components so it still checks the real monitoring anchor after composition; actual Chrome also verified the anchor at16.14px from the viewport top.

No endpoint, API operation, live acknowledgement, durable operational ledger, trained artifact, financial approval/payment or privacy/proof mechanism was created. The numeric-only public proof, application binding, privacy and hardware scopes are not upgraded.

## Actual commands and results

Node24.22.3 / pnpm10.33.3 / Next15.5.29 / React19.1. Commands used the existing Node/PATH prefix `/private/tmp/s03-311-bin:/Users/guillaumelauzier/.npm/_npx/c14248b9e8a95ad3/node_modules/node/bin:$PATH`.

From `platform` (the web workspace filter also resolved when invoked at the repository root):

- `pnpm install --offline --frozen-lockfile`:628 locked packages reused; no lock changes.
- `pnpm --filter @gefi/web test`:88 passed,0 failed/skipped; unit.txt.
- `pnpm --filter @gefi/web build`:success, including production lint/types and route generation; build.txt.
- `pnpm --filter @gefi/web exec eslint src/components/m8/deployment-preview.tsx src/lib/m8/deployment-preview.ts 'src/app/(workspace)/deployments/page.tsx'`:exit0; lint.txt includes only existing unrelated root-workspace pnpm configuration warnings.
- `GEFI_MODE=demo pnpm --filter @gefi/web exec next start --port 3297`:production browser candidate; no owner API or credentials configured.
- `git diff --check`:passed.

Seven new tests cover immutable scope and missing identities, reason length/empty boundaries, unknown state/operation, copied/frozen review inputs, stale or forged scope refusal, bounded/negative/fractional retry sequence, terminal retirement, absence of eligible rollback target, telemetry withholding and exact fixture arithmetic. Initial verification caught JSX escaping and the old page-only anchor assumption; both were corrected before candidate0fbce7 and the passing final run. No financial model was executed.

## Actual CUA walkthrough

Connected Chrome, localhost3297,6 December2026. No Playwright browser script was run for this slice. Browser source0fbce7.

| Case | Expected / observed |
| --- | --- |
| Empty reason |Inline12–500-character error, textarea focused, aria-invalid=true, no impact review/receipt. |
| Reviewed pause |Exact PRJ-011/DEP-009/MDL-0012v0.5/degraded scope and reason; impacts explain new-score admission, in-flight worker acknowledgement, two fictional consumers, positions and subscription separation. |
| Simulation receipt |Enter on Record simulation only gives SIM-DEP-009-1, pause→paused, authorization:not_checked/serviceAcknowledgement:not_sent. Receipt heading focused with solid outline. Real Apply remains disabled. |
| Edited reason |Changing reason after review removes the record button until reviewed again, so a stale review cannot apply a changed reason. |
| Rollback |v0.4 rejected/leakage;v0.3 schema-incompatible; missing immutable digests/compatible evidence. Explicit refusal, no simulation button, no target or artifact replaced. |
| Retirement |Second simulation SIM-DEP-009-2, retire→retired. Further operation refused. Read-only history retains both scopes/reasons; no service acknowledgement inferred. |
| State coverage |All15 states selected/read: deployed/degraded, not configured, planned, denied, missing gate, expired licence, queued/partial rollout, stale/unavailable, failed check, rollback failure, paused/retired. state-observations.json. Metrics visible only in two labelled original-story views, withheld in the other13. |
| Metric identities |52−24=28 hours freshness breach.7/3412×100 rounds to0.21% at2 decimal places. Latency38/112ms preserved only as original illustrative statistics; raw timings unavailable, no independent quantile execution claimed. Availability/drift/label-quality remain Unknown. |
| Monitoring scope |DEP-009/Paper/original simulated24-hour window; source start/end timestamps and incident clock timezone are unrecorded, not invented. Metrics are not observed service uptime or model-quality evidence. |
| Pending cancellation |Keyboard link opens exact `/deployments/jobs?example=cancel-requested`, sample-run-cancel-requested, attempt1,12:00:13Z request. Worker must acknowledge; supervisor handles unacknowledged lease after12:01:01Z. No output receipt/result is usable. |
| Recovered attempt |Keyboard Running after recovery opens sample-run-retry-running, attempt2 evaluating at12:01:22Z; Back returns to the exact pending-cancellation job and worker/supervisor action. Original fixture history and measures retained. No real worker was invoked. |
| Session expiry |Back to deployments clears local simulation history as labelled. Selecting a case never manufactures an operational service receipt. |
| Keyboard/layout |Enter operates review/simulation/job links; named metric table takes focus, ArrowRight moves scrollLeft (>0) while first column stays at region left+1px. 1440/1024/390/320 page width equals client width, sticky first column150px; phone table760px in322/252px region. |
| Landing |Normal public landing→Demo workspace→Home passed on candidate. No console errors observed in the controlled tab. |

Screenshots/readbacks, state observations and complete command outputs are in this directory. No screen-reader speech, native zoom, production credentials or current live operations were tested.

## Remaining acceptance gates

- Exact published-commit Pages preview, normal landing/navigation and responsive journey check. Local build/browser evidence is not hosted evidence.
- S01-owned release/operations adapter supplying authorized deployment and immutable artifact identity, policy/evaluation/evidence, intended-use/current rights, runtime/consumer binding, rollout acknowledgements and accepted pause/rollback/retirement semantics. Existing classifier fixture labels are not such a contract.
- Actual resource/cost telemetry and timestamped metric intervals, current permissions/licence expiry, failure/recovery and financial-result linkage must come from supported services. No generic review of another default cash run substitutes for DEP-009.
- #105 remains open for full integrated acceptance on main. #491's job slice remains preserved and separately scoped.

## 6 December contextual-navigation continuation

See [the context finisher](context-2026-12-06/README.md) for the latest main integration,124-test execution, exact deployment/job review/evidence round-trips, keyboard focus, three-width evidence and current hosted acceptance status. The earlier observations above remain historical, independently identifiable evidence.
