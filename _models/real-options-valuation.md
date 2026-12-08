---
title: Real Options Valuation
slug: real-options-valuation
category: Valuation
featured: false
risk: medium
maturity: Beta
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Research specification for valuing one managerial decision right at a time — delay, expand or abandon — with the CRR lattice and the pricing assumptions made explicit.
metrics:
  - { label: "Option types", value: "Delay / expand / abandon" }
  - { label: "Method", value: "CRR binomial lattice" }
  - { label: "Exercise", value: "Expiry / every step" }
  - { label: "Calibration", value: "Not available" }
analytics: true
demo:
  output: score
  cta: Value the option
  lead: Illustrative inputs only. The current GF-M20 producer is not available as a user-runnable model.
  score_label: Option value / total
  drivers: [Volatility, Time to expiry, Moneyness, Exercise cost]
  fields:
    - name: asset_value
      type: number
      label: Underlying asset value
      value: 12000000
      min: 0
      step: 100000
      unit: USD
    - name: exercise_cost
      type: number
      label: Exercise cost
      value: 9500000
      min: 0
      step: 100000
      unit: USD
    - name: expiry
      type: number
      label: Time to expiration
      value: 3
      min: 0
      max: 30
      unit: years
    - name: vol
      type: number
      label: Volatility
      value: 35
      min: 1
      max: 200
      unit: "%"
    - name: option_type
      type: select
      label: Option type
      options: [Expand, Delay, Abandon]
      value: Delay
---

## What it does

GF-M20 is a deterministic, single-factor Cox–Ross–Rubinstein (CRR) binomial
lattice for one supplied decision right per run: delay investment, expand an
existing project, or abandon for salvage. It returns the option value,
restricted and flexible policy values, the incremental flexibility comparison
where comparable, and exercise-boundary information.

The producer uses ACT/365F time, continuously compounded annual rates, an
explicit yield, supplied volatility, and between 1 and 512 equal lattice steps.
It does not currently use Black–Scholes or Monte Carlo as production methods.
Black–Scholes is used only as an independent analytical reference for a
synthetic European-call convergence check.

## Why the policy comparison matters

A real option is a right, not an obligation. Its value comes from management's
ability to act after uncertainty evolves. A useful valuation must therefore
state what the decision-maker can do, when the right expires, and what happens
if the right is not exercised.

GF-M20 keeps signed static NPV, option value, flexible policy value, restricted
policy value and incremental flexibility separate. The base project is treated
differently by action: delay values the investment opportunity itself, while
expansion and abandonment add an incremental option to an existing project.
A terminal-only delay policy does not permit exercise today, so its incremental
comparison against immediate investment is marked unavailable.

## Volatility and pricing assumptions

Project-value volatility is supplied, not estimated or calibrated by the
producer. For a real asset it is not directly observable in the way listed
equity volatility is. Comparable traded assets, project-value simulations and
market-implied information may inform an estimate, but each requires a
documented mapping and uncertainty range.

The risk-neutral CRR probability is valid only under the declared assumption
that the underlying risk is spanned by traded assets. It is a pricing weight,
not a physical probability of project success. For non-traded project risk
without a credible traded twin, the result is conditional on a modelling
assumption; alternative decision-tree, certainty-equivalent or utility-based
approaches may be preferable.

## Evidence and limitations

GF-M20 has partial synthetic numerical reference checks. A frozen one-year
European-call case compares a 512-step CRR value of 10.4466788 with an
independent Black–Scholes reference of 10.4505836, an absolute error of
0.0039047 minor units against a pre-registered 0.008 limit. Zero-volatility
hand cases check the expansion and abandonment payoff logic.

This is numerical verification on constructed inputs, not empirical
predictive accuracy, investment utility, calibrated project risk or complete
workload assurance. The model supports one underlying factor and one action
at a time. Compound options, multiple interacting actions, correlated factors,
jumps, stochastic volatility and arbitrary dated exercise schedules are not
implemented. The model is not currently available for user-run valuation.

## Research method

See the [GF-M20 research method and numerical reference study](/resources/methods/real-options-valuation)
for the payoff definitions, CRR recursion, exercise policies, model-risk
discussion, worked numerical evidence, governance checklist and references.

## Pricing

The legacy catalogue metadata lists a Pro plan price. It does not mean that
the GF-M20 producer is currently available to subscribers.
