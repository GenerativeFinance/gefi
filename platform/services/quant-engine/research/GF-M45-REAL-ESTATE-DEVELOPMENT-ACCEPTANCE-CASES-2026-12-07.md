# GF-M45 — Development underwriting acceptance, counterexamples and validation matrix

**Companion to:** [Real-estate development and redevelopment underwriting research](GF-M45-REAL-ESTATE-DEVELOPMENT-RESEARCH-2026-12-07.md)  
**As of:** 7 December 2026  
**Baseline:** `re-development-1.0.0` and `re-development-appraisal-1.0.0`  
**Purpose:** Specify independent future product and numerical acceptance work. This document does not claim that the future cases are implemented or that the model is calibrated.

## A. Non-negotiable status and evidence rules

1. Preserve the current producer and frozen GF-M45 reference study. A changed algorithm requires a new version and a new reference study; never rewrite historical expected outputs.
2. Keep **realised**, **appraised**, **forecast**, **committed**, **contracted**, **receivable** and **collected** values separate.
3. An appraisal mark is not cash, a distribution, a completed sale or realised profit.
4. A passed deterministic arithmetic experiment is not evidence of market accuracy, predictive utility, legal compliance, funding availability or valuation certification.
5. Every market assumption must carry source ID, provider, source/effective/retrieval dates, location, asset type, units, currency, measurement basis, adjustments, confidence and rights status.
6. Missing evidence must remain missing or be an explicit user assumption; do not silently substitute a benchmark or zero.
7. Money remains canonical integer minor units with explicit currency and minor digits. Define the posting/rounding point for each quantity; avoid repeated intermediate rounding.
8. Ratios, yields, cap rates, margins and rates must state whether they are percentages or decimal rates and identify their numerator and denominator.
9. Cash-flow timing, date convention, day count, compounding, payment date and valuation date must be explicit.
10. A scenario that cannot be funded must not return a completed investor IRR, MOIC or profit distribution.
11. Proof-required requests remain blocked unless a separately implemented and reviewed proof relation exists.
12. All future metrics and thresholds must be preregistered before the relevant evaluation population is executed.

## B. Golden definitions

| ID | Measure | Definition |
|---|---|---|
| DEF-01 | GDV | Gross value of completed development under the declared disposal/valuation basis; not automatically cash received |
| DEF-02 | Net proceeds | GDV less explicitly declared sales/disposal/purchaser costs and incentives |
| DEF-03 | Total development cost | Land + hard + soft + abnormal + policy + holding + sales + financing costs as explicitly scoped |
| DEF-04 | Residual land value | GDV less development and finance costs and the required developer return, with timing treatment declared |
| DEF-05 | Project profit | Net project proceeds less the explicitly defined total cost base |
| DEF-06 | Profit on cost | Project profit divided by the stated cost base; excludes time value |
| DEF-07 | Profit on GDV | Project profit divided by explicitly named gross or net GDV |
| DEF-08 | Unlevered project IRR | Dated project cash flows before financing |
| DEF-09 | Levered equity IRR | Dated sponsor equity contributions and distributions after financing |
| DEF-10 | Equity MOIC | Total equity distributions / total equity contributions, with waterfall and interim distributions specified |
| DEF-11 | Peak funding need | Maximum dated cash deficit under the specified funding and reserve policy |
| DEF-12 | Stabilised yield on cost | Stabilised NOI / explicitly defined development cost; only for income-producing assets |
| DEF-13 | Appraised terminal value | Valuation-date or horizon value using declared marks, timing, discounts and costs; not realised cash |

## C. Independent golden arithmetic cases

The following are proposed synthetic cases. Values are intentionally simple so the arithmetic can be hand-checked; they are not market benchmarks.

