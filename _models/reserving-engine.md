---
title: Reserving Engine
slug: reserving-engine
category: Insurance / Actuarial
featured: false
risk: high
maturity: Research
federated: false
jurisdictions: []
lead: An actuarial reserving research specification for estimating unpaid claims from loss development triangles, comparing Chain-Ladder and Bornhuetter–Ferguson methods with transparent assumptions, uncertainty analysis, and an auditable bridge from observed claims to ultimate losses.
---

> **Research specification — not a production actuarial model.** No validated implementation, independent review, benchmark results, or accuracy claim is currently published for this model. Outputs described here are a proposed methodology and must not be used to book reserves, set capital, price policies, or satisfy regulatory reporting without qualified actuarial review.

## Purpose and intended users

The Reserving Engine is intended to help property-and-casualty (P&C) actuaries, reserving teams, insurers, reinsurers, and financial-risk analysts estimate unpaid claim liabilities and understand how assumptions affect the estimate. Its first release should be a transparent deterministic analysis tool—not an opaque machine-learning predictor.

The core workflow compares the **Chain-Ladder (CL)** and **Bornhuetter–Ferguson (BF)** methods on the same claims-development triangle. It exposes selected age-to-age factors, the tail assumption, the a-priori expected ultimate loss, and the resulting IBNR / unpaid-claims bridge. Users should be able to reproduce every figure from source data and explicit assumptions.

The initial scope is P&C claims arising from events that have occurred by the valuation date. It does not estimate future coverage obligations or premium liabilities.

## Core actuarial concepts

A run begins with a cumulative paid-loss or incurred-loss triangle indexed by accident (or underwriting) period and development age. Each cell represents the cumulative amount known at a valuation date. The latest diagonal is the observed valuation snapshot; older origin periods have more complete development histories.

- **Ultimate loss:** estimated total loss for an origin period after all claims have fully developed.
- **Unpaid claims:** estimated ultimate loss less the selected observed paid amount, when using a paid basis.
- **IBNR:** commonly used as an umbrella for amounts relating to incurred but not reported claims; operational definitions vary. A reporting view should distinguish pure IBNR from IBNER (development on reported claims) and other unpaid components where the underlying data supports the split.
- **Development factor:** ratio of cumulative losses at a later development age to cumulative losses at the preceding age.
- **Tail factor:** an explicit allowance for development beyond the final observed age. It is an assumption, not a fact inferred from a short triangle.

Paid and incurred triangles answer different questions. Paid triangles reflect cash settlement patterns; incurred triangles also depend on case-reserving practices and changes in claim estimates. The engine must identify the basis and must not silently combine them.

## Method 1 — Chain-Ladder

For each development age pair, calculate individual age-to-age link ratios from eligible origin periods:

\[
f_{i,j}=\frac{C_{i,j+1}}{C_{i,j}}
\]

where \(C_{i,j}\) is cumulative loss for origin period \(i\) at development age \(j\). The selected age-to-age factor \(\hat f_j\) is an explicit selection from the observed link ratios (for example, volume-weighted, arithmetic, or user-selected). The selection method and the observations included/excluded must be visible.

The cumulative development factor from age \(j\) to ultimate is the product of selected future age-to-age factors, including any selected tail factor:

\[
CDF_j=\left(\prod_{k=j}^{J-1}\hat f_k\right)\times T
\]

For a cumulative paid triangle, the basic ultimate estimate is:

\[
\widehat U_i=C_{i,j_i}\times CDF_{j_i}
\]

and the indicated unpaid amount is \(\widehat U_i-C_{i,j_i}\). For incurred triangles, the same projection produces an ultimate incurred estimate; the difference from current incurred is not a cash-paid reserve and must be labelled accordingly.

**Selections and controls**
- Offer volume-weighted (ratio of sums), simple arithmetic, and explicitly selected factors; show the underlying link ratios and selected value.
- Allow exclusion of specific origin periods or link ratios with a recorded rationale. Never silently discard outliers.
- Show the number of observations and the range / dispersion for each development age.
- Support a user-selected tail factor, with an optional documented tail-selection note. Do not invent a tail from insufficient observations.
- Preserve negative, zero, and unusually large values for review; do not silently coerce them into positive or plausible values.
- Warn when the triangle is sparse, immature, structurally changing, or exhibits unstable development.

Chain-Ladder relies on the assumption that historical development patterns are informative about future development. Changes in claims handling, policy limits, coverage, mix, inflation, litigation, case reserving, settlement speed, or external conditions can undermine that assumption.

## Method 2 — Bornhuetter–Ferguson

