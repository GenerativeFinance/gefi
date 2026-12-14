# RE Acquisition Underwriter — product and quantitative research

**Model:** GF-M46 · `model-re-acquisition-underwriter`  
**Catalogue route:** `/explore/models/re-acquisition-underwriter`  
**Research date:** 7 December 2026  
**Repository:** `GenerativeFinance/gefi`  
**Purpose:** Define an evidence-backed product, financial-methodology, data, risk and validation roadmap for a real-estate acquisition underwriting model. This is a research and product specification, not a valuation, lending decision, legal opinion or investment recommendation.

## 1. Executive assessment

RE Acquisition Underwriter should be positioned as a **property-acquisition scenario and investor-return analysis tool**, not as an autonomous lender, certified appraiser, market-price predictor or investment recommender.

The current quantitative producer, `gefi_quant.real_estate.underwrite_acquisition` (version `re-underwriting-1.0.0`), already provides a useful deterministic core:

- explicit annual rent-roll lines, occupancy and concessions;
- property operating expenses, other income and capital expenditure;
- acquisition costs, initial equity, reserves and debt facilities;
- NOI, entry cap rate, DSCR, break-even occupancy and operating cash-on-cash;
- debt cash flows, funding shortfalls, distributions and outstanding debt/arrears;
- an exit based on next-year NOI and an explicit exit cap, selling costs and exit-cap sensitivities;
- dated property and investor cash flows and IRRs, with unavailable results when the scenario is not funded.

The implementation is deliberately strict: canonical integer minor-unit money, explicit currency/precision, half-even rounding, exact rational ratios, explicit policy identifiers and controlled input errors. Those are strengths and should be preserved.

**The main product gap is breadth and evidence, not arithmetic.** The current engine does not connect to authorised comparable transactions, does not produce a market-derived rent or cap-rate opinion, and does not estimate predictive accuracy. Its handoff explicitly says comparable coverage and predictive accuracy are unavailable. It also excludes promote/waterfall economics and tax policy, requires adjacent 365-day periods, and models explicit inputs rather than learning or forecasting them.

The public-facing model narrative should not imply that live federated comps are already included. Describe that capability as planned/conditional on partner onboarding until the data pipeline, permissions, coverage metrics and production service exist.

## 2. Product definition and intended users

### Primary use case

Screen and underwrite a proposed acquisition of an income-producing property using documented operating inputs, explicit financing terms and transparent downside scenarios. The output should help an analyst answer:

1. What is the current and normalised operating income?
2. What price and capital structure are supportable under the stated assumptions?
3. How much equity and liquidity are required at close and during the hold?
4. How do property-level and investor-level returns differ?
5. Which operating, financing and exit assumptions drive the result?
6. What information remains unverified and could change the decision?

### Users

- **Acquisition analyst / asset manager:** builds and reconciles the property case.
- **Investment manager / investment committee:** reviews returns, downside cases, evidence quality and unresolved diligence.
- **Capital partner / investor:** reviews investor cash flows, equity needs and distribution assumptions.
- **Credit / debt analyst:** reviews DSCR, debt yield, LTV, maturities and refinancing risk. The tool is not a lender approval engine.
- **Data partner:** contributes permitted, de-identified or appropriately licensed comparable evidence.

### Asset scope

Initial scope should be explicit: income-producing commercial and multifamily assets, with property type and jurisdiction recorded for every case. Do not silently apply one set of assumptions across multifamily, office, industrial, retail, hotel, student housing, self-storage, healthcare or special-purpose property. Each property type needs its own operating and leasing assumptions, data coverage and validation.

Owner-occupied property, development, land, construction, single-family rental and portfolio acquisitions should be separately identified as out of scope or handled by dedicated models until validated.

## 3. Underwriting workflow

The model should support a staged process rather than treating an offering memorandum as verified truth.

### Stage A — intake and screening

Capture:
- deal ID, source, broker/seller, analyst, valuation date and decision deadline;
- property address and geospatial identifier, jurisdiction, asset type, units/area and occupancy;
- asking price, proposed price, transaction structure and acquisition timetable;
- the investor's written buy box (market, property type, size, price, yield/return constraints and exclusions);
- source documents, upload date, reporting period, currency and data-quality status.

