# Session03 bounded quantitative queue — owner handoff

#311 was advanced by maintainer merges to1517a60. Current Session03 head928d183 reconciles maincc4f621 with exact Session02 job-contract resolutioncc475a9; API/CI runner auto-merged. Local numerical/contract checks passed, with new hosted checks pending observation. Earlier7d1009c green outcomes are historical. No new model API/schema/CI implementation was authored in this queue.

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


## Final combined owner-parent refresh

Actual integrated source8b576bc01472ffa54bee66fbee4ad302fc8d49b2 includes latest#311928d183 plus all four focused model heads. Fresh217Python methods,43calc tests/typecheck, published154/39, extended194/44 and41new complete reference payloads pass on that source. The new41outputs equal the previously delivered full payload byte-for-value; its canonical digest and complete-artifact digest are recorded in tests/session03-bounded-owner-models-observed.json. Full current-source old replay and command/log artifacts are session03-bounded-owner-frozen.json and session03-bounded-owner-refresh-*. No original workbook or numerical reference bytes were changed. User/owner merges may advance main; preserve the recorded source and rerun for the next actual candidate.

## Hosted follow-up at #311 head928d183

The standalone linux-enforcement job144323407733 failed at linux_native_limits.rs:892 (`libc::WIFSIGNALED(status)`); actual failed log/artifact identities are retained in tests/session03-bounded-hosted-status.json. Sessions01/02 received the precise failure for owner reconciliation. Canonical #311 lanes were still queued at this observation. #336/#346/#348 hosted required gates passed; #342 execution jobs passed with its final Required gate queued. These hosted states are separate from the completed numerical receipts. Do not report current #311 green from its earlier7d1009c execution.

## Owner fixture correction and all four merged models

The maintainer merged#336/#346/#348 and correctly retargeted#342 into#311 before merging it. Session03 then adopted exact published Session04 fix177cc621 as8b6012398fc6b7798bca15b2dcd624c79ff52f1b. Fresh actual8b60123 passed217Python/43calc/typecheck,154/39,194/44 and41complete new cases; full receipts/logs/hashes are session03-bounded-native-fix-*. Owner Linux source65f879d passed run47127832768, separately from current-head hosted status. Session02 published#363 for all41cases/67comparisons. No model acceptance or native guarantee was broadened.

## Current-main numerical checkpoint

Published#3110f7938e0b914225b4e202ba741adea169ded5eba integrates main2aa08fc and all four models. Both component/compliance conflicts retained exact main files. Fresh217quant,10componenttests,schematypecheck,154/39,194/44 and41complete references pass. Full numerical receipts and transcript are session03-bounded-main-refresh-*. Hosted checks remain separately pending; the original failed928receipt is preserved.

## Completed hosted checkpoint and latest main ancestry

Actual0f7938e completed17successful hosted checks/4expected profile skips with no failures/pending. Downloaded native artifact15738520498 verifies the exact source and39native+10executable cases,zero skips; see session03-bounded-0f-hosted-checks.json. Main advanced to7cce9ca4; clean merge8977ab7a2bb3e4a20816f040410891d97b8bbfd0 preserves byte-identical quant/calc/schema/CI/API/native paths. Both historical profiles and41new cases ran fresh and equal the complete0f outputs; see session03-bounded-current-main-observed.json. Current8977 hosted results must be read separately.

## Final numerical handoff after owner admission

Maintainer merged#365/#363/#318, advancing#311 to6668334abb2808c2846c3ce9d4465e03028db6ec. Fresh full `financial-conformance.mts` on that exact clean source passes217Python/43calc,17componentreceipts, original154/39 and extended194/44, plus all41new observations/67matched comparisons through Session02 admission. Exact command/runtime/source/environment/output digests, complete produced JSON receipts and transcript are tests/session03-bounded-final-financial*. The prior8977 checkpoint completed16successful hostedchecks/4expectedskips with no failures/pending; new666hosted outcomes belong to the new owner CI profile and must be observed separately. Allfour numericalmodelPRs are merged and preserved; no missing numerical slice remains in this requested queue. Sessions01/02 have the precise units/provenance handoff. Next ready work is Session02 current-head CI/assurance admission and accepted API/UI consumption; larger universes, extra accounting/regulatory terms and permitted historical GF-M studies remain separate explicitly gated tasks.
