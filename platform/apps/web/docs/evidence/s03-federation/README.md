# S03 federation setup and recovery evidence

Latest exact hosted readback and shared status-style correction: [6 December follow-up](hosted-2026-12-06/README.md). The earlier full local execution remains preserved below.

Issue: #102. Existing author PR #490 merged at 4f54733b and is preserved through base 5ff479024c663ce0b30f6a3cf3c5f1f4259e8388. Author readiness, exact dataset versions, policy and preflight are reused. The original inert M8 run illustration remains inspectable in that base commit; its loss/elapsed-time and linked outcome numbers are not presented as observed results.

## Candidate and boundary

Initial implementation d925b7268ac13c872514c34cb287ec54a969b838; final browser corrections 36b52f6703df00431105d20c66911e886c72d2ca. Local production Next 15.5.29, React 19.1, TypeScript, Node 24.22.3, pnpm 10.33.3. Connected Chrome via CUA; no personal data or owner API credentials. No Playwright harness was executed for this slice. The existing readiness harness expectations were maintained but its earlier author run is not a current execution.

Route `/federations?dataset=DS-0102%403`. Changes are the federation page, existing readiness component/helper and new federation-example component/helper/CSS/tests. No shared shell, data schema, numerical kernel, API, CI or privacy mechanism was changed.

The actual metadata fixture remains blocked: 1 of 4 eligible, quorum 3,3 authorization failures and Lakeside's incompatible currency/schema. Incompatibility now has its own blocker even when authorization is the participant's first failure. Harbor dropout/restoration gives 0 → 1 eligible, never a real reconnection. Current DS versions are not silently corrected. The page accurately acknowledges canonical `/v1/federation/rounds` endpoints while explaining its missing owned model/hash/roster/policy/attempt binding.

A separate, explicitly labelled hypothetical setup uses SIM-HARBOR@1, SIM-FJORD@1, SIM-LAKESIDE@1 and SIM-MERIDIAN@1. Those are not the DS records. Purpose/model C-12/policy SIM-AGR-FED-03v2/participant count/quorum/10 planned rounds are explicit. Costs, local step counts and resource use are unknown. Review assumes all 4 hypothetical metadata records pass while live execution remains unavailable. Secure aggregation and required classifier proof refuse review; field focus and aria-invalid identify recovery. No signed agreement, trained artifact, raw record, external message or proof is produced.

## Commands actually executed

From `platform`, with `PATH=/private/tmp/s03-311-bin:/Users/guillaumelauzier/.npm/_npx/c14248b9e8a95ad3/node_modules/node/bin:$PATH`:

- `pnpm install --offline --frozen-lockfile`: 628 existing locked packages installed from cache; no lockfile changes.
- `pnpm --filter @gefi/web test`: 89 passed, 0 failed/skipped. Final complete output: unit.txt.
- `pnpm --filter @gefi/web build`:success, including production lint/type checks and route generation. Complete output: build.txt.
- `pnpm --filter @gefi/web exec eslint src/components/m8/federation-example.tsx src/components/m8/federation-readiness.tsx src/lib/m8/federation-example.ts src/lib/m8/federation-readiness.ts 'src/app/(workspace)/federations/page.tsx'`:exit0, lint.txt(empty output).
- `GEFI_MODE=demo pnpm --filter @gefi/web exec next start --port 3287`:served final production build. No owner API configured.
- `git diff --check`:passed.

Eight new meaningful tests cover supported/invalid/zero/negative/fractional/missing quorums, unsupported aggregation/proof, unique independent story identity, frozen input immutability, configuration retention,3-versus4 quorum, exact checkpoint/new-attempt identity, unknown readiness, bounded retry count and verification/canceled/completed refusal rules. No financial model was executed; there are no monetary identities to infer from these illustrative round counts.

## Actual browser walkthrough

Readbacks and JPEG screenshots in this directory were obtained with CUA against localhost 3287 on 6 December 2026. Initial pass was d925; final confirmation 36b52.

