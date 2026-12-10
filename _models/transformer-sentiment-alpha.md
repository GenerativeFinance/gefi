---
title: Transformer Sentiment Alpha
slug: transformer-sentiment-alpha
category: Trading / ML & Alt-Data
featured: false
risk: medium
maturity: Beta
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Timestamped news wires, earnings-call transcripts and licensed analyst commentary into a source-attributed research signal. The current implementation accepts external classifier labels; transformer inference and empirical alpha validation are not yet available. Signals only.
metrics:
  - { label: "Sources",         value: "Wires / transcripts / licensed notes" }
  - { label: "Output",          value: "Research position signal, not an order" }
  - { label: "Attribution",     value: "Per source cluster, per issuer" }
  - { label: "Experiment",      value: "GF-M72 not run" }
analytics: true
demo:
  output: score
  cta: Generate the signal
  lead: The current reference slice maps caller-supplied, versioned sentiment labels into an issuer signal and exposes the source clusters that contributed. It does not run a transformer.
  score_label: Position signal
  drivers: [News wires, Earnings-call tone, Analyst commentary, Cross-source agreement]
  fields:
    - name: ticker
      type: text
      label: Security
      value: NVDA
      placeholder: Ticker
    - name: sources
      type: select
      label: Sources
      options: [All, News wires only, Transcripts only, Analyst notes only]
      value: All
    - name: window
      type: number
      label: Signal window
      value: 5
      min: 1
      max: 60
      unit: days
    - name: min_agreement
      type: checkbox
      label: Require cross-source agreement
      value: true
---

> **Research-stage capability.** GF-M72 remains `not_run`. Existing Python slices use synthetic fixtures and caller-supplied classifier labels; no transformer inference, language generation, permitted-data evaluation, or validated investment utility is currently claimed. Any illustrative output or performance chart is hypothetical and must not be read as a live or verified result.

## Signals only

This model produces research signals for a subscriber's own assessment and execution. GeFi does not place orders, route orders, provide direct market access, or hold client assets. A position signal is not an instruction to trade and must not be used as a standalone investment decision.

## What it is designed to do

Transformer Sentiment Alpha is designed to turn three complementary text streams into a timestamped, issuer-level research signal:

- **News wires:** fast-moving company and market updates, with correction and syndication handling.
- **Earnings-call transcripts:** management commentary, guidance, analyst questions and answers, with transcript publication and revision times preserved.
- **Licensed analyst commentary:** research notes available under an explicit usage right, with source identity and publication timing retained.

The proposed NLP stage classifies financial text into negative, neutral and positive labels with a signed score. A distinct signal-mapping stage aggregates eligible, de-duplicated source clusters over a declared lookback and horizon. It reports per-source attribution, agreement, freshness and contradictory-source flags alongside the signal. The stages must remain separately versioned: a change in the classifier must not be confused with a change in the position-mapping rule.

## Current implementation boundary

The repository currently implements two bounded Python research slices for GF-M72:

1. `sentiment-signal-1.0.0` selects the latest document version available at decision time, excludes unlicensed or not-yet-published documents, deduplicates exact syndicated copies using a normalised-text digest, maps caller-supplied labels to issuer signals, and evaluates classification and rank association on declared forward-return windows.
2. `sentiment-outcomes-1.0.0` adds word-shingle near-duplicate grouping for holdout separation and a transparent sign/rank portfolio arithmetic slice with declared proportional costs and previous positions.

**Neither slice performs transformer inference.** Labels are supplied by the caller with a `classifierId` and `classifierVersion`; mixing classifier versions is rejected. Every signal output records `inference: caller_supplied_labels_only`. These modules are model-local reference slices, not an end-to-end deployed model. Their tests use synthetic inputs; they do not establish classifier quality or trading performance.

The reference implementation deliberately keeps the following boundaries explicit:

- All event and publication timestamps use strict UTC whole-second timestamps (`YYYY-MM-DDTHH:MM:SSZ`). Naive and offset timestamps are rejected.
- A document is evaluated using its latest version published on or before the decision time. Later edits are withheld and counted.
- Licensed content is required. Unlicensed documents are excluded with a reason.
- Normalised exact-text syndication clusters count once. Near-duplicate grouping is separately configurable, uses word-shingle Jaccard similarity and moves a connected group to the test side if any member belongs there.
- A missing representative label remains visible as missing; labels on non-selected versions, duplicate members and excluded documents are audited rather than silently used.
- Stale and contradictory source bundles are flagged. No eligible sources yields a null signal rather than a fabricated neutral score.
- Forward-return windows must begin strictly after the decision timestamp and span the declared horizon exactly.
- The portfolio arithmetic reports proportional turnover costs only. Spread, market impact, borrow, financing, tax and execution timing are not modelled.

## Why a transformer — and what the literature does and does not establish

Financial language is context-dependent. The phrase that appears negative in ordinary language can have a different interpretation in a financial statement, and negation, hedging, issuer context and event framing can change the polarity of a sentence. Domain-adapted transformer encoders provide a defensible starting point for measuring this language.

Araci's 2019 FinBERT study reports improvements over prior methods on two financial sentiment datasets after financial-domain adaptation and task fine-tuning ([paper](https://arxiv.org/abs/1908.10063)). Liu et al.'s IJCAI 2020 FinBERT work uses broad financial pre-training and reports PhraseBank test accuracy/F1 of 0.91/0.89 for its base model and 0.94/0.93 for its large model; these are results on that paper's benchmark setup, not results for GeFi or a trading strategy ([IJCAI paper](https://ijcai.org/proceedings/2020/622)).

