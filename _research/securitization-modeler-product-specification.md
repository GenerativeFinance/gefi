---
title: "Securitization Modeler: product and validation specification"
type: Methodology
topic: Structured Finance
date: 2026-12-07
slug: securitization-modeler-product-specification
lead: A proposed scope for collateral modeling, waterfalls, enhancement, stress analysis, and validation across securitization structures.
---

This note describes proposed product scope and validation requirements. See the [current model page](/explore/models/securitization-modeler) for the implementation and availability.

## Purpose

The Securitization Modeler is a transaction-level analytical workbench for structuring, sizing, reviewing, and stress-testing securitizations. It translates collateral-pool assumptions and legal payment rules into period-by-period cash flows for the issuer, reserve accounts, expenses, and each note class. Its central question is not simply whether a pool is profitable: it is whether the contractual structure can make the required payments, in the correct order and by the required dates, under a transparent range of collateral, rate, liquidity, counterparty, and structural stresses.

The model should support (1) pre-transaction structuring and sizing, (2) independent review of a proposed transaction, and (3) ongoing surveillance using updated collateral and investor-report data. It is an analytical and decision-support tool, not a rating agency, legal opinion, investment recommendation, accounting conclusion, or regulatory capital determination.

## Transaction types and scope

The initial product scope should distinguish structures rather than force every transaction into one generic template:

| Structure | Typical collateral | Distinct modelling considerations |
|---|---|---|
| Consumer ABS | Auto loans and leases, credit cards, student loans, personal loans | Static/revolving pools, delinquency roll rates, defaults, recoveries, prepayments, excess spread, early amortisation |
| RMBS | Residential mortgage loans | Loan-level amortisation, CPR/SMM prepayments, refinancing incentives, defaults, foreclosure timelines, property-value-sensitive recoveries |
| CMBS | Commercial mortgage loans | Balloon maturities, refinance risk, property cash flow, DSCR/LTV, extensions, modifications, special servicing, liquidation timing |
| CLO | Leveraged loans and other corporate debt | Obligor/industry concentration, default and recovery distributions, reinvestment criteria, OC/IC tests, trading and manager behaviour |
| SME / trade receivables | SME loans, leases, invoices and trade receivables | Granular versus concentrated obligors, dilution, eligibility criteria, commingling, servicing continuity, country and sector risk |
| Synthetic / hybrid | Referenced credit exposures with funded or unfunded protection | Reference portfolio loss allocation, attachment/detachment points, credit events, counterparty and basis risk; separate from cash-asset cash-flow engines |

The MVP should prioritize amortising cash ABS and RMBS with configurable sequential/pro-rata liabilities and a transparent waterfall. CLO, CMBS, revolving credit-card ABS, synthetic structures, and jurisdiction-specific regulatory calculations should be introduced as explicit extensions with their own validation suites.

## Core modelling workflow

1. **Define the transaction.** Select asset class, jurisdiction, currency, closing/cut-off dates, payment frequency, revolving or amortisation period, legal final maturity, and transaction parties.
2. **Load collateral.** Import a loan-level tape or aggregate pool stratification. Preserve source fields, as-of dates, currency, units, missingness, and data lineage. Validate totals against the servicer/originator control totals.
3. **Set asset assumptions.** Configure scheduled amortisation, coupon/index and reset dates, defaults, delinquencies, voluntary and involuntary prepayments, recoveries, recovery lags, servicing costs, and replenishment eligibility.
4. **Configure liabilities and accounts.** Define each tranche's initial balance, seniority, coupon, day-count convention, payment dates, principal method, legal final maturity, and any deferral or shortfall rules. Add reserve funds, liquidity facilities, swaps/caps/floors, and other permitted support.
5. **Encode the waterfall.** Represent payment priorities as an ordered, auditable rule graph. Define interest and principal waterfalls separately where the documents do so, along with fees, taxes, reserve funding, principal deficiency ledgers, coverage tests, triggers, cure periods, and post-event priorities.
6. **Run scenarios.** Calculate a base case, deterministic stresses, and (where suitable) stochastic portfolio loss cases. Keep asset assumptions, structural rules, and scenario overlays separately versioned.
7. **Review and export.** Show pool and tranche cash flows, credit enhancement, trigger status, break-even capacity, weighted-average life, maturity outcomes, sensitivity, and reconciliation checks. Export assumptions and results with a reproducible run identifier.

## Asset-pool engine

