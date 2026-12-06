# S03 Scenario Studio evidence — #99 / #495

Latest separate matched-condition1.3.1 worked pair: [controlled comparison](controlled-pair-2026-12-06/README.md). Original1.3.0 outputs and execution evidence below remain unchanged.

Author head `0979c17498824f1887cf9db59f3aa85e416bb3a1` is preserved, including its deterministic outcome table and signed delta. Main `f33630fa06456e24970c66b054db2fc88f0b2188` integrated as `4e1a53987b2c94fd1b067758221919304dd40c1d`. Core browser-tested implementation **`16c13f5bba05f7b5d3dc78cc270ca396d7c59867`**; final provenance/deep-link source **`5e56ea35feafe20f1c9f1baeabe7c7fdfcb84df9`**. The integration did not alter the new Studio component, numerical adapter or reference output. Actual UI checks use connected Chrome/CUA and local production Next 15.5.29 at localhost3278 →3277, on 6 December 2026.

## Operating modes and source identities

1. Existing MDL-0007 v1.3 calculations remain deterministic fictional browser runs.
2. New configuration requests are unsubmitted local drafts for producer1.3.1. No new-generation web/API execution is implemented or implied. Full input history/current-use authorization/runtime/cost/output permission must be established by an accepted owner interface; the display example contains only its history summary.
3. Actual retained ENG-28 **1.3.0** display output has three synthetic paths for unit e089@2025-07. Its individual `experimentStatus:not_run`, `computationStatus:computed`, `caller_declared_not_registry_verified` and `unsupported_complete_workload` are preserved. No full-workload, privacy or hardware proof is added.
4. A separate **500-path per method** registered-study comparison for the same unit reads final-attempt1 and the frozen protocol. Its model/baseline observations and larger population are never presented as the three-path example or as a new request's result. The model fits a seasonal AR bootstrap on synthetic history; no new model, training study or future outcome executes in this UI.

Three source files were checked against actual Git blobs at **`3959dda6f8b9edf19fba3bb661a040c3ea861d0b`** before their digests were pinned in `scenario-reference-sources.json`. The extractor fails if those bytes change instead of silently relabelling another source. Source SHA values are retained in the browser asset and full UI disclosures. No original evidence file was modified.

## Actual commands/results

From `platform` with Node24.22.3 / pnpm10.33.3:

- `pnpm install --frozen-lockfile`: passed.
- `pnpm --filter @gefi/web test`: **79 passed, 0 failed** after current-main integration and frozen-source checks. See `unit.txt`.
- Production builds passed (including type/lint); final evidence deep-link build is `build.txt`, integration build is `integration-build.txt`.
- The recorded-reader extraction command, from `platform/apps/web`, is `node --import ./scripts/ts-extension-hook.mjs scripts/build-scenario-reference.mjs`. It reads recorded files, preserves the source seed lexeme and derives a small browser extract; it does **not** execute a model or registered study.
- CUA exercised the UI. No standalone Scenario Studio Playwright script was run. A localhost proxy supplied labelled missing/altered public-reference responses, restored afterward. No owner credential or model-generation endpoint was used.

The initial comparison extraction refused the protocol's prose currency field until the reader explicitly checked its USD/two-minor-digit contract. One test-fixture edit accidentally added a function property and was corrected; the complete final suite above then passed. No source/model outputs were regenerated to satisfy a test.

## Independent numerical checks and actual observed results

| Quantity | Expected / independently checked | Actual UI / download |
|---|---|---|
| Exact seed | Source integer 447553635756223879 exceeds JS safe integer; preserve decimal lexeme before JSON.parse | Exact same decimal text in editor, request review, source disclosure and downloaded JSON |
| Three paths × six months | 18 identities: prior cash + receipts − payments = recorded closing, tolerance **0 minor units** | Every path reconciles; missing/non-reconciling/invalid records are refused |
| Three-path cumulative net p5/p50/p95 | Nearest-rank: −125,916.88 / −111,755.55 / −95,817.85 USD | Actual source cards match; explicitly extreme order statistics for n3, not population coverage |
| Path2 ending cash | 11,001,528 minor units | 110,015.28 USD in December2025 table |
| Registered model p5/p50/p95, n500 | −122,595.81 / −96,099.93 / −50,701.50 USD cumulative operating net | Actual model row matches |
| Registered baseline p5/p50/p95, n500 | −99,503.69 / −42,536.27 / 80,363.10 USD | Actual baseline row matches |
| Median difference | −9,609,993 − (−4,253,627) = **−5,356,366 minor units** | −53,563.66 USD, model minus baseline, before display rounding |
| Synthetic realised net | Recorded held-out synthetic truth −10,161,003 minor units | −101,610.03 USD, explicitly distinct from real customer/future outcomes |
| Retained crossing count | 0 of3 at/below zero within six months | Count shown, no real-world risk estimate inferred |
| Public reference download | Exact build-manifest bytes, not a changed request result | **6011 bytes**, SHA256 **5ad1edc0d3b8366c39897ebc1db8abe15ba5e1562b3b887a1d5706172c5bdbd7**; normal UI click saved file; independent file hash matched |

