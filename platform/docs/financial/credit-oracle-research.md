# Credit Oracle (GF-M06): credit-risk research and implementation dossier

**Reviewed:** 7 December 2026  
**Scope:** 12-month probability of default (PD) for small-business lending; analytical extensions to expected credit loss (ECL), pricing, stress and privacy-preserving collaborative training.  
**Evidence class:** methodology and existing **synthetic** study, **not** an approved or live credit model.  
**Public companion:** /resources/methods/credit-oracle (after publication).

> A score is useful only if its horizon, default definition, calibration, validation population, data provenance and decision limitations accompany it. This dossier distinguishes implemented numeric functions, retained experiments, proposed research and regulated lending decisions. No real borrower, real partner-lender, or production-federation performance is established here.

## Executive summary

1. **Intended question.** Given only information available at an application decision date, what is the probability that a specified borrower/loan will experience a consistently defined default within the next 12 months?
2. **What exists.** The quant engine has a ridge-logistic-scorecard fitter, borrower scoring, source/missing-data annotations, positive model contribution codes, simplified PD × LGD × EAD expected loss, policy *candidates* requiring review, and evaluation helpers. There is a retained preregistered synthetic calibration experiment with a final **inconclusive** result. The public site shows a fictional sample evaluation and explicitly says the model cannot run on user numbers.
3. **What does not exist as verified evidence.** No approved SME population or live 14-lender federation; no real lender loan tapes, measured differential privacy guarantee, production-calibrated AUC, SHAP deployment, independently validated adverse-action notices, real underwriting approval, production deployment or pricing optimization evidence. The legacy _models/credit-oracle.md contains illustrative values (AUC 0.84, Gini 0.68, PSI 0.04, 14 partners, FedProx, USD 149) that must not be treated as accepted observations or offerings.
4. **Important experiment result.** In the synthetic 8–12% predicted-PD band (average prediction 9.8%), later-originated loans at training lenders experienced 13.8% defaults, with Wilson 95% interval 12.2–15.6%. Out-of-time calibration missed the ±3 percentage-point registered tolerance at its point estimate, while the interval crosses that tolerance, so the registered outcome is **inconclusive**, not pass or fail. Discrimination improved over the baseline but does not repair miscalibration. The simulator's 2027–2032 dates are fictional calendar labels, not future real observations.
5. **Recommendation.** Publish a transparent research-method page and keep the model status at sample-only. Prioritize real-data rights, feature-time audits, label maturity, grouped/time validation, calibration and fair-lending review before considering real underwriting; treat federated training as an optional research track justified by measured incremental benefit rather than a default claim.

## 1. Research question, estimand and boundaries

### 1.1 Primary estimand

Let D_i(t0,t0+12) be the indicator that borrower/credit facility i experiences a first qualifying default event in the 12 calendar months after application/booking t0. Define

    PD_i,12(t0) = Pr[D_i(t0,t0+12) = 1 | X_i observed no later than t0, population, underwriting policy].

The model must specify whether the unit is *obligor*, *loan/facility*, or *application*, and how correlated obligations for the same business are grouped. A score should record its population (SME sector, product, country, lender), prediction timestamp, horizon, event definition, model version and confidence/coverage limitations.

**Do not equate** PD with a loan's approval probability, interest rate, affordability, affordability of a proposed limit, LGD, fraud suspicion, or likelihood of a macroeconomic recession. PD is a conditional risk estimate and does not determine a lawful decision by itself.

### 1.2 Proposed default and competing events

For a preregistered SME pilot, use a single auditable definition: first occurrence of at least 90 days past due on a material obligation or documented unlikeliness to pay, with a recorded convention for restructurings, cures, write-offs, bankruptcies, charge-offs, grace periods and guarantors. This is a **proposed pilot definition**; Basel IRB rules, product policies and regional obligations require separate legal/credit approval. The retained synthetic producer used a narrower 90+ DPD within 12 months label, and its interpretation must not silently expand to unlikeliness-to-pay.

