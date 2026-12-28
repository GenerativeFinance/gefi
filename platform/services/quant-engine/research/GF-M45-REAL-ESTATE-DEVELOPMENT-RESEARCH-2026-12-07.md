# GF-M45 — Real-estate development and redevelopment underwriting research

**As of:** 7 December 2026  
**Target:** GeFi model page `/explore/models/re-development-modeler`  
**Model:** GF-M45 · `model-re-development-modeler` · `re-development-1.0.0`  
**Companion:** [Acceptance, counterexample and validation matrix](GF-M45-REAL-ESTATE-DEVELOPMENT-ACCEPTANCE-CASES-2026-12-07.md)  
**Scope:** Independent domain research and implementation-gap analysis. This document does not change the engine, certify a valuation, activate the catalogue capability or claim investment performance.

## 1. Executive assessment

GF-M45 is best described today as a **monthly, phased, for-sale development cash and debt ledger with a separate terminal appraisal adapter**. It is not yet a universal real-estate development feasibility system, a residual land valuation service, a rental-development stabilisation model or a market-data-backed valuation engine.

The existing core has meaningful controls: phases and completion dates, per-phase construction budgets and monthly cost postings, whole-unit contracts, separate identified cash receipts, debt schedules, funding shortfalls, unsold-unit and receivable tracking, and strict rejection of premature sales, oversales, duplicate receipts and over-collections. It reports a scheduled peak-equity need and only emits realised profit, distribution, MOIC and dated equity IRR when the defined cash-realisation and debt-funding conditions are met. A separate appraisal producer can mark unsold inventory and receivables using supplied assumptions without overwriting the realised metrics.

That is a sound, deliberately narrow foundation. The research identifies material differences between this foundation and the broader product promise and professional development-appraisal practice:

1. **The model is currently a for-sale homogeneous-unit ledger.** The core does not yet represent differentiated unit types/mix, pre-sales/deposits, commercial leasing, lease-up or stabilised operating cash flow.
2. **The engine does not yet calculate a full residual land value or a market-supported GDV.** Land, other costs, phase costs, contracts and receipts are supplied; the engine does not establish planning capacity, highest and best use, comparables or a supportable sales/rent schedule.
3. **The appraisal adapter is an undiscounted horizon mark.** It applies supplied unit marks, haircuts, selling costs and receivable collection fractions, but no time value, interim holding cost or sale timing. Its outputs are explicitly appraised rather than realised and are not distributable cash.
4. **Cost and revenue evidence are not a verified benchmark feed.** The model page's market/type cost-benchmark language should not be interpreted as proof that a licensed, current, location-specific benchmark database is connected to the calculation engine.
5. **The return vocabulary needs to be precise.** The current dated return series is built from sponsor/developer equity contributions and the final residual distribution. It is an equity cash-flow return, not the unlevered project IRR. Project-level unlevered NPV/IRR, levered equity IRR, profit-on-cost, profit-on-GDV and development yield should be separate outputs with explicit definitions.

**Recommendation:** preserve the deterministic GF-M45 producer and its historical evidence. Evolve the product in separately versioned, testable layers: (a) development appraisal and residual land bid, (b) explicit cost/revenue evidence and unit mix, (c) rental/stabilisation, and (d) richer capital-stack and investor-waterfall analysis. Do not make a broad rewrite or silently reinterpret existing outputs.

## 2. Research method and evidence hierarchy

This review triangulates:

- International Valuation Standards (IVS 410, Development Property), effective 31 January 2025;
- RICS Valuation of Development Property and RICS financial-viability / construction-cost-management material;
- Homes England's financial viability guidance for housing-led schemes (England-specific);
- the Urban Land Institute's 2025 *Development for Nondevelopers* feasibility appendix;
- official Eurostat construction cost / producer-price index methodology;
- BCIS explanation of construction cost and tender-price indices;
- commercial software capability descriptions (ARGUS Developer) as product-comparison evidence, not as a normative standard;
- GeFi's current model definition, engine, appraisal adapter, handoff, frozen fixtures, registered protocol and experiment report.

Evidence hierarchy for a production model should be: applicable legislation and adopted planning conditions; signed project documents and verified actuals; independently reviewed market transactions and professional valuation evidence; contractor / QS estimates and tender data; official statistical indices; then explicitly labelled sponsor assumptions. Vendor marketing material and model-generated estimates must not be treated as independent evidence.

