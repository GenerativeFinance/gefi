# Session 02 bounded model slices: GF-M85, GF-M86, GF-M87, GF-M91, plus the GF-M88 admission

Refs #197, #198, #199, #203 and #200. Each slice is a model-local numerical producer. None is
a shared application schema, an API, a UI or a released capability. For every model the
catalogue entry stays `planned` and the full GF-M experiment stays `not_run`.
Complete-workload proof is unsupported: `requestedAssurance: "proof_required"` returns
`computationStatus: "blocked"` with `UNSUPPORTED_CAPABILITY`. Every result carries
`configurationSha256` and `sourceIdentityStatus: caller_declared_not_registry_verified`.
All inputs are required; unknown or missing fields are rejected with `INPUT_FIELDS`.

## GF-M85 wallet risk: `gefi_quant.wallet_risk.wallet_risk`, `wallet-risk-1.0.0`

**Scope.** One chain per request: `ethereum`, `polygon`, `arbitrum` or `bitcoin`.

**Address compatibility.**
- EVM addresses must be lowercase 0x-hex. A mixed-case address returns `ADDRESS_CASE_UNSUPPORTED`, because EIP-55 needs Keccak, which the standard library lacks.
- Bitcoin addresses must be Base58Check P2PKH/P2SH (double-SHA-256 checksum) or Bech32 v0 / Bech32m v1+ (BIP173/BIP350).
- The vectors were generated independently with base58 2.1.1, bech32 1.2.0 (the BIP173 reference) and embit (BIP350).

**Graph cutoff.**
- Each transfer is a caller-supplied address-level edge. UTXO input attribution remains the caller's responsibility.
- Edges are excluded, with a reason, when they are outside `[fromBlock, toBlock]`, when their hash differs from the declared canonical hash (`orphaned_reorg`), when they are below the finality depth (`head - block + 1 < confirmations`), or when they are dust.
- A missing canonical hash for an in-range block is an error.
- The output pins `canonicalBlocksSha256` and `includedTransferGraphSha256`.

**Attribution.**
- Labels are chain-scoped. A label for the same address string on another chain is `excluded_other_chain_address_reuse`.
- Other exclusions are `excluded_after_cutoff`, `excluded_stale` (age greater than `maxLabelAgeDays`) and `excluded_retracted` (only when the retraction date is on or before the as-of date).
- Address labels are `verified_identity` or `observed_attribution`. Cluster labels are `inferred_cluster`.
- A cluster below `minClusterConfidencePpm` is reported in `uncertainClusterLinks` and not applied.
- The strongest basis wins for each address and category.

**Exposure.**
- Graph walks are simple, time-ordered paths with non-decreasing block numbers, of at most `maxHops` (1–4) hops.
- Direct (one-hop) amounts are exact uint256 base-unit strings, split by attribution basis.
- Indirect exposure is only the **largest single-path bottleneck upper bound**. It is not a traced amount, and overlapping paths are never summed.
- Each source reports its nearest hop count and evidence path.
- Bridge edges stop at `unresolved_cross_chain_boundary_not_traced`.
- The inbound reconciliation is finalized inbound = attributed + unattributed, with dust reported separately.

**Decision boundary.**
- Every reason code `CATEGORY_DIRECT|INDIRECT_INBOUND|OUTBOUND_BASIS` goes to `manual_review_required`.
- `compositeScore` is null, because no reviewed aggregation policy exists.
- Intent, identity and travel-rule readiness are not assessed.
- Label precision/recall and review volume are `not_run`, pending permitted ground truth.

**Work bounds.** 2000 transfers, 500 labels, 200 clusters, 200,000 path expansions (`GRAPH_WORK_LIMIT`).

## GF-M86 stablecoin depeg monitor: `gefi_quant.depeg_monitor.depeg_monitor`, `depeg-monitor-1.0.0`

**Peg and conversion.**
- The latest `pegHistory` entry effective at `asOf` applies, so an announced future change is ignored.
- Quotes in another currency need the latest FX print at or before `asOf` (`excluded_no_fx_rate`). The print must be within `maxFxAgeSeconds` (`excluded_stale_fx_rate`).

**Venue filters**, in order:
1. after the cutoff;
2. stale quote;
3. crossed quote;
4. spread above `maxSpreadBps` of the local mid;
5. depth: `min(bidDepth, askDepth)` in peg currency below `minDepthPeg`.

One quote is allowed per venue.

**Aggregation.**
1. Take the median of the eligible mids.
2. Exclude mids more than `outlierBandBps` of the reference value from that preliminary median.
3. Take the median of the remainder.