Track origination, prepayment, maturity, voluntary withdrawal, sale/transfer, refinancing and losses to follow-up. A loan with an unobserved remaining window is not automatically a non-default. Immature labels must be excluded or handled via a prespecified censored survival estimand; prepayment and transfer need explicit event and observation rules.

### 1.3 Target segments and intended uses

- **Primary research population:** legal-entity SMEs with term debt and credit lines, by lender and jurisdiction. Sole proprietors, personal guarantors, owners' bureau histories, and consumers can make personal-data and natural-person credit rules relevant even when the applicant is a business.
- **Permissible research uses:** internal portfolio risk ranking, scenario analysis, human-reviewed loan-level PD estimates, challenger-model comparison and validation experiments with rights-cleared data.
- **Not yet substantiated:** automated loan denials/approvals; legally sufficient adverse-action notices; capital-IRB parameter approval; IFRS 9/CECL provisions; binding pricing or offer terms; confidential/secure multi-lender deployment.
- **Separate downstream services:** GF-M06 is a scorecard PD primitive. ECL accounting, capital, origination policy and pricing require distinct validated assumptions, governance and approvals.

## 2. What the repository actually demonstrates

| Component | Evidence on current source tree | Valid inference | Not a valid inference |
| --- | --- | --- | --- |
| Borrower score | ../../services/quant-engine/gefi_quant/credit_oracle.py | Computes a logistic PD with supplied or fitted coefficients; source and feature timestamps checked | A production-trained SME model |
| Fit | fit_scorecard in same module and glm_fit.py | Fits penalized logistic model to matured input rows, reports non-convergence | Generalization to new lenders or a regulatory PD calibration |
| Explanations | score_borrower reasonCodes | Up to four positive log-odds contributions relative to declared feature references | SHAP, causal attribution or legally correct adverse-action reasons |
| Simplified loss | score_borrower expectedLossMinor | PD × supplied LGD × supplied EAD, monetary unit conversion | Full IFRS 9 lifetime ECL, downturn LGD or reliable pricing |
| Evaluation | evaluate_scorecard | Lender/out-of-time separation, label timing guards, AP, Brier, calibration bands and subgroup summaries | Proof of absence of leakage in all data pipelines or fairness compliance |
| Registered study | ../../evaluation/GFM06-CREDIT-CALIBRATION.md | Synthetic final attempt is **inconclusive** on its prespecified calibration tests | Empirically validated creditworthiness of any real SME |
| Retained audit | ../../evaluation/CREDIT-MORTGAGE-RETAINED-ACCEPTANCE.md | Reconstructs synthetic cohort identities and retained metrics without retraining | Authorized production run, accepted evidence envelope or live admission |
| Website | platform/apps/web/src/lib/site/inventory.ts (from repository root) | The public credit page is explicitly sample-only | A customer-usable scoring product |
| Legacy marketing | _models/credit-oracle.md (repository root) | Describes a historic proposed federated feature set | Observed AUC, 14 real partner lenders, proven SecAgg or deployed pricing |

The retained 29,400-loan panel is generated from **ten simulated lenders**. This is not the historical legacy page's **14 real partners** claim. Its future calendar labels were generated by a synthetic process, not obtained from observations after the current date. The original retained study, hashes and registered decisions remain authoritative; do not rewrite its outcome.

### 2.1 Registered study measurements

| Cohort | Mature, included loans | Brier: model | Brier: prevalence baseline | Average precision (AP) | Baseline AP |
| --- | ---: | ---: | ---: | ---: | ---: |
| Training lenders, later origination | 5,760 | 0.1153 | 0.1191 | 0.222 | 0.136 |
| Held-out lenders, training period | 4,843 | 0.1044 | 0.1101 | 0.243 | 0.125 |
| Held-out lenders, later origination | 2,428 | 0.1187 | 0.1269 | 0.305 | 0.146 |
| Training cohort, in-sample | 11,481 | 0.0849 | 0.0882 | 0.191 | 0.098 |

