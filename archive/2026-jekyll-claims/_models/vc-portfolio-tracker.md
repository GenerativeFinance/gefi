---
title: VC Portfolio Tracker
slug: vc-portfolio-tracker
category: Venture / Growth
featured: false
risk: low
maturity: GA
federated: true
price: 99
jurisdictions: [US, UK, EU]
lead: Portfolio marks rolled up to fund-level MOIC, IRR, DPI and TVPI, with concentration views and a federated peer-median benchmark.
metrics:
  - { label: "Fund metrics",     value: "MOIC / IRR / DPI / TVPI" }
  - { label: "Concentration",    value: "Sector / geo / stage / vintage" }
  - { label: "Peer benchmark",   value: "Federated median" }
  - { label: "Mark methodology", value: "Consistency-checked" }
analytics: true
demo:
  output: table
  cta: Roll up the fund
  lead: Positions roll into fund metrics. TVPI and DPI are shown together because the gap between them is the part that is still an opinion.
  columns: [Metric, Fund, Peer median]
  row_labels: [MOIC, Gross IRR, DPI, TVPI, Top-3 concentration]
  row_count: 5
  fields:
    - name: vintage
      type: number
      label: Vintage
      value: 2021
      min: 2000
      max: 2030
    - name: positions
      type: number
      label: Positions
      value: 34
      min: 1
      max: 500
    - name: deployed
      type: number
      label: Capital deployed
      value: 78000000
      min: 0
      step: 1000000
      unit: USD
    - name: benchmark
      type: checkbox
      label: Compare against federated peer median
      value: true
---

## What it does

The VC Portfolio Tracker is a fund- and investment-level monitoring layer for venture and growth equity managers. It maintains an as-of-dated view of each portfolio position — company, security/instrument, investment date, invested cost, ownership, latest approved fair-value mark, realised proceeds and follow-on activity — and rolls those records into **fund-level MOIC, IRR, DPI, RVPI and TVPI**. It adds concentration views by company, sector, geography, stage and vintage, plus a federated peer-median benchmark where data-partner onboarding and comparison eligibility permit it.

It is designed to answer five separate questions without collapsing them into one headline return:

1. How much capital has the fund committed, called, deployed, reserved and returned?
2. What is the approved fair value of the remaining portfolio at the reporting date, and how much of the reported value is still unrealised?
3. How much ownership and economic exposure does the fund retain after subsequent rounds, option-pool changes, conversions and partial exits?
4. How concentrated is the fund, and what liquidity or follow-on needs could change that exposure?
5. How does the fund compare with a relevant peer cohort after adjusting for vintage, strategy, geography, fund stage and mark methodology?

The tracker is a **monitoring and aggregation layer**, not a substitute for fund accounting, a legal register, independent valuation approval, a fund administrator, or investment committee judgment. It consumes approved transactions, holdings, cash flows, company reports, cap-table snapshots and marks. It should not silently infer missing ownership, fabricate a price, revalue a company solely because a new financing round occurred, or treat an AI-generated estimate as an approved mark.

## DPI and TVPI belong side by side

TVPI includes both realised distributions and residual value. DPI counts only cash (and any other specifically permitted distribution amount under the selected reporting methodology) actually returned to investors. RVPI is the residual unrealised value divided by paid-in capital. The core identity is:

`TVPI = DPI + RVPI = (Cumulative distributions + Residual value) / Paid-in capital`

The denominator, audience perspective and gross/net basis must be consistent. For fund-level LP reporting, paid-in capital normally means called/contributed capital rather than total commitments. Gross investment-level multiples and net LP multiples are different measures and must not share an unlabeled field.

A fund reporting 2.8x TVPI and 0.3x DPI has produced a view of value, not 2.8x cash back. That may be appropriate for its vintage, but the dashboard must make the 2.5x RVPI contribution prominent. A high TVPI supported by unrealised marks is exposed to future rounds, operating outcomes, dilution, exit multiples, liquidity and valuation judgment. The same TVPI supported by realised cash has a different risk profile.

