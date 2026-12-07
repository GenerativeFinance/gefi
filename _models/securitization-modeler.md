---
title: Securitization Modeler
slug: securitization-modeler
category: Structured Finance
featured: false
risk: high
maturity: Beta
federated: false
price: 499
jurisdictions: [US, UK, EU]
lead: Model collateral performance, tranche cash flows, credit enhancement and transaction triggers across structured-credit scenarios — with assumptions and payment priorities made explicit.
metrics:
  - { label: "Core analysis", value: "Pool + tranche cash flows" }
  - { label: "Risk measures", value: "WAL, loss and enhancement" }
  - { label: "Structure", value: "Document-defined waterfall" }
  - { label: "Scenario design", value: "Default, recovery and prepay" }
analytics: false
---

## What it is

The Securitization Modeler is designed to analyse how the performance of an underlying asset pool translates into cash flows, losses and risk across the liabilities issued against that pool. It connects three layers that should never be analysed in isolation:

1. **Collateral performance** — scheduled collections, delinquency, default, prepayment, recoveries and any replenishment of the pool.
2. **Transaction mechanics** — fees, reserves, liquidity support, hedges, credit enhancement, triggers and the contractual priority of payments.
3. **Investor outcomes** — principal and interest by tranche, weighted average life (WAL), yield and loss allocation under base and stressed assumptions.

The central question is not simply whether the pool generates enough cash in aggregate. It is whether cash is available at the right time, in the right currency and in the right order to meet each contractual obligation after the transaction's tests and triggers have been applied.

A securitisation normally uses a bankruptcy-remote special-purpose issuer to acquire or receive an interest in a pool of financial assets and fund that position by issuing securities. In a traditional structure, cash collections from the pool service the securities. In a synthetic structure, credit risk is transferred through funded or unfunded protection while the underlying assets may remain on the originator's balance sheet. These structures require different legal, cash-flow and risk-transfer treatments; they should not be forced into one generic template. See the [Basel securitisation framework](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/40/inforce/2023-01-01/published/2020-11-26).

## Transaction types and collateral

The modelling framework is intended for cash securitisations backed by:

- **Residential mortgage-backed securities (RMBS):** borrower amortisation, interest resets, arrears, foreclosure, property liquidation, recovery timing and prepayment.
- **Commercial mortgage-backed securities (CMBS):** balloon maturities, refinance risk, property cash flow, debt-service coverage, loan extensions, special servicing and liquidation proceeds.
- **Auto ABS and equipment / consumer-loan ABS:** amortising receivables, seasoning, delinquency roll rates, repossession, recoveries, rebates and prepayment.
- **Credit-card and other revolving receivables:** payment rates, yield, charge-offs, dilution, purchase rates, replenishment eligibility and early-amortisation events.
- **CLOs and corporate-loan securitisations:** loan-level defaults and recoveries, trading / reinvestment periods, collateral quality tests, concentration limits, interest-coverage and overcollateralisation tests, and manager trading assumptions.
- **Trade receivables and other esoteric pools:** dilution, obligor concentration, eligibility, dispute / set-off exposure, commingling and servicer risk.

The collateral engine must be asset-class aware. A mortgage prepayment curve, a credit-card payment rate and a CLO loan default assumption are not interchangeable inputs. Where the available data is aggregated rather than loan-level, the model should disclose the lost granularity and the limitations this creates for concentration, tail-loss and trigger analysis.

## Collateral cash-flow engine

A defensible pool projection starts with contractual cash flows and then applies explicit behavioural and credit assumptions. The principal components are:

- **Scheduled collections:** opening balance, contractual principal, coupon, payment frequency, amortisation type, maturity and index / margin conventions.
- **Delinquency and default:** delinquency buckets, cure and roll rates, default timing, default definition, charge-off policy and default timing conventions. Delinquency, default and write-off should remain distinct states.
- **Loss and recovery:** gross loss, recovery rate / severity, recovery lag, liquidation costs, recoveries received after charge-off and the treatment of recoveries after the legal final maturity.
- **Prepayment:** CPR / SMM or an asset-class-specific payment-rate curve, seasoning, burnout, refinancing incentives, borrower characteristics and rate scenarios. Default and prepayment must be modelled as competing outcomes where appropriate: an exposure that prepays is no longer exposed to a later default.
- **Revolving and replenishment periods:** new-purchase assumptions, eligibility tests, concentration limits, replenishment stop events and early amortisation triggers.
- **Other cash movements:** fees, servicing advances, principal collections, recoveries, dilution, repurchases, substitutions and permitted investments of available funds.

Every assumption should carry a definition, unit, observation window, source, effective date and scenario identifier. For example, a stated annualised default rate must not silently be interpreted as a cumulative lifetime default percentage. A CPR assumption should be converted to the period-level prepayment rate using a documented convention. Recovery severity must be separated from recovery timing.

## Liability structure and payment waterfall

The liability model should represent each class separately, including original and current balance, coupon or reference-rate margin, payment frequency, legal final maturity, seniority, amortisation type, interest deferral terms and any payment-in-kind provisions.

The waterfall is a contractual algorithm, not merely a chart. It should be built from the transaction documents and support distinct interest and principal priorities where the documents provide for them. Depending on the deal, the sequence may include:

1. Taxes, trustee, account-bank and senior transaction expenses.
2. Servicing, administration and other senior fees.
3. Hedge payments and liquidity-facility amounts, according to their documented ranking.
4. Senior note interest, followed by mezzanine and junior interest.
5. Reserve-account funding or replenishment and other required credit-enhancement steps.
6. Principal allocation — sequential, pro-rata or another expressly documented method.
7. Deferred interest, subordinated amounts and residual distributions, in their contractual order.

The sequence above is illustrative, not a universal priority. Each deal must be configured to its executed documents, including separate interest and principal waterfalls, payment-date conventions, shortfall carry-forward, account mechanics, permitted investments, fees, cure periods and event-of-default provisions.

### Triggers and structural switches

A trigger can change the waterfall discontinuously. The model should therefore record the metric, threshold, test date, observation period, cure mechanism, breach status and the consequences specified by the transaction documents.

Relevant tests can include:

- Delinquency, cumulative default and cumulative net-loss triggers.
- Excess-spread or revenue-deficiency tests.
- Overcollateralisation (OC) and interest-coverage (IC) tests.
- Reserve-floor and liquidity tests.
- Collateral quality, concentration and eligibility tests.
- Servicer / originator events, insolvency events and other early-amortisation or event-of-default triggers.

When a trigger trips, the model should switch to the prescribed post-trigger priority — for example, diverting cash from junior payments to senior principal or ending a revolving period. It should show the pre-trigger and post-trigger allocation, the reason for the switch and whether the trigger can cure. Basel CRE 40.83–40.86 specifically emphasises defined payment priorities, observability of triggers, early-amortisation provisions, sequential repayment after relevant events and the availability of liability cash-flow information for investors.

## Credit enhancement and tranche risk

Credit enhancement absorbs or reallocates losses and can be structural, cash-flow based or provided by a third party. The model should distinguish at least:

- **Subordination:** junior liabilities absorb losses before senior liabilities.
- **Overcollateralisation:** collateral principal exceeds the relevant note balance.
- **Excess spread:** asset income remaining after senior expenses, funding costs and other contractual payments.
- **Reserve accounts:** funded cash or permitted investments available under specified draw and replenishment rules.
- **External support:** guarantees, letters of credit, liquidity facilities and other support, with provider, limits, conditions and counterparty risk represented separately.

For each tranche, useful measures include attachment and detachment points, current subordination, current and target OC, reserve coverage, excess-spread contribution, cumulative loss allocation, expected principal shortfall and break-even collateral loss / default assumptions. Credit enhancement is time-varying: amortisation, replenishment, losses, reserve draws and trigger diversions can change the protection available to a tranche.

Credit protection should not be confused with liquidity support. A facility that bridges a timing mismatch may not absorb ultimate credit losses. Likewise, a swap may mitigate rate or currency mismatch without protecting against collateral defaults.