These are *synthetic* results, not expected field performance; AP changes with default prevalence. The 8–12% predicted-PD band, specifically:

| Cohort | Loans in band | Predicted PD (mean) | Observed default share | 95% Wilson interval |
| --- | ---: | ---: | ---: | ---: |
| In-sample | 3,224 | 9.8% | 9.2% | 8.2–10.2% |
| Later origination at training lenders | 1,626 | 9.8% | **13.8%** | 12.2–15.6% |
| Held-out lenders during training calendar | 1,316 | 9.8% | 11.3% | 9.7–13.1% |
| Held-out lenders, later origination | 676 | 9.8% | 14.6% | 12.2–17.5% |

The registered later-origination calibration error is +4.0 percentage points (confidence interval +2.4 to +5.8). Because the interval crosses the ±3 pp predeclared acceptance boundary, report **inconclusive**, not a failed or passed test. Within-lender correlation is not reflected by its loan-level bootstrap; only three lenders were in the held-out-lender cohort. Do not turn this into a bank-level confidence claim.

## 3. Mathematical model family

### 3.1 Reproducible baseline: logistic scorecard

Given a decision-time feature vector x and frozen transformations:

    z_i = beta_0 + sum_j beta_j x_ij
    PD_i,12 = sigmoid(z_i) = 1 / (1 + exp(-z_i))

Regularized binary cross-entropy over the *training set only*:

    L(beta) = -sum_i [y_i log(p_i) + (1 - y_i) log(1 - p_i)] + (lambda/2)||beta_except_intercept||_2^2

- Transformations, medians, standardization and missingness policies are fitted only to development data. The existing fitter standardizes on its training population and leaves the intercept unpenalized.
- Make monotonic constraints or sign expectations explicit for such features as delinquency or debt-service strain; violations may reflect interactions or selection, not proof of error.
- Preserve coefficient and preprocessing hashes, training population IDs, evaluation freeze and convergence diagnostics.
- Register the default window separately from the fitting code; a good static scorecard does not prove that its PD is calibrated under drift.

### 3.2 Challenger families (not implemented or evaluated as current GF-M06 offering)

1. **Interpretable generalized additive model:** log-odds = intercept + sum of constrained univariate smooth terms; compare calibration/interpretability to logistic.
2. **Gradient-boosted trees:** capture nonlinearity and missingness, but require strict audit of temporal leakage and reason fidelity; no claim of better accuracy without same-cohort paired evaluation.
3. **Discrete-time survival model:** at month t, estimate conditional default hazard h_D(t|X,m) = Pr(default at t | at risk at start of t,X,macro scenario m). Account for exposure, residual horizon and competing events.
4. **Competing risks:** additionally estimate h_P(t) for prepayment and other terminal states, with h_D(t)+h_P(t) <= 1. Survivor mass S(t) = S(t-1)[1-h_D(t)-h_P(t)] and marginal default probability at t = S(t-1)h_D(t). The 12-month cumulative default incidence is the sum of the marginal default probabilities across the window.
5. **Hierarchical lender effects:** estimated lender intercepts or partial pooling, with a held-out-lender fallback and uncertainty. Never use a lender's holdout outcomes to fit the global validation score.

### 3.3 Separate PD, LGD, EAD and discount factors

A simple *one-period approximation* for credit loss is

    ExpectedLoss = PD_12 × LGD × EAD.

It is a diagnostic illustration only. The existing GF-M06 output preserves LGD/EAD as supplied estimates/assumptions and uses this product; **it does not implement complete IFRS 9 or CECL accounting**.

For a multi-period conditional scenario s, a defensible design is

    ECL_s = sum_{t=1..T} [S_s(t-1) × h_D,s(t) × LGD_s(t) × EAD_s(t) × DF_s(t)]
    ECL = sum_s w_s × ECL_s,     sum_s w_s = 1.

