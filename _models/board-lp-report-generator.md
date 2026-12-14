---
title: Board & LP Report Generator
slug: board-lp-report-generator
category: Generative / Documents
featured: true
risk: medium
maturity: Beta
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Research specification for evidence-grounded quarterly LP letters and confidential board materials. The complete generator is not runnable or evaluated.
metrics:
  - { label: "Financial fact checks", value: "Synthetic only" }
  - { label: "Document model", value: "Not evaluated" }
  - { label: "GIPS verification", value: "Not established" }
  - { label: "LP distribution", value: "Not performed" }
analytics: false
demo:
  output: table
  cta: Preview fictional structure
  lead: Illustrative fields only; not a generated or evaluated report, and not evidence of a live financial data integration.
  columns: [Metric, This period, Since inception]
  row_labels: [Net IRR, TVPI, DPI, RVPI, Called capital]
  row_count: 5
  fields:
    - name: fund
      type: select
      label: Fictional fund
      options: [Fund III, Fund IV, Continuation vehicle I]
      value: Fund IV
    - name: period
      type: select
      label: Illustrative period
      options: [Q1, Q2, Q3, Q4]
      value: Q2
    - name: document
      type: select
      label: Proposed document
      options: [Quarterly LP letter, Board deck]
      value: Quarterly LP letter
    - name: gips
      type: checkbox
      label: Show proposed GIPS-aware wording (not verification)
      value: true
---

## Current status — research, not a usable generator

The [live GeFi catalogue](https://gefi.io/explore/models/board-lp-report-generator)
correctly identifies this capability as a **research specification, not runnable
and not evaluated**. Older catalogue metadata such as “Beta”, the price field,
or illustrative demo controls do not establish an available product or an
active subscription. No current median draft latency, actual completed report
reconciliation rate, standards certification or audited distribution rate can
be inferred from the synthetic component tests.

## Intended capability

The planned system would compose a **quarterly LP letter and investor-specific
schedule** or a **confidential board pack** from immutable performance, accounting,
valuation and reviewed commentary sources. The audiences require separate
permission checks and templates. The financial producer supplies typed numbers
and lineage; language generation may only explain supported facts, never
invent performance, valuations, a fee basis or an investment narrative.

The [existing numeric fact contract](../platform/docs/financial/lp-report-model.md)
and [synthetic document-workflow evidence](../platform/docs/generative/document-workflow-evidence.md)
are bounded components. They do not demonstrate a configured production language
model, usable real fund data, fully provisioned LP permissions or actual external
distribution. Changes to source marks must invalidate stale citations and
approvals.

## Research priorities and reporting standards

The [full GF-M78 research and delivery specification](../platform/docs/generative/board-lp-report-research.md)
covers:

- ILPA Reporting Template v2.0 adoption in 2026, its capital-account/fees
  schedules and machine-readable output; distinct ILPA Performance and
  Capital Call & Distribution Template implementation timelines.
- Carefully scoped GIPS methodology and firm-wide claims: a drafting toggle
  cannot establish GIPS compliance or verification.
- IPEV 2025 valuation guidance, fair-value uncertainty, mark freshness and
  realised/unrealised, gross/net and period distinctions.
- Money identities for DPI, RVPI, TVPI, dated IRR and NAV/capital-account rolls;
  a non-reconciliation or missing input blocks approval.
- Approved disclosures, separate board/LP audience permission, human review,
  source-cited text and immutable revision/export hashes.
- Prospective tests of numerical accuracy, narrative claims, unauthorized access,
  stale evidence, corrected valuations and formatting drift.

## Controls and limits

A report should remain a **draft** until the fund-finance reviewer and required
compliance/board or investor-relations approvers sign the exact revision.
A disclaimer does not cure wrong performance or an unsupported advertisement.
No recipient delivery occurs merely because an export artifact is created.
Jurisdiction, governing LPA and the audience's actual use determine the
applicable reporting and disclosure rules.

## Commercialization

The legacy catalogue contains a proposed Pro/$199-per-month listing, but this
research specification is **not an orderable or runnable model**. Pricing and
availability must be confirmed through the live product release process.