BF combines an a-priori expected ultimate loss with the proportion of loss expected to remain undeveloped. It is less reactive than Chain-Ladder to early observed emergence and can be useful for immature origin periods when the prior estimate is credible.

For an origin period with a selected expected ultimate loss \(E_i\), and a selected cumulative development proportion \(p_i\) to the valuation age:

\[
\widehat U_i^{BF}=C_i+E_i(1-p_i)
\]

where \(C_i\) is the observed cumulative amount on the chosen basis. The indicated unreported / undeveloped component is \(E_i(1-p_i)\). In a paid-loss BF calculation, this is added to paid-to-date to produce ultimate; in an incurred-loss formulation, the basis and interpretation must be stated explicitly.

The prior expected ultimate should be traceable to a documented source, such as exposure multiplied by an expected loss ratio, an approved plan / pricing assumption, or an independently selected actuarial estimate. The development proportion is derived from selected development factors:

\[
p_i=\frac{1}{CDF_{j_i}}
\]

subject to the chosen tail and development basis. Inputs, vintage, units, and selection rationale must be recorded. A missing prior is not zero and must block the BF result rather than be imputed silently.

## Side-by-side comparison and IBNR bridge

For every origin period, present:
1. Observed cumulative paid or incurred amount at the valuation date.
2. Selected development age and cumulative development factor.
3. Chain-Ladder projected ultimate and indicated unpaid amount.
4. BF prior expected ultimate, expected developed proportion, BF ultimate, and indicated undeveloped amount.
5. Difference between methods in currency and percentage terms.
6. Total across origin periods, with any excluded / unallocated rows shown separately.

The aggregate bridge must reconcile exactly to the displayed origin-period rows. Keep currency and scale explicit; retain source precision internally and round only for display. Do not add gross, ceded, and net values together. Present gross losses, reinsurance recoverables, and net retained amounts as separate views when those inputs exist.

## Data contract and validation

The initial input contract should accept a rectangular cumulative triangle with:
- Origin period and development age labels, with unambiguous ordering and units.
- Valuation date, currency, and paid / incurred basis.
- Cumulative amounts and explicit missing-cell representation.
- Optional exposure, earned premium, expected loss ratio, and a-priori ultimate by origin period for BF.
- Optional metadata for line of business, coverage, gross / ceded / net basis, claim counts, and data source.

Validation should check:
- Duplicate origin/development keys, non-numeric amounts, inconsistent currencies, invalid age ordering, and non-rectangular shapes.
- Cumulative-to-incremental consistency where incremental data is supplied; negative increments and reversals should be flagged, not automatically rejected.
- Missing values versus genuine zero values. Blank is not zero.
- Development factors with zero denominators, non-finite results, or unsupported ages.
- A-priori BF inputs missing for any included origin period.
- Whether the latest diagonal and valuation date are consistent.
- Whether the selected tail is applied once and only once.

A run should fail closed for structurally invalid data and return actionable validation errors. Every transformation and exclusion should be reproducible.

## Diagnostics and extensions

The following are recommended research extensions, not claims about current functionality:

- **Triangle diagnostics:** link-ratio heatmaps, age-to-age scatter plots, calendar-year diagonals, cumulative and incremental views, and outlier review.
- **Method sensitivity:** alternative factor selections, tail scenarios, BF priors, and paid versus incurred comparisons.
- **Reserve variability:** Mack-style distribution-free standard errors where assumptions and data requirements are met; bootstrap approaches where their resampling assumptions are justified. Distinguish process variance, parameter uncertainty, and model / assumption risk.
- **Alternative methods:** loss-ratio / expected-loss-ratio, Cape Cod, frequency-severity, and Bornhuetter–Ferguson variants as separately specified methods. Do not blend methods without a documented formula.
- **Operational segmentation:** line of business, coverage, accident year / quarter, claim size, catastrophe status, and claims-handling cohort—provided each segment has sufficient credible data.
- **Inflation and calendar effects:** explicit review of social inflation, economic inflation, legislative change, and claims settlement trends. Calendar-year effects can violate simple development assumptions.
- **Large losses and catastrophes:** separate treatment or explicit adjustment policies, with reconciliation back to the total portfolio.
- **Expense and recoverable treatment:** loss adjustment expenses (ALAE / ULAE), salvage, subrogation, deductibles, and reinsurance should be identified and handled consistently with the selected basis.

Machine learning may later support anomaly detection, segmentation, prior selection, or scenario discovery. It should not replace actuarial selections or create untraceable reserve estimates. Any ML-assisted output needs separate validation, explainability, drift monitoring, and human approval.

## Accounting and regulatory boundaries

The Chain-Ladder and BF methods estimate unpaid claims; they do **not** by themselves produce a complete accounting measurement under every reporting regime.