Always display DPI, RVPI and TVPI together, including valuation date, gross/net basis, reporting currency and calculation perspective. Where paid-in capital is zero, multiples are unavailable rather than infinite. Where residual value or distributions are missing, the output is incomplete; do not silently substitute zero. The public-facing catalogue demo values are illustrative and must never be represented as observed fund results.

## Fund and portfolio data model

### Fund, vehicle and commitment perimeter

Record the reporting fund and each included parallel, feeder, blocker, co-investment or continuation vehicle. Capture fund name and identifier, vintage, strategy, geography, base currency, commitment size, investment period, fund term, reporting period, close dates, and whether the displayed perimeter is fund-only, aggregated vehicles, or a selected investor allocation.

Keep separate:
- committed capital;
- called/contributed capital;
- paid-in capital under the chosen performance convention;
- invested/deployed cost;
- follow-on reserves and other designated reserves;
- recalled/recycled capital, with contractual basis;
- cumulative distributions;
- remaining unfunded commitments;
- residual NAV and liabilities, where within the reporting perimeter.

A capital call is not the same as an investment. Calls may fund investments, fees, expenses, working capital or facility repayment. Fund-to-LP and fund-to-investment cash flows must remain separately identifiable. Recycling, recallable distributions, subscription-facility activity and non-pro-rata allocations must follow the governing LPA and the selected performance methodology. Never double count a recycled distribution as both a new source of investment proceeds and a second independent return to LPs.

### Investment and instrument records

Each position should have a stable internal ID and source-company identity, with at least: company legal/display name, instrument/security class, entry date, entry round/stage, currency, amount invested, transaction costs where relevant, share or unit count, price per share, ownership percentage, fully diluted denominator definition, rights summary, follow-on rounds, partial exits, realised proceeds, current mark, mark date, mark source, reviewer, and status.

Ownership is not a static input. Track issued ownership separately from as-converted and fully diluted scenario ownership. Reconcile dilution from new rounds, option-pool expansions, warrants, SAFEs, convertible notes, share splits, transfers, secondary sales and other events. The tracker may display ownership from an approved cap-table service, but it should not claim the portfolio screen is the authoritative statutory register.

Distinguish:
- security cost and carrying value;
- current fair value of the fund's specific instrument;
- gross company enterprise/equity value;
- fund's security-level attributable value;
- fund-level NAV after fund liabilities and accruals;
- cash already distributed to LPs.

A headline company valuation cannot be multiplied by an ownership percentage without considering security class, preferences, conversion, dilution, options, debt, cash, seniority and other instrument-specific rights. Use security-level valuation and waterfall outputs where appropriate.

### Company operating and financing telemetry

Support structured quarterly or monthly portfolio-company reporting. Useful fields include revenue and ARR, gross margin, growth rate, bookings, net revenue retention, customer concentration, churn, CAC/payback where relevant, cash balance, monthly net burn, runway, debt, headcount, hiring plan, budget versus actuals, plan attainment, next financing milestone, and material commercial or operational risks.

Metrics are company- and stage-specific. Do not compare an early pre-revenue biotech or deep-tech company with a later-stage SaaS company using the same growth or burn score. Store each metric's definition, unit, period, source, reported/estimated status, preparer and approval. Keep reported company data separate from calculated ratios and AI-generated commentary. Missing updates should be visible as stale or unavailable, not interpreted as deterioration or success.

## Performance measurement

A single return metric cannot describe an actively managed venture fund. Report measures side by side, with explicit dates and perspectives.

### Fund-level multiples

- **DPI (Distributions to Paid-In):** cumulative LP distributions divided by cumulative LP paid-in capital.
- **RVPI (Residual Value to Paid-In):** LP-attributable residual NAV divided by cumulative LP paid-in capital.
- **TVPI (Total Value to Paid-In):** DPI plus RVPI. Reconcile to distributions plus residual NAV over the same paid-in denominator.
- **MOIC:** proceeds plus remaining value divided by the chosen invested-capital denominator. Label whether deal-level, portfolio-level or fund-level, and whether gross or net. MOIC and TVPI are not interchangeable when their denominators differ.

### IRR and cash-flow methodology