The engine should support both loan-level and stratified aggregate inputs. Loan-level modelling enables granular amortisation, borrower and collateral segmentation, concentration analysis, and vintage curves; aggregate modelling is useful for early-stage sizing and where only stratified data is available. The chosen mode and any aggregation loss should be explicit.

Minimum collateral fields include asset identifier (pseudonymised where appropriate), current and original balance, origination and maturity dates, contractual rate and index, payment frequency, amortisation type, delinquency status, geography, borrower/obligor segment, collateral type, LTV or other relevant underwriting metrics, and relevant concentration dimensions. Asset-specific fields should be configurable by product rather than universally mandatory.

Model at least these independent drivers:

- **Scheduled collections:** contractual principal and interest, maturity, amortisation, payment holidays, and extensions.
- **Delinquencies and defaults:** transition or roll-rate assumptions, default definition, timing curves, and cohort/vintage behaviour. Distinguish delinquency from default and charge-off.
- **Prepayments:** CPR/SMM for mortgage-style pools or an appropriate conditional prepayment measure for other assets. Model voluntary prepayment separately from involuntary liquidation and maturity.
- **Recoveries:** gross recovery amount, expenses, legal/foreclosure/repo timeline, recovery lag distribution, and recovery uncertainty. Do not treat recoveries as immediate cash.
- **Dilution and other adjustments:** particularly for receivables and trade-related pools, where disputes, returns, set-off, or dilution can reduce collections without a conventional credit default.
- **Concentrations and correlation:** obligor, originator, geography, industry, asset type, vintage, servicer, and large-exposure concentrations. Do not assume independence by default for concentrated or correlated pools.

Historical static-pool/vintage data and dynamic portfolio data should be distinguished. The model should record sample length, coverage of stress periods, data definitions, missingness, and comparability to the proposed transaction. Where evidence is weak, it should widen uncertainty or require an explicit proxy assumption—not silently manufacture precision.

## Liability cash flows and payment waterfall

A securitization waterfall is the executable representation of contractual priority of payments. It must be configurable from transaction documents, not hard-coded as a universal market convention. A typical simplified structure may pay taxes and senior expenses, senior note interest, senior principal, replenish or maintain reserves, then pay subordinated interest/principal and residual amounts. Actual ordering, account mechanics, cure rights, and payment-date definitions are transaction-specific.

Represent each waterfall step with: priority/order; eligible source account; permitted use; target tranche/account; amount or formula; cap/floor; test or trigger condition; shortfall treatment; carry-forward treatment; and effective date. Support separate pre-enforcement and post-enforcement waterfalls, sequential and pro-rata principal, turbo amortisation, reserve top-ups/releases, principal deficiency ledgers, interest deferral, and revolving-period termination. A trigger breach must visibly change the applicable rule set and be explainable from the underlying inputs.

Required controls include:
- No payment to a junior liability when a due senior liability has not been paid, unless the executed documents and applicable law explicitly support the treatment and legal review confirms it.
- Cash must not be allocated twice; every account movement must reconcile.
- Principal collections, interest collections, recoveries, reserve draws, facility advances, and swap receipts must remain distinguishable.
- Unpaid amounts, deferrals, arrears, and shortfalls must roll forward according to the contract, not disappear at period end.
- The model must identify when a tranche fails timely interest, ultimate interest, principal, or legal-final-maturity tests, using the exact test definition selected.

The Basel securitisation framework emphasizes clear and enforceable payment priorities, disclosure of waterfall triggers and their consequences, sequential amortisation after specified performance/default events, and availability of liability cash-flow information to investors. See [Basel Framework CRE 40.83–40.86](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/40/inforce/2023-01-01/published/2020-11-26).

## Credit enhancement and tranche analytics

Calculate hard and soft credit enhancement separately. Hard enhancement may include subordination, overcollateralisation, funded reserve accounts, and other funded support. Soft enhancement may include excess spread or structural features whose availability depends on future performance. Report both the opening amount and the amount actually available in each period; opening enhancement alone can conceal timing and release risk.

For each tranche, calculate at minimum:
- Opening and closing balance; scheduled and unscheduled principal; interest due and paid; shortfalls and deferrals.
- Current and cumulative losses allocated; loss allocation by seniority; attachment and detachment points.
- Subordination, overcollateralisation, reserve coverage, excess spread, and other enhancement sources.
- Interest coverage (IC), overcollateralisation (OC), reserve and liquidity tests, trigger headroom, and breach/cure status.
- Weighted-average life (WAL), expected life, legal final maturity, principal repayment profile, and cash-flow yield/IRR where cash flows permit.
- Break-even cumulative net loss / default rate and recovery assumptions under a clearly stated scenario and loss-allocation convention.

