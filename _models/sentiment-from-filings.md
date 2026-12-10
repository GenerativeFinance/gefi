---
title: Sentiment from Filings
slug: sentiment-from-filings
category: NLP / Investing
featured: true
risk: medium
maturity: Preview
federated: false
price: 49
jurisdictions: [US]
lead: Research preview for section-aware analysis of financial filing tone, uncertainty, forward-looking language, and disclosed risks.
---

**Research preview**

## Overview

Sentiment from Filings is a research preview for extracting structured language signals from corporate disclosures. The intended coverage begins with US SEC filings (10-K, 10-Q, and 8-K). Outputs are designed as research features for analysts and quantitative workflows, not standalone investment recommendations.

Financial disclosure language is specialized: general-purpose sentiment dictionaries can misclassify common financial terms. A credible system therefore needs finance-domain baselines, contextual models, section-aware parsing, and source-level evidence. See the [research and evaluation blueprint](/research/sentiment-from-filings-methodology/) for the evidence review, proposed architecture, benchmarks, and validation plan.

## Intended outputs

A production implementation should distinguish:

- **Tone:** positive, neutral, negative, mixed, or not stated, with calibrated class probabilities.
- **Uncertainty and management stance:** hedging, confidence, modal strength, and forward-looking language.
- **Risk disclosures:** category, severity, novelty, and change versus the prior comparable filing.
- **Evidence:** exact source excerpts, section identifiers, filing accession, document hash, and stable offsets.
- **Quality:** parser/model versions, confidence, and explicit abstention when evidence is insufficient.

These are target capabilities, not a claim that every field is currently available in the public demo.

## Current status and limitations

The public playground implementation is synthetic: it uses a small positive/negative word list and a deterministic confidence calculation. The Cloudflare reference example uses a small fixture corpus, token-overlap retrieval, and a deterministic fallback. Neither implementation demonstrates a trained filing classifier or production-scale EDGAR ingestion.

No independently reproducible filing-specific F1 score, investment information ratio, p99 latency, training-corpus size, or production call-volume evidence is currently published with this model. Such metrics will be added only with a documented test set, evaluation protocol, and reproducible supporting artifacts.

The current demonstration accepts a short text snippet and returns a simple sentiment label, confidence value, and topic tags. It should be treated as illustrative and should not be used to size positions, make trading decisions, or replace analyst review.

## Data coverage

Initial research scope: US SEC EDGAR filings. EU ESEF and UK disclosure sources are future coverage candidates and require separate source adapters, coverage verification, parser QA, and legal review. Jurisdiction labels will be expanded only when ingestion and validation support them.

## Pricing

Indicative catalogue price: **$49/month**. Availability, included usage, and production service levels are subject to the applicable GeFi plan and service terms.

## Further reading

- [Sentiment from Filings: research, evaluation, and production design](/research/sentiment-from-filings-methodology/)
- [Loughran–McDonald financial dictionary](https://sraf.nd.edu/loughranmcdonald-master-dictionary/)
- [FinBERT research paper](https://arxiv.org/abs/1908.10063)
- [SEC EDGAR API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)

*Research preview only. Outputs are not investment advice and do not guarantee predictive performance.*