## Investor analytics and reporting

A transaction analysis should produce period-by-period pool and liability cash flows, with a reconciliation from asset collections to every use of funds. Tranche-level outputs should include:

- Principal, interest, fees, shortfalls and outstanding balance by payment date.
- **WAL:** the principal-weighted average time to repayment, calculated from projected principal distributions.
- Weighted average maturity, expected maturity and legal final maturity.
- Yield / IRR and spread measures under explicitly stated price, coupon, discount-rate and timing conventions.
- Expected and stressed loss, loss timing, principal impairment and break-even assumptions.
- Credit-enhancement and coverage-test headroom, including distance to each trigger.
- Sensitivities to prepayment, default, recovery, rates, spreads, collateral value, servicing disruption and counterparty assumptions.

WAL is not a credit-loss measure. Faster prepayment generally shortens principal life, but its effect on investor return depends on purchase price, coupon and reinvestment assumptions. Slower prepayment can extend exposure and create extension risk. Yield and IRR must therefore be calculated from the full projected tranche cash flows rather than inferred from WAL.

Investor reporting should make it possible to reconcile the latest collateral performance, transaction accounts, trigger tests and note balances to the model. The Basel framework calls for standardised investor reporting and timely pool information; the EU framework specifies recurring underlying-exposure and investor reporting, including information on trigger events and transaction cash flows.

## Scenario analysis

A single "downside" case is not sufficient. The model should support controlled, named scenarios and one-factor sensitivities, including:

- Default-rate and loss-severity shocks, with alternative default timing.
- Recovery-rate and recovery-lag shocks.
- Faster and slower prepayment, including rate-driven extension and contraction.
- Interest-rate, basis, spread and foreign-exchange shocks.
- Collateral-value / refinance shocks for mortgage pools.
- Servicer disruption, commingling, liquidity-facility draw and counterparty downgrade / replacement.
- Trigger breach, revolving-period termination, sequential amortisation and event-of-default cases.
- Combined stresses and reverse stresses that identify the assumptions under which a tranche first suffers interest shortfall or principal loss.

Scenario results should preserve dependencies and timing where the data supports them. Applying every shock independently and then adding the outcomes can materially misstate the result when default, prepayment, recovery and macroeconomic conditions interact. If Monte Carlo or other stochastic methods are used, distributions, dependence assumptions, calibration windows, random seeds and convergence diagnostics should be disclosed. A deterministic scenario is not a probability forecast.

## Data quality, controls and reproducibility

Pool data should be validated before modelling. Minimum controls include schema and type checks, unique-loan / receivable identifiers, duplicate detection, valid dates and currencies, balance and payment reconciliation, permitted-value checks, missing-data flags, eligibility tests and reconciliation of the uploaded tape to the transaction's reported collateral balance. Material exclusions and transformations should be visible rather than silently repaired.

Each run should preserve the source-data snapshot or its cryptographic fingerprint, transaction-document version, model version, assumption set, scenario, calculation timestamp, user and output. Runs should be reproducible. Overrides should record who changed the input, why, the previous and new values, approval status and the effect on outputs. Independent validation should cover conceptual soundness, implementation verification, sensitivity and outcomes analysis, benchmarking, limitations and ongoing monitoring. These are consistent with the Federal Reserve's 2026 interagency [Supervisory Guidance on Model Risk Management](https://www.federalreserve.gov/frrs/guidance/supervisory-guidance-on-model-risk-management.htm).

## Regulatory context: US, UK and EU

The jurisdictions below are reference frameworks for configuring analysis and reporting. Selecting a jurisdiction does not make a transaction compliant, certify STS status, calculate regulatory capital or replace legal, accounting, tax or supervisory advice.

### European Union

