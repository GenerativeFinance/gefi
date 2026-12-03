# Session03 bounded quantitative queue — owner handoff

#311 remains at7d1009c with its reviewed API/CI resolutions; current canonical and hosted financial checks passed. Fresh continuation replay on that exact candidate passed154/39 and194/44. No new API/schema/CI changes were authored in this queue.

## Focused deliveries and supported scopes

| Issue / PR | Branch | Scope | Current new reference study |
|---|---|---|---|
|#115 / #336|codex/s03/115-portfolio-optimiser|1–4asset exact rational constrained min-/mean-variance; explicit units/PSD/ridge/bounds/groups/one-way turnover|portfolio-2026-12-03:10cases,8model methods|
|#182 / #342|codex/s03/182-risk-parity|Distinct positive risk-budget coordinate solver; explicit budget/limit/target/leverage conflicts, gross weights and borrowing|risk-parity-scaled-2026-12-03:10cases,7methods|
|#120 / #346|codex/s03/120-liquidity-stress|Dated free/restricted cash, exact paid-flow identities, once-only collateral, stop before first unfunded obligation|liquidity-2026-12-03:10cases,7methods|
|#204 / #348|codex/s03/204-reserving|Annual paid/incurred chain-ladder/BF; explicit factors/tail/prior/recoveries; sparse/unavailable states and exact reserve bridges|reserving-gap-2026-12-03:11cases,9methods|

Full per-branch quant regressions:194/201/193/195 methods respectively, including the shared guard against optimized Python suppressing reference assertions. Their actual tested sources and complete transcripts are in tests/reference_studies/*-regression.json and *-regression-tests.txt. Model-local handoffs describe formulas, rounding, tolerance and limitations. Initial risk-parity and reserving studies are retained as historical executions at2d8d5d9 and41ae263; rerun those only at their pinned sources. They are not the current selector IDs.

## Combined numerical verification

Normal merges combine all four focused branches, preserving their original commits. Actual integrated numerical source5b1b045c79bdbed514d88e286079612d5c117412 passed217 collected Python methods,43calc tests and calc typecheck. `record_queue_conformance.py --node <Node24> --pnpm-js <pnpm10> --report-stem session03-bounded-queue` records exact commands/runtime/log hashes. The unmodified owner financial_owner_evidence.py on the clean candidate passed the original154complete observations/39components and immutable historical input/workbook/builder digests. The extended profile separately passed194/44. Fresh native spreadsheet recalculation remains not_run.

`session03-bounded-models-observed.json` adds41 fresh complete independent reference observations across the four new profile IDs, including their inputs, reference equations, expected checks, actual outputs and artifact digests. This is a separate bounded-queue-2026-12-03 study. No new observations were added to either frozen154/39 or extended194/44 study. Entire existing numerical files relative to7d1009c remain unchanged. The conformance branch is evidence and an integration candidate, not a duplicate model PR.

## Session02 selectors and evidence requirements

Portfolio/risk-parity input money context is `/market`; output root holds currency/minorDigits. Distinguish dimensionless composition, gross weights/leverage, decimal simple period return, squared-return covariance/variance, period volatility, exact rational minor-unit continuous exposures/borrowing/cash and actual integer cash. Risk-budget shares, variance contributions and standard-deviation contributions are different quantities. Preserve infeasible and failed candidates as diagnostics, never successful weights.

Liquidity root context uses calendar dates and integer minor-unit free/restricted ledgers, explicit release transfers, pending events, collateral identity and first-unmet/truncated states. LCR/NSFR remain unavailable without an approved jurisdiction rule pack.

Reserving root context uses paid/incurred basis, annual accident/development identities and cutoff. Triangles may be null; signed increments/recoveries, ratio factors/raw ultimates/rounding adjustments and distinct outstanding/IBNR/case-reserve bridges must retain their semantics. Analyst author/source/rationale is caller supplied, not verified professional approval.

Shared model/manifest/coverage/selector/result-envelope/CI admission belongs to Session02; APIs/storage to Session01; UI to Session05. New model receipts here are model-local numerical records. No registry availability or durable artifact admission was manufactured. Permitted historical evaluation, regulatory/actuarial acceptance and full GF-M02/70/07/92 experiments remain not_run. Complete-workload proof unsupported; seeded Monte Carlo remains untrained synthetic.

## Safe integration order and next ready work

#336/#346/#348 currently target #311. #342 depends on #336 covariance utilities: merge #336 first, then retarget #342 to the still-active integration branch before merging; do not merge it into an already-merged parent and assume propagation. If #311 reaches main first, verify main contains7d1009c and retarget the remaining focused PRs. The conformance branch preserves every source head and can be reused after focused reviews. Session02's next ready task is approve the four new selectors and separate coverage plans, then execute the same41reference cases against the accepted candidate. Broader universe/relaxed risk budgets/borrowing terms/intra-year reserving/approved regulatory rules are separate bounded follow-ups.

Published focused source heads at this handoff:

- #115: `114361adff63cc3986954fb4bae3f3087a0819bb`
- #182: `3ec7045c27587538da376033372e94038c24ca1b`
- #120: `eb1cb02f1897de5b8f5d9be9aeed7c84d9b56453`
- #204: `f3dbd30f17ff34c3711a4f695e76f73f4e85f656`
