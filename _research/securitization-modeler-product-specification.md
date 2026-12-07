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
