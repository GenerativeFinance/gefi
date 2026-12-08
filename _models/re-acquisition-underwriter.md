---
title: RE Acquisition Underwriter
slug: re-acquisition-underwriter
category: Real Estate
featured: false
risk: low
maturity: GA
federated: true
price: 99
jurisdictions: [US, UK, EU]
lead: Deterministic acquisition scenarios with rent-roll economics, debt cash flows and separate property- and investor-level returns. Submarket comps remain unavailable until authorised partner data is connected.
metrics:
  - { label: "Levels",        value: "Property + investor" }
  - { label: "Core",          value: "NOI, debt, returns" }
  - { label: "Comps",         value: "Partner-dependent" }
  - { label: "Refresh",       value: "Input-driven" }
analytics: true
demo:
  output: table
  cta: Underwrite
  lead: Enter a sample deal. The illustrative output separates property economics from investor cash flows after financing. Full underwriting requires the documented rent roll, operating, debt and exit inputs.
  columns: [Metric, Property, Investor]
  row_labels: [Cap rate, Cash-on-cash, IRR, Equity multiple, Breakeven occupancy]
  row_count: 5
  fields:
    - name: price
      type: number
      label: Purchase price
      value: 24500000
      min: 0
      step: 100000
      unit: USD
    - name: noi
      type: number
      label: Year-1 NOI
      value: 1420000
      min: 0
      step: 10000
      unit: USD
    - name: ltv
      type: number
      label: LTV
      value: 65
      min: 0
      max: 95
      unit: "%"
    - name: exit_cap
      type: number
      label: Exit cap rate
      value: 5.75
      min: 1
      max: 15
      step: 0.05
      unit: "%"
---

## What it does

Evaluates an income-producing property acquisition from explicit user-supplied operating, financing and exit assumptions. The deterministic engine calculates rent-roll economics, effective rent, NOI, entry cap rate, debt service coverage, debt-service break-even occupancy, operating cash-on-cash, funding gaps, debt payoff, exit proceeds and dated property- and investor-level returns.

The property and investor views are intentionally separate. Property cash flows exclude financing; investor cash flows reflect the declared equity contribution, distributions and net exit equity after debt payoff. The model does not treat a refinance draw as operating yield, and it does not report a successful investor IRR when the acquisition, operating path or exit is unfunded.

## How to use it

Start with a reconciled rent roll and operating statement. Supply explicit acquisition costs, initial capex, equity and reserve cash, debt facilities and period actions, and the next-year NOI and exit assumptions. Review NOI, debt service, DSCR, cash-on-cash, funding shortfalls, outstanding debt and exit-cap sensitivities together.

The current producer uses adjacent 365-day periods and explicit yearly inputs. It does not automatically normalise seller statements, forecast market rents, model lease-by-lease rollover, or replace a qualified appraisal. Its outputs depend on the completeness and quality of the inputs and declared policies.

## Exit assumptions and downside

Exit value is calculated from explicit next-year NOI divided by an explicit exit cap rate, less stated selling costs and outstanding debt/arrears. Entry and exit cap rates should not be assumed equal without support. Review exit-cap, occupancy, concessions, expense, leverage and refinancing scenarios; a sensitivity is a scenario, not a probability-weighted forecast.

## Property and investor returns

Property-level returns measure the asset's unlevered cash flows. Investor-level returns reflect contributed equity, operating distributions and net exit equity after debt payoff. Leverage can amplify both upside and downside. Cash-on-cash is based on the producer's defined operating cash after capex, due mandatory service and due fees divided by initial equity; it excludes new borrowing and sale proceeds.

## Comparable transactions

A submarket comparable benchmark is a partner-dependent capability. The current producer explicitly reports comparable coverage as unavailable until authorised, dated submarket transactions are connected. No citywide average or synthetic transaction is presented as a live comparable. When coverage becomes available, results should disclose comp count, date range, dispersion, source provenance and privacy/permission status.

## What it does not do

This model is not a lender's credit approval, independent appraisal, property inspection, legal or tax opinion, or recommendation to buy or sell. The current implementation does not establish predictive accuracy from observed market transactions, does not implement promote/tax policy, and does not replace lease, title, environmental, zoning, insurance or property-condition diligence. Users should verify documents and consult qualified professionals.

## Pricing

**Starter** plan and above, at $99/month. Federated comparable insights require data-partner onboarding and are not represented as available until authorised data coverage is operational.