Calculate IRR from dated, signed cash flows, not from a single beginning/end percentage. Use actual transaction/value dates and a documented day-count and annualisation convention; an XIRR-style irregular-date calculation is generally appropriate when exact dates are known. State whether it is gross investment, gross fund, or net-to-LP IRR and explain which calls, fees, expenses, carry, subscription facilities, distributions, and ending NAV are included.

The ILPA Performance Template distinguishes two gross fund-level methods: **Granular Methodology** for managers itemising call purposes, and **Gross Up Methodology** for managers using fund-to-investment flows or grossed-up cash flows. The tracker must record which method is used and preserve the transaction mapping. It must not calculate “gross IRR” using one method and present it as though it were directly comparable to a result calculated using the other.

Show fund-level and portfolio-level views separately. Where subscription facilities are used, show the treatment and, where the chosen standard supports it, performance with and without their impact. A facility can alter the timing of LP calls and reported IRR without changing underlying company investment outcomes. Never treat facility drawdowns as portfolio-company investment proceeds.

### Reconciliation and validation

At every reporting date, reconcile:
- beginning NAV + contributions/calls + investment income + realised gains and losses + unrealised gains and losses - expenses - distributions = ending NAV, with the appropriate accounting perimeter;
- paid-in, distributions and residual value to the displayed DPI/RVPI/TVPI;
- investment-level positions and marks to portfolio totals;
- company ownership and security quantities to their approved cap-table snapshots;
- portfolio/company realisations to investment cash-flow ledger;
- individual LP allocations to fund totals, including GP, side-letter and parallel-vehicle treatment when applicable.

A mismatch, missing valuation date, invalid currency conversion, duplicate transaction, negative residual position or stale source should create a visible exception. A dashboard may still show unaffected metrics, but it must block approval/export of a report that depends on unreconciled critical facts. Never replace missing values with zero merely to make totals reconcile.

## Valuation governance: marks are estimates, not facts

The tracker needs a disciplined, as-of-date mark register. The December 2025 IPEV Guidelines are intended to supersede the 2022 edition and apply to quarterly reporting periods beginning on or after 1 April 2026 (early adoption was encouraged). They frame fair value as an orderly market-participant exit price at the measurement date; a recent financing price is not automatically the fair value at every subsequent date.

For each mark, record: investment and instrument ID, valuation date, currency, valuation technique, key inputs, source evidence, last transaction date, round terms, security rights, comparable set and date, scenario assumptions, probability weights if used, discount rate, liquidity/marketability and control adjustments where supported, preparer, independent reviewer, approvals, version, and superseded mark linkage.

Permitted techniques depend on facts and investment stage. They can include calibrated recent transactions, market/comparable multiples, income/DCF approaches, scenario-based methods, milestone methods and other techniques consistent with applicable accounting policy. A scenario method should expose outcomes, ranges, probabilities and the basis for market-participant assumptions. A new round is an important input, not an unconditional mark override: instrument rights, orderly-transaction assessment, changed market conditions, company progress and differences between securities matter.

Calibration anchors the valuation technique to an orderly entry transaction when that transaction is considered fair value. Backtesting compares later realisation outcomes with prior estimates and documents what was known or knowable at the measurement date. Preserve history rather than overwriting marks. Revisions should explain the reason, direction, magnitude, and source evidence. A stale mark is not automatically wrong, but its age and underlying evidence must be disclosed and escalated under the fund's policy.

An AI assistant may flag stale marks, anomalous movements, missing evidence, inconsistent multiples or unexpected mark-method changes. It must not approve a valuation, choose unsupported assumptions, or turn a peer median into a fair value. Valuation approval remains a controlled human/governance action.

## Concentration, portfolio construction and follow-on decisions

Provide exposure views by:
- company and top 3 / top 5 holdings;
- sector/industry, geography and country;
- stage, instrument/security class and vintage;
- lead/co-investor, round and entry cohort;
- realised versus unrealised value;
- NAV, cost, ownership and follow-on capital deployed.