Screening should distinguish broker-reported, seller-reported, third-party verified and analyst-entered figures. Preserve the original OM figures separately from the underwriter's reconciled figures.

### Stage B — document collection and reconciliation

Minimum financial package:
- current rent roll, ideally dated within 30 days of underwriting;
- signed leases, amendments, side letters, guarantees and material tenant correspondence;
- trailing-12-month operating statement (T12), general ledger and, where available, two to three years of historical statements;
- collections, arrears, bad debt, security deposits and tenant recoveries/CAM reconciliations;
- property tax bills and reassessment assumptions;
- insurance policies, premiums, claims/loss runs and renewal quotes;
- utilities, service contracts, management agreements and maintenance records;
- capital expenditure history, committed works and replacement reserves.

Reconcile rent-roll totals to lease contracts and reported collections; reconcile T12 to ledger and supporting invoices; identify cash/accrual differences and one-off items. Show every adjustment from reported NOI to underwritten NOI with amount, rationale, source, author and approval.

### Stage C — property, legal and market diligence

Track evidence and open issues rather than converting missing evidence into zero or a favourable default:
- title commitment, legal description, recorded easements/restrictions, survey and access;
- zoning, permitted use, occupancy permits, building/code compliance and pending applications;
- property-condition assessment, roof, structure, HVAC, elevators, life-safety and deferred maintenance;
- environmental assessment, recognised environmental conditions and required follow-up;
- flood, climate, wildfire, seismic and other location-specific exposure where material;
- insurance availability, exclusions, deductibles and replacement-cost basis;
- lease estoppels/SNDAs where relevant, tenant concentration and tenant credit;
- litigation, tax disputes, special assessments, incentives and transfer/transaction taxes;
- third-party appraisal and valuation assumptions, including effective date and basis.

The diligence tracker should have owner, due date, status, severity, estimated cost, decision impact, source document and a disposition (resolved, accepted, priced, condition precedent or walk-away).

### Stage D — operating model

Build the operating statement from explicit line items:

`Potential rent - vacancy/credit loss - concessions + other income = effective gross income`

`Effective gross income - operating expenses = NOI`

Keep debt service, capital expenditure, depreciation, income tax and acquisition costs outside NOI. Capital reserves and recurring replacement expenditure should be displayed separately and consistently. Avoid double-counting reserves in both operating expenses and capex.

Model by period:
- contractual in-place rent and lease expiry;
- market rent by unit/space type, with comp source and date;
- vacancy, credit loss, collection loss, concessions and downtime;
- renewal probability, tenant retention, rent steps and new-lease rent;
- tenant improvements and leasing commissions;
- expense categories, recoveries, inflation and tax reassessment;
- maintenance, recurring reserves and immediate capex;
- seasonality and partial periods where relevant.

A simple aggregate annual rent roll is a reasonable first deterministic core, but it cannot represent lease-by-lease rollover, mark-to-market, weighted-average lease term (WALT), free rent, tenant improvements or leasing commissions. These should be explicit future model extensions, not assumed to exist today.

### Stage E — debt and equity structure

Capture each facility independently:
- lender/facility ID, seniority, commitment, drawn balance and availability;
- fixed/floating rate, index, floor, spread, reset schedule and day-count convention;
- amortisation, interest-only period, maturity, extension options and balloon;
- mandatory principal, cash sweep, reserve requirements and covenants;
- arrangement, exit, commitment, undrawn, servicing and prepayment fees;
- recourse, guarantees, collateral, cross-default/cross-collateralisation;
- hedges, caps/swaps, expiry and hedge replacement assumptions;
- refinancing date, proceeds, costs, new terms and funding gaps.

Size debt independently against lender constraints, where applicable:
- **LTV** = loan amount / value;
- **LTC** = loan amount / total project cost;
- **DSCR** = underwritten NOI / debt service for the defined period;
- **Debt yield** = underwritten NOI / loan amount;
- debt service under amortising and interest-only structures;
- refinance proceeds and debt paydown under stressed rates, NOI and exit value.