For tranche attachment point A and detachment point D, express the tranche's notional loss exposure over a pool loss rate L as the share of pool losses between A and D, capped at the tranche width. Clearly define whether percentages are measured against original or current collateral balance and how amortisation changes the denominator. Do not conflate subordination percentage, credit enhancement, probability of default, expected loss, or rating.

## Scenario and sensitivity framework

The scenario engine should vary assumptions independently and in coherent combinations. At minimum include:

- Base, upside, and downside collateral performance.
- Front-loaded, evenly distributed, and back-loaded defaults.
- High/base/low prepayment speeds, including slower prepayment cases that extend weighted-average life and expose maturity risk.
- Recovery-rate haircuts and delayed recovery timing.
- Interest-rate level, curve shape, reset timing, basis mismatch, and hedge counterparty disruption.
- Servicer disruption, commingling delay, operational interruption, and replacement-servicer costs.
- Concentration and correlation shocks, including largest-obligor and sector/geography shocks where relevant.
- Structural stresses: trigger breaches, reserve depletion, failed OC/IC tests, early amortisation, sequential-pay switch, and liquidity facility non-renewal.
- Combined macroeconomic scenarios linked to the collateral type and jurisdiction.

For each scenario, show the impact on pool collections, enhancement depletion, trigger timing, tranche interest/principal, losses, WAL, and maturity shortfall. Provide one-factor sensitivities as well as combined scenarios; avoid presenting an isolated sensitivity as a complete stress test. Monte Carlo or copula-based loss distributions may be added for portfolios where correlation and obligor heterogeneity are material, but the assumptions and calibration must be disclosed and deterministic waterfall cash-flow allocation must remain independently reproducible.

## Outputs and user experience

The primary screen should be a transaction overview with pool balance, issued liabilities, subordination/overcollateralisation, reserve balances, next payment date, trigger status, and model run status. Supporting workspaces should include:

- **Collateral:** tape upload, data-quality report, stratifications, concentration and vintage analysis.
- **Structure:** tranche stack, accounts, facilities, hedges, and editable waterfall visualisation.
- **Assumptions:** base case, stress overlays, source/provenance, owner, timestamp, and approval state.
- **Scenarios:** scenario matrix, sensitivity charts, side-by-side run comparison, and reverse stress.
- **Tranche results:** period-by-period principal/interest waterfall, loss allocation, enhancement and maturity analysis.
- **Audit & export:** input manifest, formula/version identifiers, run ID, calculation logs, reconciliation checks, and exportable investor/IC-ready reports.

Every output should be traceable to a source field, assumption, waterfall rule, or calculation. Users should be able to compare two runs and see exactly which input or rule changed the result. Outputs should distinguish contractual facts, user assumptions, external data, model estimates, and analyst overrides.

## Validation, controls, and model risk

A credible implementation needs a documented validation programme before it is used for live structuring or investment decisions:

1. **Cash conservation:** opening cash plus inflows equals outflows plus closing cash for every account and period.
2. **Balance conservation:** collateral and tranche balances reconcile through amortisation, defaults, recoveries, write-offs, and repayments.
3. **Waterfall invariants:** payment priorities, caps, trigger transitions, reserve rules, and no-double-counting are tested with hand-calculated fixtures.
4. **Boundary cases:** zero defaults, zero prepayments, 100% defaults, zero recoveries, immediate recoveries, full reserve exhaustion, no excess spread, and legal-final-maturity edge cases.
5. **Monotonicity tests:** all else equal, worse defaults, lower recoveries, slower recoveries, or reduced enhancement should not improve senior credit outcomes without an explainable structural interaction.
6. **Independent benchmarks:** reconcile representative deals against trustee reports, investor reports, prospectus examples, and independently built spreadsheet calculations, subject to data and licensing rights.
7. **Backtesting:** compare predicted collections, defaults, prepayments, recoveries, and timing against realised performance by vintage and segment. Report bias, error distributions, and drift.
8. **Model governance:** version assumptions and code, document limitations, separate model changes from deal overrides, require review/approval, retain run manifests, and preserve reproducibility.

Rating-agency methodologies are useful reference points but are not interchangeable and must not be presented as a single universal rating methodology. S&P's structured-finance framework considers asset credit quality, payment structure/cash-flow mechanics, operational and administrative risk, counterparty risk, and legal/regulatory risk. Its November 2026 SME criteria explicitly discuss historical pool performance, concentration, recoveries, macroeconomic conditions, default and recovery timing, and cash-flow analysis under rating-level stresses. See [S&P Global Ratings — ABS methodology for SME securitisations (effective 5 November 2026)](https://spratings.spglobal.com/ratings/en/regulatory/article/-/view/type/HTML/id/3654980).