Concentration should be calculated on more than one basis where meaningful: cost, fair value/NAV, invested capital, and committed/funded exposure. Clearly label the denominator. Top-three concentration is the sum of the three largest positions divided by the selected fund exposure measure; it is not a generic risk score. Flag single-company, sector, geography and vintage limits against user-configured mandates rather than inventing universal thresholds.

Follow-on funding is a portfolio-level capital allocation decision. Show current ownership, dilution without participation, ownership after pro-rata participation, cash required, available reserves, company milestones, new-round price/terms, resulting security value and exposure/concentration after the investment. Provide scenarios, not a black-box “must participate” instruction. A strong company does not by itself justify any price; a high pro-rata amount may protect ownership but reduce fund-level return contribution or crowd out other portfolio opportunities. Integrate with the Follow-On Advisor and fund cash-flow planning rather than duplicating them.

## Federated peer benchmarking

A peer median is only meaningful when cohort construction and data quality are visible. Compare only compatible cohorts: fund strategy, geography, vintage, fund size band, stage focus, reporting date, and fund maturity/J-curve position. Show cohort size, sample coverage, median and available quartiles, currency, source period, data freshness and whether values are gross or net.

The model's federated design should permit aggregate statistics to be computed without exposing another fund's row-level portfolio, cash flows, LP identities, or confidential company updates. Benchmark eligibility requires explicit data-partner onboarding, lawful basis/contractual rights, minimum cohort-size and re-identification controls, suppression of sparse categories and clear consent/withdrawal handling. No raw company-level or fund-level record should be exposed to peers through the benchmark surface.

The mark-methodology consistency checker should inspect disclosed valuation policies and evidence metadata: measurement-date alignment, mark recency, calibration/backtesting practices, technique type, security-class handling, treatment of financing rounds, and gross/net basis. It should report comparability caveats and exclusions rather than certifying marks as correct. Differences in performance can reflect methodology, fund maturity, portfolio mix, and genuine investment outcomes. A federated median is not an objective ranking, fair-value opinion or investment recommendation.

For public-market comparison, a modified public market equivalent (mPME) can replay private-fund cash-flow timing against a specified public index. It is complementary to peer medians, not a replacement. Show index, currency, distribution/reinvestment treatment, date range, and methodology. Do not compare a private IRR directly with an unadjusted public time-weighted return without explaining the basis.

## Reporting and workflow

### Reporting cycle

1. **Close the data period.** Set fund, vehicle perimeter, reporting date, reporting currency and approved transaction cut-off.
2. **Load actuals.** Import calls, distributions, investment activity, company reports, ownership snapshots and cash movements; retain source IDs and original files/records.
3. **Review portfolio marks.** Gather proposed marks and evidence, identify exceptions, route to the designated valuation approver and freeze approved as-of marks.
4. **Reconcile.** Run completeness, arithmetic, ownership, currency, stale-mark and fund/LP reconciliation checks.
5. **Compute metrics.** Generate gross/net IRR, MOIC, DPI, RVPI, TVPI and concentration using the documented method and frozen input version.
6. **Benchmark.** Apply eligible cohort, anonymisation and methodology checks.
7. **Review and export.** Prepare internal investment-team and LP-facing views with audience-specific access control, disclosures and approval history. Freeze the approved revision; a change in inputs or marks invalidates dependent approvals and reports.

### Standardised reporting alignment

The model should support mapping to the ILPA Reporting Template v2.0, ILPA Performance Template v1.1 and ILPA Capital Call & Distribution Template v2.0. They are related but distinct templates: the Reporting Template supports standardised quarterly fund/LP reporting; the Performance Template captures fund- and portfolio-level performance metrics and cash-flow data; the Capital Call & Distribution Template standardises notice transaction details and LP unfunded-commitment impact. They are complementary, not substitutes for governing documents, financial statements or administrator reporting.

The ILPA Performance Template is intended on a go-forward basis for funds commencing operations on or after 1 January 2026. ILPA's updated Capital Call & Distribution Template v2.0 was released 11 September 2025; its implementation timeline differs depending on adoption of the Performance Template. The Portfolio Company Template is being refreshed, with ILPA stating an intended release in January 2027. Treat the timeline as a versioned configuration, not a hard-coded assumption that all existing funds have identical obligations.