Do not hard-code universal DSCR, debt-yield or LTV thresholds. They vary with lender, asset type, market, leverage, cash-flow volatility and loan structure. Show the lender's configured policy and the binding sizing constraint. A property-level investment analysis and a lender's credit analysis share inputs but answer different questions.

### Stage F — valuation and returns

Provide separate valuation methods and label the basis:
- direct capitalisation of stabilised NOI;
- discounted cash flow (DCF) for non-stabilised or changing cash flows;
- sales comparison, with individual comparables and adjustments;
- cost approach where appropriate, typically supported by a qualified valuer.

For DCF, expose hold period, period cash flows, discount rate, terminal NOI, exit cap, sale costs and timing. Show entry and exit cap rates separately. Do not assume cap-rate compression or unchanged exit cap without a selectable, justified scenario.

Show, at minimum:
- in-place and underwritten NOI;
- entry cap rate and NOI / purchase price;
- gross and net acquisition basis, price per unit / area;
- unlevered property IRR, equity multiple and annual yield;
- investor levered IRR, equity multiple and cash-on-cash by year;
- equity contribution, distributions, refinance proceeds and exit proceeds;
- DSCR, debt yield, LTV and debt maturity profile;
- breakeven occupancy and funding gap;
- gross sale value, selling costs, debt payoff and net equity at exit.

The UI must state the precise definition, timing, currency and denominator for every metric. For example, the current engine's cash-on-cash is operating cash after capex, due mandatory service and due fees divided by initial equity; it excludes new borrowing and exit proceeds. Its DSCR uses NOI divided by due mandatory interest and principal. Those definitions should not be relabelled as generic market conventions without explanation.

### Stage G — decision and IC package

Generate a reviewable acquisition pack:
- investment thesis and proposed price;
- source-to-underwritten NOI bridge;
- property and investor return tables;
- sources and uses / capitalisation;
- debt sizing and maturity schedule;
- base, upside, downside and severe-but-plausible cases;
- cap-rate, rent, vacancy, expense, interest-rate and exit sensitivities;
- key risks, mitigants and unresolved diligence;
- assumptions register, source citations, model version and run timestamp;
- recommendation status (advance, reprice, conditional, decline) with human author and approval.

The model must not autonomously submit an offer, approve credit, or represent an indicative calculation as a formal valuation.

## 4. Metric definitions and calculation controls

| Metric | Recommended definition | Important control |
|---|---|---|
| Potential gross rent | Sum of contractual/market rent before vacancy and concessions | Identify contract vs market; no double counting |
| Effective gross income | Collected/underwritten rental income after vacancy, credit loss and concessions, plus other income | Separate cash collected from accrual revenue |
| NOI | Effective gross income less property operating expenses | Excludes debt, capex and income tax |
| Entry cap rate | Stabilised or clearly labelled in-place NOI / purchase price | State numerator basis; never mix in-place and pro forma |
| LTV | Loan balance / independently supported value | Record valuation basis/date |
| LTC | Loan / total project cost | Define included costs |
| DSCR | NOI / period debt service | Define debt service and NOI convention |
| Debt yield | NOI / loan balance | State senior-only or total debt |
| Cash-on-cash | Annual distributable operating cash / invested equity | Exclude sale/refi proceeds unless separately labelled |
| Equity multiple | Total investor cash returned / total investor equity contributed | State gross/net and timing |
| IRR | Annualised rate solving dated cash-flow NPV = 0 | State ACT/365F or selected day count; flag multiple/no roots |
| Exit value | Next-period/forward NOI / exit cap rate | Explicit forward NOI and cap source |
| Breakeven occupancy | Occupancy at which defined cash flow or debt service is covered | Distinguish operating breakeven from debt-service breakeven |

### Calculation and data-quality rules

- Continue using integer minor-unit money and explicit currency/precision. Never use binary floating point for posted money.
- Keep exact rational arithmetic for ratios where feasible; define rounding at the point of posting.
- Missing is not zero. Return tagged `undefined`, `unavailable`, `not_applicable` or controlled rejection with reason.
- Keep source-reported, analyst-adjusted and model-derived values separate.
- Record units, period start/end, timezone where relevant, valuation date and source vintage.
- Preserve all assumptions and input snapshots with immutable run IDs and hashes.
- Never report a successful investor IRR when acquisition, operating or exit funding is insufficient.
- Do not silently floor a negative exit-equity requirement to zero; show the funding gap.
- Keep NOI invariant to financing-only changes.
- Keep all exit-cap sensitivities on an otherwise identical cash/debt path.
- Avoid annual-period approximations for loans with intra-period resets, maturity or refinancing events; split periods at material event dates.