If fewer than `minVenues` remain, the result is `insufficient_coverage`. `deviationBps` is then null and the alert state is `data_unavailable`. A missing-data result never reports "no alert" and never resolves an active alert.

**Units.**
- Deviation and dispersion are exact rationals in basis points of the reference value, plus a half-even 2-dp string.
- Depth is a rational in peg currency, posted at `reportingMinorDigits`.

**Alerts.**
- The thresholds satisfy `clear < warn <= alert`.
- With no previous alert, the action is `open` or `none`.
- An active alert can `escalate`, `renotify` (after `renotifyAfterSeconds`), `continue_suppressed`, `continue_held_by_hysteresis` (|deviation| at least `clear`) or `resolve` (below `clear`).
- The alert ID is deterministic.

**Other signals.**
- A reserve document is visible only once published by `asOf`. Freshness is measured from the period end. A delayed document is listed in `notYetPublishedAtCutoff`. The document is labelled point-in-time, not continuous proof.
- Redemption terms are a separate signal.
- No stress forecast is produced. Detection delay, false alerts and calibration are `not_run`.

## GF-M87 DeFi protocol risk: `gefi_quant.defi_protocol_risk.defi_protocol_risk`, `defi-protocol-risk-1.0.0`

**Code identity.**
- Deployed code hashes are pinned. The upgrade history must chain `from → to` hashes and end at the deployed hash; otherwise the result is `UPGRADE_HISTORY_MISMATCH`.
- An assessment is `current` only if every scoped `(address, codeHash)` matches the deployed code. A changed hash marks it `invalidated_code_changed_requires_review`.
- An assessment older than `maxAssessmentAgeDays` is `stale`. Stale assessments still cover the code, but are floored at elevated.
- Any deployed contract with no current or stale assessment leaves the smart-contract dimension `unresolved`.

**Dimension rules.** The tables are versioned in code. Each dimension is low, elevated, high, critical or unresolved.

| Dimension | Rule |
|---|---|
| Smart contract | Worst open finding over current assessments. |
| Governance | Immutable is low. A timelocked multisig with a signer majority and at least the minimum threshold and timelock is low. A single key is high. Anything else is elevated. |
| Oracle | Single-DEX spot is critical. A centralized signer is high. A TWAP below `minTwapSeconds` is high, otherwise elevated. A decentralized feed with enough sources and a staleness guard is low. |
| Incidents | Within the lookback, an exploit, manipulation or governance attack with a loss is high, or critical if the root cause is unfixed. Other incidents are elevated. |
| Dependencies | Exact HHI of declared exposures: at least the threshold is high, at least half the threshold is elevated. |
| Economic | Instantaneous-gap bad debt `max(0, debt − collateral·(1−shock))`, with no liquidation before the shock, posted half-even per scenario. The worst share of TVL is compared against the high/critical ppm thresholds. |

A null evidence block is `unresolved`.

**Composite.**
- The composite is weighted tier points (0/1/2/3, scaled to 0–100) over resolved dimensions only, with the resolved weight share reported.
- Its tier is the worst resolved tier, so a critical dimension cannot be averaged away.
- One-tier sensitivity is reported for each dimension.
- `isSecurityAssurance: false`. Specialist review is required.
- Incident recall, false assurances and historical scenario losses are `not_run`.

## GF-M91 underwriting pricing: `gefi_quant.underwriting_pricing.underwriting_pricing`, `underwriting-pricing-1.0.0`

**Inputs.**
- Exposure is in ACT/365F units × overlap days with the end-exclusive experience window, divided by 365.
- One coverage form (`coverageId`, limit, deductible) is supported; any other form returns `UNSUPPORTED_COVERAGE`.
- Rating cells are keyed exactly by the reviewed `ratingFactors`. A factor in `forbiddenFactors` returns `FORBIDDEN_RATING_FACTOR`.
- Claims outside the policy term are an error. Claims outside the window are excluded and listed.

**Method.**
- Ultimate loss = incurred × the supplied development factor (at least 1, with author, source and rationale).
- Each claim is capped at the large-loss threshold. The excess is pooled as a portfolio load equal to total excess / total capped.
- Credibility Z = n/(n+k), with the complement taken from the portfolio capped pure premium, so a zero-claim cell stays defined.
- Rate = (credibility pure premium × (1+load) + fixed) / (1 − variable − margin).
- The exact components (risk premium, large-loss load, fixed, variable, margin) sum to the rate; anything else returns `DECOMPOSITION_RESIDUAL`.
- The quote premium is rate × units × days/365, posted half-even, with its rounding adjustment.
- No portfolio losses means `unavailable`, not zero.