Here S is the probability that default or a competing terminating event has not occurred before t; EAD is exposure at default (including estimated draws for committed lines), LGD is economic loss severity including justified recovery timing/cost assumptions, and DF is the appropriate discount factor. Avoid double-discounting recoveries already discounted within LGD.

**Critical IFRS 9 distinction:** a 12-month ECL means *lifetime cash shortfalls attributable to defaults possible in the next 12 months*, not simply shortfalls occurring within 12 months. IFRS 9 Stage 1 generally uses 12-month ECL; Stage 2 and credit-impaired Stage 3 involve lifetime losses, with stage classification and significant increase in credit risk (SICR) evaluated separately. U.S. CECL is a different framework and needs its own eligibility, forecast, recovery and accounting rules. Never reuse this simple PD × LGD × EAD output as an automatically compliant allowance.

### 3.4 Economic pricing and portfolio use (not a live quote)

Conceptually:

    risk_adjusted_return ≈ interest_and_fees - funding_cost - expected_loss - operating_cost - capital_cost

Use coherent time bases, EAD profiles, recovery timing, prepayment, utilization, capital and servicing assumptions, plus portfolio constraints and fair-lending review. No monotonic mapping from PD to a publicly quoted interest-rate tier has been approved. Rank-ordering models are not pricing engines.

## 4. Data contract and feature protocol

### 4.1 Minimum proposed schema

| Field family | Examples | Key rule |
| --- | --- | --- |
| Identity and timestamps | hashed loan/obligor ID, lender ID, origination, decision, observation, as-of, first default, cure, transfer | Snapshot point-in-time before decision; group repeat obligors |
| Facility | term/revolver, amount requested, drawn/undrawn, tenor, amortization, currency, collateral, guarantee | Units, currencies and exposure type explicitly recorded |
| Financial statements | revenue, EBITDA, debt, operating cash flow, leverage, DSCR, working capital, margins | Reporting-period end and receipt/publication date separate |
| Repayment history | dated days past due, delinquencies, past restructurings, utilization | No post-application or post-default transactions |
| External conditions | sector, geography, unemployment, rates, business-cycle and vintage index | As-published *vintage*, not later-revised numbers |
| Data quality | missingness, stale-data age, imputation, access rights, consent/legal basis | Record lineage and redaction independently of feature values |
| Outcomes | defined default, event date, prepayment, transfer, censorship, recovery | One immutable label rule per version |

Do not treat protected characteristics or strong proxies as general scoring features. Where law permits or requires demographic data for audits, keep it access-controlled in a separate fairness-evaluation pipeline with documented legal basis, not as an unreviewed underwriting input. Business-level information may still be personal data through proprietorships, directors, and guarantors.

### 4.2 Point-in-time integrity

**Feature availability:** max(feature observed_at, feature effective_at, source published_at, source ingested_at as appropriate) must not exceed the decision cutoff. A statement dated December but received in February cannot enter a January decision; a revised macro series must be retrieved from the vintage available then.

**Denominator integrity:** every loan belongs to a prespecified population and either an included matured outcome or exactly one counted exclusion; censoring, transfer, early payoff and invalid data must have explicit rules. Report *all* exclusions before measuring performance. The retained synthetic study excludes immature windows even if they have already resolved, avoiding event-dependent inclusion.

**Data governance:** require lender-by-lender data rights, provenance, permitted purpose, retention/deletion, access-control owners, immutable train/test manifest, contract fingerprint and audit trail. Contract signatures and privacy-law controls are prerequisites to any shared dataset. The project already has a dataset-rights standard at docs/financial/dataset-rights.md.

### 4.3 Reject or escalate

- Required feature absent or late: unavailable/manual review, not fabricated optimistic imputation.
- Unrecognized currency, non-finite amounts, ratio denominators <= 0, duplicate application or inconsistent obligor grouping: reject or quarantine.
- Late outcomes, policy changes, post-decision events or exposure misalignment: label/inclusion failure with visible counts.
- Distribution outside training support, new lender, crisis regime or unknown data rights: abstention or heightened independent review.
- Privacy proof/assurance requested but not supported: explicit unsupported capability, never a simulated green badge.