This research is domain/product guidance, not a legal opinion or a RICS/IVSC valuation. RICS and UK government guidance have a UK scope; IVS is an international valuation framework, not a substitute for local law. US, UK, EU member-state and other local rules must be configured by jurisdiction and valuation date rather than treated as interchangeable.

## 3. What the standards say

### 3.1 Development property is a special valuation problem

IVS 410 defines development property around redevelopment required to achieve highest and best use, or improvements contemplated or in progress at the valuation date. Its structure requires a defined scope and basis of value, selection of an appropriate market, income, cost or residual method, scrutiny of data and inputs, suitable valuation models, and transparent documentation/reporting. The residual method is not a free-standing shortcut: the model and the valuer remain responsible for the conclusion.

The RICS development-property standard similarly emphasises the diversity and complexity of development projects, the potential for high variation and optionality, and the need to read the guidance with the current Red Book / IVS framework. A model should therefore record what is being valued (site, partially completed development, completed asset, or investment interest), the valuation date, assumed planning position, basis of value, purpose, special assumptions and intended users.

**Product implication:** GF-M45 should identify itself as a scenario and feasibility model unless/until it has the evidence, governance and review needed to produce a professional valuation. A modelled land bid is not automatically market value; an appraised terminal inventory mark is not a realised sale.

### 3.2 Residual land value and development viability are different questions

For a simplified static residual:

`Residual Land Value = Gross Development Value - Development Costs - Finance Costs - Required Developer Return`

For a project whose land has already been acquired:

`Residual Development Profit = Net Development Proceeds - Land Cost - Other Development Costs - Finance Costs`

These are related but not interchangeable. RICS explicitly distinguishes residual land valuation (an output of land value) from development appraisal (an output of profitability or viability). Homes England likewise distinguishes residual profit/value from residual land value and notes that the latter is the amount a developer can afford to pay for land after costs and an appropriate profit allowance.

A static residual can be useful for an early feasibility screen. For a long, phased or complex redevelopment, a dated discounted cash-flow model is generally more informative because costs, receipts, finance and risk occur at different times. The valuation date, timing assumptions and discount/return basis must be explicit. A residual land value calculated from undiscounted totals can overstate the amount supportable for a long-duration scheme.

**Product implication:** provide distinct modes and labels:
- *Project feasibility*: expected profit/return using a supplied land cost.
- *Residual land bid*: maximum supportable land price under a declared profit or return requirement.
- *Development-property valuation*: valuation-date value using a selected valuation method, basis, assumptions and risk allowance.

Do not label the first output "land value" unless the land residual is actually solved for.

### 3.3 Dynamic cash flow is required for funding and timing decisions

ULI's 2025 feasibility material separates an initial summary of revenue, land and development costs, interest and profit from discounted cash-flow analysis that assigns receipts and expenditure to periods. It notes that cash-flow analysis can compute project returns, loan requirements and JV-partner returns; combining development and operating periods is more complete for income-producing assets. It also highlights the value of monthly projections for sponsor and lender funding needs.

RICS research into developer returns finds that traditional residual methods and profit margins on cost/value remain common, especially among smaller residential developers, while larger and commercial/mixed-use schemes more often use cash-flow techniques and return measures. Profit margin alone does not account for timing. It should not replace NPV/IRR when timing is material.

**Product implication:** preserve monthly timing, but distinguish project and equity cash flows. Add dated unlevered project cash flow before financing, levered equity cash flow after financing, and any investor/JV waterfall as separate ledgers.

## 4. Recommended underwriting workflow

A robust redevelopment model should follow a traceable sequence. Each stage should be independently reviewable and carry its own assumptions, evidence and status.

### 4.1 Site, existing asset and planning baseline

Capture:
- Site and asset identifiers, location, land area, existing use and existing improvements.
- Existing-use value and alternative-use scenarios where relevant.
- Acquisition date, price, transaction taxes/duties, legal and due-diligence costs.
- Ownership/title constraints, easements, covenants, leases, vacant-possession assumptions and relocation costs.
- Planning status: existing consent, proposed use, density/FAR/plot ratio, height, unit count, parking, affordable-housing obligations, permitted floor area and planning conditions.
- Demolition, contamination, remediation, flood, heritage, utilities, access, ground and environmental constraints.
- Entitlement milestones, dependencies, appeal risk, decision dates, pre-commencement conditions and expiry.

