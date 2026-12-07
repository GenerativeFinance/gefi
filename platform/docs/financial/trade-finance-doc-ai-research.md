# Trade Finance Doc AI (GF-M13): research, implementation audit and validation roadmap

**Catalogue:** [Trade Finance Doc AI](https://gefi.io/explore/models/trade-finance-doc-ai)  
**Model identifier:** GF-M13  
**Implementation version:** `trade-doc-recon-1.0.0`  
**Research date:** 8 December 2026  
**Status:** research / deterministic reference layer; full experiment not run; public runner unavailable

## Executive summary

Trade-finance document processing is a high-consequence document-intelligence problem. A credible workflow must distinguish at least four separate tasks:

1. **Document acquisition and authenticity:** receive documents, identify document class and version, preserve originals, detect tampering/duplicates and establish custody.
2. **Extraction:** OCR or native-PDF parsing, layout/table understanding, field classification, field-level confidence and source coordinates.
3. **Reconciliation and rule evaluation:** compare extracted facts across the letter of credit (LC), commercial invoice, bill of lading (B/L), inspection and other stipulated documents against the transaction's versioned terms and applicable rules.
4. **Risk / compliance review:** separate sanctions and export-control screening, trade-based money-laundering (TBML) indicators, fraud/duplicate detection and human adjudication from document consistency checks.

The current GF-M13 repository implementation is **only a bounded deterministic reconciliation/evaluation layer over fields already extracted by a caller**. It performs no OCR, layout analysis or document understanding. It does not perform sanctions screening, dual-use/goods classification or UCP 600 / ISBP compliance determinations. This is not a semantic distinction: it determines what claims the model page may truthfully make and what product components remain to be built.

The core implementation is useful as a conservative rules-and-provenance baseline: exact money and quantity normalisation, deterministic comparisons, point-in-time withholding, field-level confidence abstention, per-rule citations and explicit review-required states. Its focused tests demonstrate arithmetic and contract conformance on small synthetic fixtures, not extraction accuracy, operational suitability or legal compliance.

**Recommended product position:** publish GF-M13 as a document reconciliation research specification, with separate, gated modules for document ingestion/extraction and risk screening. Do not market it as an end-to-end AI document reader or compliance decision engine until those capabilities are implemented and independently evaluated.

## 1. Repository audit: what exists today

### 1.1 Registered model and implementation

Repository catalogue definitions identify GF-M13 as **Trade Finance Doc AI**, category **Trade Finance / Compliance**, within **Trade, Payments & KYB**. The model-local implementation is:

- `gefi_quant.trade_doc_recon.reconcile_documents`
- `gefi_quant.trade_doc_recon.evaluate_extraction`
- Version: `trade-doc-recon-1.0.0`
- Handoff: `platform/services/quant-engine/TRADE-DOC-RECON-HANDOFF.md`
- Focused tests: `platform/services/quant-engine/tests/test_trade_doc_recon.py`

The model version's metadata records `experimentStatus: not_run`. A proof-required request is blocked with `UNSUPPORTED_CAPABILITY`; complete-workload proof is explicitly unsupported. Export status requires reviewer approval. The output explicitly states that extraction was caller-supplied and not performed.

### 1.2 Input contract

The deterministic reconciliation entry point accepts one transaction bundle with:

- `bundleId`, an ISO `informationCutoff`, and `minConfidence` in (0,1];
- declared currency minor digits (0–6) and quantity-unit conversion factors;
- declared legal-form suffixes for party normalisation;
- a required-document rule and a versioned, caller-declared rule set;
- documents, their received dates, page counts and extracted fields;
- requested assurance mode.

Supported document types are `commercial_invoice`, `bill_of_lading`, `letter_of_credit` and `inspection_certificate`. The contract accepts at most one document of each type per bundle (the implementation has a bounded document list, but the type-uniqueness rule prevents multiple versions/documents of one class). Each document has a stable identifier, received date, page count (1–500), and up to 100 fields.

Field names are a fixed catalogue:

| Kind | Fields |
|---|---|
| Money | `amount` |
| Parties | `applicant`, `beneficiary`, `shipper`, `consignee`, `notifyParty` |
| Quantity | `quantity` |
| Dates | `invoiceDate`, `shipmentDate`, `latestShipmentDate`, `expiryDate`, `inspectionDate` |
| Codes | `portOfLoading`, `portOfDischarge`, `lcNumber`, `invoiceNumber`, `blNumber` |

Every field includes a raw string, caller-supplied confidence in [0,1] and provenance: page number plus a normalised bounding box `[x0,y0,x1,y1]` with strict ordering and coordinates in [0,1]. The system preserves that location in its results.

Rules compare two document/field references. Supported types are:

- `equal`: canonical values must match;
- `within_tolerance`: money or quantity values must fall within asymmetric relative tolerances around the right-hand reference;
- `not_after`: a date on the left may not be later than the right-hand date plus a declared number of days (0–366).

There is no natural-language rule extraction: rule IDs, checks, tolerance values and required document types are supplied by the caller.

### 1.3 Deterministic normalisation and routing

The implementation is deliberately deterministic and avoids guessing:

- **Dates:** accepts ISO `YYYY-MM-DD`, compact `YYYYMMDD`, or day–three-letter-month–year. Numeric slash/dot formats are rejected as ambiguous; invalid calendar dates are unparseable.
- **Money:** accepts ISO currency code before or after the amount. Thousands separators must be correctly grouped. Excess decimal precision is rejected rather than rounded. Currency must be declared. Results are integer minor units.
- **Quantity:** multiplies a numeric value by a declared unit factor to an exact decimal base quantity.
- **Parties:** applies NFKD decomposition, strips combining marks, uppercases, collapses punctuation to spaces and removes trailing, caller-declared legal suffix tokens. Remaining non-ASCII characters are sent to review; no transliteration is attempted.
- **Codes:** uppercases and removes whitespace, then applies a restricted code character set.

A field is accepted only when it normalises and its supplied confidence is at least the configured minimum. Otherwise it is routed to review with all applicable reasons; it is not consumed by reconciliation. If either side of a rule is absent, missing, or under review, the rule becomes `review_required`, never `consistent`.

A document received after `informationCutoff` is withheld and treated as absent. Required document types absent at the cutoff create a cited discrepancy. This is a useful point-in-time invariant, but the cutoff itself must be registered in any future evaluation protocol and cannot be inferred from the present-day file.

### 1.4 Output and metrics

The result contains fields, their canonical values, source page/bounding-box, confidence and routing reasons; checks, citations, status and any deviations/bounds; discrepancies; withheld documents; counts; and a bundle status:

- `discrepancies_found`
- `review_required`
- `no_discrepancy_detected`

Rule citations take the form `ruleSetId@version#ruleId`. These cite declared configuration, not legal authority.

`evaluate_extraction` evaluates 1–100 caller-labelled cases against an `accept_all_parseable` baseline. The handoff defines field precision/recall, abstention rate, discrepancy recall and false-positive review load, pooled and by document type. Extraction latency is explicitly `not_measured`.

### 1.5 Existing test evidence

The handoff reports **12 focused test methods** and a full quant suite execution of **341 tests** on the source branch at that time. The suite includes:

- a hand-computed clean bundle;
- amount tolerance breach, late shipment and wrong LC reference discrepancies;
- currency mismatch without FX and quantity mismatch;
- date, money, unit, party and code normalisation;
- low-confidence abstention and dependent review-required checks;
- post-cutoff document withholding and required-document detection;
- source page/bounding-box validation;
- explicit error codes;
- blocked proof-required requests;
- immutability and order independence;
- a two-case metric calculation against the accept-all-parseable baseline;
- exclusion of labels from post-cutoff documents.

One synthetic metric illustration reports field precision 35/36 and recall 35/38 for the confidence-aware path, versus 18/19 and 18/19 for the baseline; it reports discrepancy recall 1 in those labelled cases. This is a hand-computed fixture, not a population estimate. It does not establish OCR quality, calibrated confidence, generalisation, false-negative rates on real presentations or workflow benefit. The full experiment remains `not_run`; no validation thresholds, representative data split, permitted dataset or acceptance protocol are registered in this implementation.

## 2. Trade-finance domain and standards implications

### 2.1 Documentary credits are contextual examination, not strict equality

ICC UCP 600 applies when the documentary credit expressly incorporates it. Article 14 requires examination of the presentation on the basis of documents alone and gives banks a maximum of five banking days following presentation to determine whether it is complying. Crucially, Article 14(d) says data need not be identical where read in context, but must not conflict with the credit, the document itself, other stipulated documents and international standard banking practice. Article 14 also addresses unrequired documents, non-documentary conditions, dates, addresses and the role of shipper/consignor.

Consequences for GF-M13:

- Strict `equal` comparisons are suitable for selected identifiers/codes only when the underlying rule genuinely requires equality.
- Party-name suffix folding is a useful normalisation convenience, but it is not equivalent to UCP interpretation of parties, addresses, capacity or roles.
- A single global amount or quantity percentage tolerance is not a UCP compliance rule. The credit's actual terms and relevant document-specific rules govern.
- A shipment-date comparison against latest shipment date is necessary but not sufficient for the full documentary-credit examination.
- A system that flags differences must avoid translating every difference into a legal discrepancy. It should describe machine-detected variance and let a qualified examiner interpret it under the applicable credit, rule set and practice.

ICC ISBP Publication 821 complements UCP 600 with practical examination guidance for invoices, transport documents, insurance documents and certificates. Its examples include harmless typographical errors where meaning is unaffected, while certain changed identifiers remain conflicts. It also discusses how multiple pages/riders are treated. This illustrates why future semantic checks need typed, document-aware rule logic rather than global normalised string equality. ISBP is copyrighted ICC material; do not copy proprietary text into training corpora or product rules without a suitable licence.

### 2.2 Documentary scope is broader than four document types

The current schema is a focused first slice. Real documentary-credit presentations can include, depending on the credit and trade structure:

- commercial invoices and packing lists;
- bills of lading, sea waybills, air waybills, road/rail transport documents and multimodal transport documents;
- insurance policies/certificates;
- certificates of origin;
- inspection, weight, quality, quantity, health, phytosanitary and fumigation certificates;
- beneficiary certificates, analysis certificates and other stipulated documents;
- drafts/bills of exchange and bank/settlement messages.

The model should not infer that all listed document types are required in every transaction. Required-document expectations must be sourced from the specific, effective-dated credit and amendments. A credit may require multiple documents of a type or multiple originals/copies, while the current one-document-per-type constraint cannot represent that complexity.

### 2.3 Electronic transferable records and the bill of lading

An electronic bill of lading is not merely a scanned PDF. UNCITRAL's Model Law on Electronic Transferable Records (MLETR) describes functional equivalence in terms including identification of the electronic record, reliable control through its lifecycle and integrity. Legal effectiveness and recognition depend on applicable law and implementation; the model must not treat OCR extraction, a hash, or a PDF upload as proof of title/control.

The Digital Container Shipping Association's B/L standard promotes common process/data formats and APIs for straight-through B/L processing and interoperability. GF-M13 should support a future distinction between (a) image/PDF evidence supplied for examination and (b) authoritative structured eBL data with issuer, platform, event, control and integrity provenance. Do not collapse these into the same trust category.

### 2.4 Data interoperability

ISO 20022 provides a common structured business vocabulary and message framework used across financial services, including trade services. ISO 20022-1:2026 defines a metamodel, not a specific documentary-credit message implementation. Mapping an LC or bank workflow to ISO 20022 requires selecting the relevant business processes/message definitions and maintaining their versions; it should not be described as a generic file format.

SWIFT MT 700 is a documentary-credit issue message with defined fields such as credit number, issue/expiry information, applicant, beneficiary, currency/amount and shipment-related terms. It can be a valuable structured source of LC terms, but the parser must respect message version/format, mandatory/optional fields, amendments and the full bank message chain.

## 3. OCR and document-understanding research

### 3.1 Proposed staged extraction architecture

Do not have a language model emit unconstrained JSON and treat it as ground truth. A safer architecture is:

1. **Secure ingestion:** quarantine files; validate type/size; malware scan; preserve original bytes and cryptographic digest; bind to tenant, transaction and uploader; record received time and immutable version.
2. **Document classification:** classify document family and subtype, language, issuer/layout, page count, original/copy status and likely amendments/attachments. Keep the probability distribution and abstain on uncertain/novel documents.
3. **Native parsing and OCR:** prefer native text extraction for trustworthy digital PDFs; render/deskew/rotate/denoise scans as needed; OCR with token/line boxes and token confidence; preserve original page image.
4. **Layout and table understanding:** detect regions, headers, line items, multi-page table continuations, key/value groups, stamps, signatures, handwritten annotations and page attachments.
5. **Typed field extraction:** resolve document-specific schemas, values, units, currency, dates, party roles, identifiers and relationships; return token-to-field provenance and per-field confidence.
6. **Candidate reconciliation:** run deterministic typed validators and the existing GF-M13 rule engine; route uncertainty to human review rather than guessing.
7. **Risk screening:** invoke distinct sanctions, vessel/party, goods/export-control and TBML workflows using approved data sources and jurisdictional policies; record their separate statuses.
8. **Human disposition and controlled export:** require reviewer sign-off for operational actions, maintain a full audit trail, support maker-checker and four-eyes controls, and retain the original evidence.

The LLM/VLM, if used, should be an assistive candidate generator/correction tool behind schema constraints and risk controls. It must not silently rewrite a source field, erase OCR disagreements or make legal/compliance decisions. Every proposed value should link to a page/region and retain raw OCR plus model version.

### 3.2 Relevant public datasets and their limits

- **FUNSD** contains 199 annotated noisy scanned forms with word, entity and relation annotations. It is useful for baseline form understanding and spatial relationship tests, but it is small and not a trade-finance corpus.
- **DocVQA** includes 12,000+ document images and 50,000 questions, with extractive answers from document images. It can test visual document question answering and evidence localisation, but does not establish correct LC examination.
- **DocLayNet** contains 80,863 manually annotated pages across diverse layouts and 11 layout classes. It is useful for layout segmentation pretraining/evaluation but not field semantics or trade-finance discrepancies.

These datasets can test general OCR/layout primitives only. A trade-finance evaluation corpus must separately represent LC, invoice, B/L and certificates, including real-world scans, multilingual documents, stamps, rotated pages, amendments, tables, multi-page attachments, low-quality copies, field-level gold values and expert-adjudicated discrepancy labels. Data rights, bank confidentiality, personal data and export-control sensitivities must be addressed before collection or use.

### 3.3 Extraction metrics

Report at least:

- document classification macro-F1 and per-class confusion matrix;
- OCR character/word error rate by script, scan quality and document class;
- field exact-match and normalised-match precision/recall/F1 by field and document class;
- numeric-field error distribution in minor units and unit-conversion error rate;
- table cell precision/recall and row/column association accuracy;
- field provenance localisation (IoU / intersection over union for bounding boxes, page attribution accuracy);
- calibration (Brier score, reliability diagrams, expected calibration error) and selective risk/coverage curves;
- abstention, manual review minutes, correction rate and reviewer disagreement;
- end-to-end bundle discrepancy precision/recall, false-negative severity and time-to-decision.

A single accuracy number hides the high asymmetry of errors. Missing or incorrect amounts, beneficiary identity, shipment deadlines, LC references and ports should have separately weighted risk analyses. The operating point should be selected on an explicit false-acceptance constraint with coverage/review cost reported—not on aggregate accuracy alone.

## 4. Reconciliation design: strengths and limitations

### 4.1 Strengths retained

The current reference engine has several good properties worth preserving:

- exact rational arithmetic for confidence, tolerances, deviations and rates;
- integer minor-unit money and exact declared-unit conversion;
- no implicit FX or undocumented unit assumptions;
- source-page and bounding-box provenance per extracted field;
- point-in-time withholding with label withholding in evaluation;
- explicit abstention on low-confidence/unparseable values;
- `review_required` instead of a false consistent result when preconditions are missing;
- stable ordering and input immutability;
- explicit, enumerated failure codes;
- rule-version citations and reviewer-required export.

These are strong properties for a deterministic reconciliation core. Keep them independent of any OCR/VLM implementation so that extraction upgrades cannot change arithmetic semantics without a versioned review.

### 4.2 Limitations to close before production

| Area | Current boundary | Required extension |
|---|---|---|
| Extraction | Caller provides fields/confidence | OCR/native parsing, document classification, layout/table extraction, calibrated field confidence |
| Document identity | One document per type | Multi-document bundles, amendments, versions, originals/copies, page/attachment grouping |
| Terms | Caller supplies rules | Versioned LC terms parsed from MT 700/structured sources; amendment supersession and provenance |
| Semantic comparison | Strict equal / relative tolerance / date offset | Typed, document-specific rule catalogue aligned by licensed UCP/ISBP expertise |
| Quantities | One scalar quantity | Multiple line items, package counts, gross/net weights, unit dimensions, tolerance clauses and partial shipments |
| Goods | No goods description or HS code | OCR + structured goods taxonomy/HS candidate mapping with human validation |
| Parties | ASCII-oriented simple suffix normalisation | Aliases, multilingual transliteration candidates, role/address/country semantics, corporate identity resolution |
| Trade routes | Port code string equality | UN/LOCODE and route/port context; transshipment and multi-leg itinerary |
| Dates | Date parse and not-after | Banking-day calendar, place-specific holidays, presentation period, expiry/place, shipment windows, amendment logic |
| Compliance | None | Separate party/vessel/ownership sanctions and export-control screening, jurisdictional scope and list vintages |
| Fraud/TBML | None | Duplicate-document/image detection, altered-document forensics, price/quantity outliers, route/entity/network indicators |
| eBL | PDF/image-style page coordinates only | Structured eBL authenticity, issuer, transfer/control and integrity evidence |
| Operations | No public API/UI integration | Tenant isolation, maker-checker, queueing, audit log, reviewer workflow and controlled export |

The `partySuffixes` method removes only declared trailing tokens; it is not entity resolution. The code does not verify that two companies are the same legal entity. It also rejects non-Latin names rather than transliterating, which is safe as an abstention but limits multilingual coverage.

The quantity model uses a declared unit factor, but does not yet model line-item aggregation, package counts, gross/net weight semantics or contextual units. The one-document-per-type design cannot represent amendments, duplicates, a presentation containing multiple invoices, or multiple transport documents.

### 4.3 Compliance boundaries

Sanctions screening and dual-use export-control classification must not be implied by document reconciliation. A robust screening module requires, at minimum:

- parties, beneficial owners and relevant intermediaries resolved to identities with evidence;
- vessels, carriers, ports, banks and other named entities where relevant;
- list provider, list version/publication time, matching algorithm/version, aliases and transliterations;
- fuzzy-match threshold, candidate explanations, false-positive disposition and escalation;
- goods descriptions mapped to HS codes and, where applicable, controlled-item classifications by trained staff;
- route, origin, destination, end-user and end-use context;
- effective dates, jurisdictional nexus and legal-review workflow.

FATF's TBML indicators span business structure, trade activity, trade documents/commodities, and account/transaction activity. A document-only engine sees only a subset of these signals. A future TBML layer should produce explainable indicators for an analyst, not a definitive ML/TF determination. OFAC's compliance framework is a useful example of risk-based sanctions programme structure—management commitment, risk assessment, internal controls, testing/auditing and training—but applicability depends on relevant jurisdictional nexus and legal advice.

## 5. Security, privacy and model governance

Trade documents can contain personal information, bank details, signatures, commercial secrets, customer data and sensitive goods/routes. Ingestion and inference should be private-by-default and tenant-scoped.

Minimum controls:

- encryption in transit and at rest; managed key rotation and least-privilege access;
- strict tenant and transaction isolation for files, extracted fields, prompts, embeddings, caches and logs;
- no training on customer documents without an explicit lawful basis and contractual permission;
- configurable retention, deletion and legal hold consistent with recordkeeping duties;
- malware scanning and content-disarm/reconstruction where appropriate;
- prompt-injection defence: document contents are untrusted data, never instructions to agents or tools;
- prevent external model providers from retaining or reusing documents unless explicitly approved;
- redaction/tokenisation for observability; avoid document-body logging;
- immutable original + digest, parser/model/rule versions, timestamps, reviewer decisions and export event;
- signed/controlled exports and explicit maker-checker approval;
- incident response, access monitoring and periodic security testing.

NIST's AI RMF Generative AI Profile is a useful voluntary governance reference for risk mapping, measurement and management across the AI lifecycle. It supports careful documentation, oversight and third-party risk management; it does not certify this model or establish regulatory compliance.

## 6. Evaluation plan and acceptance gates

### 6.1 Dataset design

Create a governed, permitted gold corpus with transaction-level grouping so that pages from the same transaction, issuer template or amendment chain cannot leak across splits. Use chronological holdouts where production drift matters. Include:

- native PDFs, scanned PDFs, photos and structured eBL/message inputs;
- all four current document classes plus future classes;
- multiple scripts/languages, issuers, templates and scan conditions;
- page-order variations, missing pages, attachments, copies, amendments and duplicate presentations;
- benign discrepancies, true discrepancies and ambiguous/legally contextual cases;
- synthetic adversarial edits for swapped references, changed amounts, modified dates, altered ports and copy/paste tampering;
- sanctioned-entity test fixtures only from legally permitted, versioned source data and appropriately governed labels.

Two qualified reviewers should independently adjudicate discrepancy truth; disagreements should be resolved by a senior trade-finance expert and retained as adjudication metadata. Measure agreement by category. Synthetic fixtures must remain explicitly separate from real-world holdouts.

### 6.2 Preregistered evaluation

Before any statistical run, register:

- intended use, user, jurisdiction and excluded uses;
- model, OCR engine, prompt, rule-set, source-list and dataset versions/digests;
- inclusion/exclusion criteria, transaction grouping, time cutoffs and split manifest;
- gold-label policy, adjudicator qualifications and disagreement process;
- primary metrics, confidence intervals and acceptance thresholds;
- false-accept/false-reject costs and severity tiers;
- baseline systems (manual-only, OCR-only, OCR + deterministic rules, and reviewer-assisted model);
- subgroup analysis by document class, language, quality, issuer/template and amount/value band;
- missingness, drift and out-of-distribution handling;
- human review protocol and auditability tests.

Use transaction-level bootstrap confidence intervals rather than page-level bootstrap where errors cluster within a presentation. Prevent leakage of templates, transaction copies and amendments into both train and test. Include a challenge set that tests future-dated documents, revised LCs, changed aliases, currency mismatch, unit mismatch and manipulated source coordinates.

### 6.3 Proposed acceptance gates (future targets, not achieved results)

These are proposed engineering gates to preregister with domain owners, not empirical results:

| Gate | Proposed criterion |
|---|---|
| Provenance | 100% of emitted fields retain valid source page/region and raw-text trace |
| Critical-field false accepts | Upper 95% CI for false-accept rate below 0.5% on independently adjudicated critical-field holdout |
| Critical discrepancies | At least 99% recall for pre-defined critical discrepancy classes, with per-class confidence intervals |
| Selective routing | Risk/coverage curve meets the above false-accept constraint and reports human-review coverage |
| Calibration | Reliability and Brier analysis; thresholds set per field/document class, not assumed from raw model scores |
| Determinism | Same version/input/config produces byte-stable canonical decisions and reproducible receipts |
| Security | No cross-tenant retrieval/leakage; no unauthorized outbound document transfer; complete audit evidence |
| Human control | No operational export/settlement/credit decision without authorized reviewer approval |
| Resilience | Explicit abstention for unsupported document types, corrupt files, missing pages, unknown languages and ambiguous values |

A low false-accept target matters because a false “consistent” decision may lead to payment or release errors; the exact acceptable threshold requires risk-owner and regulator/bank approval. Do not label these targets as achieved.

### 6.4 Engineering roadmap

**P0 — Product truth and contract**
- Keep GF-M13 availability as research specification and public runner disabled.
- Replace unsupported catalogue copy claiming it reads documents, screens sanctions or identifies dual-use goods.
- Preserve existing deterministic producer and version; no silent widening of its contract.

**P1 — Document ingestion/extraction**
- Define a separate versioned extraction adapter and document taxonomy.
- Support native PDF, OCR and structured data with page-level provenance and raw token evidence.
- Build annotated trade-finance holdouts and measure calibration/selective risk.

**P2 — Multi-document/LC terms**
- Support multiple documents, amendments and document-version lineage.
- Parse structured LC terms and amendments with field provenance.
- Expand typed checks under expert-reviewed versioned rule packs; keep legal interpretation and final discrepancy decision with qualified reviewers.

**P3 — Risk screening**
- Build separate parties/vessels/goods/route screening services with list vintages, jurisdictional scope and explainable match candidates.
- Integrate TBML indicators as analyst triage, combining trade and transaction context rather than document-only claims.

**P4 — Workflow integration**
- Add result envelope/evidence ingestion gates (#73), model contracts (#81), CI/test collection (#67), APIs, queues, reviewer UI, tenant controls and auditable export.
- Maintain maker-checker approval and operational monitoring before any live deployment.

## 7. Key product recommendations

1. **Separate extraction from reconciliation.** Keep the existing deterministic engine as a downstream component with a stable contract; build OCR/VLM separately and version their provenance and confidence.
2. **Replace “compliance” with “review support” in public language.** An exact-rule discrepancy is a finding for review, not an automated legal decision.
3. **Make the LC and amendment chain first-class.** The transaction's applicable terms, issue/effective dates and amendments are the reference source; do not hard-code one document of each kind as the final data model.
4. **Treat risk screens as separate evidence sources.** Sanctions, export controls and TBML use distinct data, legal scopes and review decisions.
5. **Prioritise selective prediction.** Optimise high-confidence safe coverage subject to strict false-accept limits; abstain where OCR, identity, legal interpretation or source data is uncertain.
6. **Build for traceability.** Every field, comparison, list match and reviewer disposition should be replayable from versioned original evidence.

## 8. References

### Primary trade-finance standards and interoperability
1. ICC, **Uniform Customs and Practice for Documentary Credits (UCP 600)**, especially Articles 1, 2, 5, 14–16. Official ICC Digital Library: https://library.iccwbo.org/content/tfb/RULES/tfb-ucp600-rules.htm
2. ICC, **International Standard Banking Practice (ISBP 821)**, 2023 edition, guidance for examining documents under UCP 600. Official ICC rules library: https://library.iccwbo.org/content/tfb/RULES/tfb-isbp-2023-00.htm
3. UNCITRAL, **Model Law on Electronic Transferable Records (2017)**: https://uncitral.un.org/en/texts/ecommerce/modellaw/electronic_transferable_records
4. Digital Container Shipping Association, **Bill of Lading standard**: https://dcsa.org/standards/bill-of-lading
5. ISO, **ISO 20022-1:2026 — Financial services, Universal financial industry message scheme, Part 1: Metamodel**: https://www.iso.org/standard/20022-1
6. SWIFT, **Standards MT Category 7 — Documentary Credits and Guarantees/Standby Letters of Credit Message Reference Guide**, including MT 700 field structure: https://www.swift.com/sites/default/files/documents/us7m_addendum_to_srg2020_comparisonadvanceinfofeb2019.pdf

### Financial crime / sanctions risk
7. FATF / Egmont Group, **Trade-Based Money Laundering: Risk Indicators** (11 March 2021): https://www.fatf-gafi.org/en/publications/Methodsandtrends/Trade-based-money-laundering-indicators.html
8. U.S. Treasury OFAC, **A Framework for OFAC Compliance Commitments**: https://ofac.treasury.gov/system/files/126/framework_ofac_cc.pdf

### Document AI research and datasets
9. Jaume, Ekenel & Thiran (2019), **FUNSD: Form Understanding in Noisy Scanned Documents**: https://doi.org/10.1109/ICDARW.2019.10029
10. Mathew, Karatzas & Jawahar (2021), **DocVQA: A Dataset for VQA on Document Images**, WACV: https://openaccess.thecvf.com/content/WACV2021/papers/Mathew_DocVQA_A_Dataset_for_VQA_on_Document_Images_WACV_2021_paper.pdf
11. Pfitzmann et al. (2022), **DocLayNet: A Large Human-Annotated Dataset for Document-Layout Segmentation**, KDD: https://doi.org/10.1145/3534678.3539043
12. **Safe Invoice Data Extraction: FPR-Constrained Validation with VLM Denoising** (ACM Symposium on Document Engineering, 2026): https://doi.org/10.1145/3820755.3821480

### AI governance
13. NIST, Autio et al. (2024), **Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile**, NIST AI 600-1: https://doi.org/10.6028/NIST.AI.600-1

---

## Evidence and claims boundary

This document describes the repository state inspected on 8 December 2026 and proposes a future design/evaluation programme. Repository test counts and synthetic calculations are implementation evidence only. External standards describe the trade-finance environment; they do not validate GF-M13. The model's full experiment remains `not_run`; no real-bank, real-presentation extraction benchmark, sanctions screening result, legal-compliance determination, production SLA or operational benefit is claimed.