Regulation (EU) 2017/2402 establishes the EU securitisation framework. Article 6 addresses ongoing retention of a material net economic interest (generally at least 5%, subject to the regulation's detailed rules); Article 7 sets transparency and disclosure obligations; and Articles 18–22 govern the STS framework for relevant transactions. ESMA publishes disclosure technical standards and templates covering collateral types including residential and commercial real estate, corporate, auto, consumer, credit-card, leasing, esoteric and ABCP exposures, as well as investor reports and significant-event information. The model should map data fields and report outputs to the applicable template version rather than hard-code a single permanent schema.

Sources: [EU Securitisation Regulation 2017/2402](https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32017R2402) · [ESMA securitisation disclosure requirements and templates](https://www.esma.europa.eu/esmas-activities/markets-and-infrastructure/securitisation).

### United Kingdom

The UK framework is established by the Securitisation Regulations 2024 and the FCA / PRA rulebooks, with the main new regime taking effect on 1 November 2024. FCA SECN 4.2 requires institutional investors to assess both the underlying exposures and structural features such as payment priorities, triggers, credit and liquidity enhancements, market-value triggers and transaction-specific default definitions.

The FCA published PS26/25 on 25 November 2026 with near-final reforms. As of 7 December 2026, the FCA states that due-diligence changes are expected from 1 January 2027 and that most SECN changes and revised templates are expected from 25 May 2027, subject to the required legislative steps. These dates and templates must be versioned and rechecked before implementation; the future templates are not yet in force.

Sources: [Securitisation Regulations 2024](https://www.legislation.gov.uk/uksi/2024/102/contents) · [FCA Handbook SECN 4.2](https://handbook.fca.org.uk/handbook/secn4/secn4s2) · [FCA PS26/25](https://www.fca.org.uk/publications/policy-statements/ps26-25-rules-reforming-uk-securitisation-framework).

### United States

Regulation AB governs specified ABS disclosure and reporting under the Securities Act and Exchange Act. For covered registered transactions, Item 1111 and Schedule AL require asset-level disclosures for specified collateral types, including residential and commercial mortgages, auto loans and leases, debt securities and certain resecuritisations. Disclosure requirements include pool composition and performance, delinquency and loss definitions, and asset-level characteristics. The model should support controlled mapping and export of relevant data; it should not represent an analytical output as a completed SEC filing.

The SEC's 2025 RMBS disclosure concept release is a proposal for comment, not a final rule. Regulatory mappings should distinguish enacted requirements, current staff guidance and proposals.

Sources: [17 CFR Part 229 — Regulation AB](https://www.govinfo.gov/content/pkg/CFR-2024-title17-vol3/pdf/CFR-2024-title17-vol3-part229.pdf) · [SEC Regulation AB interpretations](https://www.sec.gov/files/divisions/corpfin/guidance/regulation-ab-interps.htm) · [SEC 2025 RMBS disclosure concept release](https://www.sec.gov/rules-regulations/2025/09/s7-2025-04).

### Basel prudential framework

Basel CRE 40 distinguishes traditional and synthetic securitisations and sets out criteria for structural features, payment priorities, triggers, reporting and investor due diligence. CRE 40.83–40.86 is particularly relevant to waterfall modelling and investor cash-flow analysis. Basel is a global prudential standard implemented through local rules; a transaction cash-flow model is not, by itself, a Basel securitisation capital calculator. Regulatory capital treatment requires a separate exposure-classification, due-diligence and jurisdiction-specific capital methodology.

Source: [Basel Framework — CRE 40, Securitisation: General Provisions](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/40/inforce/2023-01-01/published/2020-11-26).

## Model maturity and limitations

This catalogue entry describes the intended analytical scope of a **Beta** model. The repository currently has no configured live API endpoint for this model; any seeded preview or illustrative figures must not be presented as a live transaction calculation. Production use requires a validated calculation engine, deal-specific waterfall configuration, tested collateral and liability data mappings, independent model validation, and controlled regulatory-template versioning.

The model is decision support, not a rating, legal opinion, audit opinion, assurance of payment, investment recommendation or certification of regulatory compliance. Results depend on data quality, contractual interpretation, scenario design and assumptions. Users remain responsible for reviewing transaction documents, confirming legal enforceability, validating model outputs and obtaining specialist advice where required.

## Pricing

**Enterprise** tier, at **$499/month**.