| ID | Given | Expected result | Why it matters |
|---|---|---|---|
| GOLD-01 | 10 completed units × USD 200,000 gross price | GDV USD 2,000,000 | Basic unit aggregation |
| GOLD-02 | GOLD-01 with 5% sale costs | Net proceeds USD 1,900,000 | Gross vs net distinction |
| GOLD-03 | Net proceeds 1,900,000; total non-land costs 1,200,000; required profit 200,000 | Residual land value USD 500,000 | Residual land bid identity |
| GOLD-04 | Same project; land already purchased for USD 550,000 | Project profit USD 150,000 | Profit is not land value |
| GOLD-05 | Profit USD 150,000 / cost base USD 1,750,000 | Profit on cost 8.571428…% | Denominator clarity |
| GOLD-06 | Profit USD 150,000 / GDV USD 2,000,000 | Profit on GDV 7.5% | Separate margin convention |
| GOLD-07 | Month 0 equity −100; month 12 distribution +120 | Equity MOIC 1.2x; annual IRR 20% | Dated equity return |
| GOLD-08 | Project cash flow −100 at month 0; +110 at month 12; no debt | Unlevered project IRR 10% | Project/equity IRR distinction |
| GOLD-09 | Land 100 + build 100 in month 0; receipts 150 in month 12 | Peak interim funding before receipts is 200 absent debt | Timing vs total profit |
| GOLD-10 | Cost budget 100; actual 115 | Cost variance +15, not silently capped | Budget overrun preservation |
| GOLD-11 | 10 units; 4 contracted; 3 collected | 4 contracted, 3 collected, 1 receivable, 6 unsold | Physical and cash ledgers |
| GOLD-12 | 6 unsold units; supplied mark 100 each; 10% haircut; 5% selling cost | Net inventory mark = 6 × 100 × 0.9 × 0.95 = 513 | Appraisal mark arithmetic |
| GOLD-13 | GOLD-12 expected sale in 12 months; annual discount 10%; holding cost 20 | Discounted mark = 513/1.1 − 20 = 446.3636… before declared rounding | Time value and holding costs |
| GOLD-14 | Receivable 100; expected collection 80%; collection in 6 months | Expected nominal recovery 80; discounted value requires explicit timing/rate | Receivable vs cash |
| GOLD-15 | 12-month cash deficit 50; committed undrawn facility 40; reserve need 15 | Funding gap 25 | Availability and reserves |
| GOLD-16 | Rental asset: stabilised NOI 100; exit cap 5% | Gross exit value 2,000 before costs | Income approach, separate from sale inventory |
| GOLD-17 | NOI 100; exit cap increases 5% to 6% | Exit value falls from 2,000 to 1,666.666… | Exit yield sensitivity |
| GOLD-18 | 100 units; 10 sales/month vs 5 sales/month; fixed holding cost 10/month | Slower absorption adds holding periods and cost; do not keep total carry unchanged | Absorption timing |
| GOLD-19 | Phase A completion delayed one month; sales contract before revised availability | Reject or defer per explicit presale policy; never silently sell unavailable units | Schedule / availability |
| GOLD-20 | Same project cash flows, debt/equity labels removed | Unlevered project cash flow unchanged | Financing isolation |

## D. Input, provenance and policy validation

| ID | Trigger | Required behaviour |
|---|---|---|
| IN-01 | Missing valuation date | Reject valuation/appraisal request |
| IN-02 | Missing project location / jurisdiction | Do not infer local planning, tax or cost rules |
| IN-03 | Cost benchmark without geography or price date | Mark unusable for current estimate or request review |
| IN-04 | Unit price from listing only, no transaction evidence | Label asking-price evidence; do not call achieved comparable |
| IN-05 | Market comparable outside declared geography / time window | Require explicit adjustment or exclude |
| IN-06 | Duplicate source ID with changed content | New immutable source version / digest required |
| IN-07 | Source licence / permitted use unknown | Block external pooling or redistribution; allow only policy-approved manual assumption |
| IN-08 | Currency mismatch among land, costs, debt and sales | Reject or require explicit dated FX conversion |
| IN-09 | Unit mismatch (GFA vs NIA vs saleable area) | Reject; no implicit conversion |
| IN-10 | Gross price mixed with net proceeds | Reject inconsistent calculation basis |
| IN-11 | Missing construction scope exclusions | Flag estimate as incomplete; do not present as fully benchmarked |
| IN-12 | Planning permission is pending but model assumes granted | Explicit scenario assumption and risk state required |
| IN-13 | Required permits or conditions omitted | Incomplete planning gate; do not imply construction-ready status |
| IN-14 | User changes valuation date but source snapshot remains stale | Show stale-source warning or block valuation output |
| IN-15 | Appraisal source has no independent provenance | Label caller-supplied assumption, not verified market value |

