# Session03 transaction owner integration

This roll-up preserves the reviewed numerical commits from #274, #298, #304, #306, #308, #309 and #310, plus Session02's pinned owner contract at `7ed6f2bd44525042620777f2cd51a4810c85088c`. Normal merges retain the original history. The Session03 delta from that owner base touches quant-engine and the previously agreed calc test timeout only. It does not resolve owner API or CI code.

## Executed compatibility checks

Tested source: `a25f05ea1e6ff3cd57158bbc28670528128cb517`.

- Unmodified `platform/ci/financial_owner_evidence.py --out /private/tmp/s03-owner-rollup-a25f05e.json`: exit 0 on a clean candidate, 154 complete observations, 39 components. Historical workbook, input and builder digests verified. Fresh spreadsheet recalculation was **not_run** in this compatibility execution.
- `tests/record_queue_conformance.py --node <Node24> --pnpm-js <pnpm10> --report-stem session03-owner-integration`: exit 0; 185 Python methods, 43 calc tests, calc typecheck, 194 complete observations across 44 components. Exact commands, runtime versions, output hashes and logs are preserved in `tests/session03-owner-integration-observed.json` and its evidence directory.
- `tests/session03-integration-containment-observed.json`: every listed published source head is an ancestor, owner-relative paths stay within Session03 ownership, both builder versions equal their pinned historical sources.

`queue_replay.replay()` retains the published `published-2026-12-02` study, so the owner's existing call continues to mean 154/39. Later slices require `replay("extended-2026-12-03")`; the current recorder and full test suite select that profile explicitly. Unknown profiles fail. A regression test compares the legacy rows, including order, to the immutable original receipt.

The immutable v1 `build_transaction_oracle.mjs` is restored byte-for-byte from `b277648`. The evolved input-only timing builder is versioned as `build_transaction_timing_oracle.mjs`, byte-for-byte equal to #310's extended builder. New timing recorder calls and digests use this new path. Existing native workbook reports retain their actual historical commands and source pins. No formulas, model outputs, or historical receipts were rewritten. The 26 previously executed LibreOffice variants (1465 comparisons) and original 10-variant study remain preserved; this compatibility check is not a fresh native execution. Excel was not executed.

## Canonical-main acceptance gate

A main merge at `e89c80d2397142f2a19707c9484a32774ccf634a` conflicted in `platform/apps/api/src/index.ts` (Session01) and `platform/ci/run.py` (Session02). The attempted merge was aborted. Session02 acknowledged the authorized handoff and will reconcile its CI conflict after this roll-up is published; Session01 owns the API conflict and runtime admission. The draft integration review exposes this gate without claiming canonical-main delivery or resolving another session's production code. Recheck current main before integration.

See `SESSION03-OWNER-ADOPTION-HANDOFF.md` for numerical slices, nested unit selectors and accounting/financing/policy gates. Full GF-M studies remain **not_run**, full-workload proof unsupported, and seeded Monte Carlo an untrained synthetic process. The next ready task is owner conflict resolution followed by both replay profiles on the actual merged candidate and exact cash producer admission through the owner's API.


## Owner-reviewed main merge, 3 December 2026

The earlier conflict gate is resolved in merge `866cb67989be6372fad1e4aa9d09963f33a78c80`, parents `c92e200` and main `d93fcb9`. Session01 approved exact main API blob `9abc9ff3f602549de5fcc91868c62ff206bc1ecd` in PR311 comment7379543064; Session02 supplied exact CI runner/aggregate files from published `3a7855f` (#313). No production policy was guessed. The separately counted evaluation suite remains required. Authentication and cash API recovery continue in their owners' separate integrations.

Actual local results on the clean merged source: API40/40 with zero skipped, API/DB/calc typechecks, canonical Python46/46 (30CI,3wire,4simulation,9evaluation), numerical Python185/185 and calc43/43, 17owner financial receipts plus immutable154/39 owner replay, explicit extended194/44 replay. API sockets/tsx were rerun outside the sandbox after initial EPERM denials; canonical Python used a task-specific environment installed from the hash-locked CI dependencies after the bundled interpreter lacked FastAPI/jsonschema. No checks were disabled. Actual commands, source identity, expected/observed replay equality, complete owner receipts and output/log digests are recorded in tests/session03-main-integration-observed.json and the session03-integrated-* records. Raw local financial reports are retained under /private/tmp/s03-311-financial-866cb67.

Both replay profiles, their tests, and both workbook builders are byte-identical to c92e200. The compatibility receipts verify historical native workbook digests; fresh native recalculation remains not_run for this integration execution. Prior native references remain valid only with their recorded source/runtime attribution. Hosted check outcomes are recorded on #311 after publication; this local receipt alone is not a hosted-CI success claim. Full GF-M experiments remain not_run.


## Refreshed owner stack and current main

Maintainer merges advanced #311 to1517a60 and main to60dfc7a. Mergec80f008 preserves both lines and adopts the exact Session02-reviewed jobs.ts/jobs.test.ts/domain HANDOFF bytes fromcc475a9. API and CI runner auto-merged. Actual local checks on cleanc80f008 passed49canonical Python methods,8job-contract tests,185quant Python methods,43calc tests,17owner receipts,154/39 and194/44 replays, plus schema/API/DB/calc typechecks. Session02 separately executed10PostgreSQL worker/restore tests atcc475a9; these are not claimed as a local rerun. See tests/session03-311-refresh-observed.json for commands/runtime/artifact digests and the complete owner replay receipt. Hosted checks remain separately observed after publication; previous7d1009c green results are historical. No numerical implementation or frozen reference bytes changed. The new #115/#182/#120/#204 slices remain in focused PRs336/342/346/348, with41new references and217-method combined conformance on their evidence branch.