- **US P&C actuarial practice:** ASOP No. 43 addresses actuarial work estimating unpaid claims and associated loss-adjustment expenses for events that have occurred as of an accounting date. ASOP No. 36 addresses statements of actuarial opinion on P&C loss and LAE reserves. The applicable current standards, jurisdictional rules, and engagement scope must be confirmed by the responsible actuary.
- **IFRS 17:** the liability for incurred claims is measured using fulfilment cash flows. These include current estimates of future cash flows, discounting / financial-risk effects where applicable, and a risk adjustment for non-financial risk. A development-triangle ultimate is only one potential input to the cash-flow estimate; it is not synonymous with the IFRS 17 liability. Liability for remaining coverage and the contractual service margin are outside this engine's initial scope.
- **Solvency II and other prudential regimes:** technical provisions and risk margins / risk adjustments have regime-specific requirements. Do not label a Chain-Ladder or BF point estimate as a Solvency II technical provision without the additional prescribed calculations.

The product must never imply certification, regulatory approval, or jurisdictional compliance merely because it implements a familiar actuarial method.

## Governance, reproducibility, and auditability

Each analysis should persist or export:
- Immutable source-data fingerprint and dataset metadata (subject to data minimisation).
- Model / methodology version, calculation timestamp, valuation date, and user identity.
- All selected link ratios, weights, exclusions, tail assumptions, BF priors, and overrides.
- Input validation results, warnings, calculation outputs, and reconciliation checks.
- Reviewer / approver identity and approval state, kept distinct from the model's calculation.
- A machine-readable result payload and a human-readable actuarial workpaper.

Sensitive claim-level data should not be required for the aggregate-triangle workflow. Apply tenant isolation, least-privilege access, encryption, retention controls, and jurisdiction-aware processing. Do not expose personal or policyholder data in public model metadata or audit events.

## Proposed acceptance criteria for a first validated release

1. Reproduce Chain-Ladder and BF results on independently hand-calculated fixtures, including a published worked example.
2. Unit-test factor selection, cumulative development factors, tail application, origin-period ultimate, unpaid / IBNR bridge, and aggregate reconciliation.
3. Test edge cases: sparse triangles, zero denominators, missing versus zero, negative increments, one-period triangles, and missing BF priors.
4. Provide deterministic outputs for identical inputs and selections.
5. Compare outputs with an independent actuarial implementation and document differences.
6. Obtain review by a qualified reserving actuary; document intended use, limitations, and sign-off.
7. Publish no accuracy, backtest, or performance metric until a defined dataset, benchmark protocol, and independent validation support it.

## Research references

- Casualty Actuarial Society, [Actuarial Standard of Practice No. 43 — Property/Casualty Unpaid Claim Estimates](https://www.casact.org/sites/default/files/2021-03/6U_ASOP_43.pdf). Scope, unpaid-claim estimate definitions, and professional considerations.
- Actuarial Standards Board, [ASOP No. 36 — Statements of Actuarial Opinion Regarding P/C Loss, LAE, or Other Reserves](https://www.actuarialstandardsboard.org/asops/asop-no-36-statements-of-actuarial-opinion-regarding-property-casualty-loss-loss-adjustment-expense-or-other-reserves/). Opinion and reserve-reporting context.
- Casualty Actuarial Society, [Introduction to Ratemaking and Loss Reserving for Property and Casualty Insurance](https://www.casact.org/abstract/introduction-ratemaking-and-loss-reserving-property-and-casualty-insurance). Introductory treatment of Chain-Ladder, Bornhuetter–Ferguson, counts / average severity, and discounting.
- Mack, T. (1993), [Distribution-free calculation of the standard error of chain ladder reserve estimates](https://doi.org/10.2143/AST.23.2.2005092), *ASTIN Bulletin*. A foundational approach to estimating reserve prediction error under stated assumptions.
- IFRS Foundation, [IFRS 17 effects analysis](https://www.ifrs.org/content/dam/ifrs/project/insurance-contracts/ifrs-standard/ifrs-17-effects-analysis.pdf). Explains fulfilment cash flows, risk adjustment, discounting, and contractual service margin.
- European Union, [Solvency II Directive 2009/138/EC](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32009L0138). Regulatory context; verify the exact applicable Solvency II provisions and amendments before relying on this reference for reserving calculations.

## Important limitation

This page documents a proposed research specification. It is not an actuarial opinion, reserve recommendation, accounting conclusion, or substitute for professional judgement. A qualified actuary must select methods and assumptions, assess data quality and uncertainty, and approve any estimate used for financial or regulatory purposes.
