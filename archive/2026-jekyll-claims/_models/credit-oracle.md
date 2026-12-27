---
title: Credit Oracle
slug: credit-oracle
category: Credit / Risk
featured: true
risk: medium
maturity: Beta
federated: false
price: 149
jurisdictions: [US, UK, EU]
lead: Research credit model. The current evidence is a synthetic calibration study whose final attempt is inconclusive; no lender data or federation is involved.
metrics:
  - { label: "Calibration study",  value: "Inconclusive" }
  - { label: "Population",         value: "Synthetic, 10 lenders" }
  - { label: "Partner lenders",    value: "None" }
  - { label: "Federation",         value: "Not implemented" }
metrics_as_of: "2026-12-15"
analytics: true
demo:
  output: waterfall
  live: true
  base: 0.03
  cta: Score it
  lead: Drag the sliders to see an illustrative PD and reason-code waterfall. Sample data in the browser, not the GF-M06 producer, and not a compliant adverse-action notice; no session required.
  score_label: PD
  notice_format: Adverse-action notice
  drivers: [Leverage, Debt service coverage, Sector risk, Trading history, Request vs revenue]
  fields:
    - name: revenue
      type: range
      label: Annual revenue
      value: 2400000
      min: 100000
      max: 20000000
      step: 100000
      unit: USD
    - name: amount
      type: range
      label: Request amount
      value: 350000
      min: 25000
      max: 5000000
      step: 25000
      unit: USD
    - name: sector
      type: select
      label: Sector
      options: [Retail, Manufacturing, Construction, Professional services, Hospitality]
      value: Manufacturing
    - name: notice
      type: select
      label: Explanation format
      options: [US adverse-action notice, UK adverse-action notice, EU AI Act documentation packet]
      value: US adverse-action notice
---

## What it does

Estimates a probability of default (PD) for one applicant from a caller-supplied,
versioned logistic scorecard, as of a decision date. Loss given default and exposure
at default are supplied separately and each is marked estimated or assumed;
expected loss is their product, posted in minor units. Each result carries reason
codes and feature provenance, and every outcome is a candidate that needs a
reviewer's decision (`credit-oracle-1.0.0`, GF-M06, #119).

No lender network exists yet. Collaborative training across lenders is a proposed
research track, not a running service.

## What the evidence shows

The [GF-M06 calibration study](../platform/evaluation/GFM06-CREDIT-CALIBRATION.md)
scored 29,400 synthetic consumer instalment loans from 10 simulated lenders,
originated 2027-01 to 2031-12 on the generator's own calendar. Its final attempt 1 is
**inconclusive**: the training-period band is well calibrated, but loans originated
later default more often than predicted, and calibration differs by lender. The model
ranks risk better than the training-rate baseline in every population. No AUC, Gini
or PSI figure from real lending is published, because none has been measured.

A [fixed-score policy sensitivity record](../platform/evaluation/GFM06-POLICY-THRESHOLD-SENSITIVITY.md)
shows how 136 synthetic decisions move between approve-candidate, manual-review and
decline-candidate queues as the cutoffs change. It describes queues, not credit
outcomes.

See the [public method page](/resources/methods/credit-oracle) for the method and its
limits.

## What is not established

- No differential-privacy mechanism or accountant runs for this model, and no
  federated aggregation has been run.
- No fairness, underwriting-correctness or regulatory conformity claim is made.
  Explanations are reason codes from the scorecard, not a compliance document.
- Drift monitoring (PSI, reason-code drift) is proposed, not running.

## Pricing

**Pro** plan and above, at $149/month.
