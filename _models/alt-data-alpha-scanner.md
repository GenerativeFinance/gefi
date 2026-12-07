---
title: Alternative Data Alpha Scanner
slug: alt-data-alpha-scanner
category: Trading / ML & Alt-Data
featured: false
risk: medium
maturity: Beta
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Research design to test whether licensed satellite traffic, card-spend panels and web trends improve forecasts beyond conventional baselines, with auditable source contributions. Not yet runnable.
metrics:
  - { label: "Sources",         value: "Satellite / card / web" }
  - { label: "Contribution",    value: "Per source" }
  - { label: "Federation",      value: "Not implemented" }
  - { label: "Execution",       value: "Yours, not ours" }
analytics: true
demo:
  output: score
  cta: Scan the ticker
  lead: Proposed study of point-in-time source contributions and time-lag decay. No alpha score or validated performance is currently available.
  score_label: Alpha score
  drivers: [Satellite foot traffic, Card-spend panel, Web traffic, Source freshness]
  fields:
    - name: ticker
      type: text
      label: Security
      value: SBUX
      placeholder: Ticker
    - name: sector
      type: select
      label: Sector
      options: [Consumer / retail, Industrials, Energy, Real estate]
      value: Consumer / retail
    - name: sources
      type: select
      label: Sources
      options: [All available, Satellite only, Card spend only, Web only]
      value: All available
    - name: federated
      type: checkbox
      label: Include federated coverage (future, unavailable)
      value: false
---

> **Research specification — not runnable or evaluated.** The Alternative
> Data Alpha Scanner (GF-M74) currently has **no validated alpha score,
> investment-performance record, live scan or implemented federated pooling**.
> No vendor feed has been licensed or empirically validated for this public
> model. Proposed demos must remain clearly labelled hypothetical; execution
> remains outside GeFi.

## Research question

**Can licensed alternative observations improve a point-in-time financial
forecast beyond conventional data?** The candidate sources are
satellite/aerial location activity, permitted and aggregated card-spend panels,
and web/search interest. Improvements in *fundamental nowcasts* (such as
earnings surprises) are analytically different from improvements in
*tradable return forecasts*: more accurate revenue prediction does not imply
market alpha.

The study compares a registered price/fundamental baseline with one-source
and combined-source forecasts **on the same held-out observations**, disclosing
when missing sources shrink the sample. It reports which sources were rejected,
unavailable, revised, stale or insufficiently covered, not only the winners.

## How a source would qualify

Each observation needs documented permitted use, a verifiable provider and
dataset identity, an immutable snapshot, historical revision publication time,
actual availability/ingestion time, and an effective-dated issuer/merchant/
location mapping. Licensing must still be valid when a job runs. Data arriving
after the decision time cannot be used retroactively. Anonymized aggregates and
raw personal or confidential information are not interchangeable.

Satellite parking lot counts do not directly measure purchases; card-spend
panels are not all-company revenue; web-search interest is not absolute sales.
Changes in provider panels, camera revisit schedules, cloud coverage,
consumer mix, bot filtering and search normalization can create false signals.
Every source requires quality, missingness, representativeness and refresh
audits.

## Planned evaluation and mathematics

For a common future holdout and a loss where smaller is better, the proposed
incremental contribution of source \`s\` is:

\[
\Delta L_s = L(\mathrm{baseline}) -
             L(\mathrm{baseline} + X_s).
\]

The scanner must also test each source's **leave-one-out ablation** after
fitting all sources. Highly correlated feeds cannot be credited with additive
contributions without a declared attribution convention. A positive loss
difference is not a guarantee of return, statistical significance or
compliance. If reporting rank IC, define and disclose the prediction horizon,
asset universe and actual future returns.

The pre-registered GF-M74 validation plan requires chronological and
issuer-safe splits, overlap purging/embargo, historical vendor releases,
time-lag stress, independent vendor holdouts, source-ablation tests,
panel-drift and missingness sensitivity, negative controls, uncertainty
intervals, and failed-source disclosure. Any hypothetical portfolio
diagnostic must report **net** results after realistic spread, market impact,
borrow and financing costs, with the turnover convention defined. A security
forecast is **signals only**: GeFi does not execute trades.

## Current implementation and evidence boundary

The repository contains two *bounded* standard-library Python research
components:

- \`gefi_quant.alt_data\` (\`alt-data-1.0.0\`): caller-declared license
  admission, dated snapshot/revision selection, same-population exact OLS,
  Spearman, group ablation and lag stress.
- \`gefi_quant.alt_data_panel\` (\`alt-data-panel-1.0.0\`): panel-composition
  Jaccard and refresh diagnostics, matched cross-vendor holdouts, and simple
  signal-portfolio arithmetic.

Their synthetic reference cases establish **numerical behavior**, not
prediction accuracy, available provider rights, real trading performance or
privacy compliance. Historical provider identity and rights remain to be
independently verified. There is **no operational federation, secure
aggregation or anonymization audit** evidenced for this model; the current
components explicitly report pooling unavailable pending a reviewed protocol,
and privacy findings not run. Federation is an optional future research
direction and must never be implied as a deployed feature.

The public page should continue to show **Research specification — Not
runnable — Not evaluated** until the shared evidence admission, independent
study and authorized project activation are complete.

## Full research

Read the [GF-M74 extensive research and validation plan](../platform/docs/financial/alt-data-alpha-scanner-research.md)
for source-by-source evaluation, economics, formulas, 14 tests, legal and
privacy gates, citations and the implementation sequence. That plan also
identifies the peer-reviewed and regulatory sources used to assess potential
benefits and substantial limitations.

**Research, not investment advice.** No live or historical GeFi performance
figure is offered for this model. Any future historical or simulated returns
must be identified as hypothetical and are not evidence of future outcomes.