## 5. Validation and statistical experiment design

### 5.1 Five different validity questions

1. **Discrimination:** Do realized defaults tend to receive higher predicted risk? Report ROC-AUC *and* average precision (AP/PR-AUC), with prevalence, confidence intervals and a prevalence baseline. No single pooled ROC-AUC serves a lender network.
2. **Probability calibration:** Does average predicted default probability agree with observed frequency? Report calibration-in-the-large, slope/intercept, reliability bands with counts, binomial uncertainty and integrated Brier/log loss; compare across vintage, lender, sector and region.
3. **Temporal transport:** Does the model survive later origination vintages and new macro regimes? Lock the training cutoff and test true out-of-time cohorts, not random loan-row splits.
4. **Entity transport:** Can the model generalize to completely unseen lenders/obligors? Use leave-lender-out and group obligor IDs, plus an independent *joint* unseen-lender/out-of-time cohort.
5. **Decision and equity impacts:** Do thresholds change expected loss, acceptance, error rates and outcomes across legally appropriate groups? Validate reasons and review policy separately; observed approval labels are policy-selected, so reject-inference assumptions must be explicitly stated.

### 5.2 Registration and holdout protocol

- Pre-register one primary target: calibration of PD in prespecified bands/portfolios; a paired proper-scoring-rule comparison; additional decision-aware secondary outcomes. Fix windows, thresholds, metric directions, confidence levels, corrections for multiplicity and stopping/abstention rules *before* holdout access.
- Partition by origination vintage **and** lender without conflating the time test with the entity test. Keep in-sample, out-of-time same-lender, held-out-lender contemporaneous and joint-heldout groups as four distinct labels.
- Group bootstrap by lender and vintage where possible; with few independent lenders, show per-lender estimates and low-power caveats rather than artificially narrow loan-level confidence bands.
- Define sample-size and events-per-variable requirements in the protocol; do not promise precision from arbitrary static targets. Record every failed fit, thin segment, unknown label, data mismatch and excluded record.
- Freeze a baseline (intercept-only lender/vintage prevalence plus lender-local scorecards), an unchanged training model, and a challenger. Assess **central vs lender-local vs federated** only on equivalent authorized splits.
- Calibration techniques (Platt, isotonic, intercept update, beta calibration) must be fitted on a distinct calibration set, not on the final holdout; they create new versioned models requiring revalidation.
- Evaluate uncertainty: binomial and bootstrap intervals for error estimates, calibration plots with counts, dataset shift scenarios, and stress sensitivity. Statistical significance is not supervisory or deployment approval.

### 5.3 Experiment matrix (proposed next studies, not results)

| ID | Experiment | Required dataset | Primary comparison | Fail/abstain signal |
| --- | --- | --- | --- | --- |
| CO-01 | Reproduce existing retained synthetic GF-M06 metrics | Frozen synthetic generator/report | Registered protocol and unchanged final digest | Hash/status mismatch, any holdout read used for tuning |
| CO-02 | Real SME temporal holdout | Rights-cleared matured cohorts with vintages | PD calibration vs prevalence and lender-local baseline | Calibration outside preregistered tolerance |
| CO-03 | Unseen lender transfer | Rights-cleared multiple-lender panel | Global vs local, four partitions | No improvement or unacceptable lender divergence |
| CO-04 | Survival/competing risks | Loan-month event history | Static 12m PD vs 12m cumulative incidence and ECL | Probability mass/denominator incoherence |
| CO-05 | Stress and macro vintage | Point-in-time macro scenarios | Neutral/stress calibration and predicted losses | Scenario weights, leakage or unstable sensitivity |
| CO-06 | Explanation fidelity | Actual decision policies + frozen features | Exact score contributions vs reason codes/notice requirements | Post-hoc attribution does not reflect actual decision |
| CO-07 | Fair-lending and selection | Approved protected-class audit set, decisions and labels | Cohort-specific calibration, errors, policy alternatives | Unexplained harmful disparities, insufficient group data |
| CO-08 | Federated/privacy challenge | Simulated heterogeneous lenders first; contracts next | FedAvg/FedProx vs local and centralized authorized baseline | Gradient leakage, large privacy cost, accuracy regression |
| CO-09 | Portfolio impact | Observed LGD/EAD/recoveries, pricing and capital costs | PD-only vs integrated expected credit loss | Double counting, wrong scenario discounting |

