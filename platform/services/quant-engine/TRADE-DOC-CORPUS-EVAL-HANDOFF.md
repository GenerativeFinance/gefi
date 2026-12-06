# GF-M13: annotated synthetic trade-document bundles, measured by document type (issue #126)

`gefi_quant.trade_doc_corpus` (`trade-doc-corpus-1.0.0`) generates 42 annotated bundles. `gefi_quant.trade_doc_corpus_eval` (`trade-doc-corpus-eval-1.0.0`) runs the existing layers on them:
- slice 1, `reconcile_documents`, with `trade-doc-recon-1.0.0` unchanged;
- slice 3, `check_bundle`, with `trade-doc-bundle-1.0.0` unchanged.

It compares them with simple baselines and reports every metric by document type. No checker code changed in this slice. GF-M13 stays `experimentStatus: not_run`.

## Materials and labels
- **The corpus.** `tests/trade-doc-annotated-bundles-v1.json` (sha256 `ac01ba9c…79db`) is the generator's output, byte for byte, and a test regenerates it. Each of the 42 bundles comes from an explicit scenario row; nothing is random. Each bundle holds four documents (invoice, bill of lading, LC and inspection certificate) in two forms:
  - a slice-1 input: extracted fields with confidence and source page;
  - a slice-3 input: page manifests, received pages and party fields.
- **The labels.** They are the generator's injection record: true canonical values, true discrepancy rule ids, page defects per document, and the true identity relation for each party check. No checker output was used to label. The developer wrote both the generator and this evaluation, so the corpus is versioned synthetic material, not independent ground truth.
- **What is injected.**
  - *Page defects:*
    - missing;
    - swapped;
    - duplicated;
    - missing and duplicated with the page count unchanged;
    - a foreign page;
    - a cross-document swap;
    - a page replaced by an undeclared one;
    - a re-scanned page that is not a defect.
  - *True conflicts:* quantity (the BL shows 2 MT less), a late shipment, and an invoice amount 8% over.
  - *Transliteration:* Cyrillic beneficiary names that are in the table and the same entity, in the table with a variant Latin spelling, absent from the table, or a different entity.
  - *Low confidence:* correct values extracted below the 0.9 threshold.
  - *Injected extraction errors* at stated confidences:
    - wrong values that are confidently extracted;
    - wrong values at low confidence;
    - wrong values that equal the other side of a true discrepancy, so they mask it.

## Results (counts; 42 documents per type)
**Pages, document level.** These depend on caller-supplied page fingerprints.

| Document type | `check_bundle` TP / FP / FN | `page_count_only` TP / FP / FN |
|---|---|---|
| bill_of_lading | 5 / 1 / 0 | 3 / 0 / 2 |
| commercial_invoice | 7 / 0 / 0 | 2 / 0 / 5 |
| letter_of_credit | 5 / 1 / 0 | 2 / 0 / 3 |
| inspection_certificate | 1 / 0 / 0 | 0 / 0 / 1 |
| **all** | **18 / 2 / 0** | **7 / 0 / 11** |

The page-count baseline misses every defect that keeps the count: swaps, cross-document swaps, missing-plus-duplicate and replaced pages. Both manifest false positives are re-scanned pages (B37, B39). The same page arrives with different bytes, so it gets a new fingerprint and is reported as a missing page plus an unknown page. Any field printed on such a page is routed to review (`source_page_not_in_document`). Manifest reconciliation is exactly as reliable as the caller's fingerprints. A real fingerprinting stage (rendering, hashing, near-duplicate matching) is not run.

**Fields.** These depend on caller-supplied extraction. Model: confidence ≥ 0.9 and normalises. Baseline: `accept_all_parseable`.

| Document type | Fields | Model accepted / correct | Model abstained (unnecessary) | Model wrong accepted | Baseline accepted / correct | Baseline wrong accepted |
|---|---|---|---|---|---|---|
| bill_of_lading | 210 | 206 / 202 | 4 (3) | 4 | 210 / 205 | 5 |
| commercial_invoice | 252 | 245 / 244 | 7 (1) | 1 | 246 / 245 | 1 |
| letter_of_credit | 336 | 335 / 334 | 1 (1) | 1 | 336 / 335 | 1 |
| inspection_certificate | 84 | 83 / 83 | 1 (0) | 0 | 83 / 83 | 0 |

- **Precision and recall.** Precision = correct accepted / accepted. Recall = correct accepted / labelled fields.
  - *Bill of lading:* model P 202/206, R 202/210; baseline P 205/210, R 205/210.
  - *Commercial invoice:* model P 244/245, R 244/252.
