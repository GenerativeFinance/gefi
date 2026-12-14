---
title: VC Method Valuation
slug: vc-method-valuation
category: Venture / Growth
featured: false
risk: low
maturity: GA
federated: false
price: 99
jurisdictions: [Global]
lead: Work backwards from an assumed exit, required investor return, enterprise-to-equity bridge, and dated future dilution to calculate a required entry price and ownership.
metrics:
  - { label: "Return target", value: "MOIC or annual rate" }
  - { label: "Dilution", value: "Up to 50 dated rounds" }
  - { label: "Arithmetic", value: "Exact rational calculations" }
  - { label: "Evidence", value: "Partial fixtures; experiment not run" }
analytics: true
demo:
  output: table
  cta: Calculate required entry
  lead: A deterministic required-return calculation, not a fair-value opinion or exit forecast. Results depend on the exit assumptions, target return, net debt, and dilution path entered.
  columns: [Case, Implied post-money, Implied pre-money]
  row_labels: [Required entry, Exit bridge, Dilution, Feasibility]
  row_count: 4
  fields:
    - name: investment
      type: number
      label: Investment amount
      value: 1000000
      min: 1
      step: 10000
      unit: USD
    - name: exit_metric
      type: number
      label: Exit revenue or EBITDA
      value: 100000000
      min: 0
      step: 1000000
      unit: USD
    - name: exit_multiple
      type: number
      label: Exit multiple
      value: 8
      min: 0.000001
      max: 1000
      step: 0.5
      unit: x
    - name: target_moic
      type: number
      label: Target MOIC
      value: 10
      min: 0.000001
      max: 1000
      step: 0.5
      unit: x
    - name: future_dilution
      type: number
      label: Future dilution (single aggregate assumption)
      value: 35
      min: 0
      max: 100
      step: 1
      unit: "%"
---

## What it does

The VC method works backwards from a possible exit to calculate the entry
price at which an investment would meet a specified return target. This model's
numerical engine accepts an investment amount, an exit revenue or EBITDA
metric, an exit multiple, explicit net debt, a valuation date, an exit date,
a return target, and a sequence of dated future dilution rounds. It returns
the implied post-money and pre-money amounts, required ownership today and at
exit, the dilution-retention path, and feasibility status.

The engine is deterministic arithmetic. It does not predict revenue, choose an
exit multiple, estimate a probability of success, or infer a fair value. A
calculated entry price answers: "What price would make this return target work
under these assumptions?" It does not answer: "What is this company worth to
a market participant today?"

## Calculation and conventions

First, exit enterprise value is the selected revenue or EBITDA metric multiplied
by the assumed exit multiple. The engine then subtracts explicitly supplied net
debt to derive exit equity value, floored at zero. Net cash can be represented
with negative net debt; debt is not silently assumed to be zero.

The return target has two distinct supported forms:

- **MOIC** is a total investment multiple. It is not compounded by holding
  period.
- **Annual rate** is compounded only for whole ACT/365F years, up to 50 years.
  Fractional-year periods are rejected rather than silently assigned an
  undocumented compounding convention.

For each future financing round, retention is multiplied by one minus the
round's dilution percentage. The supported numerical slice allows up to 50
strictly date-ordered rounds between the valuation date and exit date. Required
current ownership is the required exit ownership divided by cumulative
retention. The output preserves both ownership measures so intermediate-round
dilution is not hidden.

The core relationship is:

`implied post-money = exit equity value × cumulative retention ÷ target MOIC`

For an annual-rate target, target MOIC is the compounded value of the annual
rate over the supported whole-year horizon. Implied pre-money equals implied
post-money less the new investment. Monetary inputs are canonical minor-unit
amounts in one explicitly declared currency; displayed post-money is rounded
half-to-even and displayed pre-money is reconciled from the rounded post-money
minus the investment.

## Interpret the result carefully

An ownership requirement above 100% is returned as an explicit infeasible
case, with negative implied pre-money kept visible rather than clipped to zero.
Zero exit equity and complete future dilution return an undefined valuation,
not a fabricated number. These are meaningful outcomes and should not be
recast as successful deal recommendations.

The model does not account for every feature of a venture capital security.
In particular, this calculation does not allocate enterprise value across
share classes, liquidation preferences, participating preferred, convertibles,
SAFEs, warrants, option pools, or other senior and contingent claims. Those
terms can materially change the proceeds attributable to a particular
instrument. The simple enterprise-to-equity bridge is not a substitute for a
full cap-table or waterfall analysis.

## Sensitivity and evidence boundaries

Sensitivity analysis is useful because the result is highly dependent on
assumptions. Re-run the deterministic calculation with alternative exit
metrics, multiples, holding periods, return targets, net-debt assumptions,
and dated dilution schedules, changing one assumption at a time and preserving
the complete input set. A sensitivity cell is a scenario, not a probability,
forecast, observed transaction, or market benchmark.

The currently documented numerical evidence comprises four hand-solved
reference cases and three collected methods, including dilution, holding-period,
net-debt, missing/unsupported-term, and infeasibility checks. The exact
pre/post-money and target-proceeds residuals are zero in the recorded fixtures.
This is partial numerical fixture evidence only: the registered GF-M32
experiment remains `not_run`, complete-workload proof is unsupported, and no
independent fair-value or investment-utility validation is claimed.

Quarterly sector/stage exit-multiple benchmark feeds and comparisons with the
firm's historical same-stage valuations are not currently connected to this
engine. No benchmark or historical-comparison result is implied by this page.
Target-return governance and an auditable assumption history are important
workflow controls, but this model's arithmetic engine does not itself provide
a fund-level audit-trail service.

## Valuation-standard context

The 2025 International Private Equity and Venture Capital Valuation (IPEV)
Guidelines frame fair value as a measurement-date estimate using appropriate
valuation techniques, current market data, and market-participant assumptions.
They also address enterprise-value adjustments, debt, dilution, allocation
between relevant financial instruments, calibration to recent investment
prices, and complex capital structures. This required-return calculator is
one analytical input; it is not, on its own, an IPEV-compliant fair-value
measurement. Professional judgement and review of the instrument's actual
rights and market evidence remain necessary.

## Pricing

**Starter** plan, at $99/month.