**Acceptance gates:** owner-signed legal rights and intended-use memo; protocol and complete holdout lineage; independent conceptual validation; no unsupported fairness/privacy claims; outcome analysis including calibration on real held-out SMEs; adverse-action/notice control approved by counsel; operational monitoring and human escalation; successful security review; authorized deployment receipt. All must precede a real-data product claim.

## 6. Fairness, interpretability and policy decisions

**Raw score contributions are not adverse-action reasons.** The current code gives up to four positive log-odds contributions relative to a reference value; these are reproducible for a linear scorecard, but not necessarily the factors that drove a particular lender's actual denial decision. A creditor may decline because of a hard policy gate independent of PD. A model can also have strongly correlated features that make attribution unstable. If using non-linear explainers or SHAP, test local fidelity and stability with a frozen input/model, do not imply a causal explanation.

For U.S. business as well as consumer credit, applicability of the Equal Credit Opportunity Act and Regulation B varies by action and applicant context, with particular timing/notice rules for business credit. Section 1002.9 calls for specific principal reasons for applicable adverse actions. The CFPB's historical 2022-03 and 2023-03 circulars on complex algorithms were **withdrawn effective 12 May 2025**; do not cite the circulars as currently operative interpretive guidance. Their withdrawal did not repeal ECOA or Regulation B. The broader Regulation B framework was additionally updated in 2026; legal review must use the current official text and applicable jurisdiction, business size and product type.

For an EU deployment, Annex III(5)(b) of Regulation (EU) 2024/1689 refers to AI used for evaluating the creditworthiness or credit scores of **natural persons** (except fraud detection). It is not a blanket declaration that every legal-entity SME score falls under that enumerated high-risk use case. Sole traders, natural-person guarantors, linked profiling and other uses need scope review. GDPR Article 22 and data-protection duties may apply to natural persons and significant automated decisions. EBA loan origination/monitoring guidance and any applicable prudential capital/ECL rules remain separate workstreams.

For UK regulated banks, review PRA SS1/23 (current version effective April 2026) and relevant UK data-protection, equality and consumer/business lending obligations. Model risk controls apply proportionately to model risk and institutional scope; neither an ML score nor a generated document satisfies bank authorization.

**Human review policy:** present PD as a bounded analytical estimate plus evidence, escalation and uncertainty. A lender's reviewer and policy engine own decisions, case notes, reasons, challenge/redress path, record retention and customer communications. Document approvals for overrides separately and monitor override outcomes and fairness.

## 7. Federated collaboration is a hypothesis, not an achieved privacy guarantee

If multiple authorized lenders agree to collaborate, compare:

- **Local-only:** one estimator trained and calibrated at each lender.
- **Pooled authorized benchmark:** only if data rights permit; useful as an upper-bound reference, not necessarily deployable.
- **Federated:** FedAvg weighted by authorized local observation counts; FedProx (local loss plus (mu/2)||w-w_global||^2) for heterogeneous participants; assess alternative personalization if lending populations differ.
- **Privacy/cryptographic controls:** clip and aggregate model updates, robust participant authentication, authenticated rounds and replay defenses, secure aggregation with dropout/collusion threat model, formal differential-privacy accountant per run and *cumulative* releases, access controls, membership-inference/gradient-inversion red-team evidence.

