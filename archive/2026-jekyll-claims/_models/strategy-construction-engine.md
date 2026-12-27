---
title: Strategy Construction Engine
slug: strategy-construction-engine
category: Trading / Infrastructure
featured: false
risk: medium
maturity: Research specification
federated: false
jurisdictions: [US, UK, EU]
lead: Deterministic signal-to-position research pipeline. Uses caller-supplied, dated signals, volatility inputs, holdings, constraints and declared transaction-cost assumptions to produce bounded position proposals. Synthetic numerical conformance only; not a validated investment strategy or execution service.
metrics:
  - { label: "Base risk scope", value: "Diagonal volatility" }
  - { label: "Nonlinear costs", value: "Tiered and power-law impact" }
  - { label: "Position sizing", value: "Integer lots, toward zero" }
  - { label: "Investment validation", value: "Not run" }
analytics: false
---

> **Research specification — not an investment recommendation.** The reference producers have synthetic numerical conformance tests. A registered investment-performance experiment has not been run. There is no public customer runner, live market-data feed, complete-workload proof or order execution.

## What it is designed to do

The Strategy Construction Engine researches the step between an upstream signal and a portfolio proposal. Given dated signal scores, caller-supplied volatility inputs, existing holdings, prices, exposure constraints and declared cost assumptions, the reference pipeline calculates provisional target weights, whole-lot share quantities, residual cash, estimated costs and an objective breakdown.

This is a deterministic calculation over supplied inputs. It does not generate or validate the alpha signal, estimate live volatility, establish data rights, or prove that the proposed positions will be profitable.

## Current reference scope

The base `strategy-construction-1.0.0` producer validates signal age and horizon, scales eligible scores against supplied annualised volatility, clips per-asset bounds, applies a proportional gross-exposure scaling step, rounds quantities toward zero to whole lots, and calculates costs on final trades. Its risk penalty uses diagonal volatility only; it omits cross-asset covariance. The constraint projection is a deterministic heuristic, not a general joint optimiser.

The `strategy-nonlinear-costs-1.0.0` producer adds declared piecewise marginal-cost tiers and power-law market-impact assumptions. Its lot search is separable by asset between current holdings and baseline targets. It is not a joint multi-asset optimisation, and rejection of a proposal does not prove global infeasibility.

A distinct bounded joint-lot implementation is under engineering review. Its declared scope is finite exact enumeration for 1–3 assets and at most 20,000 hold-or-lot combinations, with supplied covariance and post-cost portfolio constraints. It must not be conflated with the base or separable nonlinear-cost producer.

## Signals only

Outputs are provisional position proposals for review by an authorised user and a separate execution system. GeFi does not place or route orders, provide direct market access, custody assets or execute trades through this model.

## Evidence and limitations

The public synthetic reference suite records 12 passing base-construction tests and 13 passing nonlinear-cost tests. These cover arithmetic, constraints, lot rounding, cost calculations, deterministic replay and refusal cases. The observed artifacts explicitly record the registered investment experiment as **not run**, complete-workload assurance as unsupported, and source identities as caller-declared rather than registry-verified.

There is no measured real-market return, alpha, Sharpe ratio, forecast accuracy, live cost calibration or proof of general optimality. Results from synthetic test fixtures are not investment performance.

## Research

Read the [GF-M75 research dossier](/resources/methods/strategy-construction-engine) for the mathematical foundations, exact producer boundaries, quantitative-finance literature, cost and risk treatment, data provenance requirements, validation programme, governance considerations and source register.

## Availability

The model is a research specification, not a runnable marketplace product. No user-supplied portfolio is processed on this page, and no order can be submitted from this model.
