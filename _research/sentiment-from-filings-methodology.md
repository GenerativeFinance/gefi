---
title: "Sentiment from Filings: research, evaluation, and production design"
type: Methodology
topic: Financial NLP & Investing
date: 2026-12-07
slug: sentiment-from-filings-methodology
lead: Evidence review and implementation blueprint for extracting decision-useful tone, uncertainty, and risk signals from corporate filings without confusing document sentiment with investment returns.
---

# Sentiment from Filings: research, evaluation, and production design

## Executive summary

Corporate filings contain information that is difficult to reduce to a conventional positive/negative label. A useful system must distinguish at least four constructs:

1. **Document tone** — the linguistic polarity of a passage or section.
2. **Managerial stance** — confidence, uncertainty, commitment, caution, and changes in forward-looking language.
3. **Risk disclosure** — the nature, severity, novelty, specificity, and evolution of risks.
4. **Investment implications** — hypotheses about future cash flows, volatility, or returns, which must be tested separately from the NLP labels.

These constructs are related but not interchangeable. A company can describe deteriorating conditions in neutral legal language, use optimistic language while disclosing material risks, or report a negative event that the market has already priced in. A sentiment score is therefore a measurement feature, not a standalone buy/sell recommendation.

The strongest product direction for GeFi is a **section-aware filing intelligence pipeline** that combines a financial lexicon baseline, a finance-domain transformer, structured risk/event extraction, calibrated confidence, and source-grounded evidence spans. The investment research layer should consume these outputs only after point-in-time validation.

**Current implementation boundary:** the repository's playground handler is explicitly a synthetic bag-of-words scorer; the Cloudflare reference module retrieves from a five-document fixture corpus using token overlap and a deterministic fallback. These are useful demo components, not evidence of a trained or production-validated filing model. This note does not claim that the proposed architecture has been deployed.

## 1. What the research says

### Financial language needs domain-specific interpretation

Loughran and McDonald demonstrated that general-purpose negative-word lists can badly misclassify financial disclosures: in their 1994–2008 10-K sample, nearly three quarters of words marked negative by a widely used Harvard dictionary were not typically negative in financial context. They proposed finance-specific categories including negative, positive, uncertainty, litigious, strong-modal, and weak-modal language.

This is a foundational reason not to use generic sentiment packages as the production baseline. Words such as *liability*, *tax*, *capital*, *depreciation*, *board*, and *risk* need contextual interpretation; the presence of a token alone does not establish a negative event.