## E. Physical programme and cost controls

| ID | Trigger | Required behaviour |
|---|---|---|
| PHY-01 | Units sold exceed phase units | Reject oversale |
| PHY-02 | Contract date precedes availability under no-presale policy | Reject |
| PHY-03 | Duplicate phase or contract identifier | Reject |
| PHY-04 | Phase cost omitted from a required monthly schedule | Reject or explicitly mark incomplete; never silently zero |
| PHY-05 | Actual phase costs exceed budget | Preserve overrun and variance; do not cap spend at budget |
| PHY-06 | Completion date shifts but related sales remain unshifted | Apply explicit policy; reject unavailable sale or show presale contract |
| PHY-07 | Unit mix contains two product types but model is homogeneous-only | Reject unsupported input or route to a future unit-mix version |
| PHY-08 | Floor area / density exceeds planning cap | Reject or flag against the supplied approved limit |
| PHY-09 | Cost escalation changes nominal spend | Apply declared index, date and rounding once; preserve base estimate |
| PHY-10 | Contingency is spent and also retained in forecast cost | Prevent double-counting |
| PHY-11 | Land cost or transaction tax included both in acquisition and other costs | Reconciliation should identify duplicate line |
| PHY-12 | Cost-to-complete exceeds remaining budget / facility commitment | Show explicit funding gap and forecast-at-completion variance |

## F. Revenue, collection and terminal appraisal

| ID | Trigger | Required behaviour |
|---|---|---|
| REV-01 | Contract amount differs from units × price | Reject or reconcile through explicit discount/incentive line |
| REV-02 | Receipt exceeds contracted amount | Reject over-collection |
| REV-03 | Receipt references unknown contract | Reject |
| REV-04 | Contracted sale exists but cash not collected | Receivable remains outstanding |
| REV-05 | Buyer cancellation / default | Record cancellation, retained deposit and resale timing separately |
| REV-06 | Unsold units at horizon and no appraisal evidence | Realised returns remain incomplete / unavailable |
| REV-07 | Appraisal haircut or selling cost outside [0, 100%] | Reject |
| REV-08 | Unsold unit has no per-phase appraisal | Reject incomplete appraisal; no implicit zero or average |
| REV-09 | Appraisal date differs from forecast horizon / valuation date | Reject or require a dated roll-forward |
| REV-10 | Appraisal mark entered into distribution cash | Reject; appraised amount is non-cash |
| REV-11 | Receivable collection fraction is 100% but contract is disputed/defaulted | Require evidence or explicit assumption label |
| REV-12 | Holding period changes but inventory value remains undiscounted | Flag as nominal horizon mark, not present value |
| REV-13 | Sale costs or holding costs are omitted from terminal value | Report gross mark and deductions separately; do not call net proceeds |
| REV-14 | Rental NOI is used as a sale price without cap rate / DCF | Reject invalid valuation basis |

## G. Debt, returns and funding integrity