Fitch's published Multi Asset Cash Flow Model summary describes transaction-specific collateral and liability inputs, including default/recovery assumptions and timing, prepayments, note coupons and amortisation, reserves, facilities, hedges, provisioning, payment priorities, triggers, and interest-rate stresses. It also describes combinations of default timing, prepayment, and interest-rate scenarios. See [Fitch — Multi Asset Cash Flow Model summary (1 July 2025)](https://assets.ctfassets.net/03fbs7oah13w/Jbz18UvEcHthH5qHgP2Oy/1afdf4eadf3bb272af6813cec477bdc2/MSD_20250701_1801-I.docx).

## Regulatory and jurisdictional considerations

The model should maintain a jurisdiction-aware checklist, not claim automatic legal compliance. For EU transactions, the Securitisation Regulation (EU) 2017/2402 establishes due-diligence, risk-retention, transparency and STS requirements. ESMA describes securitisation in terms of tranching of credit risk, payment dependence on pool performance, and subordination determining loss allocation. The European Commission published a reform package proposal in June 2025; the application status and final text of any amendments must be checked at the time of each transaction. Sources: [ESMA — Securitisation](https://www.esma.europa.eu/esmas-activities/markets-and-infrastructure/securitisation) and [European Commission — Securitisation](https://finance.ec.europa.eu/financial-markets/financial-markets-policy/securities-markets/securitisation_en).

For US transactions, the workflow should be able to capture applicable SEC registration/disclosure and asset-level reporting requirements, risk-retention considerations, and relevant accounting and prudential treatment. These are separate legal, accounting, and capital workstreams; the cash-flow model should not infer compliance from a successful scenario run. For UK transactions, maintain a distinct rule set and source register rather than assuming EU rules continue to apply unchanged. Basel capital treatment, jurisdictional implementation, and investor eligibility rules should be surfaced as separate, versioned modules.

## Current GeFi implementation: verified capability boundary

This section distinguishes the specification above from what the repository has actually implemented and evaluated. It is intentionally conservative: numerical agreement on synthetic deals is not evidence of empirical credit prediction, legal-document interpretation, rating equivalence, privacy controls, or production deployment.

### GF-M50 engine

The repository's deterministic calculation component is **GF-M50, version `securitization-1.1.0`** in `platform/services/quant-engine/gefi_quant/securitization.py`. Its currently declared, registered entry is `stress_securitization` under `platform/services/quant-engine/declarations/securitization-stress-1.1.0.json`, with scope `deterministic_pool_stress_only`.

The declared scope accepts a **constant-rate projected pool** and caller-supplied transaction terms, then compares caller-declared default, prepayment and recovery shocks. Its key boundaries are:

- One declared currency per deal; money is represented as canonical signed-64-bit-range minor-unit strings. Rates and scenario multipliers use parts per million.
- ACT/365 Fixed day count; deterministic fixed-period projection; maximum 480 periods, 12 tranches, 24 triggers and 50 scenarios.
- Two waterfall versions: `sequential_pay_oc_ic_turbo_v1` and `pro_rata_until_trigger_v1`. Pro-rata principal is locked to sequential following the first failed test.
- Three trigger kinds: overcollateralisation, interest coverage and cumulative net loss. Equality passes for coverage ratios; cumulative net loss fails only above its threshold.
- Half-even accrual/rate rounding and largest-remainder minor-unit apportionment for pro-rata principal.
- Explicitly returned pool/tranche shortfalls, write-downs, reserves, trigger states, first diversion and WAL. WAL is null where no principal is repaid or reimbursed.
- Stress shocks are caller-declared. They are not inferred from history, market observations or a calibrated dependence model.

The underlying numerical module also has an **explicit dated collection schedule** path and optional **investor pricing / realised dated IRR** calculation. However, those capabilities are not included in the current registered stress declaration. The standalone explicit-schedule study is registered separately as research; the repository's study note explicitly says that it has no product activation and that Session 05 (UI) and Session 01 (API/runtime) must agree a distinct declaration, input contract and runtime routing before product adoption. Do not expose this path as an enabled public runner simply because its Python function can be called.

### Evidence actually recorded

Two separate GF-M50 studies must remain separate; their populations and conclusions are not interchangeable.

| Study | Population and result | What it supports | What it does not support |
|---|---|---|---|
| GF-M50-SC stress/conservation | 240 seeded synthetic deals; sequential/pro-rata versions; base and caller-declared severe shocks; 480 deal-scenario evaluations; 31,178 payment dates; 1,763,236 compared values; zero reference mismatches, cash-conservation violations, pool-identity violations, priority violations or stress-consistency mismatches; all 10 declared mutation canaries detected | Numerical and implementation correctness against the independent exact reference for the declared synthetic deal process and tests | Empirical default/recovery accuracy, calibrated correlation, any actual transaction, ratings, investment outcomes or complete-workload proof |
| GF-M50-WF explicit schedule | Eight public synthetic schedules; six valid schedules computed, two invalid recovery schedules rejected; all 165 reference checks matched; zero cash/pool residual and zero reported priority, reserve, enhancement, WAL or replay violations | The explicit-schedule function's numerical behavior on the frozen fixtures and its independent reference | Product authorization, market calibration, live investor use, model proof or privacy execution |

The stress study's severe scenario is specifically **default rate ×4, prepayment rate ×0.5 and recovery rate 25%**. It is an authored shock, not a historically estimated or probabilistic scenario. 227 of 240 deals (94.6%) tripped a test under that severe scenario, satisfying the protocol's minimum trigger-exercise criterion. This is an exercise-rate for the synthetic deal generator, not a prediction of breach frequency in a portfolio.

The stress evaluation also records a design observation: on 67 payment dates the residual was paid while servicing or trustee fee arrears remained. The independent reference reproduces this because the documented current rules service fee arrears from interest funds/reserve, while principal-side residual distribution follows a separate priority. Whether fee arrears should rank ahead of residual is an owner/legal waterfall design decision; changing it requires a new waterfall version and tests. It must not be silently changed in an analytics-only UI.

### Current product availability

The public model catalogue is still a research specification, not a runnable product. The generic public model page labels non-enabled entries as a research specification and disables the run action. The existence of the numerical Python package or a passed synthetic study does not imply an authenticated product runtime, API authorization, durable run storage, user data ingestion, proof verification, privacy review, or permission to use the output for live deal decisions.

The commercial frontmatter values (including the high-risk/Beta label, $499 monthly price, US/UK/EU jurisdictions and demo inputs) are catalogue/product metadata. They are not validation evidence, regulatory approval, observed market performance or proof that the demo scenario is executable. Avoid showing unqualified headline accuracy, rating, default probability, yield or expected-loss claims.

## Market and regulatory research

### What the tool must model versus what must be independently assessed

Securitization analysis combines at least four separate questions:

1. **Collateral performance:** what principal and interest collections, delinquencies, defaults, prepayments, recoveries, dilutions and servicing delays may occur?
2. **Contractual allocation:** how do those cash flows move through transaction accounts and the legal priority of payments, including triggers and post-trigger rules?
3. **Credit and liquidity protection:** how much protection is available to each tranche, when can it be used, and how does it change as losses and cash flows evolve?
4. **Legal, operational and counterparty enforceability:** are the assets isolated, the obligations enforceable, the servicer/trustee/counterparties capable of performing, and the disclosures and investor protections appropriate?

The deterministic waterfall can answer the second question conditional on inputs. It cannot, by itself, answer whether the pool assumptions are empirically credible or the transaction legally enforceable. Rating-agency methodologies are external analytical frameworks, not plug-compatible model specifications. S&P's SME securitization criteria, for example, separate base-case defaults, concentration, recoveries, cash-flow analysis under rating-level stress, and operational, counterparty, legal and regulatory risks. They explicitly use historical data, pool/originator characteristics and macroeconomic conditions in determining default and recovery assumptions. See [S&P Global Ratings — Methodology for Rating SME Securitizations, effective 5 November 2026](https://spratings.spglobal.com/ratings/en/regulatory/article/-/view/type/HTML/id/3654980).

### Regulatory and reporting implications

**EU.** Regulation (EU) 2017/2402 establishes obligations including institutional-investor due diligence, ongoing risk retention (normally at least 5% under Article 6, subject to the regulation's detailed methods and exceptions), and transparency under Article 7. The model should help organize source data and transaction analytics; it must not certify due diligence, retention compliance or STS status. ESMA's disclosure framework includes underlying-exposure templates by asset type and separate investor-report templates for non-ABCP and ABCP transactions, covering transaction structure, tests/triggers and cash flows. Map required fields to source schemas and template versions rather than hard-code one universal reporting file. Primary sources: [EUR-Lex — Regulation (EU) 2017/2402](https://eur-lex.europa.eu/legal-content/en/ALL/?uri=celex%3A32017R2402) and [ESMA — Securitisation disclosure requirements and templates](https://www.esma.europa.eu/esmas-activities/markets-and-infrastructure/securitisation).

**UK.** The FCA's 25 November 2026 PS26/25 describes near-final reforms to the UK framework. The FCA says due-diligence changes are intended from 1 January 2027, while the majority of SECN changes are expected from 25 May 2027 after the relevant Treasury amendments; the retained templates on the policy page are not yet in force. As of this research date (8 December 2026), the product should keep the current rule version distinct from announced future requirements and date every rule/template mapping. The FCA's current page also links the separate PRA statement. Sources: [FCA — PS26/25](https://www.fca.org.uk/publications/policy-statements/ps26-25-rules-reforming-uk-securitisation-framework) and [FCA — Securitisation](https://www.fca.org.uk/markets/securitisation).

**Basel.** Basel CRE 40.83–40.86 says payment priorities in all circumstances should be clear and enforceable; triggers and their consequences should be disclosed; following relevant performance/default/acceleration events repayment should follow sequential tranche seniority; and investors should have the liability cash-flow model or enough information to model the waterfall. CRE 40.84 also highlights revolving/replenishment-period early-amortisation or termination events. These provisions support a document-driven rule graph, explicit trigger headroom/breach state, and period-level investor cash-flow outputs, but they do not turn the application into a regulatory capital calculator. Source: [BIS — Basel Framework, Securitisation: general provisions](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/40/inforce/2023-01-01/published/2020-11-26).

**US.** Regulation AB's definitions for ABS informational and computational material explicitly include tranche seniority and payment priorities, class-level coupon, price, yield, weighted average life and credit enhancement, collateral-pool facts, and class cash-flow/sensitivity results under specified prepayment, interest-rate, loss and default assumptions. This is a useful output and disclosure checklist, not a statement that the model itself makes a securities-law filing or legal determination. Source: [17 CFR Part 229, Regulation AB, Item 1101](https://www.govinfo.gov/content/pkg/CFR-2025-title17-vol3/xhtml/CFR-2025-title17-vol3-part229.html).

**Model governance.** The US banking agencies' revised SR 26-2 guidance (17 April 2026) supersedes SR 11-7 and emphasizes risk-based model-risk practices proportionate to a model's risk profile and use, with ongoing monitoring and outcome analysis where appropriate. The calculation component, empirical pool model, external data provider, rating-agency scenario and AI document-extraction assistant should therefore be governed as distinct model/tool components, each with its own purpose, limitations, validation and approval. Source: [Federal Reserve — SR 26-2](https://www.federalreserve.gov/supervisionreg/srletters/SR2602.htm).

## Refined product requirements and acceptance gates

The earlier broad workflow is a long-term target. For implementation, separate the deliverables into three explicit capability tiers.

### Tier 1 — deterministic contractual cash-flow engine

Required before any result is described as a calculated transaction waterfall:
- Parse and validate a dated collateral schedule or declared projection without silently converting missing observations to zero.
- Model the declared deal's exact payment frequency, conventions, account balances, fees, tranche priority and shortfall rules.
- Encode only transaction-document-approved waterfall rules, including pre-trigger and post-trigger behavior, thresholds, cure periods and effective dates.
- Keep pool cash, principal, interest, recoveries, reserve draw/release and external facility/hedge cash distinct.
- Reconcile every account and the complete transaction at each payment date and across the life of the deal.
- Export reproducible inputs, source manifest, model/declaration version, output identity and all period-level calculations.
- Independently validate all supported rule variants with hand-worked and independently implemented reference cases.

### Tier 2 — empirically supported collateral and scenario analysis

Before describing default/recovery/prepayment outputs as forecasts or credit analysis:
- Define asset-class-specific default, delinquency, prepayment, recovery and dilution definitions.
- Demonstrate rights to use historical static-pool/vintage and servicing data; retain as-of timestamps, data lineage, cohort definitions, missingness and mapping rules.
- Test representativeness, selection bias, survivorship, vintage effects, macroeconomic sensitivity and relevant concentration dimensions.
- Estimate or otherwise justify assumptions on a separate validation sample; report error, bias, calibration, uncertainty and stability by segment/vintage.
- Model correlated and concentrated risk when material; state where the model assumes independence or applies deterministic aggregate overlays.
- Backtest realised collections and losses, compare forecast vs actual, and define monitoring and recalibration triggers.
- Clearly separate a deterministic stress overlay from probability-weighted, historically calibrated or agency rating-level assumptions.

### Tier 3 — legal, operational and regulatory decision support

Before presenting a transaction as ready for issuance, investment or regulatory use:
- Map executed transaction documents to an independently reviewed, version-controlled waterfall, accounts, trigger and cure schedule.
- Maintain legal true-sale/bankruptcy-remoteness, perfection, tax, accounting, servicing, counterparty and risk-retention checks as distinct evidence artifacts with named professional owners.
- Support jurisdiction-specific disclosure data mappings and effective dates; validate against official template releases and transaction reporting requirements.
- Test operational continuity, commingling exposure, servicer advances/replacements, trustee and account-bank dependencies, hedges, liquidity facilities and counterparty replacement.
- Use maker-checker approval for legal term extraction, assumption overrides, waterfall changes, report publication and any deployment.
- Preserve complete audit trail and a human-readable explanation for each rule, data source, override and output.

### Prioritized implementation sequence

1. **Close the integration gate:** create a distinct registry/declaration contract for explicit-schedule execution and investor pricing, then wire S01 API/runtime routing and S05 user-facing availability. Keep stress-only declaration unchanged; do not silently broaden it.
2. **Make the supported waterfall document-driven:** introduce a schema for separate interest/principal priorities, accounts, trigger conditions, cure/effective dates and post-enforcement rules. Add rule graph rendering from the same immutable configuration.
3. **Resolve current owner design questions:** especially fee-arrears priority versus residual distribution, definitions of legal final maturity and timely/ultimate interest, and exact OC/IC/cumulative-loss denominator conventions.
4. **Build asset-class adapters:** start with cash ABS/RMBS and explicit loan-tape/aggregate mappings; do not label a single constant-rate pool projection as general-purpose loan-level modelling.
5. **Add data rights, credit calibration and surveillance:** only after historical dataset provenance and permitted uses are established, with independent holdout evaluation.
6. **Add jurisdiction-aware reporting and operational risk modules:** version templates and rules by jurisdiction and effective date; never show regulatory approval as inferred from numeric outputs.

### Acceptance matrix

| Area | Minimum pass condition | Evidence artifact |
|---|---|---|
| Pool validation | Dates, units, missing data, balance identities and recovery timing validated | Versioned schema, rejection fixtures, data-quality report |
| Waterfall | Independently reconciled every-period account and tranche cash | Hand-worked examples and independent exact reference |
| Triggers | Equality, breach, cure, repeat breach and post-trigger transition tested | Boundary fixtures and trigger transition matrix |
| Reserves and enhancement | Account roll-forward, availability, subordination and release reconciled | Period ledger and independent calculation |
| WAL and yield | Principal-weighted WAL distinguished from price-dependent dated IRR | Hand-calculated dated cash-flow cases and explicit missing-state tests |
| Stress | Shock provenance, variables, dependence assumptions and scope explicit | Frozen scenario protocol and run manifest |
| Collateral prediction | Out-of-time realised performance and calibrated uncertainty reported | Holdout/backtest report, segment-level diagnostics |
| Legal/regulatory | Rule/template mapping reviewed by jurisdiction experts | Dated legal source register, signed control evidence |
| AI assistance | Extracted terms always source-cited, reviewable and non-executable until approved | Clause-to-rule audit log and approval tests |
| Product use | API/runtime, data rights, privacy, proof/assurance and deployment gates passed separately | Registry declaration and service/UI integration evidence |

### Sources and date discipline

The primary references linked in the sections above were checked on 8 December 2026. Regulatory source pages and future effective dates should be rechecked when a deal is configured; a policy statement, consultation, near-final rule, or template preview is not equivalent to an effective binding requirement. Rating-agency criteria describe those agencies' own analytical approaches; they do not establish a GeFi rating methodology or imply endorsement.

Additional implementation evidence in this repository:
- [GF-M50 stress/conservation study](../platform/evaluation/GFM50-STRESS-CONSERVATION.md)
- [Explicit-schedule waterfall evaluation](../platform/docs/financial/securitization-waterfall-evaluation.md)
- [GF-M50 numerical handoff](../platform/services/quant-engine/SECURITIZATION-HANDOFF.md)
- [Declared stress contract](../platform/services/quant-engine/declarations/securitization-stress-1.1.0.json)
- [GF-M50-SC frozen protocol](../platform/evaluation/protocols/gfm50-stress-conservation-v1.json)
- [GF-M50-WF frozen protocol](../platform/evaluation/protocols/gfm50-waterfall-v1.json)
- [Quant-engine hand-calculated test fixtures](../platform/services/quant-engine/tests/securitization-fixtures.json)

## Recommended implementation architecture

Keep the calculation engine deterministic and separate from the AI explanation layer:

- **Canonical deal object:** versioned collateral, liability, account, waterfall, trigger, hedge, and assumption schemas with explicit units, currencies, dates, and conventions.
- **Calculation core:** deterministic period engine with explicit event ordering (collections, defaults, recoveries, fees, interest, principal, tests, triggers, closing balances). Avoid hidden state and implicit spreadsheet-like circularity.
- **Scenario service:** immutable scenario definitions and reproducible run manifests; parallelise independent scenarios without changing numerical results.
- **Data ingestion:** schema validation, data-quality diagnostics, mapping templates, secure handling of loan-level PII, and provenance for every imported field.
- **AI copilot:** assist with term-sheet/prospectus extraction, map clauses to candidate waterfall rules, explain drivers and anomalies, and draft scenario commentary. Require human confirmation for extracted legal terms and never let an LLM silently modify executable rules or numerical outputs.
- **Auditability:** persist input hashes, source documents, assumptions, model/version identifiers, scenario IDs, user overrides, approval events, and output hashes. Make a run reproducible from its manifest.
- **Exports:** period-level cash flows and transparent assumptions in CSV/XLSX plus an IC/investor summary; do not export only aggregate headline metrics.

## Product roadmap

**Phase 1 — Core cash ABS/RMBS:** loan tape ingestion, aggregate pool mode, amortisation/default/prepayment/recovery engine, multi-tranche liabilities, configurable interest/principal waterfalls, reserve accounts, sequential/pro-rata rules, base/stress scenarios, tranche cash flows, and validation fixtures.

**Phase 2 — Deal realism:** revolving periods, eligibility and concentration tests, OC/IC triggers, early amortisation, liquidity facilities, swaps, servicer disruption, trigger cure logic, vintage backtesting, and trustee-report reconciliation.

**Phase 3 — Advanced structures:** CMBS balloon/refinance and property cash-flow modules; CLO portfolio loss distribution, reinvestment and trading tests; synthetic/hybrid credit-event and counterparty modules; jurisdiction-specific regulatory reporting support.

**Phase 4 — AI-assisted deal intelligence:** document ingestion with clause-level citations, proposed waterfall configuration, anomaly detection, assumption benchmarking, natural-language scenario creation, and explainable report generation under maker-checker controls.

## Important limitations

- A model result is only as reliable as the collateral data, transaction-document interpretation, assumptions, and implementation.
- Rating-level stresses are agency- and asset-class-specific. The model must not claim to reproduce S&P, Moody's, Fitch, DBRS, or any regulator's proprietary model or assign a credit rating.
- Legal true-sale, bankruptcy remoteness, tax, accounting, risk retention, disclosure, and regulatory capital conclusions require qualified professional review.
- Historical performance is not a guarantee of future results. Scenario outputs are conditional estimates, not forecasts or promises.
- Do not publish performance, accuracy, rating, or latency metrics until independently measured and validated.

## Research references

- [Basel Committee — Basel Framework, Securitisation: general provisions (CRE 40)](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/40/inforce/2023-01-01/published/2020-11-26)
- [ESMA — Securitisation and STS framework](https://www.esma.europa.eu/esmas-activities/markets-and-infrastructure/securitisation)
- [European Commission — Securitisation framework and June 2025 reform proposal](https://finance.ec.europa.eu/financial-markets/financial-markets-policy/securities-markets/securitisation_en)
- [S&P Global Ratings — ABS methodology for SME securitisations, effective 5 November 2026](https://spratings.spglobal.com/ratings/en/regulatory/article/-/view/type/HTML/id/3654980)
- [Fitch Ratings — Multi Asset Cash Flow Model summary, 1 July 2025](https://assets.ctfassets.net/03fbs7oah13w/Jbz18UvEcHthH5qHgP2Oy/1afdf4eadf3bb272af6813cec477bdc2/MSD_20250701_1801-I.docx)
- [Moody's Ratings — Structured finance structural analysis and liability modelling (illustrative published methodology)](https://ratings.moodys.com/api/rmc-documents/423772)
- [Federal Reserve — Interagency Guidance on Asset-Securitization Activities](https://www.federalreserve.gov/frrs/guidance/interagency-guidance-on-asset-securitization-activities.htm)