[Actual downloaded-file identity](reference-download.json), [recorded distributions/readback](recorded-distributions.txt), [path2](reference-path2.txt). The normal download click succeeded after the browser event-wait mechanism stalled and lost its connection; no download was claimed until the file was actually present and verified.

The tests also refuse negative/zero/fractional/blank/oversized path and horizon counts and invalid seed notation/range (seed zero is valid), unsafe chart conversion, missing data, currency mismatch, reporting-month gaps, stale history cutoff, wrong quantile ranks/populations and invalid proof/task/data configurations. Input immutability and exact formatting for zero/one-cent/int64 money are covered.

## Actual success/recovery/keyboard

- Sample counts5001 and blank, and seed9223372036854775808 retain their raw text, focus the exact invalid field, mark aria-invalid and remove any prior request review. Unsupported task, no-data, incompatible data, no-access, stale-data and proof-required **examples** each block review without claiming a service denial. Actual observations: `invalid-configuration.json`, `blocked-configurations.json`.
- Valid request review retains model/version/data-summary limits, horizon, seed and stress flags. Keep writes the existing workspace local-draft list; Reopen restored a no-stress request with the exact seed after workspace navigation. No job/output was created. Full reload clears kept requests as stated; `reload-expiry.txt` also explicitly identifies the expired local comparison instead of substituting another run.
- The original deterministic journey was exercised: change A-03 to3%, calculate **LOCAL-RUN-c2a0f7fa-6b86-45eb-b35d-a53a129c7b3f**, compare with the6% RUN-2291 baseline. UI shows −927,715USD /20 months /Sep2028 against 1,196,313USD /24+; signed base-minus-comparison **−2,124,028USD**. Swap changes the sign and role; selecting the same run gives an explicit warning; a compatible selection recovers the table. Reviews and browser Back retain both exact IDs. Readbacks: `deterministic-3-vs-6.txt`, `deterministic-swapped.txt`, `same-run-recovery-before.txt`, `review-return-identities.json`.
- Actual HTTP404 public-reference fixture withholds all paths/quantiles/download. Type a different draft seed17 while failed; restoring bytes and pressing Retry loads the original reference while seed17 remains unchanged. A separate newline-altered valid JSON response fails the exact byte digest, withholds all output/export and recovers after restoration. No fallback or partial quantile is shown. Readbacks: `reference-missing.txt`, `reference-retry.json`, `reference-altered.txt`, `reference-integrity-restored.txt`.
- The retained-study link was checked through the actual UI: `/evaluation/evidence#eng28-heading` opens ENG-28 / cashflow-generator-1.3.0 / final attempt1 with the declared synthetic-population limits and retained attempts (`retained-study-link.txt`).
- 1440/1024/390 and supplemental320 all have no document overflow. Initial mobile chart labels shrank; one correction keeps SVGs at640px inside named keyboard-scrollable regions (physical tick height14px) and pins the month while exact tables scroll. Graph legends distinguish line styles; tables preserve integer amounts. `layouts-initial.json`, `layouts-final.json`, screenshots alongside. Keyboard Enter, invalid-field/review-heading focus, named table/chart ArrowRight and request reopen were exercised. Local landing → Demo workspace →Home passed.

## Remaining acceptance gates

Exact-head hosted Pages/deployed-commit navigation is not yet tested. New generation, accepted complete-history/current-use input binding, live job states/cancellation and private/new-result export require an owner execution interface. Distinct failed/incomplete/stale source states are accurately refused; no fake queued/running/completion receipt is substituted. The registered comparison changes method and method-derived seed, not one isolated scenario assumption. Currency/horizon/method incompatibility beyond the existing typed deterministic and recorded-cash contracts remains a separate contract/UI gate. Refs #99; no whole-issue closure, model acceptance promotion or new experimental run is claimed.