## 5. Stress testing and scenario design

A minimum sensitivity suite should include:
1. exit cap rate (widen and tighten);
2. market rent and rent growth;
3. vacancy, collection loss and downtime;
4. operating expense inflation and property-tax reassessment;
5. insurance premium and deductible changes;
6. immediate capex and recurring reserves;
7. interest-rate/index and spread shocks;
8. refinancing proceeds, debt yield, DSCR and maturity timing;
9. sale price, selling costs and hold-period extension;
10. tenant default, major tenant rollover and concentration shock.

Use scenarios rather than presenting arbitrary single-point assumptions as forecasts. Show the impact on NOI, DSCR, debt yield, funding requirement, property IRR and investor IRR. Include combined downside cases because adverse assumptions are often correlated (for example, higher cap rates, weaker rents, higher insurance and tighter refinancing availability).

The OCC's refinance-risk guidance specifically identifies rate increases, tighter market terms, expense increases and falling collateral values as stress factors. It calls for transaction- and portfolio-level identification, measurement, monitoring and control of refinancing risk. The model should therefore include a refinance test at the actual maturity date, not merely a generic interest-rate slider.

## 6. Comparable transactions and federated market data

### Required comparable record

Each comp should carry:
- property/transaction ID (pseudonymous where needed);
- geospatial market/submarket, asset type and subtype;
- sale/contract/valuation date and status;
- price, currency, price per unit/area and transaction-cost treatment;
- occupancy, NOI basis, in-place/stabilised status and cap rate if evidenced;
- building age, quality, size, tenancy, WALT and material lease structure;
- financing/seller concessions where known;
- source, rights/consent, verification status and provenance;
- adjustments, reviewer and reason for inclusion/exclusion.

### Comparability controls

A comp is not comparable solely because it is in the same city. Score and disclose similarity across:
- micro-location and submarket;
- property type, class, quality and age;
- size and unit mix;
- occupancy and lease profile;
- sale date and market regime;
- NOI definition and stabilisation;
- transaction conditions and concessions.

Show the comp count, date range, dispersion, median and interquartile range, exclusions and coverage gaps. Provide the individual comp list to users only where contractual rights permit. Suppress small cohorts and prevent reconstruction of confidential transactions. Use a freshness policy and mark stale evidence.

### Federated learning/data-sharing guardrails

The marketing phrase "federated comps" must not imply that a federated-learning system automatically creates reliable transaction comps. A comparable-sales benchmark is a governed data product; federated learning is a separate method for training models across participants.

Before partner onboarding, define:
- legal basis and permitted purpose for every source;
- participant agreement, rights to share derived statistics and withdrawal handling;
- data minimisation, pseudonymisation and access boundaries;
- minimum cohort size, suppression, query-rate controls and leakage tests;
- data quality, duplicate detection, source reliability and conflict resolution;
- audit trail, retention, correction and provenance;
- whether values are raw observations, aggregated statistics or model outputs.

Until these controls and actual data coverage are live, return `comparableCoverage.status = unavailable` with an explicit reason. Do not manufacture comps or substitute broad city averages without labelling them.

## 7. Current implementation assessment (repository review)

Reviewed the current model page, producer, handoff, frozen reference study, GF-M46 protocol and Session 03 evidence.

