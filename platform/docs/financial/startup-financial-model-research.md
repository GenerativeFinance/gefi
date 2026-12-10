# Startup Financial Model (GF-M39) — research and implementation specification

**Research date:** 2026-12-08  
**Status:** Research / product specification; not evidence of a validated forecasting engine or a live accounting system  
**Public model page:** https://gefi.io/explore/models/startup-financial-model  
**Catalogue slug:** `startup-financial-model`  
**Related GeFi models:** [Startup Runway Tracker](https://gefi.io/explore/models/startup-runway-tracker), [Cap Table Manager](https://gefi.io/explore/models/cap-table-manager), [Scenario Comparison](https://gefi.io/explore/models/scenario-comparison-model)  
**Product framing checked:** `_models/startup-financial-model.md` on `main` (guided funnel/pricing/headcount builder, three scenarios, consistency checks, opt-in federated benchmarks, Starter $99/month).  
**Repository context:** the existing [research-admission contract](research-admission.md) governs evidence-bearing model studies; the existing [model capability registry](model-capabilities.md) separates catalogue claims from project activation and production capability.

## 1. Executive findings

A startup financial model should be a **driver-based operating and financing model that translates operating decisions into a dated cash path**. It is not merely an extrapolation of last month's revenue or a pitch-deck hockey stick. Its primary output is whether the company can finance its plan, when it must change that plan, and what amount and type of capital are needed to reach a defined milestone.

The public GeFi definition has a clear founder-friendly promise: guide the user through customer funnel, pricing, headcount and operating expenses; return burn, runway and a fundraising-round plan; compare conservative, base and aggressive scenarios; check consistency; optionally compare anonymised metrics with peers. This research preserves that scope while making the financial contract more rigorous.

Six conclusions shape the proposed model:

1. **Build from operating drivers, not a top-line growth percentage.** For a subscription business, new paying customers should flow from lead volume, qualified pipeline, conversion, sales capacity, activation, pricing, churn and expansion. For usage, marketplace, transaction, hardware or services businesses, revenue needs the corresponding unit/volume/capacity and collection logic. A percentage growth input may be a sensitivity, never a substitute for the build.
2. **Cash is not profit.** Accrual revenue, invoicing, cash collection, deferred revenue, accounts payable, capex, debt service and fundraising have different dates. Model a P&L and cash bridge; add a balance sheet and statement of changes in equity where the business needs full three-statement coherence. SBA guidance calls for projected income statements, balance sheets, cash flows and capex budgets, with the first year monthly or quarterly and funding needs reconciled to the request [S1]. IAS 1's full financial-statement set also includes position, profit/loss and OCI, changes in equity, cash flows and explanatory notes [S2].
3. **Runway is a dated liquidity question.** “Cash divided by current monthly burn” is only a rough static estimate. A useful forecast shows the first date cash crosses a configurable operating floor, the trough, peak funding shortfall and headroom under committed financing. Profitable months can still create a liquidity shortfall through delayed collections, working capital or capital expenditure; the existing GeFi working-capital research documents the mechanics and dated cash-path requirement.
4. **Hiring and customer acquisition are capacity constraints.** A hiring plan needs role, start date, compensation, employer load, location and recruiting lead time. Sales capacity, onboarding and support capacity must constrain customer growth. The US Bureau of Labor Statistics' June 2026 estimate put private-industry benefits at 30.0% of total compensation; this is a broad US aggregate, not a universal startup payroll uplift or a substitute for jurisdiction-/role-specific costs [S3].
5. **Unit economics need cohort definitions and complete cost attribution.** CAC, payback, gross margin, churn, GRR, NRR, LTV and burn multiple should be computed from consistent periods and populations. Stripe's 2026 documentation distinguishes GRR (losses only; cannot exceed 100%) from NRR (including expansion) [S4, S5]. GeFi should not hard-code SaaS benchmarks as universal success gates.
6. **Fundraising changes both cash and ownership.** A financing plan must model timing, closing probability, proceeds net of fees, instrument type, conversion assumptions, dilution, option-pool effects and milestones. SEC investor guidance highlights current cap-table and financial disclosure, runway calculation and a plan for proceeds [S6]. Stock, preferred stock, convertible notes and SAFEs are materially different legal/economic instruments; an unconverted SAFE is not issued equity [S7]. Use the dedicated Cap Table Manager for detailed ownership and conversion mechanics rather than duplicate or approximate its legal instrument engine.

The model is a decision-support and planning tool. It does not certify accounts, predict that a financing will close, provide legal/tax advice, guarantee investor acceptance, or turn a scenario into a forecast merely because it is labelled “AI-generated”.

## 2. Purpose, users and decision outputs

**Primary users:** founder/CEO testing hiring and growth plans; CFO/finance lead owning the forecast and actuals close; functional leaders contributing pipeline, delivery and staffing assumptions; investor/board reviewing cash needs and milestone feasibility; accountant/adviser reconciling financial-statement treatment.

**Decisions supported:**
- Can the current plan reach the next value-creating milestone before the cash floor is breached?
- Which operating assumptions explain the cash outcome?
- What happens if conversion, pricing, churn, collections or hiring slips?
- Which hires can be made now, later, or only after a milestone?
- What funding amount is required, when should the process start, and how much contingency is prudent?
- How do alternative financing sizes and instruments affect ownership and the next financing need?

**Required outputs:**
- monthly revenue, gross profit, operating expenses, EBITDA/operating result and net income where applicable;
- monthly cash receipts/disbursements, opening/closing available cash and restricted cash shown separately;
- first cash-floor breach, lowest cash balance/date, peak pre-financing shortfall, runway under a declared definition;
- headcount and fully loaded payroll by role/function/location;
- MRR/ARR only for contractually recurring revenue, with bridge components and cohort retention;
- gross margin, CAC, CAC payback, LTV (with declared method), burn multiple and other relevant unit economics;
- financing schedule, sources/uses, dilution handoff and milestone coverage;
- base, downside and upside scenarios, sensitivities and explicit assumptions;
- forecast-versus-actual variance, version history and evidence lineage.

**Display statuses must be distinct:** actual / closed historical; committed (e.g. signed contracts or approved hires); management assumption; externally sourced benchmark; model-derived output; scenario-only; missing / stale / unsupported. A projected number must never be presented as historical actual. A benchmark is not an input default unless its source, sample, date, segment and permissions are known.

## 3. Model perimeter and planning horizon

Use a default 24-month monthly forecast to fit the existing product demo, with configurable horizons. A financing/diligence export should normally support a longer 3–5 year view when required, while retaining detailed monthly granularity for at least the first 12–24 months. Annual or quarterly summaries must aggregate the monthly model rather than introduce a second independent forecast. SBA recommends a five-year outlook and more granular first-year projections, matched to the funding request [S1].

**Entity and currency perimeter:** choose legal entity, consolidation scope, reporting currency, functional currencies, fiscal calendar, accounting basis and tax regime. Preserve local-currency source amounts and FX rate source/date; translation must not erase currency exposure. Intercompany revenue/costs and transfers must be eliminated at consolidation, while transfer timing and restrictions remain in the liquidity model. Never sum currencies without explicit conversion.

**Actuals cut-off:** specify the last closed accounting period and the data extraction/as-of timestamp. Forecast begins after the cut-off. Late-arriving adjustments must be versioned, not silently rewrite a previously reviewed forecast.

**Planning periods:** monthly is the base period. Daily/weekly cash timing is recommended for the next 13 weeks or around a projected liquidity breach. The monthly summary should reconcile to the detailed cash path. Do not imply that month-end balances capture intramonth liquidity.

## 4. Revenue architecture: driver-first, business-model aware

Revenue is the product of observable economic units and their realised price, not an unconstrained growth slider. Each revenue stream needs its own contract, volume, recognition, billing and collection logic.

### 4.1 Subscription / SaaS

A useful monthly customer roll-forward is:

`EndingCustomers_t = BeginningCustomers_t + NewCustomers_t - ChurnedCustomers_t`

If customer cohorts and segments are tracked, separately model upgrades, downgrades, reactivations and price changes. Do not count expansions as new logos. New customers should be constrained by the funnel, sales capacity and time-to-close.

`NewCustomers_t = eligible opportunities converted in period t`

A simple funnel may be:

`Leads → qualified leads → opportunities → wins → activated paying customers`

Each stage needs a source, conversion rate, time lag, and owner. Marketing leads should not become same-month revenue unless the sales cycle supports it. For enterprise pipeline, model deal-by-deal expected close timing with stage probabilities and avoid treating weighted pipeline as signed backlog.

MRR should include active recurring contractual consideration normalised to a month; exclude one-time services, pass-through amounts, taxes and uncommitted pipeline. ARR is an annualised snapshot of current recurring revenue, not cash collected or guaranteed next-year revenue. For annual prepayments, distinguish invoice/cash timing from monthly revenue recognition. Keep setup fees and services in their correct separate streams.

Subscription MRR bridge:
- opening MRR;
- new MRR from new paying customers;
- expansion MRR;
- contraction MRR;
- churned MRR;
- price / FX / reactivation adjustments, shown separately when material;
- closing MRR.

### 4.2 Usage, transaction, marketplace, lending and other models

Do not force non-SaaS economics into MRR. Use explicit model-specific drivers:

| Business model | Revenue driver | Cost/working-capital drivers |
| --- | --- | --- |
| Usage / API | billable units × realised price, tier/mix and minimum commitments | compute/inference, storage, bandwidth, support, overage and cloud commitment |
| Marketplace | GMV × take rate, separately from gross seller proceeds | payment fees, fraud/refunds, incentives, partner/developer share, chargebacks and settlement float |
| Payments / lending | transactions × net fee or funded balance × yield/fee | funding cost, defaults/credit losses, network fees, reserves, regulatory capital and collections |
| Hardware / IoT | units shipped × price, deployment and warranty/service attach | BOM, freight, inventory, returns, warranty, installation and supplier terms |
| Services / consulting | billable capacity × utilisation × realised rate | delivery headcount, subcontractors, bench time, project overruns and receivables |
| Advertising / data | impressions or licensed accounts × realised CPM/license price | acquisition, content/data rights, serving, partner revenue share and renewal |

For marketplace businesses, distinguish GMV, gross revenue, net revenue and cash held for sellers. For payments/lending, principal flows are not automatically revenue. For hardware, inventory purchases and revenue recognition need their own accounting treatment. Model contract-specific minimums, discounts, refunds and revenue-share arrangements explicitly.

### 4.3 Pricing and retention

Inputs should include list price, realised net price, discount, free/trial period, plan mix, billing cadence, annual prepayment, expansion, contraction, renewal and churn by cohort/segment. Keep price increases separate from pure volume growth. Model customer-level or cohort-level retention when available; a single aggregate churn rate can obscure newer-cohort weakness and customer concentration.

Stripe's current documentation defines GRR as starting recurring revenue less churn and downgrades, divided by starting recurring revenue; expansions are excluded and GRR cannot exceed 100%. NRR additionally includes expansion and therefore can exceed 100% [S4, S5]. Display both when relevant, alongside logo retention and gross churn. Define logo/customer unit consistently (account, contract, location, user).

## 5. Costs, headcount and capacity

### 5.1 Headcount plan

One row per planned/current position or role slot:
- department, role, location, employment type and FTE;
- current/approved/planned status;
- start date, end date, recruiting lead time and hiring probability;
- base salary/wage, currency, bonus/commission and equity expense if applicable;
- employer payroll taxes, statutory contributions, health/retirement/benefits, insurance, leave and other employer charges;
- annual salary review/escalation and one-off recruitment/onboarding cost.

Fully loaded compensation must use jurisdiction- and contract-specific rates. A generic percentage may be used only as an explicitly labelled temporary assumption. BLS June 2026 private-industry benefits equalled 30.0% of total compensation in its broad US sample, but the mix varies across sectors and geographies [S3]. Do not transpose that number into Europe or into an individual startup's payroll forecast.

A hire affects cash from the start date and can also have pre-start recruiting cost. Do not count an unapproved hire as committed. Model contractor/fractional roles separately, including VAT/sales tax and payment terms where relevant.

### 5.2 Non-payroll operating expenses

Drivers should include quantity, unit price, start/end dates, escalation, payment frequency, currency, tax treatment and owner. Cover:
- cloud, model inference, hosting, software and data;
- sales and marketing spend, commissions, channel rev-share and CAC by channel;
- product/R&D, contractors, professional services and support;
- office, travel, insurance, legal, audit, accounting and compliance;
- licenses, transaction fees, payment rails, customer success and refunds;
- one-off launch, migration, restructuring or transaction costs.

Classify direct costs/COGS separately from operating expenses consistently. Contribution margin should include variable costs required to deliver the revenue (including inference and payments where applicable), not just hosting selectively. Do not capitalise development costs or implementation spending without an accounting-policy basis.

### 5.3 Capacity and operational constraints

Forecast revenue and spend should respect capacity:
- sales capacity: ramp time, quota, attainment, pipeline coverage, deal size and sales cycle;
- onboarding/customer success: implementation slots, time-to-value, support load and churn effect;
- delivery/production: utilisation, production throughput, inventory and supplier constraints;
- infrastructure: committed capacity, unit costs, throughput and scaling tiers.

Hiring more salespeople does not create immediate full productivity; apply ramp curves and capacity caps. If demand exceeds capacity, report unmet demand/backlog rather than booking it as revenue.

## 6. Financial statements and cash mechanics

### 6.1 Income statement

Build a monthly P&L from the revenue and cost drivers:
- recognised revenue by stream;
- direct cost of revenue and gross profit;
- personnel and non-personnel operating expenses;
- EBITDA or operating result, with adjustments clearly defined;
- depreciation/amortisation, financing cost, tax and net income where appropriate.

Do not label EBITDA as cash flow. Taxes and interest may be cash paid on a different timetable; accrual and payment must be separate. The accounting basis and revenue recognition assumptions should be disclosed.

### 6.2 Cash flow

Cash should roll forward from an explicit opening balance:

`ClosingAvailableCash_t = OpeningAvailableCash_t + CashReceipts_t - CashDisbursements_t + FinancingDraws_t - FinancingRepayments_t`

`OpeningAvailableCash_(t+1) = ClosingAvailableCash_t`

Receipts are scheduled collections, not automatically recognised revenue. Outflows are dated payments, not automatically P&L expenses. Separate operating, investing and financing flows. Include:
- AR and collection lags, deposits, deferred revenue and refunds;
- AP and vendor terms, payroll dates, taxes and payment runs;
- inventory, prepayments and other working capital;
- capex, leases, debt principal/interest, grants and tax credits with timing/eligibility;
- equity proceeds, SAFEs/notes where cash actually enters, fees, debt draws and repayments;
- FX settlement, transfer delays, restricted cash and minimum cash reserve.

### 6.3 Runway definitions

Avoid one ambiguous “runway” number. Report:
1. **Static net-burn estimate:** available cash / trailing average monthly net burn, only if burn is positive and the period/sample is stated. If net burn is zero or negative, report “not finite under static estimate”, not a fabricated zero or infinite guarantee.
2. **Forecast runway date:** first forecast date on which available cash is below zero.
3. **Operating-floor breach:** first date cash falls below the board/founder-defined minimum cash reserve.
4. **Funding gap:** maximum cumulative amount required to keep cash at or above that floor, before new financing.
5. **Financing-adjusted runway:** forecast after only committed/available financing, with conditional/uncommitted fundraising displayed as a separate scenario.

The operating-floor breach is the action point; zero cash is too late. Keep restricted cash and unavailable credit out of accessible cash. A stale bank feed must make confidence/availability visibly stale and must never generate an apparently current runway without warning.

### 6.4 Balance sheet and three-statement integrity

The product can start with P&L plus a cash bridge, but full three-statement outputs are required when material receivables, payables, inventory, deferred revenue, debt, fixed assets or equity changes exist. Key roll-forwards:
- AR = opening AR + credit sales/invoices − cash collected − credits/write-offs;
- AP = opening AP + credit purchases/expenses − supplier payments − credits;
- deferred revenue = opening balance + billings collected in advance − revenue recognised;
- PP&E = opening net book value + capitalised additions − depreciation/disposals;
- debt = opening principal + draws − repayments (interest separately);
- retained earnings = opening retained earnings + net income − distributions;
- cash flow statement reconciles beginning to ending cash, and balance sheet balances.

A failed balance-sheet check is a hard validation failure. Missing working-capital detail should be surfaced as an explicit proxy/limitation; do not disguise it as full three-statement output. IAS 1 describes accrual financial statements and the required complete set of statements [S2].

## 7. Unit economics and operating metrics

All metrics need a data dictionary with formula, period, unit, segment, inclusion/exclusion policy, denominator and null behavior.

| Metric | Suggested definition | Caveat |
| --- | --- | --- |
| CAC | attributable sales + marketing acquisition costs / new paying customers in same acquisition cohort/window | Decide treatment of payroll, agency, channel, discounts and long sales-cycle lag; show fully-loaded and paid-media-only variants separately |
| CAC payback | CAC / monthly gross profit contribution per new customer (or cohort gross-profit payback curve) | Use realised gross margin and collection, not ARPU alone |
| Gross margin | (recognised revenue − direct cost of revenue) / recognised revenue | Zero revenue yields unavailable; define inference, payment, fulfilment and partner costs consistently |
| Logo churn | customers lost in period / customers at period start | Cohort and segment matter; don't mix account/user definitions |
| GRR | (starting recurring revenue − churn − downgrades) / starting recurring revenue | Excludes expansion; cannot exceed 100% under this definition |
| NRR | (starting recurring revenue − churn − downgrades + expansion) / starting recurring revenue | Excludes new logo revenue; can exceed 100% |
| LTV | present value or stated undiscounted expected gross profit over customer lifetime | A simple ARPA × gross margin / churn proxy is unstable for young cohorts; label method and uncertainty |
| Burn multiple | net burn / net new ARR for a defined measurement window | Undefined when net new ARR is zero/negative; specify cash or accrual convention |
| Revenue per FTE | recognised revenue / average FTE for a period | Early-stage hiring timing can distort; report denominator and period |
| Runway | dated cash path to floor/zero as above | Not a unit-economics metric and not a prediction of financing availability |

Do not publish industry benchmark targets without a source and segment match. For every metric, preserve the raw numerator/denominator, formula version and result status. If the denominator is zero or unavailable, return null with a reason; never coerce to zero or NaN.

## 8. Fundraising and ownership planning

### 8.1 Sources and uses

Model each financing source independently:
- type: priced equity, SAFE, convertible note, venture debt, bank/facility, grant, revenue-based financing or founder capital;
- gross amount, fees/discounts, net cash received, currency and expected close date;
- status: executed/committed, approved but undrawn, advanced diligence, soft-circled, pipeline or hypothetical;
- legal/financial conditions, covenants, maturity, interest, seniority, use restrictions and repayment;
- use-of-proceeds by people/product/market/compliance/capex/working capital and milestones funded.

Only executed or contractually available funds belong in the committed cash case. Pipeline raises are scenario assumptions. Include time to prepare materials, diligence, negotiate, sign and receive funds. The funding process should start before the operating-floor breach; SEC guidance asks companies to calculate runway and explain what the requested proceeds fund [S6].

### 8.2 Ownership and dilution boundary

Startup Financial Model should provide a **fundraising summary and handoff** to the GeFi Cap Table Manager. It may present a clearly simplified pricing/ownership sensitivity, but must not claim a complete cap table or legal conversion result unless the dedicated instrument engine and approved documents are used.

The SEC explains that common and preferred stock can carry different voting/economic rights, convertible notes are loans that may convert, and a SAFE holder has no ownership interest until the agreed triggering conversion [S7]. Therefore:
- cash from a SAFE/note is financing cash at receipt; conversion later is not a second cash inflow;
- SAFEs/notes may create future dilution, but their conversion depends on the actual form, cap, discount, interest, MFN, pro-rata and round terms;
- option-pool top-ups and preferred rights may change investor/founder outcomes without changing the headline pre-money number;
- show instrument, cap-table version, denominator and assumptions; unresolved terms must produce “ownership impact unavailable” rather than false precision.

YC's SAFE calculator explicitly models multiple SAFEs, valuation caps, discounts, MFN and the option pool; its guide makes clear that post-money SAFE arithmetic is form- and trigger-specific [S8, S9]. Route those cases to Cap Table Manager.

## 9. Scenario design and sensitivity

The existing product promises a one-tap conservative/base/aggressive view. Each scenario should be a coherent version of the key drivers, not a uniform multiplier applied to every line.

| Driver family | Downside | Base | Upside |
| --- | --- | --- | --- |
| Acquisition / pipeline | lower lead volume, conversion or longer sales cycle | observed funnel/committed pipeline plus explained assumptions | evidence-supported acceleration within sales capacity |
| Pricing / mix | lower realised price, more discounting | current/approved prices and expected mix | higher price or premium mix, with conversion elasticity |
| Retention | higher churn, slower activation, less expansion | cohort-supported path | improved retention only where a product/CS lever is stated |
| Costs / hiring | earlier cost, wage or vendor escalation; recruiting slippage | approved plan and owned assumptions | delayed hires/productivity improvements, not omitted necessary spend |
| Cash conversion | slower collections, deposits/refunds, earlier supplier payments | historic terms and dated schedules | improved collections only with a supported mechanism |
| Financing | delayed/partial/no close | only committed funds in the operating case | separately labelled conditional raise with close date and costs |

Show one-at-a-time sensitivity for high-impact inputs (new customer conversion, net price, churn/retention, hiring dates, payroll load, cloud cost, collection delay, funding date/size). Include two-way sensitivities for key decisions such as growth versus CAC or hiring date versus close date. A scenario may be optimistic while still plausible; it must not be labelled “probability-weighted” without a calibrated probabilistic model.

## 10. Consistency and validation rules

The public listing promises automatic consistency checks. They should be explainable rules, not a vague AI score. Each warning should identify the affected assumptions, periods, formula and suggested review.

### Hard failures (block save/export as model-ready)
- currencies or entity perimeters are mixed without a declared consolidation/FX policy;
- monthly opening/closing cash roll-forward fails;
- balance sheet fails to balance where a balance sheet is declared complete;
- share of revenue is counted twice or GMV mislabelled as revenue;
- customer, lead, contract or invoice cohort is counted more than once;
- negative/undefined denominators are silently replaced with zero;
- MRR/ARR includes one-time, tax, pass-through, unsigned pipeline or inactive contracts under the declared recurring policy;
- financing proceeds appear before the stated close/settlement date;
- a committed hire/cost or contracted payment disappears without a dated change;
- scenario output cannot be reproduced from the declared inputs and formula version.

### Warnings / review required
- growth exceeds funnel, sales or delivery capacity;
- pipeline coverage or conversion assumptions diverge from actual cohorts;
- payroll plan lacks start dates, location, employer taxes or benefits;
- CAC excludes material acquisition payroll/channel costs;
- margin ignores inference, payment fees, refunds or revenue share;
- forecast assumes collections at invoice date despite customer terms/observed delays;
- fundraising is assumed to close inside an unrealistically short period;
- cash reserve is below declared minimum or debt covenant headroom is narrow;
- working capital, VAT/sales tax, corporate tax, FX or grants are materially simplified;
- plan has a cash floor crossing before the next milestone plus financing lead time.

AI may explain a warning or propose a sensitivity, but the rule and source data must remain visible. AI must not auto-edit assumptions or mark its own proposed changes as approved.

## 11. Data model, provenance and update cadence

### Inputs and provenance

Every material input should carry:
- stable assumption ID, label, amount/rate, units and currency where applicable;
- source type and exact source/record reference (ledger, CRM, contract, plan, payroll, operator estimate, public benchmark);
- period/as-of timestamp and effective date;
- owner, confidence label, notes and approval status;
- scenario membership and version;
- formula/assumption dependencies.

Maintain three layers: imported actuals; approved assumptions; derived outputs. Imported actuals should be immutable within a version and restatements should create new versions. Avoid writing model outputs back as source actuals. Record connectors' last successful sync time, coverage and stale/missing period. If a bank/CRM/payroll feed is disconnected, mark impacted metrics stale and revert to a user-entered value only with explicit provenance.

### Monthly operating rhythm

1. Close actuals and reconcile P&L, balance sheet and cash to accounting/bank sources.
2. Freeze the cut-off; record late entries/restatements separately.
3. Compare actual to prior forecast by line, period and driver.
4. Explain largest revenue, margin, payroll, expense, working-capital and cash variances.
5. Roll the forecast forward; preserve previous forecast versions and owners.
6. Re-run downside sensitivities and cash-floor breach date.
7. Approve the version for board/investor export with timestamp, users and assumptions.

Keep a 13-week cash forecast refreshed weekly or more frequently around a liquidity event. Monthly forecast-versus-actual variance should be expressed in both absolute and relative terms; relative variance is unavailable when the baseline is zero or sign-changing.

## 12. Privacy, benchmark federation and security

The current model definition says benchmark participation is opt-in. Preserve that as an explicit affirmative control; no preselected/default-on contribution. Founders' revenue, payroll, cash, runway, funding and hiring data are commercially sensitive.

Recommended safeguards:
- separate model operation from permission to contribute benchmark data;
- default to no outbound benchmark contribution;
- obtain tenant/admin-level permission and contributor notice;
- disclose fields, granularity, retention, permitted use and withdrawal/retention policy;
- minimise data before any cross-tenant comparison; avoid small cohorts or combinations that can re-identify a company;
- enforce data-rights and jurisdictional policy before feature generation/training;
- use aggregation, minimum cohort sizes and privacy protections appropriate to the sensitivity; differential privacy, if used, needs a declared budget and release policy;
- do not expose raw company records, prompt content or identifiable benchmark slices to other tenants;
- audit access, exports, connector scopes and benchmark-contribution events.

GeFi's public platform describes federated learning as keeping private datasets at the institution, and its feature pages mention per-dataset differential privacy budgets. Those are platform-level design claims, not proof that this model's benchmark pipeline is implemented. Model readiness requires specific tested evidence. No claim of anonymity or privacy guarantee should be made solely because identifiers were removed.

## 13. Proposed evaluation plan

**No financial prediction performance is established by this research note.** The catalogue model's existing public page and demo values do not constitute out-of-sample evaluation. A deterministic forecast calculator can verify arithmetic; it cannot establish that customer, churn, hiring or fundraising assumptions are accurate.

### Research questions

- RQ1: Does the driver-based revenue build produce lower forecast error than a naive flat-growth or prior-period baseline?
- RQ2: Does dated cash modelling improve first-breach, trough and cash-gap estimates versus static cash/burn or month-end-only roll-forward?
- RQ3: Are scenario ranges calibrated enough to communicate downside risk, by forecast horizon and company segment?
- RQ4: Do automated consistency checks detect contradictions without excessive false positives?
- RQ5: Does any federated benchmark add measurable predictive value beyond a company's own history, without violating contributor rights or revealing sensitive cohort information?

### Study protocol

1. **Population and permission.** Use companies with explicit rights for model training/evaluation. Define eligible entities, company stages, sectors, business models, geographies, accounting basis and source coverage. Separate real operating data from public synthetic examples. Never treat a benchmark source as consent to reuse company records.
2. **As-of snapshots.** Build immutable monthly snapshots containing only information knowable at forecast origin. Keep both event time and availability/ingestion time to prevent future invoices, restated statements, actual close data or later CRM status from leaking into the past.
3. **Temporal/entity holdouts.** Development and model-selection data must precede final holdout periods. For cross-company generalisation, hold out entire entities as well as time. A company's later actuals may be scored but cannot tune its earlier forecast.
4. **Baselines.** Compare to (a) prior-period/seasonal-naive revenue, (b) flat-growth and management-plan baseline, (c) static cash/net-burn runway, and (d) deterministic dated cash roll-forward without learned payment/retention models. Define identical information sets and forecast horizons.
5. **Metrics.** Revenue: MAE, WAPE only when denominator is positive, signed bias, cohort/segment errors. Cash: MAE of ending balance, absolute peak cash-gap error, false/missed floor breach, first-breach-date error, minimum-cash error. Scenarios: quantile loss, empirical interval coverage and width. Consistency checks: precision/recall by warning class and severity, with adjudicated cases.
6. **Calibration and uncertainty.** Report interval coverage/width by horizon and segment; use entity-clustered or time-block uncertainty where observations are dependent. Do not pool many monthly rows and claim independent sample size.
7. **Acceptance policy.** Register acceptance thresholds before final holdout, including material improvement over baselines and a maximum tolerated missed-liquidity-breach rate. If sample is too small or intervals too wide, outcome is inconclusive. A model may fail validly.
8. **Reproducibility.** Pin the dataset snapshot and rights, schema, source revisions, model/engine digest, environment, protocol and criteria; retain all attempts and their statuses. Use the GeFi financial research-admission contract rather than an ad hoc CSV score. The contract explicitly requires a versioned population snapshot, time/entity split, manifest and retained-attempt artifacts.

### Minimum evaluation slices

| Slice | Question | Required output |
| --- | --- | --- |
| Arithmetic conformance | Do customer, revenue, P&L, cash, debt, tax, FX and balance-sheet roll-forwards calculate exactly? | Versioned reference cases, edge cases, invariants and independent hand reconciliations |
| Revenue forecasting | Does cohort/funnel/contract build beat simple baselines? | Forecast origins by horizon/segment, source snapshot and score report |
| Hiring / expenses | Are start-date and loaded-cost schedules accurate and capacity constraints respected? | Position-level schedule, actual-vs-forecast expense and FTE evidence |
| Cash / runway | Are floor breaches and troughs forecast more accurately and early enough? | Dated cash paths, collection/payment assumptions, breach-date and cash-gap scores |
| Scenarios | Do intervals and scenario labels communicate calibrated uncertainty? | Coverage, quantile scores and scenario-vs-actual report |
| Consistency rules | Do checks identify real contradictions? | Gold-labelled issue set, false positives/negatives and remediation trace |
| Benchmark contribution | Does opt-in peer signal improve performance while respecting rights and privacy? | Independent permission and privacy evidence plus ablation results |

Do not report “accuracy” as a single percentage for a multi-output financial model. Each output needs its own metric, baseline and uncertainty. Report counts, exclusions, unscored cases and segment coverage.

## 14. Reference examples and formula hand checks

The following examples are illustrative, not benchmark data or model-performance evidence.

### Example A — ARR/MRR bridge (subscription)

A startup begins the month at $100,000 MRR. New customers add $12,000; expansion adds $4,000; downgrades remove $2,000; churn removes $5,000.

Closing MRR = $100,000 + $12,000 + $4,000 − $2,000 − $5,000 = **$109,000**.

The existing-customer NRR excludes new-logo revenue: ($100,000 + $4,000 − $2,000 − $5,000) / $100,000 = **97%**. Closing MRR is $109,000; ARR run-rate is $1.308m only if the $109k is recurring and current at period end. This is not a revenue-recognition or cash-collection statement.

### Example B — hiring changes cash runway

Opening available cash is $1,200,000. Monthly cash receipts are $100,000; non-payroll cash spend is $120,000; current payroll is $140,000. Net monthly cash burn is $160,000 and the rough static estimate is 7.5 months.

Three hires start in month 2, each costing $10,000 fully loaded per month. From month 2 burn becomes $190,000 and the static estimate is no longer a valid constant-burn summary. The dated forecast should roll month 1 closing cash $1.04m, then month 2 closing cash $850k, etc.; it should also include any recruitment costs and actual hire dates. A headcount toggle that doesn't recalculate payroll and cash is not a working hiring scenario.

### Example C — cash collection timing

Invoice revenue of $200,000 is recognised in March, but customers pay 60 days later. If cash planning records the invoice as March receipts, the cash forecast is overstated by $200,000 for the intervening period. Keep March P&L revenue, AR creation and May cash receipt as distinct events. This is why the revenue model must feed both the P&L and the dated cash schedule.

### Example D — funding size and minimum cash

Before financing, projected cash at the trough is $250,000; the operating floor is $400,000. The peak shortfall is $150,000 before transaction fees or contingency. A proposed $1m round with $40,000 costs creates $960,000 net cash at close, but only from the settlement date and subject to executed terms. Proceeds should be mapped to hiring/product/market milestones and the post-close runway recalculated. The example does not imply the company can or will raise the amount.

## 15. Product and API recommendations

### Guided flow

1. Company profile: entity, business model, geography, currency, fiscal year, stage and forecast horizon.
2. Import actuals: accounting statements, bank cash, CRM/pipeline, billing/subscription, payroll and contracts. Offer manual entry with source/status labels.
3. Build revenue: model-specific drivers, price/mix, funnel or volume, cohorts, churn and collections.
4. Plan people: current team, approved/planned hires, ramp, fully loaded cost.
5. Add expenses and capex: vendor schedules, recurring/one-off costs and payment dates.
6. Financing: current cap table summary, instruments, timing/status, sources/uses and Cap Table Manager handoff.
7. Review: three scenarios, consistency checks, assumptions, forecast/actual bridge, liquidity flags.
8. Export: board/investor PDF and spreadsheet with definitions, model version, timestamp, assumptions and limitations.

### Output/API contract

Each run should contain:
- schema/model/version, run ID and idempotency key;
- entity/currency/perimeter, accounting basis, horizon and actuals cut-off;
- input/assumption manifest with source IDs, timestamps, owner and status;
- monthly revenue, P&L, headcount, capex, working-capital and cash path;
- statement and cash reconciliation checks;
- metrics with formula version, numerator/denominator, unit and null reason;
- scenarios and sensitivity definitions;
- financing events with status and date;
- warnings, unsupported items, stale inputs and limitations;
- source revision, engine/environment identity and output artifact digests.

Exact money should use currency plus integer minor units or an explicit decimal-string contract; never binary float for authoritative cash. Keep missing distinct from zero. A failed/incomplete run should be visibly blocked, not displayed as an empty successful forecast. Do not claim proof, audit or approval capabilities unless the relevant shared platform contracts are present and verified.

### User experience and explanation

Every output should answer: What changed? Which driver caused it? What is actual versus assumed? When does cash cross the floor? What action can change the result? The explanation should link back to input and source rows. AI may draft an executive narrative from structured outputs but should not modify the underlying arithmetic or conceal uncertainty.

### Integrations

Accounting ledger, bank feeds, payroll/HRIS, CRM, subscription billing, payment processor, expense management and cap-table data are candidate connectors. Integrations require least-privilege scopes, per-tenant ownership and freshness/coverage indicators. A disconnected integration must not be represented as live.

## 16. Risks, boundaries and limitations

- **Garbage-in / false precision:** forecast outputs can look more precise than founder assumptions. Preserve source/assumption labels, ranges and sensitivity.
- **Model risk:** young companies have short histories and regime changes; cohort metrics and fitted curves can be unstable.
- **Survival risk:** forecasts can materially overstate runway if they omit tax, hiring load, refunds, collection delay, restricted cash or financing fees.
- **Accounting policy:** treatment of revenue recognition, grants, capitalised development, leases, stock-based compensation and tax varies by framework and jurisdiction; defer to reviewed accounting policy.
- **Fundraising uncertainty:** soft-circled capital is not cash. Financing instruments and regulatory requirements are jurisdiction-specific.
- **Privacy:** bank, payroll, customer and cap-table data are among a company's most sensitive records; don't use them to train/federate without explicit authorization and clear governance.
- **Benchmark relevance:** peer comparisons must match stage, industry, revenue model, geography, measurement basis, cohort and time period. Aggregate benchmarks can still be misleading or re-identifying in small groups.
- **No investment/legal/tax advice:** the tool does not determine valuation, securities compliance, tax liability or investor suitability.
- **No model-performance claim:** the public listing, user-interface demo and arithmetic examples are not empirical forecast evidence.

## 17. Sources

### GeFi product and internal research

- [GeFi Startup Financial Model listing](https://gefi.io/explore/models/startup-financial-model) — canonical product promise and demo assumptions.
- [GeFi Startup Runway Tracker](https://gefi.io/explore/models/startup-runway-tracker) — related model for cash/burn alerts, hiring toggles and data freshness.
- [GeFi Cap Table Manager](https://gefi.io/explore/models/cap-table-manager) — ownership/instrument handoff.
- [GeFi working-capital forecast research](working-capital-forecast-research.md) — timing, working capital and cash-flow methodology.
- [GeFi financial research-admission contract](research-admission.md) — snapshot, split, manifest and retained attempts.
- [GeFi model capability contract](model-capabilities.md) — catalogue versus evidence/activation distinction.

### External sources

**[S1]** U.S. Small Business Administration, *Write your business plan* (financial projections section). https://legacy.sba.gov/business-guide/plan-your-business/write-your-business-plan — five-year outlook, income statement, balance sheet, cash flow, capex; first-year monthly/quarterly detail and funding alignment.

**[S2]** IFRS Foundation, *IAS 1 Presentation of Financial Statements*. https://www.ifrs.org/issued-standards/list-of-standards/ias-1-presentation-of-financial-statements.html — complete statements and accrual basis; see also IAS 1 going-concern assessment and material-uncertainty disclosures in the issued standard. The applicable reporting framework should be selected for the company.

**[S3]** U.S. Bureau of Labor Statistics, *Employer Costs for Employee Compensation — June 2026*, released 9 September 2026. https://www.bls.gov/news.release/ecec.nr0.htm — broad US private-industry wage/benefit mix; use only as contextual reference, not a company-specific payroll assumption.

**[S4]** Stripe, *Net revenue retention for SaaS businesses*, last updated 7 May 2026. https://stripe.com/resources/more/net-revenue-retention — NRR definition, formula and relationship to GRR.

**[S5]** Stripe, *Gross revenue retention explained*, last updated 15 July 2026. https://stripe.com/resources/more/gross-revenue-retention-what-it-is-how-to-calculate-it-and-what-it-can-tell-businesses — GRR definition and formula.

**[S6]** U.S. Securities and Exchange Commission, Office of the Advocate for Small Business Capital Formation, *Ready to Raise CAPITAL* (12 June 2024). https://www.sec.gov/resources-small-businesses/capital-raising-building-blocks/ready-raise-capital — cap table and financial disclosure, runway sizing and plan for proceeds.

**[S7]** U.S. Securities and Exchange Commission, *Common Startup Securities* (12 June 2024). https://www.sec.gov/resources-small-businesses/capital-raising-building-blocks/common-startup-securities — stock classes, RSUs/RSAs, convertible notes and SAFE characteristics.

**[S8]** Y Combinator, *The SAFE — the open standard for startup fundraising*. https://www.ycombinator.com/safe — US and selected non-US forms, post-money SAFE concepts, and instruction to obtain local legal advice.

**[S9]** Y Combinator, *SAFE Conversion Calculator*. https://www.ycombinator.com/safe/calculator — multiple SAFE cap/discount/MFN, option pool and priced-round conversion illustration.

**[S10]** Stripe, *Essential SaaS metrics*. https://stripe.com/en-sg/resources/more/essential-saas-metrics — acquisition, engagement, retention, growth and economic metrics including CAC, payback, churn, MRR/ARR, LTV and burn multiple.

**[S11]** Y Combinator, *A guide to seed fundraising*. https://www.ycombinator.com/library/4A-a-guide-to-seed-fundraising — traction, business model, customer acquisition, team, financial projections and use of funds in a fundraising narrative.

**[S12]** 8020 Consulting, *Building a Subscription-Based Forecast Model*. https://8020consulting.com/wp-content/uploads/2020/12/Subscription-Based-Financial-Modeling.pdf — three-statement modelling, cash runway, working capital and detailed staffing schedules. Practitioner guidance, not an accounting standard.

## 18. Readiness gates and next steps

The existing catalogue metadata says `maturity: GA`, but that label is not empirical proof of a complete model, nor a substitute for project-specific capability evidence. This research note does not change catalogue maturity, runtime availability or project activation.

Before making an evidence-backed forecast-accuracy claim:
1. Freeze the model's accounting perimeter, revenue types, actuals interface, cash definition and scenario contract.
2. Implement deterministic calculation and independent reference cases for all statement/cash identities and edge conditions.
3. Register the revenue/cash forecast protocol, permitted population, rights, cut-offs, baselines, splits, metrics and thresholds before evaluation.
4. Retain every experiment attempt; report failed/inconclusive results and limitations.
5. Activate only a version with accepted evidence through GeFi's shared registry workflow, with permitted use and limitations explicit.
6. Keep the Cap Table Manager as the source of instrument-level ownership calculations and show a scoped handoff rather than duplicate legal logic.

**Recommended product positioning:** “A guided, driver-based startup financial planning model that connects customer acquisition, pricing, hiring and operating costs to cash runway and fundraising scenarios.” Reserve “investor-grade” for exports that pass reconciliation and disclose assumptions, actuals cut-off, source lineage and limitations. Do not promise investor acceptance.