Federation alone does **not** anonymize data or prevent disclosure of borrower attributes via updates, model outputs, membership attacks or very small participant groups. Gradients can disclose training information. Differential privacy requires an explicit unit of protection (record/borrower/lender), sampling protocol, mechanism, epsilon, delta, accountant, composition ledger and measured accuracy/utility cost; a marketing “privacy budget dial” is not a privacy guarantee.

The current platform's FedAvg/secure-aggregation/DP/proof services contain prototype and stub paths. Follow docs/threat-model.md, docs/limitations.md, docs/privacy-accounting.md and platform/README.md; do not advertise FedProx, secure aggregation or end-to-end proofs as deployed Credit Oracle assurances. A test on simulated participants cannot establish production privacy.

## 8. Monitoring, lifecycle and limits

Monitor each released version by population, **once labels mature**:
- Daily/weekly data quality: schema/rights changes, completeness, freshness, unexpected missingness, out-of-support features, decision/feature timestamp violations.
- Monthly/quarterly cohort metrics (as event counts permit): observed/predicted default by vintage and lender, calibration-in-the-large and slope, Brier/log loss, AP/prevalence, separation, reason-code distribution and lender policy overrides. Show count and time-lag, not just a PSI scalar.
- Relative drift: PSI and feature-shift tests are descriptive diagnostics; small PSI does not imply acceptable calibration. SHAP/contribution distribution changes are not proof of a regulatory notice failure in isolation; check actual reason fidelity separately.
- Low-default portfolios: refuse misleading stable metrics where counts are sparse; use conservative uncertainty and independent validation.
- Macro stress: document scenarios, weights, models and source vintages; trigger recalibration only through an approved model change, not silent holdout reuse.
- Kill switch: suspend decision-support when input provenance, permissions, identity, version pins or critical validation fail. Preserve prior result/decision audit trail per documented retention obligations.

## 9. Transparent publication and implementation sequence

**Now (in this PR):** publish this research dossier and a concise linked public method article; replace the misleading public summary with a description that says sample-only / unvalidated; preserve the sample and disabled Run control. No numerical results are relabeled as live.

**Next — evidence engineering:** define the rights-cleared SME data contract, legal/approval scopes and objective; build point-in-time and label audits; preregister CO-02/03/06; run separate calibration+fair-lending experiments with approved real data; publish failure cases and uncertainty.

**Then — modeling and optional collaboration:** only after real local model baselines, evaluate survival, calibrated ECL, macro-vintage stress and cross-lender transfer. Federated training must win on a prespecified benefit/cost score and independent privacy assurance. Keep the product advisory and human-reviewed unless separately approved.

**Release gate:** independent model validation, borrower notices validated against actual decision processes, production security/privacy and source rights, operational logging, rollback, governance approval and a real accepted evidence artifact. No gating criterion is satisfied by this document alone.

## 10. Primary sources and further reading

These sources support the methods and regulatory considerations; they do not establish GeFi model performance.

### Official risk, accounting and supervisory guidance