**Control:** distinguish confirmed facts, signed commitments, professional opinions, sponsor assumptions and unresolved diligence. Planning capacity must not be inferred from a generic density input.

### 4.2 Development programme and physical schedule

Represent the scheme as phases and, when appropriate, buildings, unit types and commercial components. Each phase should have:
- Product/type, gross and net saleable or lettable area, unit count, floor area and parking/ancillary space.
- Start, procurement, construction, practical completion, certification, handover and availability dates.
- Construction progress / cost curve and dependencies on utilities, access, permits and other phases.
- Planned versus actual completion and an explicit delay scenario.
- Phase-level cost budget, committed contract value, approved changes, forecast final cost and cost-to-complete.

A phase is not automatically saleable or lettable on a forecast date. Availability should be linked to the relevant completion, legal occupancy / certification and contractual conditions where the jurisdiction requires them.

### 4.3 Gross development value (GDV) and revenue

For-sale revenue should be built from a unit schedule rather than one undifferentiated price:
- Unit type, floor/area, orientation/quality, tenure, parking and ancillary value.
- Evidence-backed achieved/asking comparables with date, geography, adjustment rationale, source and confidence.
- Gross price, incentives/discounts, broker and marketing fees, legal/disposition costs and net proceeds.
- Contract date, deposit / instalment schedule, completion date, expected collection date, cancellation/default probability or explicitly deterministic default case.
- Sales velocity / absorption by product and phase, launch timing, seasonality and unsold inventory.

Commercial or rental-led revenue needs a separate rent-roll / lease-up path: achievable rent, rent-free periods, tenant incentives, lease start/expiry, indexation, break/renewal options, occupancy, voids, bad debt, operating expenses, service-charge recovery, stabilisation date and net operating income. For an income-producing exit, state whether terminal value uses a capitalisation of forward NOI or a DCF, and disclose the exit yield/cap rate and transaction costs.

Do not add sale contracts, receivables and cash receipts together as though they were the same economic quantity. Preserve contract value, billed/contracted receivable, cash collected and expected terminal recovery as distinct states.

### 4.4 Development costs

Use a transparent cost breakdown rather than relying on a single opaque "other cost" line. At minimum:
- Land acquisition, transaction tax/duty, legal, survey, title and due diligence.
- Demolition, enabling, remediation, groundworks, site preparation and abnormal works.
- Main construction by phase / element / trade, preliminaries, contractor overhead and profit.
- Design, architecture, engineering, project management, quantity surveying, planning and other professional fees.
- Infrastructure, roads, utilities, drainage, public realm, landscaping and off-site contributions.
- Permits, statutory charges, development contributions, affordable-housing / policy obligations where applicable.
- Insurance, security, temporary works, testing, certification and commissioning.
- Sales/letting agency, marketing, legal/disposition and purchaser incentives.
- Property taxes, rates, insurance and security during holding/lease-up.
- Financing fees, commitment/undrawn fees, interest, hedging, lender legal fees and exit/refinancing costs.
- Contingency, escalation, VAT/GST/sales taxes and recoverability assumptions, clearly separated.

RICS NRM provides a standardised framework for measurement, cost estimating and cost planning. NRM 1 is particularly relevant to order-of-cost estimates and cost plans; NRM 2 supports detailed measurement. For each benchmark, retain the measurement basis, inclusion/exclusion, location, date, building type/specification, size, procurement route and index basis. A per-square-foot benchmark is not portable across locations or specifications without documented adjustment.

### 4.5 Construction cost benchmarking and actuals

The model page should distinguish *benchmark data* from *project-specific estimate* and *actual cost*. A credible benchmark record includes:
- Publisher/provider and licence / permitted use.
- Geography and location factor, asset type, quality/specification, size and procurement method.
- Price base date and update / retrieval date.
- Measurement convention (gross internal area, gross floor area, net saleable area, elemental or trade basis).
- Included/excluded items and tax treatment.
- Index name, base period, value and transformation applied.
- Sample size / dispersion where supplied, source document or tender ID and confidence.

BCIS describes its indices as estimating movements in construction prices or resource costs under stated methodologies; it distinguishes tender price measures from resource-cost measures. Eurostat's residential construction cost index is a weighted labour/material input measure and does not include productivity, contractor margins or taxes linked to the activity. Neither index is a substitute for a project-specific bill of quantities, tender or QS estimate. Indexation updates a known comparable cost base; it does not magically generate a local project estimate.