| Area | Current evidence | Assessment |
|---|---|---|
| Core producer | `gefi_quant.real_estate.underwrite_acquisition` | Implemented deterministic annual acquisition scenario |
| Rent roll | Up to 1,000 explicit lines per period; occupancy PPM and concessions | Useful baseline; no lease-by-lease rollover engine |
| Operating economics | Effective rent + other income - property opex | Explicit NOI definition; no automatic normalisation |
| Financing | Reuses debt kernel; explicit facilities/actions | Strong deterministic foundation; refinancing overlap requires period modelling |
| Period grid | Adjacent 365-day periods; up to 50 periods | Not a calendar-year escalation model; not monthly |
| Returns | Dated property and investor IRR, cash-on-cash, distributions | No promote, complex multi-class waterfall or tax policy |
| Exit | Next-year NOI / explicit cap, selling costs and debt/arrears payoff | Explicit and auditable; no independent valuation opinion |
| Downside | Vacancy, concessions, expense, leverage, refinance and exit-cap perturbations | Existing frozen study is synthetic and narrow |
| Comps | Output explicitly says unavailable absent authorised dated submarket transactions | Not implemented / no coverage evidence |
| Predictive accuracy | Output explicitly says unavailable absent held-out observed transactions | Not implemented; arithmetic correctness is not predictive validation |
| UI demo | Four inputs (price, year-1 NOI, LTV, exit cap) | Must be clearly labelled illustrative unless wired to the complete producer and input contract |
| Catalogue | Model marked GA / low risk / federated | Review these labels against current availability, evidence and operational readiness |

### Existing quantitative controls worth preserving

The GF-M46 preregistered protocol defines a frozen synthetic study and checks exact reconciliation of:
- rent roll and effective rent;
- NOI definition and financing invariance;
- cash-flow identities and investor/property cash-flow identities;
- exit valuation, selling costs, debt payoff and funding gap;
- deterministic re-execution.

The protocol describes 25 independent hand-derived checks, seven reference cases and a perturbation grid. The owner test file covers hand-derived rent/expense/debt/refinancing/exit behaviour, invalid policies and rents, NOI separation, unfunded scenarios and reference replay. These prove arithmetic and implementation behaviour within that synthetic workload; they do not establish live-market validity, forecast accuracy, data coverage or suitability for investment decisions.

The handoff also explicitly records unsupported complete-workload assurance, no authorised dated submarket transactions, no confidential pooling, and no promote/tax policy. Preserve these as visible limitations until the corresponding work is delivered and independently evidenced.

## 8. Prioritised roadmap

### P0 — truthfulness and decision safety

- Correct public copy so federated comps are described as conditional/unavailable until a live, authorised feed is proven.
- Add a visible "scenario analysis, not appraisal/credit approval/investment advice" boundary.
- Label the interactive demo as sample/illustrative and state whether it executes the production quant engine.
- Show input coverage, stale/missing data, funding gaps and unavailable outputs.
- Reconcile catalogue maturity/risk/availability labels with actual release gates.

**Acceptance:** a user cannot reasonably infer that GeFi has current comps, predictive accuracy, lender approval or an investment recommendation when those capabilities are not live.

### P1 — professional acquisition workflow

- Build document intake and source provenance.
- Add rent-roll/T12 reconciliation and a reported-to-underwritten NOI bridge.
- Add property-level assumptions register, diligence tracker and IC-ready output.
- Extend to monthly or event-based periods where required by lease, debt and transaction events.
- Add robust debt sizing (LTV/LTC/DSCR/debt yield), loan maturity and refinance analysis.

**Acceptance:** every material input can be traced to a document/source; every adjustment is explained; debt constraints and refinancing gaps are explicit.

### P2 — property cash-flow sophistication

- Lease-level contracts, rent steps, expiries, renewal probabilities, downtime, free rent, TI and leasing commissions.
- Market rent and expense comps by asset type/submarket.
- Tax reassessment, insurance renewal and replacement-reserve modules.
- Multi-scenario DCF, combined stress cases and hold-period sensitivity.
- Promote/waterfall and multi-investor allocation only after a separately reviewed distribution specification.
- Tax outputs only with jurisdiction-specific rules, versioning and qualified review.

**Acceptance:** representative cases for each supported property type and jurisdiction pass hand calculations, source reconciliation and independent review.

### P3 — governed federated market intelligence

- Partner data agreements, consent/rights, privacy architecture and provenance.
- Submarket comps service with minimum cohorts, suppression, quality scoring and freshness.
- Coverage dashboard and user-visible comp evidence.
- Separate validation of any predictive model using temporally held-out, independently sourced transactions.