| Case | Expected and observed |
| --- | --- |
| Original readiness | 1/4→Harbor dropout 0/4→restore 1/4; restored live connectivity remains unclaimed. Required proof adds a distinct unsupported blocker. |
| Setup recovery |Unsupported secure aggregation focuses aggregation with aria-invalid=true; required proof focuses proof with aria-invalid=true. Correcting both opens the4/4 hypothetical setup only. |
| Continuation |Quorum3 and dropout3/4: SIM-FED-03-DROPOUT remains the same attempt at7/10 rounds. Final lane says exactly3 contributions pending, offline participants excluded. Quorum4 disables continuation. |
| Retry |SIM-FED-03-RETRY-2 is distinct from source SIM-FED-03-DROPOUT, starts at 4/10 checkpoint, round 5 queued/contributions unknown. Source remains7/10 dropout and retained read-only with its original quorum 3. No registry version is created. |
| Failure states |Training, quorum failure, stalled, partial aggregate, aggregation failure, verification failure, completed, canceled, disconnected and stale states were all selected/read. state-controls.json records enabled actions under quorum 4. Verification and completed have no retry/bypass; quorum/partial/canceled cannot continue the old attempt. |
| Status refresh |Stale/disconnected current readiness is Unknown, not0. Only labelled preview refresh enabled; result keeps same SIM identity, source keeps Unknown. No network readiness was inferred. |
| Keyboard |Enter reviews setup and runs continuation/retry/dropout/restore. Result heading receives focus with solid outline. Tab reaches named stage region; ArrowRight scroll changed scrollLeft to34 while sticky first column remained at region left+1px. |
| Exact navigation |Back-to-data reached `/data?dataset=DS-0102%403`, headingDS-0102v3. Model link reached `/models?source=demo&q=MDL-0012`, exactly 1 row MDL-0012v0.5. No generic different model substituted. |
| Session recovery |Navigation away/back clears reviewed setup/history as labelled. No current record is fabricated from a disappeared local attempt. |
| Landing |Normal public landing→Demo workspace→`/home`, headingHome. |

All 11 states are independent fixed stories; changing the selector is not a live status mutation. Retained snapshots are page-session teaching examples, not durable audit records. Stage table separates local training, aggregation, verification and evaluation.7/10 is a fixed last-known round denominator, never global training/proof/evaluation progress. Pending counts/loss/time/resource values remain unknown. The verification-failed story is explicitly design-only; there was no failed proof response. Partial aggregation is not an accepted model artifact. Completed narrative is not evaluated/trained/deployed. Links to registry/evaluation/evidence are separately scoped destinations, not SIM-generated records.

## Responsive and bounded correction

At 1440/1024/390/320, page scroll width exactly equaled viewport width. Both changed tables own horizontal scrolling; named/focusable regions and sticky first-column identity remain. Final stage/participant first columns 150px at every width; phone stage table 760px within 322px(390)/252px(320) region. See layouts-final.json and final-retry-*.jpg. Readable controls, labels, table alternatives and visible keyboard focus were inspected together. No screen-reader speech claim.

Initial browser pass found continuation borrowing a 4-contribution label after dropout 3/4 and oversized stage-table first column(~227px on phone). Both fixed in 36b52; regression assertion checks 3 contributions, final screenshots/readbacks verify 150px. Initial before-state files retained for attribution. Final connected tab reported no console errors; this does not claim a global network trace.

## Remaining acceptance gates

- Exact published-head Pages deployment and browser landing/journey/layout check. Local production result does not establish hosted runtime wiring.
- S01-owned authorized round adapter: bind owned model/version hash, immutable roster, actual input grants/policy hash, stage/retry/cancel identity, permitted summaries and result artifact/evidence identity. Do not equate these SIM IDs with API UUIDs or infer retry semantics from matching endpoint paths.
- S04-owned participant/privacy/verification semantics; current numeric-only proof capability, applicationBinding:not_proven, privacy and hardware claims remain separate. A standalone proof example cannot validate classifier training.
- Real costs/resource measurements, timeout/heartbeat and required policy enforcement remain unavailable without accepted interfaces. No outage, current permission or successful execution was observed by this simulation.
- #102 remains open pending full integrated acceptance on main; this finishing slice uses Refs, not Closes.