**Control:** do not use a single generic inflation factor for all cost categories. Labour, materials, plant, professional fees, land and finance have different drivers and timing.

### 4.6 Financing and cash availability

The financing schedule should explicitly model:
- Senior secured construction facility, acquisition bridge, mezzanine, preferred equity and common equity as separate instruments.
- Commitment, availability period, draw conditions, draw order, maximum LTC/LTV, fees and unused commitment fees.
- Reference rate, spread, floor, reset frequency, day-count convention, payment dates, capitalisation policy and rate scenario.
- Interest reserve, debt-service reserve, minimum cash, cash sweep and mandatory amortisation.
- Pre-sales / presale eligibility and advance rates, if the relevant lender permits them.
- Covenants, valuation tests, cost-to-complete tests, completion guarantees and default / stop-draw triggers.
- Refinancing, maturity extension, repayment, break costs, release prices and exit payoff.
- Equity contributions, calls, timing, priority, preferred return, promote / carried interest and JV distribution waterfall.

A funding plan should show sources and uses, monthly opening/closing cash, draws, interest, fees, repayments, arrears, reserves, shortfalls and peak funding. A positive total project margin does not imply that the project can meet an interim cash call. Conversely, a modelled equity requirement is not evidence that equity is committed or debt is available.

### 4.7 Returns and output definitions

At minimum, keep these metrics separate:

| Metric | Definition / denominator | Required caveat |
|---|---|---|
| Gross development value | Gross completed sale / investment value | Not net cash proceeds |
| Net development proceeds | GDV less applicable purchaser/sale/disposition costs | State what is deducted |
| Total development cost | Land + hard + soft + abnormal + policy + sales + holding + finance, with tax treatment stated | Avoid double-counting finance |
| Development profit | Net proceeds less stated total cost | Specify whether finance, tax and land are included |
| Profit on cost | Development profit / defined development cost base | Timing is ignored |
| Profit on GDV | Development profit / GDV or net GDV, explicitly named | Denominator must be clear |
| Residual land value | GDV less development costs, finance and required return | Not project profit |
| Unlevered project NPV / IRR | Project cash flows before debt/equity financing | Discount rate, dates and tax basis required |
| Levered equity IRR / MOIC | Sponsor cash contributions and distributions | Equity-only; waterfall and fees matter |
| Peak funding / peak equity | Maximum dated cumulative cash deficit under stated draw and service assumptions | Not a commitment or guaranteed availability |
| Stabilised yield on cost | Stabilised NOI / defined total development cost | Only for income-producing asset; NOI and cost basis explicit |
| Exit value | Forward NOI / exit cap rate or DCF | State forward period, cap rate, sale costs and terminal date |

The current `developerIrr` is generated from negative dated equity contributions and a final distribution. Label it as a developer/sponsor-equity IRR (subject to the exact cash-flow convention); do not call it unlevered project IRR. Add NPV and multiple-IRR diagnostics before presenting IRR as a unique decision metric.

## 5. Sensitivity, scenarios and risk

Development appraisal is unusually sensitive to small changes in assumptions. IVS 410 and RICS guidance warn that residual outputs can be highly sensitive to forecast cash flows and inputs; significant factors should receive separate sensitivity analysis. The European Central Bank's supervisory observations on CRE valuations also highlight stale assumptions after changes in construction costs and interest rates. A model should therefore report the assumption set and the date at which evidence was current.

Recommended base / downside / severe-downside / upside scenarios should be explicit and internally coherent. At a minimum test:
- Sale prices / rents down; incentives and voids up.
- Absorption slower, sales launch delayed and completion delayed.
- Hard costs, abnormal costs, fees and contingency higher.
- Interest rates / spreads higher; facility availability reduced; draw timing changed.
- Exit cap rate higher and/or forward NOI lower.
- Planning delay, consent conditions, affordable-housing obligations or permitted density changed.
- Contractor default, reprocurement, defects, remediation and insurance claims.
- Receivable collection delay/default and unsold inventory held beyond forecast horizon.
- FX / inflation shocks where the project's revenue, cost and debt currencies differ.

Use one-at-a-time sensitivity to explain local impact and multi-variable scenarios to show plausible combined outcomes. A tornado chart is useful but does not capture correlation. Monte Carlo should only be introduced when distributions, dependence assumptions, calibration sample, sampling method and output uncertainty are defensible; do not convert arbitrary ranges into a probability of success. Report the cash shortfall, additional equity required, peak debt, covenant breaches, break-even price/rent, break-even absorption and required land bid in downside cases.

