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