More recent evidence reinforces the distinction between measuring tone and forecasting markets. A 2026 study applies FinBERT to 143,755 Factiva articles and uses ratings from 444 participants on a 588-article subsample; its transformer-derived measures align more closely with human assessments than vocabulary-based alternatives ([Mavillonio et al., 2026](https://arxiv.org/abs/2607.13968)). That supports the NLP measurement hypothesis, not the downstream alpha hypothesis. Conversely, a 2026 volatility-forecasting study across eleven US stocks reports that a naive persistence benchmark has the lowest average QLIKE loss and that none of the limited gains from adding transformer sentiment remains significant under longer HAC bandwidths ([Lis, Ślepaczuk & Sakowski, 2026](https://arxiv.org/abs/2610.39636)). The result is a useful warning against assuming incremental predictive value from better text features.

The correct research question is therefore two-stage:

1. **Measurement:** Does the selected classifier identify issuer/event sentiment on the actual target source mix, with stable calibration and acceptable class-wise errors?
2. **Economic value:** Does a pre-registered mapping of those point-in-time labels add out-of-sample information or net portfolio utility beyond appropriate market, event and simple sentiment baselines after realistic costs?

A positive answer to the first does not imply a positive answer to the second.

## Source attribution is a control, not decoration

The same story can be syndicated across several wires or republished by portals. Counting every copy as independent evidence would create artificial agreement and overweight one event. The reference slice clusters exact normalised copies and chooses a deterministic representative; the second slice additionally groups near-duplicates for holdout protection. Attribution lists the contributing documents and source identifiers, so the reader can distinguish a genuinely multi-source signal from one repeated story.

Source channels also fail differently. News wires may be corrected quickly; transcripts may be delayed or revised; analyst notes may be subject to embargoes, licensing restrictions or conflicts. The UI should expose source mix, newest eligible publication, age, withheld revisions, excluded items and the reason for each exclusion. An ingestion outage or a stale source must never silently look like low-volatility consensus.

## Evaluation plan and acceptance gates

GF-M72's intended evaluation must be registered before final holdout results are inspected. The model issue requires issuer and time holdouts, explicit handling of syndicated stories and delayed transcripts, NLP F1, signal information coefficient, attribution coverage, net outcomes after costs, and sensitivity to source removal and publication delay.

The existing numerical slices currently provide synthetic reference cases for:

- three-class macro F1, including a class with no support;
- Spearman information coefficient with average tie ranks and a declared minimum sample;
- attribution coverage and no-signal/stale/contradictory outcomes;
- exact syndication deduplication, later-version withholding and label-audit counts;
- exact and near-duplicate holdout grouping, including a transitive duplicate chain;
- publication-delay and source-removal sensitivity;
- sign/rank weight construction, turnover, proportional costs and net-return arithmetic;
- look-ahead and horizon mismatch rejection.

These are arithmetic and leakage-control checks. The current handoff records 13 signal-slice tests and 15 outcome-slice tests, all on synthetic fixtures. No reference-study receipts are recorded for the input fixtures, and the experiment remains `not_run`.

Before a real experiment is accepted, the team still needs to register:

- permitted source datasets and licence/retention terms, including source coverage and survivorship rules;
- an immutable point-in-time snapshot, publication and correction timestamps, issuer mapping, label provenance and classifier version;
- issuer-disjoint and chronological holdouts, overlap purging/embargo where outcome windows overlap, and a near-duplicate policy fixed before evaluation;
- human-annotator guidance, adjudication, inter-annotator agreement and a blinded sample for classifier measurement;
- class-wise precision/recall/F1, macro F1, calibration and confidence intervals, with neutral-class prevalence and per-source/per-sector breakdowns;
- baselines such as a financial lexicon, a simple bag-of-words classifier, a frozen domain-finance encoder and a non-text market/event baseline;
- the signal horizon, decision cutoff, position rule, flagged-source policy, turnover convention and cost assumptions;
- a multiple-testing protocol and acceptance thresholds chosen before the final holdout is opened;
- reproducible run provenance, dataset/model/configuration digests and result artifacts under the shared evidence contract.

Do not copy performance figures from FinBERT papers into this model's metrics. Do not promote a synthetic Sharpe series or a demo gauge to observed performance. Acceptance requires measured results from the registered GF-M72 experiment and the shared result/evidence workflow.

## Limitations and failure modes

Financial text sentiment is not a direct measure of fundamental value or expected return. A model can correctly identify that an article is negative without identifying whether the information was already priced, whether the market expected something worse, or whether the effect persists over the selected horizon. Signals may decay as information is disseminated and can reverse when sentiment overshoots.

Other limitations include entity-resolution errors, ambiguous issuer references, language and sector drift, class imbalance, source-selection bias, publication delays, corrections, duplicated or coordinated content, label disagreement, distribution shift and model-version changes. Analyst commentary requires licence and conflict checks; social-media sources are outside the current three-source specification. Public regulator guidance warns that social sentiment may be inaccurate, stale or manipulative and should not be relied on alone ([SEC / FINRA Investor Bulletin](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-18)).

No generated explanation should substitute for the underlying source passages. Any explanation layer must cite document/version identifiers and distinguish extracted evidence from model interpretation. Confidence must be calibrated and source-dependent; a high softmax probability is not a probability that a trade will make money.

## Pricing

Listed at **$199/month**, Pro plan and above. Pricing is a catalogue listing and does not imply the model is currently available for production financial use.