### Permissions and auditability

Use role-based, fund-scoped and company-scoped access. Separate portfolio manager, finance/controller, valuation reviewer, investment committee, legal, compliance, administrator, board and LP permissions. LP views must be restricted to the LP's own permitted allocation and documents. An investor identifier supplied by the browser is not access control: authorization must be verified on the server against the authenticated principal and fund entitlements.

Retain immutable source lineage for every material field: origin, uploader or connector, timestamp, effective date, currency, transform, version, reviewer and approval. Log reads/exports of sensitive fund and company records where the product's security design requires it. Encrypt sensitive information, minimise data collection and apply retention rules under the DPA, LPA, local law and provider terms. Federated benchmark participation must not bypass tenant isolation or consent.

## Relationship to other GeFi models

The tracker should orchestrate and consume specialist outputs rather than reimplement their logic:

- **Fund Performance Engine:** authoritative cash-flow performance calculation and gross/net methodology.
- **Fund Cash-Flow Modeler:** commitments, calls, distributions, unfunded commitments, reserves and liquidity forecasting.
- **Cap Table Manager:** instrument-level share counts, rights and approved ownership snapshots.
- **VC Method Valuation:** entry/exit scenario analysis and required-return valuation support, not a fair-value approval engine.
- **Follow-On Advisor:** follow-on participation scenarios and reserve/concentration trade-offs.
- **Board & LP Report Generator:** audience-specific narrative and reporting after facts, marks and access rights are approved.

The tracker owns the as-of portfolio view, relationship mapping, mark freshness, concentration analytics, reconciliation status and benchmark eligibility. It should not create conflicting sources of truth for cap tables, legal instruments, accounting cash flows or approved fair values.

## User experience and outputs

The primary portfolio view should show reporting date and fund perimeter first, then:
- NAV, paid-in capital, called capital, distributions and unfunded commitments;
- DPI / RVPI / TVPI, plus gross/net IRR and the relevant MOIC;
- unrealised share of TVPI and mark-age distribution;
- top positions and concentration by selected denominator;
- investment status, last update and material watchlist exceptions;
- eligible peer comparison with cohort metadata.

A company drill-down should show investment history, instrument and ownership, capital deployed, follow-on activity, latest approved mark and bridge from prior mark, realised proceeds, operating KPIs, financing runway, milestones, risks, source evidence and next review date.

Export should include a metric dictionary, calculation basis, reporting date, currency, fund perimeter, cash-flow/mark coverage, valuation policy, exceptions, benchmark cohort description and approvals. Every figure must be traceable to its underlying records. Label estimates and illustrative examples plainly.

## Quality controls and acceptance tests

The model should not be considered production-ready until it passes, at minimum:

1. **Metric identities:** DPI + RVPI = TVPI within defined precision; MOIC denominators reconcile to the named capital base.
2. **Dated returns:** XIRR-style results match independent reference examples, including multiple contributions, distributions, partial realisations, negative and non-conventional cash flows, and subscription-facility variants.
3. **Gross/net separation:** fees, expenses and carry alter net results exactly under the declared ILPA method; no gross/net labels are mixed.
4. **Ownership:** dilution from new rounds, option-pool top-ups, conversions, pro-rata follow-ons and partial exits matches approved cap-table snapshots.
5. **NAV bridge:** opening-to-closing NAV reconciles with all contributions, proceeds, gains/losses, expenses and distributions under the reporting perimeter.
6. **Valuation control:** mark date/source/approver required; superseded marks immutable; stale and changed methodologies flagged; scenario probabilities reconcile where used.
7. **Concentration:** test top-N exposure and all denominator choices using deterministic holdings and edge cases (zero/negative NAV, one holding, missing marks).
8. **Benchmarking:** cohort exclusions, sparse suppression, anonymisation, gross/net and vintage controls tested; no cross-tenant row-level leakage.
9. **Data quality:** duplicates, currency mismatches, missing values, inconsistent dates, out-of-range ownership and unreconciled LP allocations create explicit exceptions.
10. **Access and audit:** unauthorized fund/LP/company access is denied; exports identify the approved immutable source revision.
11. **Reproducibility:** same frozen input and configuration produce the same result, with versioned algorithms and regression fixtures.
12. **Operational evidence:** measured latency, load, uptime, resource limits, connector reliability and security controls are evidenced separately from synthetic arithmetic tests.