Primary reference: [Loughran & McDonald (2011), “When Is a Liability Not a Liability? Textual Analysis, Dictionaries, and 10-Ks,” Journal of Finance](https://doi.org/10.1111/j.1540-6261.2010.01625.x). The [Notre Dame dictionary resource](https://sraf.nd.edu/loughranmcdonald-master-dictionary/) provides current dictionary releases and states that the lists are free for academic research while commercial use requires contacting the authors. GeFi should resolve licensing before embedding the dictionary in a commercial service.

### Transformer models improve contextual classification, but benchmarks have limits

Araci's [FinBERT](https://arxiv.org/abs/1908.10063) adapts BERT to financial text and reports improvements over earlier methods on financial sentiment datasets. The IJCAI paper [FinBERT: A Pre-trained Financial Language Representation Model for Financial Text Mining](https://www.ijcai.org/proceedings/2020/622) evaluates on Financial PhraseBank and FiQA, reporting strong results on those datasets.

Those results support finance-domain pretraining and fine-tuning; they do **not** establish equivalent accuracy on full-length 10-K/10-Q filings, risk-factor novelty, management guidance, non-US issuer filings, or investment returns. Benchmark transfer must be tested rather than assumed.

[Financial PhraseBank](https://doi.org/10.1002/asi.23062) contains roughly 4,840 financial news sentences labelled positive, neutral, or negative from an investor perspective. It is a useful warm-up benchmark, but it consists of news sentences, not long regulatory disclosures. The dataset's agreement-based subsets (50%, 66%, 75%, and 100%) also make annotation ambiguity visible. Use it for reproducible baseline comparison, not as the sole gold set for filings.

### Tone can contain information, but predictive results are not universal

The literature finds that managerial language and filing tone can relate to future market outcomes. For example, [“Manager sentiment and stock returns” (Journal of Financial Economics, 2019)](https://doi.org/10.1016/j.jfineco.2018.10.001) constructs a manager-sentiment measure from corporate disclosures and reports predictive relationships with aggregate and cross-sectional returns. A 2025 study, [“Decoding risk sentiment in 10-K filings”](https://doi.org/10.1016/j.frl.2025.107472), reports predictive results for risk-factor tone and weekly US index returns.

These studies motivate investigation, not a transferable performance promise. Results depend on sample, period, aggregation, portfolio construction, transaction costs, signal timing, and the target variable. A model's classification F1 cannot be converted into an information ratio.

Risk-factor sections deserve separate treatment. A 2024 open-access study of 14,089 10-K risk-factor sections across 1,685 financial firms found disclosure characteristics changed around the subprime crisis, including more specific and negative language and reduced boilerplate. See [Zhu, Li & Wang (2024)](https://doi.org/10.1057/s41599-024-04169-w). This supports measuring novelty and specificity alongside polarity.

## 2. Define the prediction tasks explicitly

Do not train one opaque score to represent every concept. Use a multi-task output contract with separate fields and evidence:

| Task | Suggested output | What it means |
|---|---|---|
| Passage tone | positive / neutral / negative + probabilities | Linguistic polarity in the stated context |
| Uncertainty | calibrated probability or ordinal level | Degree of uncertainty/hedging |
| Forward-looking stance | positive / neutral / negative / mixed / not stated | Direction of management's stated outlook |
| Modal strength | weak / medium / strong + evidence | Commitment, expectation, possibility, obligation |
| Risk language | taxonomy, severity, novelty, evidence span | Disclosed risk and its characteristics |
| Risk change | new / increased / unchanged / decreased / removed | Change versus prior comparable filing |
| Event extraction | typed event + entities + dates + evidence | Guidance, liquidity, litigation, restructuring, etc. |
| Confidence | calibrated score + abstention reason | Whether the system has enough evidence |

A single document-level score may be exposed for convenience, but it should be an aggregation of clearly defined section-level measurements and must disclose the aggregation method. Preserve *mixed* and *not stated* outcomes; forcing every section into positive/negative labels creates false precision.

### Section taxonomy

At minimum, parse and retain:

- 10-K: Item 1 (Business), Item 1A (Risk Factors), Item 7 (MD&A), Item 7A (Market Risk), financial statements and notes.
- 10-Q: Part I, Item 2 (MD&A), Item 3 (Market Risk), Part II, Item 1 (Legal Proceedings), Item 1A (Risk Factors).
- 8-K: item-level disclosures, including results, material agreements, leadership changes, impairments, and other material events.

Form type alone is not a semantic section. Use document-specific heading maps, filing metadata, and parser confidence. Preserve source offsets so every result can be traced to the filing and section.

## 3. Data acquisition and document engineering

### United States: SEC EDGAR

The SEC's [EDGAR API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) describes unauthenticated JSON APIs for company submissions and extracted XBRL facts. Submissions metadata identifies filing form, accession number, filing date, and primary document. The SEC also publishes bulk archives for large-scale use. The [SEC developer resources](https://www.sec.gov/about/developer-resources) state a maximum access rate of 10 requests per second and require efficient, identified, fair-access usage.

Recommended ingestion sequence:

1. Resolve issuer identifiers (CIK, ticker history, legal entity) from a maintained issuer master.
2. Poll submissions metadata or consume bulk indexes; persist accession number and acceptance timestamp.
3. Retrieve the filing document and all required exhibits; record the primary document and exhibit relationships.
4. Parse HTML/iXBRL into text blocks, headings, tables, and inline facts.
5. Retain raw source, normalized text, parser version, content hash, and source offsets.
6. Detect amendments (for example, 10-K/A) and corrections; never silently overwrite prior versions.
7. Join XBRL facts only when useful, retaining context, unit, period, dimensions, and taxonomy provenance.

The SEC's [Accessing EDGAR Data](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) explains filing indexes and notes that post-acceptance corrections or removals can affect index records. Therefore, preserve the source snapshot and retrieval timestamp used by each historical evaluation.

### Europe and the United Kingdom

The EU's [European Single Electronic Format (ESEF)](https://www.esma.europa.eu/issuer-disclosure/electronic-reporting) requires issuers with securities on EU regulated markets to prepare annual financial reports in XHTML; IFRS consolidated financial statements are marked up using XBRL embedded as iXBRL. This provides a structured foundation, but coverage and document access should be designed around the relevant national Officially Appointed Mechanisms and issuer disclosure channels. Do not assume a single EDGAR-equivalent endpoint with identical coverage.

For the UK, treat Companies House company accounts and issuer regulatory disclosures as related but distinct source families. Companies House filing history is not a one-to-one substitute for the FCA's regulated-market disclosure regime. Maintain source type, legal entity, venue, filing obligation, document format, and publication timestamp separately. Validate coverage and access terms for each feed before claiming UK-wide coverage.

### Point-in-time integrity

Store at least these timestamps independently:

- fiscal period end;
- filing date;
- EDGAR acceptance / public dissemination time (or equivalent source publication time);
- ingestion time;
- processing completion time;
- any later amendment/correction time.

For backtests, a feature becomes available only after the document was publicly disseminated and the system could realistically have processed it. Never use fiscal period end as the signal timestamp. Apply a conservative lag when publication/availability times are uncertain.

## 4. Recommended model architecture

A practical staged architecture is:

**A. Ingestion and parsing**
- Source adapters for EDGAR, ESEF/national disclosure sources, and UK sources.
- HTML/iXBRL-aware parser; OCR only for genuinely scanned documents.
- Filing versioning, section detection, table preservation, and entity resolution.
- Immutable raw-document storage with normalized derivative versions.

**B. Baseline feature layer**
- Loughran–McDonald category frequencies and ratios, subject to commercial licensing.
- Negation, modality, uncertainty, and phrase-level rules.
- Readability, length, boilerplate similarity, and section-specific novelty.
- Baselines must be reproducible and retained even after neural models are introduced.

**C. Contextual language layer**
- Finance-domain encoder such as FinBERT as an initial benchmark.
- Section-aware chunking with heading context and overlap; avoid arbitrary truncation of long filings.
- Multi-task heads for tone, uncertainty, stance, and risk categories.
- Hierarchical aggregation from sentence/span to section to filing.
- A larger language model may support structured extraction or adjudication, but output must be schema-constrained and source-grounded.

**D. Evidence and quality layer**
- Return exact evidence spans, section identifiers, filing accession numbers, and offsets.
- Calibrate class probabilities on a held-out validation set.
- Abstain when parsing is incomplete, evidence is contradictory, or confidence is below task-specific thresholds.
- Keep model output separate from human review and downstream investment decisions.

**E. Serving and audit layer**
- Version model weights, tokenizer, prompts, lexicons, parser, section map, and label taxonomy.
- Record input document hash, source metadata, model version, inference parameters, output hash, and timestamps.
- Support deterministic replay where feasible.
- Monitor drift by issuer, sector, filing type, language, and section.

A vector database may help analysts retrieve relevant passages, but retrieval similarity is not a sentiment score. Do not let a small retrieval fixture stand in for a complete filing corpus or a supervised classifier.

## 5. Training data and annotation

Build a filing-specific gold set before claiming production-grade performance.

### Sampling strategy

Stratify by:
- filing type and section;
- issuer, sector, and market capitalization;
- fiscal year and market regime;
- positive, neutral, negative, mixed, and ambiguous language;
- routine versus material events;
- US GAAP / IFRS context and jurisdiction;
- amended filings and repeat boilerplate.

Sample at the issuer-document level to avoid leakage between near-duplicate passages. Include difficult cases: negation, conditional statements, legal disclaimers, forward-looking safe-harbour language, comparative periods, and risk disclosures repeated with small edits.

### Annotation protocol

Write a task-specific annotation manual with definitions, positive and negative examples, treatment of mixed/uncertain statements, and span-boundary rules. Have at least two finance-literate annotators label a shared subset; adjudicate disagreements and report inter-annotator agreement (for categorical labels, Cohen's kappa or Krippendorff's alpha as appropriate). Do not use model-generated labels as ground truth without human review.

Separate labels for:
- what management says;
- what the filing factually reports;
- whether the language changed versus the previous filing;
- whether the text is materially relevant to a specified event taxonomy.

The label must describe the text, not whether the stock later rose or fell. Return-based labels belong in a separate predictive research experiment.

## 6. Evaluation framework

### NLP evaluation

Report, at minimum:
- per-class precision, recall, and F1;
- macro-F1 and weighted-F1 (never accuracy alone);
- confusion matrix and support per class;
- calibration (Brier score / reliability curve);
- abstention coverage versus error rate;
- span-level precision, recall, and F1 for evidence extraction;
- performance sliced by filing type, section, sector, issuer size, time, and jurisdiction;
- latency p50/p95/p99, throughput, token/document limits, and cost per filing.

Use issuer-disjoint and chronological splits. A random sentence split can leak issuer vocabulary, repeated risk boilerplate, and near-duplicate filing text across train and test. Keep a final untouched out-of-time test set. Tune thresholds and calibration only on validation data.

Compare at least:
1. simple majority / neutral baseline;
2. Loughran–McDonald lexicon baseline;
3. general-purpose transformer;
4. finance-domain FinBERT baseline;
5. proposed multi-task model.

Report confidence intervals (bootstrap by issuer or filing, not only by sentence) and conduct error analysis on the most consequential false positives and false negatives.

### Investment evaluation

Treat market prediction as a second, independent research track. Define the hypothesis before testing: e.g., whether *change in uncertainty in Item 1A* predicts subsequent realized volatility, or whether *unexpected deterioration in MD&A tone* adds information about post-filing returns.

A defensible protocol should include:
- point-in-time filing availability and timestamped features;
- issuer/security mapping as of each date, including delistings and ticker changes;
- chronological train/validation/test or walk-forward evaluation;
- no use of future financial data, revised filings, future constituents, or post-event prices in feature construction;
- event windows and trading assumptions fixed in advance;
- benchmark and orthogonal control signals;
- transaction costs, spreads, slippage, borrow fees, and capacity;
- market/sector/size/factor exposures and concentration analysis;
- multiple-testing and strategy-selection controls;
- gross and net returns, volatility, drawdown, turnover, hit rate, and information ratio with precise annualization and benchmark definitions.

An information ratio of 0.78 is uninterpretable without the return series, benchmark, sample definition, rebalancing rules, risk model, costs, and statistical uncertainty. Do not display it as a validated product metric until an independent reproduction package exists.

## 7. Product output contract

Recommended API response (illustrative, not an implemented schema):

```json
{
  "model": "sentiment-from-filings",
  "model_version": "0.1.0",
  "source": {
    "jurisdiction": "US",
    "form": "10-K",
    "cik": "0000320193",
    "accession_number": "0000000000-00-000000",
    "filed_at": "2026-01-01T21:00:00Z",
    "document_sha256": "<sha256>"
  },
  "sections": [{
    "section_id": "item_1a",
    "tone": {
      "label": "negative",
      "probabilities": {
        "positive": 0.08,
        "neutral": 0.22,
        "negative": 0.70
      }
    },
    "uncertainty": {
      "level": "elevated",
      "score": 0.76
    },
    "risk_events": [{
      "category": "liquidity",
      "change": "increased",
      "evidence": [{
        "text": "<verbatim source excerpt>",
        "start_offset": 1200,
        "end_offset": 1280
      }]
    }]
  }],
  "quality": {
    "abstained": false,
    "parser_version": "0.1.0",
    "model_version": "0.1.0"
  }
}
```

This contract deliberately separates class probabilities, risk extraction, source provenance, and quality metadata. Offsets must refer to a documented canonical text representation, not an unstable browser-rendered string. For production, include stable accession/document identifiers and a versioned offset convention.

## 8. Risk, governance, and jurisdiction

- **Not investment advice:** describe outputs as research features and decision support, not recommendations or guaranteed forecasts. Users must consider their own mandate and suitability obligations.
- **Performance claims:** any advertised backtest should have a reproducible methodology, complete sample definition, net-of-cost results, benchmark, and limitations. Clearly distinguish simulated, paper-traded, and live performance.
- **Market abuse and research distribution:** outputs that become recommendations or investment research may trigger additional requirements depending on provider, recipient, jurisdiction, and presentation. UK/EU rules distinguish investment research from marketing communications; see [UK legislation, MiFID-derived investment research and marketing communications provisions](https://www.legislation.gov.uk/eur/2017/565/2024-01-01/data.xht). Obtain jurisdiction-specific legal review before distributing recommendations.
- **EU AI Act:** assess the actual intended purpose and deployment context before classifying the system. A filing sentiment feature is not automatically high-risk solely because it is used in finance; obligations depend on the statutory categories and use case. Maintain a documented classification assessment and review it as the product evolves.
- **Privacy and security:** filings are public, but user prompts, portfolios, watchlists, and analyst notes may not be. Apply tenant isolation, data minimization, access controls, retention policy, and redaction to customer-provided content.
- **Licensing:** verify rights for dictionaries, model weights, training corpora, filing archives, and third-party datasets. Public accessibility is not the same as unrestricted commercial reuse.
- **Human oversight:** expose evidence and uncertainty; allow analysts to correct outputs; log overrides and monitor systematic disagreement.

This section is a product-risk checklist, not legal advice.

## 9. Competitive positioning and differentiation

The category includes filing analytics, financial NLP APIs, research terminals, and custom institutional pipelines. Established providers market capabilities such as risk extraction, theme detection, cross-document tracking, and management-tone analysis. For example, [S&P Global Market Intelligence's filing analytics coverage](https://www.spglobal.com/market-intelligence/en/news-insights/research/2025/08/an-investment-firm-uses-genai-to-find-market-moving-insights-in-earnings-calls) describes extracting themes and risk signals from machine-readable filings and tracking sentiment over time.

GeFi should avoid competing on a generic polarity score alone. Stronger differentiators are:
- transparent evidence spans and source provenance;
- change detection against prior filings;
- section-specific risk and uncertainty taxonomy;
- calibrated abstention and measurable quality;
- point-in-time datasets and reproducible research;
- jurisdiction-aware coverage with explicit source lineage;
- API outputs designed for quant pipelines and analyst workflows.

Do not claim competitor parity without a like-for-like independent benchmark.

## 10. Recommended roadmap

| Phase | Deliverable | Exit criteria |
|---|---|---|
| 0 — Truthful baseline | Align product claims with actual demo/runtime; publish status and limitations | No synthetic demo metric presented as a validated model result |
| 1 — Data foundation | EDGAR ingestion, accession/version store, parser, section map | Reproducible corpus and point-in-time availability tests |
| 2 — Baselines | LM (licensed), rules, general transformer, FinBERT | Benchmark harness and error taxonomy |
| 3 — Gold labels | Finance-literate annotation set with adjudication | Documented agreement and issuer/time-disjoint splits |
| 4 — Model | Multi-task tone, uncertainty, stance, risk and evidence extraction | Held-out metrics, calibration and subgroup analysis |
| 5 — Investment research | Pre-registered hypotheses and walk-forward backtests | Reproducible, net-of-cost results with leakage audit |
| 6 — Production | Versioned API, audit trail, monitoring, analyst feedback | SLOs, drift alerts, replay, security and governance review |
| 7 — Coverage expansion | ESEF and UK source adapters | Verified source coverage, language and parser QA |

### Priority recommendations

1. Immediately remove or qualify unsupported F1, information-ratio, latency, call-volume, and training-corpus claims until evidence is available.
2. Treat the current playground response as a deterministic illustrative demo, not a trained classifier.
3. Build the SEC-only ingestion and section-parsing path first; add EU/UK only with source-specific coverage and QA.
4. Benchmark lexicon and FinBERT baselines before training a bespoke model.
5. Make evidence spans, filing version, and publication timestamp mandatory parts of every prediction.
6. Keep NLP quality and investment performance as separate scorecards.

## 11. References and primary resources

1. Loughran, T. & McDonald, B. (2011). [When Is a Liability Not a Liability? Textual Analysis, Dictionaries, and 10-Ks](https://doi.org/10.1111/j.1540-6261.2010.01625.x). *Journal of Finance*.
2. Notre Dame. [Loughran–McDonald Master Dictionary and sentiment word lists](https://sraf.nd.edu/loughranmcdonald-master-dictionary/). Check current commercial-use terms.
3. Araci, D. (2019). [FinBERT: Financial Sentiment Analysis with Pre-trained Language Models](https://arxiv.org/abs/1908.10063).
4. Yang, Y. et al. (2020). [FinBERT: A Pre-trained Financial Language Representation Model for Financial Text Mining](https://www.ijcai.org/proceedings/2020/622). IJCAI.
5. Malo, P. et al. (2014). [Good debt or bad debt: Detecting semantic orientations in economic texts](https://doi.org/10.1002/asi.23062). *Journal of the Association for Information Science and Technology*.
6. [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces).
7. [SEC developer resources and fair-access guidance](https://www.sec.gov/about/developer-resources).
8. [SEC: Accessing EDGAR Data](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data).
9. ESMA. [Electronic Reporting / ESEF](https://www.esma.europa.eu/issuer-disclosure/electronic-reporting).
10. Zhu, X., Li, J. & Wang, Y. (2024). [Are risk disclosures in financial reports informative? A text mining-based perspective](https://doi.org/10.1057/s41599-024-04169-w).
11. [Manager sentiment and stock returns](https://doi.org/10.1016/j.jfineco.2018.10.001). *Journal of Financial Economics* (2019).
12. [Decoding risk sentiment in 10-K filings: Predictability for U.S. stock indices](https://doi.org/10.1016/j.frl.2025.107472). *Finance Research Letters* (2025).
13. [UK legislation: investment research and marketing communications](https://www.legislation.gov.uk/eur/2017/565/2024-01-01/data.xht).
14. [S&P Global Market Intelligence: GenAI for market-moving insights](https://www.spglobal.com/market-intelligence/en/news-insights/research/2025/08/an-investment-firm-uses-genai-to-find-market-moving-insights-in-earnings-calls).

---

*Research status: desk research and architecture recommendations. No model training, independent reproduction of the product-page metrics, or legal opinion is represented by this note.*


## 12. Additional implementation findings from GF-M03

The quant-engine reference implementation is more specific than the public demo description. Its current version is `filing-sentiment-1.0.0` and it is a deterministic measurement routine, not a trained model:

- The input accepts one caller-versioned lexicon and one language. The five categories are `positive`, `negative`, `uncertainty`, `litigious`, and `forward_looking`.
- Terms may be single- or multi-word. Matching is longest-first and rejects a term assigned to more than one category. A configured fixed token window flips a matched positive term when a listed negation appears before it.
- Sentence-level output labels are `tone_positive`, `tone_negative`, `risk`, and `forward_looking`. A sentence may carry multiple labels; the current rules do not provide a mutually exclusive three-class sentiment classifier.
- Offsets are character indices into the supplied section text. Each returned quote and evidence quote is checked against the original string slice before returning.
- The evaluator uses exact span-and-label matching. It requires train/test issuer disjointness and strictly earlier training publications than test publications, and requires a preregistered evaluation record.
- Class probabilities are `null`; calibration is `unavailable_unscored_lexicon`. The module states that it makes no return prediction.

These design choices are valuable as a reproducible, auditable baseline, but they also define its limits. It does not currently implement contextual disambiguation, tokenization beyond its ASCII-oriented regular expression, section heading detection, a learned classifier, calibrated confidence, or a full linguistic treatment of negation and scope. In particular, punctuation and sentence boundaries do not reset token matching or the negation window, and a same-identifier earlier version is labelled an amendment without authenticating a signed version chain. These are known limitations to retain in the product boundary until separately addressed and tested.

### Practical consequence for the next engineering increment

Do not replace this deterministic reference with a transformer in-place. Preserve `filing-sentiment-1.0.0` as a versioned baseline and introduce any contextual model as a separate, versioned implementation with its own tokenizer, label contract, calibration object, training-data provenance and evaluation receipt. This permits longitudinal comparison and prevents model changes from silently changing the meaning of existing results.

A future adapter should make the original text representation explicit. Python string offsets count Unicode code points; browser JavaScript string indexing uses UTF-16 code units. Any API/UI boundary must either convert offsets explicitly or return a documented coordinate system plus the canonical-text hash. Never highlight a client-rendered excerpt using server offsets without a tested conversion.

### Evaluation status: distinguish test invariants from empirical evidence

The reference tests validate hand-constructed examples, span arithmetic, exclusions and abstention boundaries. They do not establish a corpus-level span F1, generalization to unseen issuers, calibrated probabilities, or predictive value. The evaluator can calculate metrics on caller-supplied annotated documents, but a valid evaluation result still needs an independently sourced and permitted annotation corpus, an immutable split, and a preregistration created before holdout outcomes are inspected.

The current code's `requestedAssurance: proof_required` path intentionally blocks unsupported complete-workload assurances. This is an important product invariant: a UI must render a blocked or unavailable state faithfully rather than turning it into a score or confidence badge.

## 13. Data, benchmark and licensing updates (checked 8 December 2026)

### Loughran–McDonald: pin a release and obtain commercial permission

The University of Notre Dame's Software Repository for Accounting and Finance currently lists the Loughran–McDonald Master Dictionary as updated in **March 2026**, with a file named `Loughran-McDonald_MasterDictionary_1993-2025`. It describes seven sentiment categories: negative, positive, uncertainty, litigious, strong modal, weak modal and constraining. The page states that the lists are free for academic research and asks commercial users to contact the authors for a commercial licence.

This has two implementation implications:

1. Store the exact dictionary release, file checksum, category mapping and any local normalization/inflection rules with every result. “Loughran–McDonald” without a release identifier is not reproducible.
2. Do not bundle or redistribute the dictionary in GeFi's commercial service until written commercial permission is confirmed. The existing GF-M03 five-category interface is a caller-supplied subset and should not be described as implementing all seven current dictionary categories.

Source: [Notre Dame — Loughran–McDonald Master Dictionary](https://sraf.nd.edu/loughranmcdonald-master-dictionary/).

### Financial PhraseBank is a benchmark, not the filing gold set

Financial PhraseBank contains approximately 4,840 financial-news sentences labelled from an investor perspective. Its agreement subsets (50%, 66%, 75% and 100%) are useful for comparing sentence-level financial sentiment and illustrating label ambiguity. But the source material is financial news, not long-form regulatory filing sections. It should therefore be a secondary pretraining or sanity-check benchmark, not the test set supporting filing-specific accuracy claims.

FinBERT work reports strong results on Financial PhraseBank and FiQA. This supports including finance-domain language representations in the baseline matrix; it does not validate the transfer to SEC 10-K/10-Q sections, evidence-span boundaries, risk-factor novelty, or out-of-time investment returns.

Sources: [Financial PhraseBank dataset description](https://huggingface.co/datasets/yiogrdg/FinancialPhraseBank), [FinBERT at IJCAI 2020](https://www.ijcai.org/proceedings/2020/622), [Araci (2019)](https://arxiv.org/abs/1908.10063).

### SEC data access and ingestion details

The SEC's EDGAR API documentation says that submissions history and extracted XBRL facts are available from `data.sec.gov` as unauthenticated JSON APIs. Submissions history includes issuer identity, former names and ticker/exchange information, plus filing metadata; the API updates throughout the day as filings are disseminated. The XBRL APIs cover facts across forms including 10-K, 10-Q, 8-K, 20-F, 40-F and 6-K variants. Bulk ZIP archives are updated nightly, and the SEC notes that typical submissions API processing delay is under a second and XBRL API delay is under a minute, with longer delays possible at peak periods.

For ingestion and research replay:

- Use submissions metadata to discover filings; use the filing archive for narrative document text. XBRL facts complement narrative extraction but do not replace it.
- Preserve accession number, CIK, form, filing date, acceptance/publication timestamp, primary document, exhibit relationships, source URL, retrieval time and raw bytes hash.
- Keep original and normalized text separately. Store parser version and offset convention, and make each derived result point to both the original source hash and canonical text hash.
- Treat amendments and post-acceptance corrections as new versioned events. Do not overwrite the source state that was actually available at a historical decision time.
- For bulk historical ingestion, prefer the SEC's bulk archives rather than high-frequency individual requests.
- Respect fair-access guidance: identify the client and keep the aggregate request rate at or below 10 requests per second. The SEC explicitly says this is a total limit across machines.

Sources: [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), [SEC Accessing EDGAR Data](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data), [SEC Developer Resources](https://www.sec.gov/about/developer-resources).

### Filing sections are semantically different tasks

The SEC's investor guide to Form 10-K describes Item 1A as the company's significant risks, while Item 7 (MD&A) presents management's view of results, liquidity, capital resources and trends or uncertainties that may materially affect results. Item 7A concerns quantitative and qualitative market-risk disclosures. These sections should not be pooled into one undifferentiated document score: risk-factor language, management explanation and market-risk quantification have different communicative purposes.

Source: [SEC — How to Read a 10-K](https://www.sec.gov/answers/reada10k.htm).

## 14. Evidence hierarchy and claim controls

Use the following hierarchy when deciding what can be published:

| Evidence level | Minimum basis | Permitted wording |
|---|---|---|
| Interface fixture | Hand-written or synthetic example | “Illustrative example” |
| Deterministic reference test | Hand-calculated test cases and invariants | “Reference implementation passes specified tests” |
| Annotated NLP holdout | Permitted, adjudicated corpus; issuer-disjoint and time-ordered split; preregistered metrics | “Measured [metric] on [defined corpus/split]” |
| Investment experiment | Separate preregistered point-in-time backtest, benchmark, costs and leakage audit | “Historical simulated performance under stated assumptions” |
| Live service | Production monitoring, deployed version, incident and uptime records | “Observed production service metric over [period]” |

Do not infer one level from another. Passing unit tests cannot substantiate F1; F1 cannot substantiate an information ratio; a backtest cannot substantiate live latency or production call volume.

For every public model metric, publish the model version, dataset and split identifiers, sample dates, unit of analysis, metric definition, aggregation rule, confidence interval, test artifact and date of evaluation. For trading metrics also publish the strategy, benchmark, event/holding periods, gross/net convention, costs, annualization, universe, delisting handling and selection controls.

---

## Additional primary references

15. University of Notre Dame, [Loughran–McDonald Master Dictionary, March 2026 release and licensing notice](https://sraf.nd.edu/loughranmcdonald-master-dictionary/).
16. SEC, [EDGAR Application Programming Interfaces](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), last reviewed 8 April 2025.
17. SEC, [How to Read a 10-K](https://www.sec.gov/answers/reada10k.htm).
18. Malo et al., [Financial PhraseBank dataset description](https://huggingface.co/datasets/yiogrdg/FinancialPhraseBank).
19. Yang et al., [FinBERT: A Pre-trained Financial Language Representation Model for Financial Text Mining](https://www.ijcai.org/proceedings/2020/622).


## Research verification notes (8 December 2026)

The implementation audit and source checks above are based on the repository's current `filing-sentiment-1.0.0` module and test fixture, SEC documentation, Notre Dame's dictionary release notice, and published financial NLP studies. The following distinctions are especially important when interpreting existing results:

- GF-M03's five caller-supplied categories are not the same thing as the full current seven-category Loughran–McDonald dictionary. The full dictionary adds strong-modal, weak-modal and constraining categories beyond the module's current contract.
- The module's negation behaviour is narrowly defined: a configured token window before a positive lexicon hit. It is not general linguistic scope resolution, and the code does not make punctuation/sentence boundaries reset that window.
- The section evaluator measures exact span-and-label agreement on the caller-supplied annotated documents. It is not a learned model validation by itself; dataset provenance, sampling, adjudication and preregistered holdout remain separate requirements.
- SEC `data.sec.gov` submissions and XBRL JSON are discovery/structured-fact sources; they are not an all-purpose narrative NLP endpoint. A separate accession-aware filing archive/document fetch and parsing process is needed for the text that the sentiment model consumes.
- A result's public-availability timestamp must not be conflated with fiscal period end or ingestion completion. A historical investor could not act on a filing before its dissemination and realistic processing time.

The 2025 risk-sentiment study cited above is evidence that filing text is an active research direction. Its reported result is specific to its sample, indicators, index target and protocol; it is not a GeFi result and does not validate the current GF-M03 implementation.