1. [IMF (2026), IFRS 9 implementation from the perspective of banking supervisors](https://www.elibrary.imf.org/abstract/journals/005/2026/004/article-A001-en.xml) — PD/LGD/EAD, macro scenarios, ECL staging, calibration and IRB-versus-accounting distinctions.
2. [Basel Committee (2026), CRI30 IRB credit risk](https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/cri/30) — parameters, validation and low-default portfolios; intended for banks with IRB permission.
3. [Basel Committee (2026), CRI10 general credit risk management](https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/cri/10) — granting, monitoring and risk governance.
4. [Federal Reserve, SR 26-2, 17 April 2026](https://www.federalreserve.gov/supervisionreg/srletters/SR2602.htm) and [updated guidance text](https://www.federalreserve.gov/frrs/guidance/supervisory-guidance-on-model-risk-management.htm) — replaces SR 11-7; most relevant to Fed-supervised banks over $30bn, with tailored approach.
5. [PRA SS1/23 (current April 2026 version)](https://www.bankofengland.co.uk/prudential-regulation/publication/2023/may/model-risk-management-principles-for-banks-ss) — model inventory, governance, independent validation and mitigants for in-scope UK banks.
6. [EBA, Loan origination and monitoring guidelines](https://eba.europa.eu/activities/single-rulebook/regulatory-activities/credit-risk/guidelines-loan-origination-and-monitoring) — EU lending lifecycle controls.
7. [EBA, PD and LGD estimation guidelines](https://www.eba.europa.eu/activities/single-rulebook/regulatory-activities/model-validation/guidelines-pd-estimation-lgd) — technical IRB parameter guidance, not generic product approval.
8. [CFPB, current Regulation B § 1002.9](https://www.consumerfinance.gov/rules-policy/regulations/1002/9/) — specific reasons and notifications; check business-credit scope with counsel.
9. [CFPB, withdrawn guidance register](https://www.consumerfinance.gov/compliance/guidance/withdrawn-guidance/) — 2022-03/2023-03 withdrawn on 12 May 2025.
10. [CFPB, small-business lending (Section 1071) regulatory timeline](https://www.consumerfinance.gov/1071-rule/) — final reconsideration rule in May 2026 and revised compliance timetable; separate reporting obligations.
11. [Regulation (EU) 2024/1689, AI Act Annex III](https://eur-lex.europa.eu/eli/reg/2024/1689) — creditworthiness of natural persons, not every incorporated SME.
12. [Regulation (EU) 2016/679, GDPR Article 22](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/) — automated individual decisions and profiling of natural persons.

### Methodology and empirical research

13. [McMahan et al. (2017), Federated Averaging](https://proceedings.mlr.press/v54/mcmahan17a.html) — decentralized gradient/model aggregation.
14. [Li et al. (2020), FedProx](https://proceedings.mlsys.org/paper_files/paper/2020/hash/1f5fe83998a09396ebe6477d9475ba0c-Abstract.html) — statistical and systems heterogeneity.
15. [Bonawitz et al. (2017), Secure aggregation](https://research.google/pubs/practical-secure-aggregation-for-privacy-preserving-machine-learning/) — adversarial aggregation threat model.
16. [Zhu, Liu and Han (2019), Deep Leakage from Gradients](https://papers.neurips.cc/paper_files/paper/2019/hash/60a6c4002cc7b29142def8871531281a-Abstract.html) — privacy attacks on gradients.
17. [A tutorial on discrete-time survival analysis for IFRS 9 (2026)](https://link.springer.com/article/10.1007/s41060-026-01032-w) — marginal default hazards and term structures.
18. [NIST AI RMF: MAP and MANAGE](https://airc.nist.gov/airmf-resources/playbook/map/) — context-specific intended use and lifecycle governance (framework is evolving).
19. [IFRS 9 accounting background, IMF (2026)](https://www.elibrary.imf.org/abstract/journals/005/2026/004/article-A001-en.xml) — illustrative risk parameter approaches are not a substitute for the Standard.

### Internal reproducibility trail

- [GF-M06 retained experiment](../../evaluation/GFM06-CREDIT-CALIBRATION.md) — frozen population, preregistration SHA, thresholds, tables, limits, final conclusion and reproduction commands.
- [Retained acceptance handoff](../../evaluation/CREDIT-MORTGAGE-RETAINED-ACCEPTANCE.md) — retained status, schema/source pinning and remaining admission gaps.
- [Population readback](../../evaluation/CREDIT-MORTGAGE-POPULATION-READBACK.md) — synthetic cohort identity reconstruction without new holdout use.
- [Scorecard implementation](../../services/quant-engine/gefi_quant/credit_oracle.py) and [unit tests](../../services/quant-engine/tests/test_credit_oracle.py).
- [Research dataset rights](dataset-rights.md), [model capability limits](model-capabilities.md), [model risk limitations](../limitations.md).