- **What the confidence gate does.** It removes one wrong BL value: the 0.55 quantity misread. It also sends 5 correct values to review across all types. Every wrong value it lets through was extracted at ≥ 0.9.
- **Invoice abstentions.** 6 of the 7 are Cyrillic party names that normalisation cannot accept. No transliteration is done.

**Discrepancies (slice 1), pooled with each rule counted once.** There are 16 labelled discrepancies:
- 11 caught;
- 3 abstained (`review_required`, because a field feeding the rule was under review);
- 2 missed.

Unlabelled outcomes:
- 6 false discrepancies;
- 8 unnecessary reviews (a rule under review with no extraction error feeding it);
- 3 justified reviews.

- **Both misses** (B41 INV-BL-QTY and B42 BL-LC-SHIPDATE) come from a confidently extracted wrong value equal to the other side of a true discrepancy.
- **All 6 false discrepancies** are fed by a confidently extracted wrong value (B15 ×2, B21, B31, B33, B41).
- **What this means.** Discrepancy detection inherits extraction error one-for-one, and confidence does not flag it. These outcomes depend entirely on caller-supplied extraction.

Per document type, a rule counts under both of its types:

| Document type | caught | abstained | missed | false | unnecessary review |
|---|---|---|---|---|---|
| bill_of_lading | 8 | 2 | 2 | 4 | 2 |
| commercial_invoice | 9 | 2 | 1 | 3 | 6 |
| letter_of_credit | 5 | 2 | 1 | 3 | 7 |
| inspection_certificate | 0 | 0 | 0 | 2 | 1 |

**Parties (slice 3) against true identity.** These depend on the caller's extracted names and transliteration table.
- **Same entity (124 checks):**
  - 114 accepted;
  - 9 sent to review: 5 transliterations (table match, variant spelling or no entry) and 4 checks on re-scanned pages;
  - 1 issue: B31, whose invoice name was misread with the letter O as a zero ("KUZNETS0V AGRO CO") at 0.91.
- **Different entity (2 checks):** 1 issue (Latin) and 1 sent to review (Cyrillic), so neither is accepted.
- **Ambiguous transliteration.** It is never accepted. A table match and a true different-entity mismatch both go to review, and the table cannot tell them apart.
- **No confidence in party checks.** `check_bundle` party inputs carry no confidence. B32's shipper, extracted at 0.40, is accepted by the SHIP check only because the value happens to be right. Slice 1 would have routed it to review.

## What depends on caller-supplied extraction
| Result | Depends on | Holds without an extraction stage? |
|---|---|---|
| Field precision, recall and abstentions | rawValue and confidence supplied by the caller | No. It measures the confidence gate and normalisation on stand-in values. |
| Discrepancies caught, missed and false | extracted values feeding each rule | No. Errors pass straight through (2 misses, 6 false). |
| Page findings | page fingerprints supplied by the caller | Only if fingerprints are stable. Re-scans break them (2 FP). |
| Party outcomes | extracted names plus the caller's table | No. A misread name becomes an issue. Low confidence is invisible to `check_bundle`. |
| OCR accuracy and latency | an extraction stage | **Not measured.** No extraction stage is run, and none is claimed. |

## Representative remaining errors
- **B41** (masked quantity conflict): the BL truly shows 2 MT less than the invoice, but extraction reads the invoice quantity at 0.96. INV-BL-QTY is `consistent` (missed). INSP-BL-QTY fires instead, against the inspection certificate, as an unlabelled discrepancy.
- **B37 / B39** (re-scan): the same page arrives with new bytes and is reported as missing plus unknown. The fields on it are routed to review.
- **B28** (Cyrillic, different entity) and **B25** (Cyrillic, same entity, table match): both go to review with no distinguishing signal.
- **B32** (low-confidence shipper accepted by `check_bundle` because party inputs carry no confidence).

## Commands
```
cd platform/services/quant-engine
python -m gefi_quant.trade_doc_corpus > tests/trade-doc-annotated-bundles-v1.json         # regenerate (byte-identical)
python -m gefi_quant.trade_doc_corpus_eval tests/trade-doc-annotated-bundles-v1.json     # = tests/results/trade-doc-annotated-bundles-v1-eval.json
python -m unittest tests.test_trade_doc_corpus_eval
```

## Not claimed
The bundles are synthetic and the labels come from their generator. There is no OCR, no extraction quality, no fingerprint reliability, no screening, and no UCP 600, ISBP or compliance determination. The results are counts with no statistical claim. `proof_required` behaviour is unchanged (blocked). Gates #81, #73 and #67 still apply.
