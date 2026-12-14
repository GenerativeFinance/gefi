---
title: Fund Cash-Flow Modeler
slug: fund-cash-flow-modeler
category: Private Funds
featured: false
risk: medium
maturity: Beta
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Forecast fund-level and LP-level capital calls, distributions, unfunded commitments, fund liquidity and investment pacing across private equity, venture capital, private credit and infrastructure strategies.
metrics:
  - { label: "Granularity",    value: "Monthly / quarterly / annual" }
  - { label: "Pacing benchmark", value: "By strategy + vintage" }
  - { label: "Recycling",      value: "Per LPA terms" }
  - { label: "Notices",        value: "Logged per LP" }
analytics: true
demo:
  output: curve
  cta: Project cash flows
  lead: Set commitments and pacing. The curve is net cash flow — the J-curve is a structural feature, not a performance signal.
  series_label: Net cash flow
  chart_label: Net cash flow by period
  x_labels: [Y1, Y10]
  fields:
    - name: commitments
      type: number
      label: Total commitments
      value: 250000000
      min: 0
      step: 5000000
      unit: USD
    - name: period
      type: select
      label: Granularity
      options: [Monthly, Quarterly, Annual]
      value: Quarterly
    - name: pace
      type: number
      label: Investment period
      value: 5
      min: 1
      max: 10
      unit: years
    - name: recycling
      type: checkbox
      label: Apply recycling provisions
      value: true
---

## What it does

The Fund Cash-Flow Modeler turns a fund's commitments, governing terms, investment plan and portfolio assumptions into a dated forecast of cash moving between the fund, its limited partners (LPs), portfolio investments and financing providers.

It is designed for fund managers, finance teams, fund administrators, investment professionals and LP operations teams who need to anticipate liquidity requirements, understand unfunded commitments and communicate expected calls and distributions. It supports private equity, venture capital, private credit, real assets and infrastructure funds through strategy-specific assumptions rather than a single generic pacing curve.

The model produces monthly, quarterly or annual projections, with an LP-level allocation view and a clear separation between actual transactions, user-entered assumptions and forecast amounts. Forecasts are planning scenarios, not promises of future liquidity or investment performance.

## Core workflow

1. **Set up the fund.** Enter total commitments, reporting currency, vintage, fund term, investment period, strategy, close dates and the relevant fund-level structure.
2. **Load LP commitments.** Add each LP's commitment, commitment percentage, commitment date, class or series, side-letter adjustments and any special allocation rules.
3. **Configure governing terms.** Capture management fees, fee step-downs, organizational and fund expenses, investment and follow-on budgets, recycling limits, recallable distributions, reserves and subscription-facility terms.
4. **Build the deployment plan.** Set investment pacing by period, expected deal count and ticket size, follow-on reserves, deployment constraints and expected realization timing.
5. **Forecast and compare.** Generate base, downside and upside cases; inspect the fund cash balance, call schedule, distribution schedule, unfunded commitments and LP-level allocations.
6. **Review and communicate.** Export the forecast and use the notice-planning view to prepare, review and track proposed LP communications. A forecast is not itself a capital-call notice or payment instruction.

## Inputs and assumptions

### Fund and commitment structure

- Fund size and currency, first and final close dates, vintage, investment period, fund term and extension assumptions.
- LP register with commitments, commitment percentages, commitment dates, classes, opt-outs and other documented allocation exceptions.
- GP commitment and any parallel, feeder, blocker or co-investment vehicles, where they are within the selected reporting perimeter.
- Opening cash, outstanding facility balances, accrued liabilities, outstanding calls and current unfunded commitments.

### Capital-call and investment pacing

- Investment deployment by period, strategy, geography, sector or portfolio-company cohort.
- Follow-on reserve policy, expected investment sizes, number of investments and expected funding dates.
- Capital calls for investments, management fees, partnership expenses, working capital, facility interest and facility repayment.
- Notice date, due date and expected settlement date as distinct fields. Forecast cash availability is based on expected settlement, while reporting dates follow the transaction-date convention selected for the fund.

### Distributions and realizations