The open implementation PR [#718](https://github.com/GenerativeFinance/gefi/pull/718) is a separate in-flight slice for phase cost, completion and collection stress. This research PR does not duplicate or claim that work is merged.

## 6. Data sources and benchmark strategy

A multi-jurisdiction model should use source adapters with provenance, not one global spreadsheet of unqualified averages.

| Input | Preferred evidence | Minimum metadata |
|---|---|---|
| Land / site value | Recent arm's-length land transactions; independent valuation; existing-use and alternative-use evidence | Transaction date, location, use, consent, area, density, conditions, adjustments |
| Sale prices | Completed transactions first; listings only as secondary evidence | Unit attributes, transaction date, net/gross, incentives, source and comparability |
| Rents / yields | Executed leases, leasing agents, institutional market reports, completed investment transactions | Lease terms, incentives, vacancy, NOI definition, transaction date |
| Construction | QS estimate, tender returns, signed contracts, project actuals; BCIS / local equivalents for movement and comparison | Element, scope, measurement basis, location, date, specification, procurement |
| Inflation / indices | Official statistical agencies and licensed construction indices | Index series, base, publication date, geographic coverage, inclusions |
| Rates / finance | Executed term sheet, lender quote, published benchmark curve plus contractual spread | Currency, effective date, reset, floor, day count, fees, covenants |
| Planning / obligations | Official planning portal, adopted plan, permit, decision notice, signed agreement | Jurisdiction, document ID, status, effective date, conditions |
| Taxes / duties | Applicable official tax authority and dated local rules | Entity, transaction type, location, effective date, recoverability |

Sources should be versioned and snapshotted per run. Every market assumption needs a citation/source ID, retrieval date, effective date, geography, units, adjustments and confidence. If no admissible evidence exists, accept an explicitly user-supplied assumption and label it unverified; do not silently substitute a global average.

## 7. Current GF-M45 implementation compared with the research

The table below distinguishes implemented behaviour from product-page language and future recommendations. It is based on the current `main` source as inspected on 7 December 2026.

| Area | Current verified behaviour | Gap / implication |
|---|---|---|
| Time grid | Up to 120 consecutive first-of-month periods; actual calendar-month debt accrual | No arbitrary daily/weekly schedule or longer-than-10-year horizon |
| Physical programme | Up to 100 phases; whole homogeneous units per phase; supplied completion dates | No unit-type mix, floor area, density, GFA/NLA or planning capacity engine |
| Construction costs | Monthly per-phase costs, budget and variance; land and other cash costs | No elemental cost plan, cost commitments, escalation engine or benchmark feed evidenced in core |
| Sales | Whole-unit contracts at period start for completed/available unsold units | No presales, deposits, staged payment terms, cancellation or buyer-default logic |
| Collections | Separately identified end-period receipts against contracts; overcollection and duplicate receipts rejected | No probabilistic collection or default model; receipt dates supplied |
| Finance | Reuses debt schedule with facilities, draw actions, interest, fees, reserves and arrears policies | No proof that a lender will fund the requested amount; no full investor/JV waterfall |
| Cash / equity | Period cash, funding status, peak scheduled equity need and debt tail | Equity need is a scenario calculation; if default truncates, coverage is partial |
| Realised returns | Profit, final distribution, MOIC and dated equity IRR only for fully realised and funded path | Not a full residual land bid, unlevered project IRR/NPV, tax model or portfolio return |
| Unsold inventory | Core leaves it unvalued and realised returns incomplete | Correctly avoids inventing sale value; requires explicit appraisal adapter |
| Terminal appraisal | Supplied per-phase marks, haircut, selling cost and receivable collection fraction | No holding cost, discounting, sale timing, market evidence validation or cash distribution |
| Rental / commercial | Not implemented in GF-M45 core | Need separate rent-roll, lease-up, NOI and stabilised exit pathway |
| Evidence | Synthetic hand-derived references and registered experiment | No calibrated market data, predictive accuracy or live benchmark coverage |

### 7.1 Existing experiment status

The registered GF-M45 protocol is `platform/evaluation/gfm_protocols/GF-M45.json`. Its frozen population is seven public synthetic cases and its declared perturbation grid adds three executions, for ten executions total. The recorded experiment reports:
- 25/25 independent reference checks agree;
- zero unit-conservation violations across 42 phase-month observations;
- zero cost-budget residual across 21 phase observations;
- zero premature-sale violations across 29 contracts;
- zero collection-reconciliation residual across 21 observations;
- zero development-cash residual across 19 debt periods;
- zero re-execution mismatches across 10 executions.

The registered descriptive values include a peak-equity need of USD 5,237.20, developer profit of USD 12,192.00, developer equity IRR of 88.8834 (annual rate) and terminal debt exposure up to USD 6,033.60 for the reference synthetic population. These are **fixture-specific synthetic observations**, not a return forecast, benchmark, expected margin, market estimate or performance threshold.

The separate appraisal adapter has its own five-case / twelve-check owner reference study in the Session 06 owner plan. That is a deterministic arithmetic replay, not a market valuation validation. The shared catalogue remains planned / not_run until the required version admission, project activation, result/evidence and UI gates are satisfied. Complete-workload proof remains unsupported.

## 8. Prioritised product roadmap

### P0 — truthful presentation and decision-grade definitions

1. Publish an explicit "current scope and limitations" section on the model page.
2. Separate project cash flow from equity cash flow; relabel the existing dated return as equity IRR.
3. Expose realised and appraised outputs as separate panels and prohibit appraised amounts from entering distributions.
4. Show the model's horizon, monthly timing, supported unit/phase constraints and missing rental/presale functionality.
5. Add a source and assumptions register: source, date, geography, units, status and confidence.
6. Display model version, run status, experiment status and assurance independently.

### P1 — development appraisal and residual land bid

1. Add an independently versioned appraisal producer with dated cash flows, discounting and a valuation date.
2. Add a residual land bid solver for a user-selected return constraint (profit-on-GDV, profit-on-cost or target equity/project IRR) with clear formula and output label.
3. Add cost categories, transaction costs, professional fees, policy costs, contingency, inflation and sales/disposition costs.
4. Add unit type / product mix and price evidence; preserve phase-level reconciliation.
5. Add sale timing and receivable collection timing to terminal appraisal; include holding costs and debt carry to realisation.

### P2 — rental and mixed-use pathway

1. Add rent-roll and lease contract schedules with incentives, voids, lease-up and bad debt.
2. Add operating expenses, recoveries, NOI, stabilisation and forward-NOI exit capitalisation / DCF.
3. Support mixed-use projects with separate residential sales and commercial income components.
4. Keep the RE Acquisition Underwriter integration separate and versioned; do not assume it provides the development-phase logic.

### P3 — institutional capital stack and risk

1. Add equity classes, preferred return, promote and JV waterfall.
2. Add cost-to-complete, draw eligibility, lender covenants, reserve headroom and debt refinancing.
3. Add correlated downside scenarios and break-even surfaces.
4. Add market data adapters and jurisdiction-specific planning / tax / transaction cost packs with dated provenance.
5. Only consider probabilistic forecasting after a permitted, representative dataset and preregistered out-of-sample protocol exist.

### 8.1 Suggested page-level model contract

The public page should answer, without ambiguity:
- **What it does:** phased monthly cash and debt underwriting for for-sale development with unit availability, contracts, collections and funding.
- **What it does not yet do:** market valuation, planning approval, automatic benchmark sourcing, unit-mix pricing, presales, rental lease-up or stabilised valuation.
- **Key outputs:** peak scheduled equity need, debt schedule / funding shortfall, budget variance, unsold units, receivables, realised profit / MOIC / equity IRR when complete, and separately labelled provisional appraisal.
- **Required inputs:** phase and unit counts, completion dates, monthly costs, land/other cash costs, contract prices, collections, equity contributions and financing terms.
- **Evidence:** current model version, frozen synthetic reference study, limitations and source dates.
- **Use boundary:** research / scenario analysis only until authorised model-version activation and review. No guarantee of planning, funding, sales, valuation or investment returns.

## 9. Research conclusion

GF-M45 has the right core control philosophy for a narrow development ledger: physical availability, contract value, cash collection, debt service and unsold inventory are not conflated. The next step is not to weaken those controls by filling missing values with assumptions. It is to make the broader underwriting workflow explicit and modular.

The most important upgrade is to bridge the current ledger to a **dated, evidence-backed development appraisal** while retaining a strict boundary between forecast, appraised and realised amounts. Residual land value, unlevered project returns, sponsor equity returns and rental stabilisation should be different outputs with different cash-flow bases. Until evidence and integration gates are met, the page should present GF-M45 as a deterministic research model with a passed synthetic numerical experiment—not as a calibrated or institutionally validated investment underwriting product.

## 10. Sources

**Primary standards and public guidance**

- [IVSC — International Valuation Standards, effective 31 January 2025, IVS 410 Development Property](https://ivsc.org/wp-content/uploads/2024/01/IVS-effective-31-January-2025.pdf) — development-property scope, valuation approaches, residual method, data, models and reporting.
- [RICS — Valuation of development property](https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/valuation-standards/valuation-of-development-property) — professional standard to be read with current Red Book / IVS 410.
- [RICS — Financial viability in planning: conduct and reporting](https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/land-standards/financial-viability-in-planning-conduct-and-reporting) — mandatory professional conduct and reporting requirements in the UK planning context.
- [Homes England — Financial viability for housing-led projects](https://www.gov.uk/guidance/financial-viability-for-housing-led-projects) — GDV, total development costs, profit, residual land value, benchmark land value and assumptions checklist (England-specific).
- [MHCLG — The MHCLG Appraisal Guide](https://www.gov.uk/government/publications/the-mhclg-appraisal-guide/the-mhclg-appraisal-guide) — economic appraisal and residual land-price framing.
- [RICS — New Rules of Measurement (NRM)](https://www.rics.org/profession-standards/rics-standards-and-guidance/sector-standards/construction-standards/nrm) — cost estimating, cost planning and measurement.
- [BCIS — Construction indices: cost and price indices](https://www.bcis.co.uk/insight/construction-indices-cost-and-price-indices/) — distinction between tender prices and resource costs and index methodology.
- [Eurostat — Producer prices in construction or construction costs](https://ec.europa.eu/eurostat/cache/metadata/EN/sts_cons_pri_esms_at.htm) — residential construction cost-index scope and exclusions; metadata updated 11 June 2026.
- [ULI — Development for Nondevelopers (2025), Appendix 2: Financial Feasibility Analysis](https://knowledge.uli.org/-/media/files/research-reports/2025/development-for-nondevelopers.pdf) — staged feasibility, DCF, development/operating periods and monthly funding needs.
- [ECB Banking Supervision — Commercial real estate valuations: insights from on-site inspections](https://www.bankingsupervision.europa.eu/press/supervisory-newsletters/newsletter/2024/html/ssm.nl240814.en.html) — caution on stale residual inputs, changing construction costs and rates.
- [RICS — APC: valuation approaches and methods](https://www.rics.org/content/rics/uk/en/journals/property-journal/apc-5-valuation-methods.html) — distinction between residual land valuation and development viability appraisal.
- [RICS — Approaches to developer returns in appraisals](https://ww3.rics.org/uk/en/journals/land-journal/approaches-to-developer-returns-in-appraisals.html) — observed use of residual, cash-flow and margin return metrics.
- [Altus Group — ARGUS Developer](https://www.altusgroup.com/solutions/argus-developer/) — commercial product comparison for phasing, residual land value, scenarios, cost control, actuals and reporting (vendor description, not independent validation).

**GeFi source of truth**

- [Current model catalogue page source](https://github.com/GenerativeFinance/gefi/blob/main/archive/2026-jekyll-claims/_models/re-development-modeler.md) — legacy/Jekyll model description; the root Jekyll site is deprecated for new product work.
- [GF-M45 numerical handoff](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/RE-DEVELOPMENT-HANDOFF.md).
- [GF-M45 appraisal and project-finance adapter handoff](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/PROJECT-FINANCE-ADAPTERS-HANDOFF.md).
- [GF-M45 preregistered protocol](https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/gfm_protocols/GF-M45.json).
- [Session 03 registered experiment results](https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/GFM-EXPERIMENTS-S03.md).
- [Session 03 model evidence and acceptance gates](https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/session03-model-evidence.md).
- [Model registry and activation requirements](https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/model-capabilities.md).
- [Model implementation issue #157](https://github.com/GenerativeFinance/gefi/issues/157).

**Interpretation note:** Sources are linked for independent verification. A source's existence does not mean GeFi has a licence, feed, integration or permission to reproduce its data. Standards and statutory guidance must be checked for the applicable jurisdiction, effective date, asset type and intended use before being used as binding rules.