## Limitations and non-claims

The tracker provides analysis and monitoring support, not investment, tax, accounting or legal advice. It does not guarantee exits, distributions, valuation accuracy, future returns or liquidity. The mark register is not automatically an audit opinion. A peer median is not an objective performance ranking. Catalogue maturity, price, demo settings and illustrative values do not prove live product availability, a production data integration, an audited valuation process, standards certification or actual user adoption.

The fund's governing documents, accounting policy, valuation policy, administrator, applicable standards and relevant jurisdiction determine the required treatment. Human review and approval remain mandatory for material marks, performance reports and investor-facing disclosures.

## Sources and further reading

All sources below were checked on 8 December 2026 unless a publication date is stated. Guidance and law can change; implementation must recheck the applicable edition and jurisdiction.

1. **ILPA, Templates Hub.** The updated Reporting, Performance, Capital Call & Distribution templates are complementary; the Portfolio Company Template is being refreshed with intended release in January 2027.
   https://ilpa.org/industry-guidance/templates-standards-model-documents/ilpa-templates-hub/
2. **ILPA, Performance Template.** Two gross-performance methodologies, granular and gross-up; intended use for funds commencing operations on or after 1 January 2026.
   https://ilpa.org/industry-guidance/templates-standards-model-documents/ilpa-templates-hub/ilpa-performance-template/
3. **ILPA, Reporting Template v2.0.** Updated quarterly reporting and replacement guidance for the 2016 template.
   https://ilpa.org/industry-guidance/templates-standards-model-documents/ilpa-templates-hub/ilpa-reporting-template/
4. **ILPA, Capital Call & Distribution Template v2.0.** Released 11 September 2025; standardised transaction and unfunded-commitment details.
   https://ilpa.org/resources-tools/resource-library/ilpa-capital-call-distribution-template-v-2-0/
5. **Invest Europe, Investor Reporting Guidelines — Performance Measurement and Reporting.** Net DPI/RVPI/TVPI definitions and dated cash-flow IRR guidance.
   https://www.investeurope.eu/investor-reporting-guidelines/performance-measurement-and-reporting/
6. **IPEV, 2025 International Private Equity and Venture Capital Valuation Guidelines.** Published 11 December 2025; effective for quarterly reporting periods beginning on or after 1 April 2026. Includes calibration, backtesting, market-participant assumptions and scenario-based methods.
   https://www.privateequityvaluation.com/Valuation-Guidelines
7. **IPEV Guidelines 2025, section 2.6–2.7.** Calibration and backtesting.
   https://www.privateequityvaluation.com/Portals/0/Documents/Guidelines/2025%20IPEV%20Valuation%20Guidelines.pdf
8. **Cambridge Associates, Private Investment Benchmarks.** Institutional benchmark data sourced from quarterly fund financial statements; vintage, sector and geography context.
   https://www.cambridgeassociates.com/en-eu/private-investment-benchmarks/
9. **Cambridge Associates, A Framework for Benchmarking Private Investments.** PME, manager selection and allocation decision framework.
   https://www.cambridgeassociates.com/en-as/insight/a-framework-for-benchmarking/
10. **SEC, Private Fund Advisers.** U.S. private fund adviser rules and quarterly-statement/audit requirements; applicability and legal status must be rechecked for the intended adviser and fund.
    https://www.sec.gov/investment/private-fund-advisers
11. **Carta, A Guide to Portfolio Monitoring in Private Equity & VC.** Company-level metrics including runway, burn, retention, churn and CAC.
    https://carta.com/learn/private-funds/management/portfolio-management/portfolio-monitoring/
12. **NVCA, Model Legal Documents.** Financing documentation reference; model documents are starting points, not executed agreements or legal advice.
    https://nvca.org/model-legal-documents/