- Expected exit timing and proceeds, partial realizations, dividends, interest income, recapitalisations and other investment proceeds.
- Cash versus in-kind distributions, reserves, escrow, withholding and estimated transaction costs where applicable.
- Recallable distributions and recycling permissions, each linked to the applicable LPA provision and remaining contractual capacity.
- Realization assumptions can be entered by investment or cohort; the model should not infer a guaranteed exit date or return.

### Fees, expenses and financing

- Management-fee basis and rate, fee offsets, step-downs, waivers and effective dates.
- Organizational expenses, fund administration, audit, legal, tax, broken-deal costs and other partnership expenses.
- Subscription-line commitment, borrowing base, drawn balance, interest rate, fees, maturity, repayment and availability assumptions.
- Optional NAV-based or other fund-level facilities should be represented separately from subscription facilities and clearly identified.

## Outputs

### Fund cash-flow forecast

A dated schedule of expected LP contributions, investment funding, operating expenses, financing drawdowns and repayments, investment proceeds, distributions and closing cash. Views can be switched between monthly, quarterly and annual periods without losing the underlying dated transactions.

### Capital-call pacing

A pacing chart showing forecast calls by period, cumulative paid-in capital, calls as a percentage of commitments, remaining unfunded commitments and actual-versus-forecast variance. Strategy and vintage comparisons are reference ranges only; users can inspect the source, sample size and date of any benchmark before applying it.

### Distribution pacing and liquidity

Forecast distributions by period, cumulative distributions, net fund cash flow, expected liquidity gaps and cash reserves. The model should make clear that forecast distributions depend on uncertain exits and portfolio outcomes.

### LP allocation breakdown

A dropdown lets users select an LP and inspect its commitment, share of each forecast call and distribution, cumulative paid-in capital, cumulative distributions, remaining unfunded commitment and net cash flow. Allocations follow the fund's documented commitment and class rules; they must not silently assume every LP participates pro rata when exceptions exist.

### Scenario and sensitivity analysis

Compare base, downside and upside cases for deployment speed, exit timing, realization proceeds, fee levels, expense overruns, facility usage and recycling. Show the resulting impact on fund cash, call timing, distribution timing and unfunded commitments. Forecast ranges are assumption-driven, not statistical confidence intervals unless a calibrated probability model is explicitly supplied.

## Calculation methodology and controls

### Commitment and unfunded commitment roll-forward

At LP level, begin with the signed commitment and reconcile paid-in capital, valid recallable distributions, permitted recycling and any contractual adjustments. Present remaining callable commitment separately from uncalled commitment that is unavailable, expired or otherwise restricted. Do not treat a distribution as recallable merely because cash was distributed: the governing documents and the fund's accounting treatment must support that classification.

### Capital calls and distributions

Keep fund-to-LP cash flows separate from fund-to-investment cash flows. Calls should be classified by their intended use where known (for example, investments, management fees, partnership expenses, working capital or facility repayment). Distributions should distinguish investment proceeds, dividends and interest, return of capital, gains, in-kind distributions and recallable amounts where applicable.

### Subscription facilities

Model facility drawdowns, interest, fees and repayments as their own dated transactions. Show both facility-assisted (levered) and facility-neutral (unlevered) views when performance calculations are offered. A subscription line can delay the date on which LP capital is called and mechanically increase reported IRR; it does not by itself improve investment-level performance. Do not combine a facility drawdown with an LP capital call as if they were the same cash flow.

### Recycling and recallable distributions

Track recycling capacity and recallable distributions as distinct concepts. Recycling is the permitted reuse of proceeds or income under the LPA, usually subject to time, amount and commitment limits. Recallability affects an LP's remaining commitment under the governing terms. Prevent double counting when proceeds are recycled, re-called or used to repay a facility, and expose the rule and remaining capacity in the audit trail.

### Return metrics (where enabled)

The cash-flow forecast is primarily a liquidity and pacing tool. If IRR or multiples are displayed, label the perspective and methodology explicitly:

- **LP net IRR:** dated LP contributions and distributions, with ending LP-attributable NAV included where the selected methodology requires it.
- **Gross fund-level IRR:** fund-to-investor cash-flow methodology, with the selected ILPA granular or gross-up treatment disclosed.
- **Portfolio-level gross IRR / MOIC:** dated cash flows between the fund and portfolio investments, not a substitute for LP net performance.
- **DPI:** cumulative distributions to LPs divided by the specified paid-in-capital denominator.
- **RVPI:** LP-attributable residual value divided by the specified paid-in-capital denominator.
- **TVPI:** DPI plus RVPI, or equivalently total value divided by paid-in capital, using a consistent denominator and net/gross basis.
- **MOIC:** proceeds plus residual value divided by invested capital, with recycled capital treatment stated.

Use actual transaction dates for realised cash flows and an explicitly dated NAV for unrealised value. Use an irregular-date XIRR-style calculation rather than assuming evenly spaced periods when transaction dates are available. Show the valuation date, source and status of NAV; NAV is an estimate, not cash available for distribution. Do not calculate or label gross and net returns without stating which flows and fee/carry adjustments are included.

### Reconciliation and auditability

- Reconcile opening cash, calls, investment funding, expenses, financing, proceeds, distributions and closing cash for every period.
- Reconcile LP-level allocations to fund-level totals, with explicit treatment of GP interests, parallel vehicles, opt-outs and non-pro-rata terms.
- Keep actuals, forecasts, manual overrides and imported data distinguishable.
- Preserve source, effective date, currency, exchange rate, assumption owner and last-updated timestamp for each material input.
- Flag missing dates, duplicate transactions, over-calls, distributions exceeding available cash, negative unfunded commitments, recycling-limit breaches and unexplained reconciliation differences.
- Never silently convert blank inputs to zero. Missing information should remain visible and affect the confidence or completeness status of the forecast.

## Reporting standards and implementation context

The model's data structure is designed to support, not claim certification against, ILPA's updated private-fund reporting standards. The ILPA Performance Template standardises fund- and portfolio-level performance metrics and cash-flow data. It has two versions: a Granular Methodology for GPs using fund-to-investor cash flows with itemised capital calls, and a Gross Up Methodology for GPs using fund-to-investment cash flows and/or grossed-up cash flows. ILPA states that the Performance Template should be used on a go-forward basis for funds commencing operations on or after January 1, 2026.

ILPA released version 2.0 of its updated Capital Call & Distribution Template in September 2025. It is designed for closed-end funds and provides fund-level and individual-LP information, a transactions table and optional supplemental calculations. ILPA says it should first be delivered in Q1 2027; for funds implementing the new Performance Template, it should be used for funds launched on or after Q1 2026, while funds not implementing the Performance Template should use it for funds launched on or after Q1 2027. The template supplements, rather than replaces, a GP's standard notice and should be completed consistently with the LPA and accounting policies. Users should confirm the applicable implementation path with their administrator and counsel.

The model is a planning and analytical aid. It does not interpret an LPA as legal advice, determine fair value, replace fund accounting, or certify compliance with ILPA, GAAP, IFRS, the SEC Marketing Rule or any other regime. All terms and reporting conventions must be reviewed against the fund's governing documents and applicable requirements.

## Pricing and access

The catalogue reference price is **$199/month**. Actual availability, plan entitlements and any metered inference charges are subject to the live GeFi subscription configuration.

## Research references

- [ILPA Performance Template and associated resources](https://ilpa.org/industry-guidance/templates-standards-model-documents/ilpa-templates-hub/ilpa-performance-template/)
- [ILPA Capital Call & Distribution Template](https://ilpa.org/industry-guidance/templates-standards-model-documents/ilpa-templates-hub/ilpa-capital-call-distribution-template/)
- [ILPA Capital Call & Distribution Template — suggested guidance](https://ilpa.org/wp-content/uploads/2025/09/ILPA-Suggested-Guidance-2025-Final.pdf)
- [ILPA combined overview of reporting, performance and capital-call templates](https://ilpa.org/resources-tools/resource-library/combined-overview-ilpa-reporting-template-performance-template-and-capital-call-distribution-template/)
- [IPEV Valuation Guidelines](https://www.privateequityvaluation.com/Valuation-Guidelines)
- [Cyclicality, performance measurement, and cash flow liquidity in private equity — Robinson and Sensoy, Journal of Financial Economics](https://doi.org/10.1016/j.jfineco.2016.09.008)