| ID | Trigger | Required behaviour |
|---|---|---|
| FIN-01 | Debt draw exceeds commitment | Reject or report funding shortfall; no silent overdraw |
| FIN-02 | Rate reset date missing / stale | Mark rate assumption unverified or reject contractual schedule |
| FIN-03 | Day-count convention omitted | Reject interest calculation |
| FIN-04 | Interest capitalised and also paid in cash in same period | Prevent double counting |
| FIN-05 | Debt tail / arrears remain at horizon | No completed realised profit / distribution |
| FIN-06 | Equity contribution is assumed available but not committed | Label as assumed sponsor funding |
| FIN-07 | Project IRR uses levered equity flows | Reject metric label / separate cash-flow series |
| FIN-08 | Equity IRR uses project cash flows before debt | Reject metric label / separate cash-flow series |
| FIN-09 | Non-conventional cash-flow signs cause multiple IRRs | Report multiple/ambiguous roots or use NPV at declared hurdle; do not select silently |
| FIN-10 | MOIC excludes a capital call or includes non-cash appraisal | Reconcile to cash-only investor ledger |
| FIN-11 | Peak equity need calculated on truncated default path | Mark partial path and disclose lower-bound / incomplete coverage |
| FIN-12 | Sources do not equal uses at closing | Reject funding plan or show unfinanced gap |
| FIN-13 | Reserve is released twice | Reject duplicate reserve release |
| FIN-14 | Refinancing proceeds treated as operating income | Separate financing from property operations |
| FIN-15 | Developer profit is compared with profit-on-cost but cost denominator omits land/finance | Explicit denominator policy required |
| FIN-16 | JV promote / preferred return absent | Do not claim investor-specific returns |

## H. Scenario and risk acceptance

| ID | Scenario | Required output |
|---|---|---|
| RISK-01 | Sale price −10%, all else fixed | Profit, residual land value and equity returns change transparently |
| RISK-02 | Absorption halved | Holding period, interest, tax/insurance and peak funding update |
| RISK-03 | Construction cost +10% | Phase variance, cost-to-complete and funding gap update |
| RISK-04 | Construction delayed 3 months | Shifted cash costs / receipts / debt interest and milestone impact |
| RISK-05 | Rates +200 bps | Incremental interest, debt balance and equity need |
| RISK-06 | Exit cap +100 bps | Stabilised asset exit value and equity returns update |
| RISK-07 | Planning delay / density reduction | Units / area / obligations and economics update; no old consent assumption persists |
| RISK-08 | Sales collections delayed 60 days | Receivables and debt carry update independently from contracted sales |
| RISK-09 | Contractor default and reprocurement | Reprocurement costs, schedule and contingency stress; no unsupported probability |
| RISK-10 | Combined downside (price down, costs up, delay, rate up) | Funding gap, break-even price, peak debt and return shortfall |
| RISK-11 | Two-way price × cost sensitivity | Surface and break-even frontier, not only one-way tornado |
| RISK-12 | Correlated market shock | Correlation assumptions disclosed; do not infer probability without calibration |

## I. Rental and mixed-use extension acceptance

These are future-scope cases, not current GF-M45 functionality.

- Rent roll must distinguish contractual rent, market rent, incentives, rent-free periods, voids, arrears and recoveries.
- Lease-up must follow physical availability and legal letting conditions.
- NOI must state whether property taxes, insurance, management, repairs, utilities and service charges are included.
- Debt service and capex must remain outside property NOI unless the metric definition explicitly says otherwise.
- Stabilisation criteria must be supplied (occupancy, NOI, time or other defined condition); do not infer it from one signed lease.
- Terminal value must use a declared forward NOI and exit cap rate or a dated DCF, with transaction costs and terminal debt payoff.
- Mixed-use sales and leases must retain separate cash-flow paths and reconcile to a single property-level cash flow without double counting.

## J. Proposed evaluation protocol