**Acceptance:** a comp result includes source vintage, coverage, cohort size, dispersion and permitted-use status; unsupported or sparse markets return unavailable.

### P4 — ongoing monitoring and portfolio use

- Actual-versus-underwritten NOI and capex variance.
- Lease rollover, tenant concentration and covenant monitoring.
- Loan maturity wall and portfolio-level refinance exposure.
- Assumption drift, model version comparison and review triggers.

**Acceptance:** acquisition assumptions are retained as an immutable baseline and post-close changes are reported separately rather than overwriting the original underwriting case.

## 9. Validation and release gates

Separate four types of evidence:

1. **Arithmetic conformance:** independent hand calculations, invariant checks, boundary/error cases, deterministic replay, currency/rounding checks.
2. **Data validity:** completeness, reconciliation, source reliability, freshness, duplicate detection, permissions and representativeness.
3. **Market validity:** comparable coverage, valuation backtesting, time-split holdouts, segment-level error and confidence/dispersion reporting.
4. **Operational/model governance:** versioning, change control, monitoring, access controls, audit logs, incident handling, user disclosures and human review.

Recommended additional tests:
- NOI does not change when debt terms change.
- Property cash flows do not include investor financing flows.
- Investor flows include only actual equity, distributions and net exit proceeds.
- Negative exit equity is a funding requirement.
- A debt maturity or rate reset inside a period is either modelled at the event date or rejected.
- Multiple investor classes reconcile to total equity and distributions.
- Comp inclusion/exclusion and adjustment changes are auditable.
- Missing rent, expenses, tax, insurance or lease terms never silently become zero.
- All scenario outputs identify base inputs and changed variables.
- Holdout data is time-separated from model development and benchmark construction.

A passing deterministic arithmetic experiment must never be marketed as a prediction-accuracy result. For any future predictive layer, report sample size, property-type/submarket coverage, observation dates, error distribution, benchmark comparison, calibration and known failure modes. Do not publish a single aggregate accuracy score without segmentation.

## 10. Regulatory and professional standards reference points

This model is intended to be configurable across US, UK and EU markets. A single generic compliance badge is not enough; legal, valuation, lending, privacy and environmental requirements depend on the jurisdiction, transaction and intended user.

- **US bank CRE credit analysis:** the OCC Comptroller's Handbook discusses property cash flow, borrower/guarantor support, DSCR, debt yield and income/capitalisation/DCF valuation methods. It is supervisory guidance for banks, not a universal buyer return hurdle.
- **US refinance risk:** OCC Bulletin 2024-29 calls for refinance-risk assessment at underwriting, during monitoring and near maturity, including borrower, asset, debt maturity, liquidity and stressed market conditions.
- **US appraisal and collateral:** FDIC examination materials call for scrutiny of comparable-sale relevance, rent/expense assumptions, vacancy, lease renewal, deferred maintenance and cap/discount rates.
- **US environmental diligence:** EPA recognises ASTM E1527-21 and E2247-23 as consistent with the All Appropriate Inquiries rule for the relevant liability protections. The model should track the qualified Phase I/II reports, not attempt to replace them.
- **UK/global valuation practice:** RICS Red Book Global Standards 2025 align with the IVS 2025 effective 31 January 2025 and include updates on modelling, methods, technology and ESG. Use qualified valuers and applicable national supplements.
- **Transaction legal/tax diligence:** title, zoning, transfer tax, VAT/sales tax, property tax, lease law, privacy and data-sharing obligations must be jurisdiction-specific and reviewed by qualified professionals.

This research does not claim the model is compliant with these standards. They are design and diligence references, not a certification.

## 11. Recommended product copy

**Short description**

> Analyse income-producing property acquisitions with transparent rent-roll economics, debt cash flows, downside scenarios and separate property- and investor-level returns. Trace assumptions to source evidence and identify funding gaps before committing capital.

**Capability statement**

> The current engine calculates deterministic scenario outputs from explicit user-supplied operating, financing and exit assumptions. It does not independently verify property documents, appraise market value, approve credit, forecast market prices or provide a live comparable-transactions benchmark.

**Federated data statement**