**Limitations.**
- Uncertainty is the Poisson count variance only.
- Trend, on-levelling, catastrophe exposure and filing/fairness review are not applied and are listed in `unsupportedRisks`.
- The result is a technical indication, not an approved or filed rate.
- Deviance, calibration and subgroup metrics are `not_run`.

## Studies and admission

The hand references live in `tests/*_cases.py` and the model tests. `tests/build_s02_reference_studies.py` writes the inputs and never overwrites them. `tests/record_reference_study.py` records the actual receipts; run it from the repository root, because the tree digest is computed from there.

| Profile | Cases / checks / methods | Input SHA-256 | Receipt SHA-256 |
|---|---|---|---|
| wallet-risk-2026-12-04 | 10 / 30 / 8 | `40b385ed68030004020f71880fc0662dd865afcbf7ecf53d18ebf179372adb69` | `05239cd245bd042d6bd9ff1604917933147689c6f1c7923e0382b8a081b1fc78` |
| depeg-monitor-2026-12-04 | 14 / 37 / 7 | `8e7f355a39141a0cf478127a2fce059f20f632ebf71287d2e387d5eb96191f40` | `13f105809ee1d129e5468339a2b24c90fd7308bb663b154c25ebf3b40782df02` |
| defi-protocol-risk-2026-12-04 | 6 / 23 / 8 | `97054e868466a27ea931f7f2140f0db682b0f9bb37c3f37d5ed26ddc1e5f0e0b` | `8dbb9510961e0bf3dfe4d4c6a09221f69604cf0165462489ed767b48a3ec27e0` |
| underwriting-pricing-2026-12-04 | 6 / 19 / 7 | `7e14c8fd821fd1e1defbd09cf20a8c9102e287cb3c886f07e95b0975b25f25b4` | `a2dd9e022a1e772c0d08854b9fead0c682592bda88228321edea35f0b72cc99d` |
| monte-carlo-2026-12-04 | 8 / 27 / 2 | `21734403e3c2b08dc7c62ce48f9d0b66e4e838a8b46bb63429bb2cda0de5d1e7` | `f255fe2186123c01b36be3bac80deab85c39ec635d6464f33f061f691707eb27` |

The full digests are pinned in `platform/ci/financial-owner-reference-plans.json` and `platform/evaluation/s02_model_references.py`.

**Monte Carlo study.** The GF-M88 study admits Session 03's unchanged producer.
- Its analytic references come from mpmath 1.3.0 at 50 digits.
- The sampled-moment bounds are the pre-registered `monte-carlo-reference-protocol.json` criteria. Its sampled errors reproduce Session 03's recorded −0.01292455166300499 and −3.88189741545.
- Floating diagnostics replay only within the pinned math environment. This profile therefore re-executes every declared exact and tolerance check (`require_exact_archive=False`) and does not demand byte-identical archived floats; controlled rejections must still match exactly.

**Admission binding.**
- Wallet, depeg, DeFi and Monte Carlo results have no single root money context: amounts are token base units, peg-relative basis points, dimension tiers or dimensionless index levels. Their `unitBinding.inputPath: null` verifies model ID, version and `not_run` status, plus exact controlled outcomes, without inventing a currency.
- Underwriting binds its root `currency` and `minorDigits` (`inputPath: ""`).

## Verification

**Source `afd3203`, before the GF-M88 addition.**
- The financial runner (`pnpm --filter @gefi/api exec tsx ../../ci/financial-conformance.mts` from `platform/`) passed: 273 Python, 43 TypeScript, 17 component receipts and all 13 owner reference profiles.
- The canonical lane `python ci/run.py python`, run with `ci/requirements.lock`, passed 59.
- The focused admission tests and strict targeted typechecking of the admission entry points passed.

**Final head.** The results are recorded in the pull-request description, or in the issue comments if no PR is opened.

## Owner adoption and remaining gates

- **Shared #81 contracts / registry:** adopt the listed model IDs and versions, exact string units, rational objects and tagged outcomes as stated. These are proposals, not a competing shared schema.
- **#73 ingestion / #67 tiers:** the financial tier now produces five more `owner-model-study-*.json` receipts.
- **API/UI owners:** display reason codes, unresolved dimensions and `data_unavailable` as genuine states. Never show the wallet's missing composite as zero. Label pricing outputs as technical indications.
- **Every model:** empirical evaluation needs permitted data and a registered study with a split, cutoff, baseline and thresholds chosen before seeing the holdout.