1. Keep the existing GF-M45 preregistration and historical result immutable.
2. For each new algorithm version, publish an input/output declaration: schema, currency, minor digits, units, horizon, date conventions, day count, rounding, missing values, supported asset types, permitted use and limitations.
3. Build independent hand-calculated reference cases before running the producer. Store input digests and expected observations.
4. Add metamorphic tests: increasing costs cannot improve project profit with all else fixed; delaying receipts cannot improve funding need when costs and debt are unchanged; higher discount rates cannot increase positive future-value present value; adding units without cost or revenue inputs must not create profit.
5. Add negative tests for every rejection code and ensure the CI group fails when it collects zero tests.
6. Compare producer results to an independently built workbook or second implementation. Record exact cell / field paths and tolerances. Do not build expected results by calling the producer under test.
7. Run the financial tier with source revision, runtime, input digest, environment digest, artifact receipt and experiment attempt retained.
8. Keep synthetic arithmetic, historical market calibration, predictive evaluation, legal approval and professional valuation review as distinct evidence categories.
9. Do not introduce a statistical holdout or Monte Carlo threshold after inspecting its outputs. Pre-register data rights, information cutoff, splits, baselines, metrics and acceptance thresholds first.
10. Do not promote to an activated institutional capability until #81 version admission, #73 result/evidence ingestion, #67 canonical CI and the relevant project activation / UI controls are satisfied.

## K. Open research questions for product, valuation and risk owners

1. Which first release is intended: for-sale residential, refurbishment/repositioning, commercial lease-up, mixed-use or all of them? These require different cash-flow paths.
2. Which jurisdiction(s) are in scope first, and who approves planning, tax, stamp duty, affordable housing and valuation rule packs?
3. Is the target output a feasibility screen, a residual land bid, a secured-lending valuation, a fund investment case or an ongoing development-control report?
4. Which market data provider(s) are licensed, and what are the update frequency, geographic coverage and permitted redistribution?
5. Are actual QS cost plans / tender returns and project actuals available to benchmark estimates?
6. What valuation basis, date, discount rate / required return and developer profit policy should apply to each use case?
7. Should unsold inventory be appraised at gross sales value, net realisable value, market value or a discounted expected disposal value? This is not one universal answer.
8. How should JV equity, preferred return, promote, tax and investor-specific distributions be represented?
9. What is the intended treatment of contingency, escalation, VAT/GST, recoverable taxes and capitalised interest?
10. Who reviews and approves the assumptions and valuation outputs before any external or investment-committee use?

## L. Primary sources

- [IVSC — IVS 410 Development Property, 31 January 2025](https://ivsc.org/wp-content/uploads/2024/01/IVS-effective-31-January-2025.pdf).
- [RICS — Valuation of development property](https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/valuation-standards/valuation-of-development-property).
- [RICS — Financial viability in planning: conduct and reporting](https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/land-standards/financial-viability-in-planning-conduct-and-reporting).
- [Homes England — Financial viability for housing-led projects](https://www.gov.uk/guidance/financial-viability-for-housing-led-projects).
- [RICS — New Rules of Measurement](https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/construction-standards/nrm).
- [BCIS — Construction cost and price indices](https://www.bcis.co.uk/insight/construction-indices-cost-and-price-indices/).
- [Eurostat — Construction cost index methodology](https://ec.europa.eu/eurostat/cache/metadata/EN/sts_cons_pri_esms_at.htm).
- [ULI — Development for Nondevelopers (2025), Appendix 2](https://knowledge.uli.org/-/media/files/research-reports/2025/development-for-nondevelopers.pdf).
- [ECB Banking Supervision — CRE valuation inspection findings](https://www.bankingsupervision.europa.eu/press/supervisory-newsletters/newsletter/2024/html/ssm.nl240814.en.html).
- [RICS — Developer returns in appraisals research](https://ww3.rics.org/uk/en/journals/land-journal/approaches-to-developer-returns-in-appraisals.html).
- [Altus Group — ARGUS Developer product description](https://www.altusgroup.com/solutions/argus-developer/).

**Use note:** This is a prospective acceptance matrix. The cases above are not represented as current test coverage or observed results. Jurisdictional and valuation policies require qualified local review.
