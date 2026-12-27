# Underwriting Pricing Engine — domain research and implementation assessment

**Model:** `underwriting-pricing-engine`  
**GeFi category:** Insurance / Pricing · Insurance & Actuarial  
**Engine:** `gefi_quant.underwriting_pricing` · `underwriting-pricing-1.0.0`  
**Experiment:** GF-M91 · issue [#203](https://github.com/GenerativeFinance/gefi/issues/203)  
**Research date:** 8 December 2026  
**Status:** Research and engineering assessment; not actuarial sign-off, legal advice, a rate filing, or evidence of predictive performance.

## 1. Executive summary

An underwriting pricing engine must keep three questions distinct:

1. **Risk selection:** Is the exposure acceptable under the insurer's documented appetite, authority, product rules and available evidence?
2. **Technical pricing:** What premium indication is needed to fund expected claims, expenses, reinsurance/capital and the selected profit or risk provision under an explicit actuarial basis?
3. **Commercial and regulatory action:** May the insurer quote, bind or change this price for this product, customer, jurisdiction, distribution channel and filing state?

GeFi's current GF-M91 implementation is a deliberately bounded **technical-indication calculator**, not a full predictive underwriting model or production rating bureau. It calculates earned exposure on ACT/365F, applies a caller-supplied development factor, caps individual ultimate losses and pools the excess, blends cell capped pure premium with portfolio capped pure premium using (Z=n/(n+k)), adds fixed expenses, variable expense and margin, then posts the quote using exact rational arithmetic and half-even rounding.

That is a coherent and auditable numerical slice. The source explicitly says it does not apply trend or on-level adjustment, catastrophe/aggregate exposure, other coverage forms, jurisdictional filing or fairness review. Its uncertainty field contains Poisson claim-count variance only. Its registered GF-M91 experiment uses synthetic hand-constructed inputs and exact invariants; it does not establish real-world predictive accuracy, calibration, fair outcomes or approved rates.

**Recommended positioning:** retain the precise boundary. Present output as a technical indication with a component waterfall and a prominent status/limitations panel. Treat eligibility, referral, legally permitted rating factors, filing checks, portfolio adequacy, governance and authority as separately versioned policy and workflow controls. Add empirical predictive validation only after permitted, representative experience data and a pre-registered customer/time-separated holdout are available.

## 2. Intended business problem and decision workflow

Insurance pricing estimates the cost of transferring a defined risk for a defined coverage period. Underwriting determines whether and on what terms the risk is accepted. The pricing model is one input to a broader workflow, not a substitute for policy wording, risk engineering, authority or actuarial judgement.

A production workflow should separate the following stages:

| Stage | Main question | Required artefact / control |
|---|---|---|
| Submission intake | Are all required risk, exposure and coverage facts present? | Source provenance, completeness and validation report |
| Risk selection | Is the risk within appetite and authority? | Appetite rules, eligibility/referral/decline reason codes |
| Exposure and coverage | What is insured, for how long and subject to which limits, deductibles and sublimits? | Versioned coverage and exposure specification |
| Loss-cost estimation | What are expected claim frequency and severity / ultimate loss costs? | Experience basis, development, trend, model and uncertainty |
| Technical pricing | What premium covers loss cost and explicitly identified loads? | Reproducible component decomposition |
| Portfolio management | Is the marginal business consistent with aggregate adequacy, concentration and capacity? | In-force book analysis and catastrophe/reinsurance view |
| Quote / bind / issue | Is this rate approved, filed, within authority and correctly disclosed? | Jurisdiction/product filing and approval gate |
| Monitoring | Did actual experience, overrides, mix and model performance evolve as expected? | Outcome, drift, fairness and override monitoring |

McKinsey's 2026 underwriting operating-system analysis describes a workflow spanning intake, risk selection, pricing, quote-bind-issue, portfolio management and operational performance management. It proposes straight-through, assisted-decision and expert-judgement lanes, differentiated by risk appetite, complexity, data confidence and delegated authority. This is a useful operating-model reference, not a regulatory standard. [Source: McKinsey, *The future underwriting operating system*, 2026](https://www.mckinsey.com/industries/financial-services/our-insights/insurance-blog/the-future-underwriting-operating-system-from-inbox-to-ai-nerve-center).

For GeFi, the calculation endpoint should not silently make all of these decisions. Each stage should have a typed input/output, independent reason codes and a traceable owner. A successful premium calculation must not imply that the risk is eligible, the rate is filed, or a user has authority to bind.

## 3. Actuarial pricing foundations

### 3.1 Exposure and experience period

The denominator for insurance loss experience must reflect the actual period during which coverage was exposed to risk. For policy (i), with exposure units (u_i), policy interval ([s_i,e_i)), and experience window ([a,b)), an ACT/365F exposure basis is:

[
E_i = u_i 	imes rac{max(0,min(e_i,b)-max(s_i,a))}{365}
]

Portfolio earned exposure is the sum across policies in the relevant rating cell. The interval is end-exclusive to avoid counting a boundary date twice. This is the exact basis GF-M91 currently implements.

**Important distinction:** exposure units are not necessarily interchangeable across products. A motor exposure unit may be a vehicle-year, property may be a location-year or insured-value exposure, and liability may use payroll, revenue or another documented base. A production contract should name the exposure unit and time basis; the numerical value “1” is not self-describing.

The current engine accepts generic integer `exposureUnits` and uses ACT/365F. Its contract should continue to identify that unit explicitly at the application/schema layer. Do not imply that ACT/365F is universally appropriate for every product or jurisdiction.

### 3.2 Frequency, severity and pure premium

A common property-and-casualty actuarial decomposition is:

[
	ext{Pure premium} =
	ext{Expected claim frequency} 	imes
	ext{Expected claim severity}
]

Frequency is expected claim count per exposure unit; severity is expected cost per claim. A combined pure-premium model may estimate expected loss directly. A frequency/severity approach provides an interpretable decomposition and allows different distributions, predictors and uncertainty treatments for claim count and claim amount.

For a cell with (N) claims and exposure (E), observed frequency is (N/E). The simple observed severity is total loss divided by claim count, but development, large-loss treatment, coverage terms, claim closure patterns and trend must be addressed before using it as an expected future cost.

Generalized linear models (GLMs) remain an important actuarial baseline for frequency, severity and pure-premium loss modelling. CAS Monograph No. 5 (2025 revision) is a practical reference for constructing insurance rating plans using GLMs. [CAS Monograph No. 5](https://www.casact.org/monograph/cas-monograph-no-5).

More flexible models can capture nonlinearities and interactions, but model complexity does not remove the need for out-of-time validation, actuarial judgement, credibility and a coherent rating plan. CAS Monograph No. 16 addresses high-cardinality categorical variables, nonlinear relationships, correlated predictors and blending analytical components, while emphasizing validation and avoiding overfitting. [CAS Monograph No. 16](https://www.casact.org/publications-research/publications/flagship-publications/cas-monographs/monograph-no-16).

### 3.3 Loss development and ultimate claims

Claims are often reported or paid before their final cost is known. A pricing basis needs a documented method to estimate ultimate losses from immature experience. Development factors should have:

- a declared valuation date and accident/underwriting period;
- a source dataset and methodology;
- a segment/coverage basis appropriate to the portfolio;
- selection rationale and qualified owner;
- treatment of large losses, recoveries, salvage/subrogation and case reserves;
- monitoring of development changes and uncertainty.

GF-M91 currently applies one supplied development factor (LDF) to each in-window incurred claim:

[
U_j = I_j 	imes LDF
]

The factor must be at least one and must include an author, source identifier and rationale. This is an intentionally transparent input, not a developed triangle, stochastic reserving model or independently validated factor selection. A single factor across all claims can be unsuitable where development varies by line, coverage, accident year, claim type or maturity.

### 3.4 Large-loss treatment

A pricing model may cap individual losses for estimating attritional experience and separately load the cost of the excess. GF-M91 implements:

[
C_j = min(U_j,T), qquad X_j = U_j-C_j
]

where (T) is a configured threshold. It pools the excess load as:

[
L = rac{sum_j X_j}{sum_j C_j}
]

where the denominator is positive. The engine then applies this portfolio-level ratio to a cell's credibility-weighted capped pure premium.

This is a simple, explicit pooling mechanism. It is **not** a catastrophe model, per-risk excess-of-loss pricing model, occurrence/aggregate reinsurance calculation, tail distribution fit or exposure accumulation analysis. It should not be described as measuring tail risk adequately. The choice of threshold, pooling population, treatment of zero capped loss, and interaction with reinsurance should be controlled and justified by the actuarial owner.

### 3.5 Credibility

Credibility blends limited subject experience with a relevant complement so that thin segments do not receive full weight from noisy experience. The actuarial method should identify the subject data, complement, basis and rationale.

GF-M91 uses:

[
Z = rac{n}{n+k}, qquad
PP_{cred} = Z 	imes PP_{cell} + (1-Z)	imes PP_{portfolio}
]

where (n) is claim count and (k>0) is a configured credibility constant. With zero claims, (Z=0), so the portfolio complement provides a defined indication when the portfolio has losses and the cell has earned exposure. The current engine uses capped pure premiums for both subject and complement.

This is **Bühlmann-style in form**, but not a fitted Bühlmann-Straub model or a universal credibility standard. The parameter (k) is supplied rather than estimated from process and variance assumptions. The Actuarial Standards Board's credibility procedures guidance describes full credibility, blending subject experience with relevant experience, and common credibility bases such as claim counts, losses, premiums and exposures. [ASB, Credibility Procedures](https://www.actuarialstandardsboard.org/asops/credibility-procedures/).

A production extension should estimate/justify the credibility method by line and segment, report uncertainty in both the subject and complement, and test sensitivity to (k). It must not imply that a numerical credibility formula alone proves statistical adequacy.

### 3.6 Expenses, reinsurance, capital and profit/risk margin

A technical premium commonly needs to reflect more than expected gross losses. Depending on line, jurisdiction, company and pricing basis, relevant provisions can include:

- acquisition and distribution expenses;
- administration, claims handling and policy servicing expenses;
- premium-based variable expenses and exposure-based fixed expenses;
- reinsurance costs and the net/gross basis of the expected loss;
- catastrophe and aggregate risk;
- cost of capital / target return;
- underwriting profit and contingency provision;
- taxes, assessments, fees and other jurisdiction-specific charges.

The selected components, allocation bases, denominator and treatment of investment income must be explicit. Avoid double counting: for example, if losses are net of reinsurance then a reinsurance load must not be added again without reconciliation.

GF-M91 currently applies fixed expense per exposure year, a variable expense ratio and a risk-margin ratio:

[
R =
rac{PP_{cred}(1+L)+F}{1-v-m}
]

The component amounts are then calculated so they sum exactly to (R): capped credibility risk premium, large-loss load, fixed expense, variable expense and risk margin. This is internally consistent with the configured ratios and is checked exactly by the engine. It omits several potentially material pricing provisions listed above; the current output's unsupported-risks list explicitly identifies catastrophe/aggregate exposure and trend/on-level adjustment as unsupported.

The engine's ratio (m) should be labelled according to the user's configured actuarial policy (e.g., risk margin or profit provision) rather than interpreted as a universal solvency-capital margin. The denominator form is a modelling convention whose assumptions should be visible in the product configuration.

## 4. Current GeFi implementation: verified behavior and limits

This section summarizes the checked repository implementation, not a proposed design.

### 4.1 Input contract and validation

The Python function `gefi_quant.underwriting_pricing.underwriting_pricing` requires:

- currency and minor-digit presentation context;
- end-exclusive experience window;
- one coverage identifier, limit and deductible;
- reviewed rating-policy metadata, allowed factor names and forbidden factor names;
- uniquely keyed rating cells;
- policy periods, exposure units and coverage matching;
- claims linked to known policies with loss dates inside policy terms;
- rationale-bound development factor;
- large-loss threshold;
- positive credibility (k);
- fixed expenses, variable ratio and risk-margin ratio;
- optional quote period and requested assurance.

All required top-level fields are required. It supports at most 200 cells, 20,000 policies, 100,000 claims and configured period/work bounds. It rejects missing/unknown fields and invalid contexts with explicit numerical error codes. It supports one coverage form; mismatched policy terms return `UNSUPPORTED_COVERAGE`. A `proof_required` request is blocked with `UNSUPPORTED_CAPABILITY`.

### 4.2 Output contract

Output carries model identity/version metadata, currency, minor digits, exposure basis, coverage, reviewed rating policy, development factor, large-loss threshold, portfolio aggregates, credibility policy and parameter, per-cell rows, included claims, excluded claims, optional quote, uncertainty statement, unsupported risks, rate status and statistical-evaluation status.

Cells can be:
- `technical_indication`;
- `unavailable_no_earned_exposure`;
- `unavailable_no_portfolio_losses`.

A quote may be `technical_indication_not_approved_rate` or `unavailable_cell_rate`. It includes rational raw premium, posted minor-unit premium and rounding adjustment. The result clearly labels the output `technical_indication_not_approved_or_filed_rate`.

### 4.3 Existing tests and numerical invariants

The checked unit-test module includes seven tests covering:
1. ACT/365F exposure and large-loss capping;
2. independently stated hand-reference credibility, cell rate and decomposition;
3. quote premium and posting;
4. zero-claim-cell credibility complement;
5. forbidden-factor, coverage, claim-term, development, rationale, expense, duplicate-cell and required-field rejections;
6. no-losses unavailable behavior;
7. replay of the frozen six-case reference study.

The GF-M91 pre-registered protocol additionally specifies a perturbation grid over exposure scaling, large-loss threshold, credibility (k), quote term and injected forbidden-factor names. It registers six exact criteria: hand-reference agreement (19 checks), zero exposure-normalization residual, zero premium-decomposition residual, zero independent technical-rate recomputation mismatches, zero exact forbidden-feature policy violations and zero deterministic re-execution mismatches.

The experiment is a deterministic arithmetic conformance study. The protocol explicitly says there is no time- or customer-separated holdout with realized outcomes, because nothing is trained or tuned. Input population is public synthetic, hand-constructed data frozen with SHA-256 digest `7e14c8fd821fd1e1defbd09cf20a8c9102e287cb3c886f07e95b0975b25f25b4`.

The protocol lists real-world holdout deviance, loss-ratio calibration, tail error, subgroup performance, out-of-time rate stability and qualified actuarial review as unavailable. Those are not failures of the arithmetic conformance experiment; they are unperformed empirical/approval gates. The wider GF-M85..GF-M92 catalogue experiment PR reports GF-M91 passed 6/6 criteria over 27 executions, with six metrics unavailable. [PR #414](https://github.com/GenerativeFinance/gefi/pull/414).

### 4.4 Important scope correction for the catalogue description

The model page currently describes rate adequacy against the in-force book, jurisdictional filing status (NAIC/PRA), an override monitor and rate-filing packs. Those are product-level statements but are **not produced by the checked Python GF-M91 engine**. The engine's actual unsupported-risks list includes jurisdictional filing and fairness review; no portfolio-book dataset or override ledger is an input to the numerical function.

The page should not imply that current backend computation has completed these checks. Until corresponding integrated capabilities exist, describe them as intended workflow integrations or planned controls, not as verified current engine outputs. In particular:
- no live or in-force portfolio adequacy comparison is computed by GF-M91;
- no filing-status check or filing pack is emitted by GF-M91;
- no override rate, override cost or override monitoring is computed by GF-M91;
- no rating-factor sensitivity tornado is emitted by the current Python engine;
- no risk selection accept/decline decision is made;
- no predictive model training is performed.

This is the most important product-truthfulness finding from the repository review.

## 5. Data requirements and governance

### 5.1 Core data for a production pricing study

At minimum, a permitted study typically needs data at a well-defined policy/exposure and claim grain:

| Domain | Fields / concepts | Critical controls |
|---|---|---|
| Policy/exposure | Policy and location/vehicle identifiers, line, coverage, inception/expiry, earned exposure, limits, deductibles, endorsements, cancellations | Stable keys, exact coverage definitions, point-in-time joins |
| Claims | Claim identifier, event/accident date, report date, valuation date, paid, case reserve, incurred, expenses, recoveries, closure status | Development/maturity, duplicate and recovery handling |
| Rating attributes | Reviewed risk characteristics, territories, construction/occupancy, vehicle/use, business class, limits/retentions | Actuarial relevance, permissible use, proxy and fairness review |
| Portfolio context | Segment volumes, concentration, catastrophe zones, reinsurance, expenses, capital/return assumptions | Reconciliation to finance and actuarial source systems |
| External data | Geospatial hazards, property/vehicle attributes, weather/climate, permitted third-party scores | Provenance, license/consent, freshness, quality, vendor oversight |
| Governance | Factor approvals, model/configuration version, reason codes, override details, authority, filing references | Immutable audit trail, ownership, retention and access control |

The 2026 EIOPA Consultative Expert Group report on data use in insurance distinguishes traditional sources (demographic, policy and claims history, exposure and internal records) from more advanced or sensitive data, including telematics, IoT, behavioral, genetic and continuous health data. It frames the policy trade-offs around access to insurance, fair and affordable outcomes, integrity/transparency/choice, prudential soundness and safe progress. Data granularity that improves actuarial prediction does not automatically create fair or affordable consumer outcomes. [EIOPA, *Consultative Expert Group Report on Data Use in the Insurance Sector*, 17 November 2026](https://www.eiopa.europa.eu/document/download/7cb7ab12-484d-4958-9c39-8a4dd5f53bbc_en?filename=CEG+Report+on+the+Use+of+Data+in+the+Insurance+Sector.pdf).

### 5.2 Data quality and point-in-time correctness

Pricing data can create leakage if it uses information that would not have been known at quote time. Every feature should include an effective timestamp, observation timestamp, source, permitted purpose and transformation lineage. The training/estimation snapshot must be frozen. Do not use future claims development, post-bind inspection, post-loss repair, subsequent customer behavior or later third-party enrichment to create pre-bind rating attributes unless the intended model is explicitly a retrospective monitoring model.

Recommended checks:
- policy and claim key uniqueness and referential integrity;
- coverage and limit consistency;
- no negative/invalid dates or exposures;
- no double-counted exposure at boundaries;
- paid/reserve/incurred reconciliation;
- claim development and valuation cutoffs;
- outlier, missingness and data-change profiling by period and segment;
- source freshness and vendor error correction procedures;
- sample-size and credibility review;
- leakage and temporal join tests.

### 5.3 Third-party data and vendor accountability

The New York Department of Financial Services' Circular Letter No. 7 (11 July 2024) addresses AI systems and external consumer data/information sources in underwriting and pricing. It says insurers should establish that data/models are actuarially supported by generally accepted standards and actual or reasonably anticipated experience; they must avoid unfair discrimination. It also places responsibility on insurers for tools and data used from third-party vendors and recommends written standards, procedures for correcting erroneous data, and appropriate contractual audit/cooperation provisions. [NY DFS Circular Letter No. 7](https://www.dfs.ny.gov/industry-guidance/circular-letters/cl2024-07).

A GeFi marketplace integration should therefore expose vendor/model identity, source lineage, effective date, contractual rights, error remediation and audit artefacts. A vendor's score or certification does not transfer the insurer's accountability.

## 6. Fairness, explainability and regulatory considerations

### 6.1 United States: state insurance regulation and NAIC

The NAIC Model Bulletin on the Use of Artificial Intelligence Systems by Insurers was adopted on 4 December 2023. It is a model supervisory bulletin, not itself a single nationwide statute; individual state adoption and applicable state laws must be checked. It reminds insurers that decisions affecting consumers that are made or supported by AI must comply with applicable insurance law, including unfair trade practice and unfair discrimination rules. It describes expectations for a written AI Systems Program, governance, lifecycle controls, documentation, validation and vendor oversight. [NAIC announcement](https://content.naic.org/article/naic-members-approve-model-bulletin-use-ai-insurers) · [Adopted Model Bulletin PDF](https://content.naic.org/sites/default/files/inline-files/2023-12-4%20Model%20Bulletin_Adopted_0.pdf).

NAIC's current AI topic page says insurers remain responsible for fairness, accuracy and avoiding unfair discrimination, and that human oversight remains important. It also describes the 2025–2026 development of an AI Systems Evaluation Tool for regulatory examinations, with a pilot across 12 states as of March 2026. [NAIC, Artificial Intelligence](https://content.naic.org/insurance-topics/artificial-intelligence).

New York DFS Circular Letter No. 7 is a particularly concrete example for data/AI in underwriting and pricing. Its requirements and expectations include actuarial validity, analysis of unfair/unlawful discrimination, pre-production and ongoing testing, internal controls, oversight and third-party vendor accountability. It encourages multiple quantitative metrics, including adverse-impact ratios and denial-odds ratios, while noting that insurers are not expected to collect additional personal data solely for exemplary analysis. These are New York-specific supervisory statements; do not generalize them to all jurisdictions without local legal review. [NY DFS Circular Letter No. 7](https://www.dfs.ny.gov/industry-guidance/circular-letters/cl2024-07).

### 6.2 European Union: AI Act and EIOPA

EU AI Act Annex III point 5(c) classifies AI systems intended for risk assessment and pricing of natural persons in life and health insurance as high-risk. The text contains a limited Article 6(3) derogation for certain Annex III systems that do not pose significant risk or materially influence decisions, but profiling of natural persons remains high-risk. The precise classification depends on intended purpose, use and the Act's conditions. Do not extrapolate this specific Annex III item to every commercial property, motor or general insurance pricing tool. [Regulation (EU) 2024/1689, Article 6 and Annex III](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32024R1689).

For high-risk AI, the Act sets requirements concerning risk management, data governance, technical documentation, record-keeping, transparency, human oversight, accuracy, robustness and cybersecurity, with obligations allocated between providers and deployers. The regulatory calendar and amendments should be checked against the consolidated text and relevant commencement provisions before production use.

EIOPA's 6 August 2025 Opinion on AI governance and risk management clarifies the application of existing insurance-sector requirements to AI. It highlights data governance, record keeping, fairness, cyber security, explainability and human oversight, with a risk-based and proportionate approach. [EIOPA Opinion](https://www.eiopa.europa.eu/publications/opinion-artificial-intelligence-governance-and-risk-management_en).

### 6.3 Fairness is not equivalent to removing protected columns

GF-M91 checks exact string membership in `forbiddenFactors`. Its protocol explicitly notes that proxy features are not detected. This is an input validation guardrail, not a fairness assessment.

A production fairness programme needs to examine:
- direct prohibited or restricted variables;
- proxies, feature interactions and enriched third-party data;
- differences in access, quote, bind, referral, renewal and premium outcomes;
- calibration and error by appropriately defined groups where lawful and permitted;
- the relationship between a factor and the insured risk;
- affordability, access and the product's social importance;
- customer explanation, complaint, correction and redress;
- aggregate effects after the model is combined with business rules and human overrides.

No single statistical fairness metric is sufficient for all products and jurisdictions. The applicable test must be selected and documented with actuarial, compliance, legal and consumer-outcome expertise. Group analysis must not become an excuse to collect or process sensitive data unlawfully.

### 6.4 Explainability and user-facing reasons

A useful quote explanation should be generated from deterministic, auditable contributions, not a free-form language model that invents causal rationales. Show:
- coverage and exposure assumptions;
- expected loss / frequency / severity basis;
- development and large-loss treatment;
- credibility weight and complement;
- expense, reinsurance/catastrophe, capital and margin provisions actually included;
- influential permissible rating factors and their direction;
- missing or unsupported risk dimensions;
- approval, referral and filing state;
- any underwriter override and its reason.

EIOPA's earlier AI governance principles describe different information expectations for consumers, auditors/supervisors and boards, including datasets used, why criteria were chosen, causal linkage, counterfactual explanations, performance, limitations, controls and compliance documentation. Use plain-language, role-appropriate disclosure without disclosing protected proprietary information unnecessarily. [EIOPA, Artificial Intelligence governance principles](https://www.eiopa.europa.eu/document/download/30f4502b-3fe9-4fad-b2a3-aa66ea41e863_en?filename=Artificial%2F20intelligence%2F20governance%2F20principles.pdf).

## 7. Model validation and performance monitoring

A correct formula is necessary but insufficient for actuarial reliability. Validation should have several distinct layers.

### 7.1 Numerical and software conformance

This is the layer GF-M91 already tests:
- deterministic re-execution and input immutability;
- exact rational arithmetic for exposure and components;
- boundary dates and end-exclusive windows;
- zero-claim cells, no-loss portfolios and no-exposure cells;
- invalid/missing/extra fields;
- coverage mismatch and policy/claim linkage;
- large-loss threshold and credibility sensitivity;
- forbidden factor policy handling;
- quote amount and half-even posting;
- resource limits and safe failure states.

Keep these checks in deterministic CI, independent of empirical data availability.

### 7.2 Statistical validation with real experience

Before a predictive model or rate factor is promoted, register and run:
- training/estimation, validation and time-separated test cohorts;
- customer/policy separation to avoid leakage;
- a credible benchmark such as a mature actuarial GLM / current rating plan;
- claim frequency and severity deviance or distribution-appropriate scoring;
- aggregate loss-ratio calibration by predicted-rate band, segment and time;
- lift/rank discrimination (e.g., Gini where appropriate) alongside calibration;
- large-loss/tail performance;
- out-of-time and out-of-geography stability;
- robustness under missing data and economic/environmental changes;
- uncertainty intervals and segment credibility.

A 2025 study by Brauer and Menzel proposes a Gini-based monitoring framework for non-life insurance pricing, distinguishes virtual drift from concept drift and discusses Gini and deviance as monitoring measures. Gini is a discrimination/ranking statistic, not a substitute for calibration or a complete measure of pricing adequacy. [Brauer & Menzel (2025), *Gini-based Model Monitoring*](https://arxiv.org/abs/2510.04556).

### 7.3 Fairness and conduct outcomes

Monitor the complete decision system, not just the numerical model:
- quote/decline/referral/acceptance rates;
- premium changes and coverage availability;
- adverse outcome and error-rate differences where lawful to measure;
- complaints, appeals, correction and redress;
- use and effect of underwriter overrides;
- third-party data error and correction rates;
- policy lapse, renewal and affordability outcomes where relevant.

Metrics, thresholds, segmentation and remediation should be approved before reviewing holdout outcomes. A metric outside limits should create a governed investigation, not an automatically self-adjusting rate.

### 7.4 Drift and refresh

Separate:
- **data/feature drift:** input distributions change;
- **exposure/mix drift:** the portfolio composition changes;
- **concept drift:** the relationship between rating factors and realized loss changes;
- **outcome/development drift:** claims maturity or inflation shifts;
- **operational drift:** overrides, referral patterns, integration errors or vendor changes.

Trigger review based on pre-registered control limits, sample sufficiency and business materiality. Refit only when evidence warrants it; preserve prior model versions, model cards, training snapshots, validation reports and decision records. Do not automatically update deployed factors from a live stream without review and authorization.

## 8. Recommended architecture and product boundaries for GeFi

The proposed separation below is an architectural recommendation based on the current repository implementation and the regulatory/actuarial references above. It is not a description of capabilities that are already present.

### 8.1 Bounded components

1. **Submission and exposure normalizer** — canonical policy, exposure, term and coverage facts; source timestamps and validation errors.
2. **Risk-selection policy layer** — product appetite, eligibility, authority and referral decisions; versioned reason codes; policy owner.
3. **Loss-cost and experience layer** — claims maturity, ultimate loss selection, trend/on-level, exposure and optional frequency/severity models.
4. **Large-loss and reinsurance layer** — explicit retention, limits, attachment points, reinstatements, aggregate/catastrophe treatment and allocation.
5. **Credibility layer** — method, complement, parameters, segment volume and uncertainty.
6. **Expense/capital/profit configuration** — versioned loading definitions and allocations; no hidden coefficients.
7. **Technical indication engine** — deterministic arithmetic, exact monetary units, decomposition and safe unavailable states.
8. **Filing and jurisdiction policy layer** — product/form/rate version, filing status, effective dates, approved deviations and jurisdiction-specific restrictions.
9. **Portfolio adequacy layer** — in-force book, marginal contribution, concentration and monitoring.
10. **Human authority and override service** — named user/role, authority limit, override amount, reason code, free-text rationale, timestamp and subsequent outcome review.
11. **Evidence and monitoring plane** — input snapshots, provenance, code/config digests, test/validation records, decisions and model lifecycle history.

### 8.2 Result envelope

Retain the numerical model result as a technical object and wrap it with distinct decisions. A future orchestration result should not collapse these statuses into one boolean:

- `calculationStatus`: computed / unavailable / rejected / blocked;
- `riskSelectionStatus`: eligible / refer / decline / not_assessed;
- `actuarialValidationStatus`: validated_for_declared_scope / pending / failed / not_run;
- `filingStatus`: approved / filed_pending / not_required / not_checked / blocked;
- `authorityStatus`: authorized / approval_required / rejected;
- `quoteStatus`: draft / releasable / issued / withdrawn.

Each status needs its own owner, policy version and evidence reference. Do not present a calculation as a releasable quote unless all required gates have passed.

### 8.3 Reproducibility and audit

For each run, retain:
- model ID/version and source identity;
- configuration digest and schema version;
- dataset/input snapshot digest and as-of cutoff;
- currency, minor digits, exposure basis and coverage version;
- data source/provider identifiers, licensing/consent/permission basis;
- calculation result and exact component breakdown;
- policy, filing and authority decisions;
- override history;
- validation protocol, expected criteria and actual observations;
- code/environment and dependency identity;
- human reviewer identity and timestamps.

The current GF-M91 engine already includes version metadata, rational values, explicit unavailable statuses and unsupported-risk disclosures. Preserve those properties. Avoid claiming proof of complete workload: `proof_required` currently returns `UNSUPPORTED_CAPABILITY` and the protocol records `unsupported_complete_workload`.

## 9. Prioritized roadmap

| Priority | Workstream | Deliverable | Acceptance evidence |
|---|---|---|---|
| P0 | Product truthfulness | Align catalogue copy with actual engine outputs; distinguish planned book adequacy, filing and override features | Rendered-page audit against API output fields |
| P0 | Numerical contract | Preserve GF-M91 input/output units, exact arithmetic and typed unavailable/rejected/blocked outcomes | Schema conformance and independent arithmetic tests |
| P0 | Evidence lineage | Bind each run to immutable input/config/source digests and clear as-of time | Replay receipt and audit export |
| P1 | Actuarial method specification | Decide line-specific exposure unit, loss trend/on-level, development and large-loss method, reinsurance basis, load definitions | Signed actuarial basis paper and approved configuration |
| P1 | Portfolio adequacy | Implement book-level earned premium, ultimate loss, expense and target adequacy comparison | Reconciled portfolio report; no synthetic adequacy claims |
| P1 | Filing and jurisdiction | Product/jurisdiction rate-plan registry, approval/effective dates, allowed deviations and quote gate | Counsel/compliance test cases by jurisdiction and product |
| P1 | Override governance | Capture authority, reason, amount, approver and realized-cost outcomes | Immutable override ledger and reporting |
| P2 | Predictive modelling | GLM baseline, optional challenger model(s), temporal validation and uncertainty | Pre-registered study with permitted time/customer-separated data |
| P2 | Fairness and consumer outcomes | Contextual proxy review, lawful subgroup assessment, complaints/redress monitoring | Approved methodology and independent review |
| P2 | Drift monitoring | Feature/mix/concept/development/operational monitoring | Time-series evidence and documented intervention thresholds |
| P3 | Automated workflow | Straight-through/assisted/expert lanes with explicit authority gates | End-to-end tests including escalation and failure paths |

Do not start by adding an opaque deep-learning model. First specify the actuarial basis, jurisdiction, data rights and decision responsibilities. A GLM baseline is easier to review and compare; more complex techniques should demonstrate material incremental value after calibration, conduct and stability constraints.

## 10. Open questions requiring owner decisions

1. Which first line of business is the supported production target: commercial property, general liability, professional lines or motor fleet? The current UI lists all four, but the engine currently implements one generic coverage form and no line-specific feature policy.
2. What exactly is the exposure unit and currency/minor-unit convention for each line and jurisdiction?
3. Is GF-M91 an experience-based deterministic indication engine only, or will it later host fitted frequency/severity models? Keep their versions and validation evidence separate.
4. Who owns development factor selection and its source/effective date?
5. What is the intended large-loss and reinsurance basis: per claim, per risk, occurrence, catastrophe, aggregate, gross or net?
6. How is (k) selected and monitored by segment? What complement applies when portfolio mix shifts?
7. Which expenses, commissions, reinsurance costs, taxes, capital costs and profit/contingency provisions are included or intentionally excluded?
8. What jurisdiction/product combinations are intended for actual use, and who approves filings and permissible factors?
9. Which portfolio/book store supplies rate adequacy, and what reconciliation defines in-force exposure and ultimate loss?
10. What constitutes a valid underwriter override, authority limit and outcome-costing window?
11. What permitted policy/claims data can be used for an empirical customer/time-separated holdout?
12. What human review, customer explanation, correction and appeal processes must accompany automated decisions?

## 11. Source register

### GeFi repository (primary evidence)
- [Model page: `_models/underwriting-pricing-engine.md`](https://github.com/GenerativeFinance/gefi/blob/main/archive/2026-jekyll-claims/_models/underwriting-pricing-engine.md)
- [GF-M91 model engine](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/gefi_quant/underwriting_pricing.py)
- [GF-M91 unit tests](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/test_underwriting_pricing.py)
- [GF-M91 pre-registered protocol](https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/gfm_protocols/GF-M91.json)
- [Session 02 model-slices handoff](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/SESSION02-MODEL-SLICES-HANDOFF.md)
- [Issue #203](https://github.com/GenerativeFinance/gefi/issues/203)
- [PR #414: registered catalogue experiments GF-M85..GF-M92](https://github.com/GenerativeFinance/gefi/pull/414)

### Official regulators and professional standards
- [NAIC — Model Bulletin announcement, 4 December 2023](https://content.naic.org/article/naic-members-approve-model-bulletin-use-ai-insurers)
- [NAIC — adopted Model Bulletin PDF](https://content.naic.org/sites/default/files/inline-files/2023-12-4%20Model%20Bulletin_Adopted_0.pdf)
- [NAIC — Artificial Intelligence topic and 2025–2026 evaluation work](https://content.naic.org/insurance-topics/artificial-intelligence)
- [New York DFS — Insurance Circular Letter No. 7, 11 July 2024](https://www.dfs.ny.gov/industry-guidance/circular-letters/cl2024-07)
- [EUR-Lex — Regulation (EU) 2024/1689, AI Act](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32024R1689)
- [EIOPA — Opinion on AI governance and risk management, 6 August 2025](https://www.eiopa.europa.eu/publications/opinion-artificial-intelligence-governance-and-risk-management_en)
- [EIOPA — Consultative Expert Group Report on Data Use in the Insurance Sector, 17 November 2026](https://www.eiopa.europa.eu/document/download/7cb7ab12-484d-4958-9c39-8a4dd5f53bbc_en?filename=CEG+Report+on+the+Use+of+Data+in+the+Insurance+Sector.pdf)
- [Actuarial Standards Board — ASOP No. 56 Modeling](https://www.actuarialstandardsboard.org/asops/modeling/)
- [Actuarial Standards Board — Credibility Procedures](https://www.actuarialstandardsboard.org/asops/credibility-procedures/)
- [CAS — Monograph No. 5, Generalized Linear Models for Insurance Rating (2025 revision)](https://www.casact.org/monograph/cas-monograph-no-5)
- [CAS — Monograph No. 13, Penalized Regression and Lasso Credibility (2025 revision)](https://www.casact.org/publications-research/publications/flagship-publications/cas-monographs/monograph-no-13)
- [CAS — Monograph No. 16, From GLMs to Comprehensive Insurance Pricing](https://www.casact.org/publications-research/publications/flagship-publications/cas-monographs/monograph-no-16)

### Research and operating-model context
- [McKinsey — The future underwriting operating system: From inbox to AI nerve center (2026)](https://www.mckinsey.com/industries/financial-services/our-insights/insurance-blog/the-future-underwriting-operating-system-from-inbox-to-ai-nerve-center)
- [Brauer & Menzel — Gini-based Model Monitoring: A General Framework with an Application to Non-life Insurance Pricing (6 October 2025)](https://arxiv.org/abs/2510.04556)
- [EIOPA — Artificial Intelligence governance principles](https://www.eiopa.europa.eu/document/download/30f4502b-3fe9-4fad-b2a3-aa66ea41e863_en?filename=Artificial%2F20intelligence%2F20governance%2F20principles.pdf)

---

**Use limitation:** This research is a technical and product assessment for GeFi. It does not determine whether a rate is actuarially adequate, legally permissible, fair, approved, filed or suitable for a particular policyholder. Any real insurer deployment requires the relevant appointed/qualified actuaries, compliance, legal and underwriting authorities to review the product-specific basis and jurisdictional requirements.