> Submarket comparable insights are a planned, partner-dependent capability. They are displayed only where authorised transaction data meets GeFi's coverage, freshness, privacy and provenance requirements. Otherwise the model reports that coverage is unavailable.

**Use limitation**

> Outputs are analytical estimates based on supplied inputs and declared policies. They are not an appraisal, loan commitment, tax/legal opinion or recommendation to acquire or dispose of a property. Users must independently verify source documents and obtain qualified professional advice.

## 12. Source register

### Primary and supervisory sources

1. Office of the Comptroller of the Currency, *Commercial Real Estate Lending*, Comptroller's Handbook, Version 2.0 (March 2022). Covers CRE risks, cash-flow underwriting, borrower/guarantor support, DSCR, debt yield and valuation approaches.  
   https://www.occ.gov/publications-and-resources/publications/comptrollers-handbook/files/commercial-real-estate-lending/pub-ch-commercial-real-estate.pdf

2. OCC Bulletin 2024-29, *Commercial Lending: Refinance Risk* (3 October 2024). Transaction- and portfolio-level refinance risk, maturity, borrower and market stress.  
   https://occ.gov/news-issuances/bulletins/2024/bulletin-2024-29.html

3. Federal Deposit Insurance Corporation, *Commercial Real Estate Loan Review*, Examination Modules (May 2024). Includes sensitivity analysis, tenant lease review, guarantor support and collateral/appraisal assumptions.  
   https://www.fdic.gov/risk-management-manual-examination-policies/commercial-real-estate-lending

4. US Environmental Protection Agency, *Brownfields All Appropriate Inquiries*. Explains AAI and the ASTM E1527-21 / E2247-23 standards accepted as consistent with the AAI rule.  
   https://www.epa.gov/brownfields/brownfields-all-appropriate-inquiries

5. RICS, *RICS Valuation — Global Standards (Red Book)*. 2025 edition and updates aligned with IVS 2025.  
   https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/valuation-standards/red-book/red-book-global

### Industry workflow references (non-regulatory)

6. Altrio, *Commercial Real Estate Underwriting: Screen the Deal First, Then Build the Full Model* (28 October 2026). Screening, rent-roll/T12 normalisation, assumptions, sensitivities and diligence checklist.  
   https://altrio.dev/resources/commercial-real-estate-underwriting

7. Thompson Coburn LLP, *Due Diligence Checklist for Commercial Real Estate Acquisitions* (6 April 2026). Transaction document checklist covering title, survey, leases, rent roll, taxes, utilities, contracts, insurance and litigation.  
   https://www.thompsoncoburn.com/insights/due-diligence-checklist-for-commercial-real-estate-acquisitions-2/

8. CRE Terminal, *Acquisition-to-Asset-Management Handoff*. Acquisition snapshot, assumptions, debt and post-close baseline concepts.  
   https://creterminal.com/research/concepts/acquisition-to-asset-management-handoff

9. Faundare Capital, *How to Underwrite a Commercial Real Estate Acquisition*. Practical discussion of evidence, debt sizing, stress cases and decision gates.  
   https://www.faundarecapital.com/post/how-to-underwrite-a-commercial-real-estate-acquisition

### GeFi implementation references

10. `_models/re-acquisition-underwriter.md` — current marketplace definition and product narrative.
11. `platform/services/quant-engine/gefi_quant/real_estate.py` — deterministic GF-M46 producer.
12. `platform/services/quant-engine/REAL-ESTATE-HANDOFF.md` — units, policies, limitations and handoff contract.
13. `platform/evaluation/gfm_protocols/GF-M46.json` — preregistered experiment and acceptance criteria.
14. `platform/services/quant-engine/tests/test_real_estate.py` and `tests/reference_studies/real-estate-2026-12-04-inputs.json` — owner tests and synthetic reference cases.
15. `platform/docs/financial/session03-model-evidence.md` — model evidence and release-gate context.

---

**Research conclusion:** preserve the existing exact, deterministic acquisition engine; improve the product around evidence, reconciliation, debt sizing, lease-level cash flows and stress testing; and treat federated comps and predictive intelligence as separate capabilities that require authorised data, coverage evidence and independent validation before they are advertised as live.
