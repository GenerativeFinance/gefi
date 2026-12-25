# GF-M13 trade-document normalisation and reconciliation (issue #126)

`gefi_quant.trade_doc_recon.reconcile_documents` and `evaluate_extraction`, version `trade-doc-recon-1.0.0`. This is a deterministic, model-local reconciliation layer for the Trade Finance Doc AI catalogue item. It runs no OCR and no document understanding. Callers supply fields that were already extracted, each with a per-field confidence and a source location. Every result carries `extraction: caller_supplied_not_performed`, `complianceDetermination: not_made_rule_ids_are_declared_configuration` and `exportStatus: requires_reviewer_approval`. GF-M13 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- Bundle: `bundleId`, `informationCutoff` (ISO date), `minConfidence` in (0,1], `currencyMinorDigits` (ISO code -> 0..6), `quantityUnits` (unit token -> decimal factor > 0, relative to one declared base unit), `partySuffixes` (uppercase legal-form tokens), `requiredDocuments {ruleId, documentTypes}`, `ruleSet {ruleSetId, version, checks}`, `documents`, `requestedAssurance`.
- Document types: `commercial_invoice`, `bill_of_lading`, `letter_of_credit`, `inspection_certificate`. There is at most one document of each type per bundle. A document has a `documentId`, `receivedDate` and `pageCount` (1–500), plus up to 100 fields.
- Field: `{field, rawValue, confidence (decimal in [0,1]), source {page in 1..pageCount, bbox [x0,y0,x1,y1] normalised in [0,1] with x0<x1, y0<y1}}`. Field names come from a fixed catalogue and each name has a kind: money (`amount`); party (`applicant`, `beneficiary`, `shipper`, `consignee`, `notifyParty`); quantity (`quantity`); date (`invoiceDate`, `shipmentDate`, `latestShipmentDate`, `expiryDate`, `inspectionDate`); code (`portOfLoading`, `portOfDischarge`, `lcNumber`, `invoiceNumber`, `blNumber`).
- Check: `{ruleId, type, left {documentType, field}, right {documentType, field}, tolerance}`. The three types are:
  - `equal` (any kind; tolerance null);
  - `within_tolerance` (money or quantity; `{lower, upper}` fractions in [0,1]);
  - `not_after` (dates; `{days}` 0..366).
- `evaluate_extraction`: 1–100 cases `{caseId, bundle, fieldLabels [{documentId, field, canonical}], discrepancyLabels [ruleId]}` and `baseline: accept_all_parseable`.

## Decision rules (also returned in `rules`)
- Point in time: documents with `receivedDate > informationCutoff` are withheld. They are counted and listed in `withheldAfterCutoff` and treated as absent. Labels on withheld documents are excluded from the metrics and counted (`labelsWithheldAfterCutoff`).
- Normalisation is deterministic and never guesses:
  - Dates are accepted in the forms `YYYY-MM-DD`, `YYYYMMDD` and `D[D] MON YYYY`. Numeric slash/dot dates are `ambiguous_date_format`, and invalid calendar dates are `unparseable`.
  - Money is accepted as `CCC amount` or `amount CCC`. Comma thousands groups must be exact. Decimals beyond the declared minor digits are `excess_precision` and are never rounded. An undeclared currency is `undeclared_currency`. The result is an integer number of minor units.
  - Quantity is a number followed by a declared unit, multiplied by the unit factor exactly.
  - Party names are NFKD-normalised, combining marks are stripped, and the text is uppercased. Non-alphanumerics become single spaces, and trailing declared suffixes are removed. Any remaining non-ASCII text is `unsupported_characters`; no transliteration is done.
  - Codes are uppercased and have whitespace removed.
- Review routing: a field is `accepted` only if it normalises and `confidence >= minConfidence`. Otherwise it goes to `review` with every reason that applies (e.g. `['ambiguous_date_format', 'low_confidence']`) and is never used in a check.
- Check preconditions: a check goes to `review_required` (never `consistent`) when either side has a missing document (`missing_document:<type>`), a missing field (`missing_field:<type>.<field>`) or a field under review (`field_under_review:<type>.<field>`).
- `equal` compares canonical values; for money that means the same currency and the same minor amount.
- `within_tolerance` requires the same currency. A mismatch is a `currency_mismatch` discrepancy; there is no FX. The check passes when `right*(1-lower) <= left <= right*(1+upper)`. It reports `deviation = (left-right)/right` (null when right = 0) and exact bounds.
- `not_after` passes when `left <= right + days` and reports `daysAfter`.
- Every required document type that is absent at the cutoff is a `missing_required_document` discrepancy, cited to `requiredDocuments.ruleId`.
- Citations take the form `ruleSetId@version#ruleId`. These are declared configuration, not a legal determination.
- `bundleStatus` is `discrepancies_found` if there is any discrepancy, otherwise `review_required` if there is any review item, otherwise `no_discrepancy_detected`.
- Ordering: documents by declared type order, fields by name, checks in declared order, and discrepancies by (ruleId, documentType).
- Evaluation, pooled and by document type:
  - field precision = correct accepted / accepted (an accepted field with no label counts as incorrect);
  - field recall = correct accepted / labels;
  - abstention rate = review-routed / extracted;
  - discrepancy recall = labelled rule ids detected / labelled rule ids;
  - false-positive review load = detected rule ids that were not labelled + review-routed fields whose normalised value equals the label.
- The baseline `accept_all_parseable` uses the same normalisation and rules but ignores confidence. `modelMinusBaseline` gives the differences. Extraction latency is `not_measured` because extraction is caller-supplied.

## Units and exactness
Money is in integer minor units, and quantities are exact decimals in the declared base unit. Confidence values, tolerances, deviations, bounds and rates are exact `{numerator, denominator}` ratios. Canonical label strings are `CCC:<minor>` for money, `YYYY-MM-DD` for dates, the decimal base quantity for quantities, and the normalised name or code for parties and codes. A top-level `units` dict declares each unit. Inputs are never mutated, and the output does not depend on the order of documents or fields.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `INVALID_INTEGER`, `INVALID_CURRENCY`, `CURRENCY_TABLE`, `UNIT_TABLE`, `INVALID_UNIT`, `UNIT_FACTOR_RANGE`, `INVALID_PARTY_SUFFIX`, `CONFIDENCE_THRESHOLD_RANGE`, `CONFIDENCE_RANGE`, `INVALID_DOCUMENT_TYPE`, `DOCUMENT_COUNT`, `DUPLICATE_DOCUMENT_ID`, `DUPLICATE_DOCUMENT_TYPE`, `FIELD_COUNT`, `UNKNOWN_FIELD`, `DUPLICATE_FIELD`, `INVALID_RAW_VALUE`, `SOURCE_PAGE_RANGE`, `INVALID_SOURCE_BBOX`, `CHECK_COUNT`, `INVALID_CHECK_TYPE`, `CHECK_KIND_MISMATCH`, `TOLERANCE_NOT_ALLOWED`, `TOLERANCE_RANGE`, `DUPLICATE_RULE_ID`, `BASELINE_POLICY`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `LABEL_FIELDS`, `LABEL_UNKNOWN_DOCUMENT`, `LABEL_UNKNOWN_RULE`, `INVALID_LABEL`, `DUPLICATE_LABEL`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. A field value that cannot be normalised is not an error: it is routed to review with a reason.

## Tests
`tests/test_trade_doc_recon.py` has 12 methods:
- a hand-computed clean bundle: invoice 10,200,000 vs LC 10,000,000 minor, deviation 1/50 inside the ±5% band [9.5M, 10.5M]; 100,000 KG = 100 MT; shipment 5 days early; suffix-insensitive party match;
- discrepancies with citations: amount above tolerance (3/50), shipment one day late, a BL carrying another credit's reference (swapped page); the one-day allowance variant;
- a currency mismatch (no FX) and a quantity deviation of 1/19;
- the normalisation table: date forms, ambiguous and invalid dates, money grouping and precision, undeclared currency or unit, 2,000 LB = 907.18474 exactly, diacritic folding, non-Latin names routed to review;
- low-confidence routing: a correct value below the threshold goes to review, the dependent check becomes `review_required`, and a value exactly at the threshold is accepted;
- a document received after the cutoff is withheld, the missing required document is cited, and missing-field preconditions apply;
- provenance coordinate validation (page range, bbox ordering and range, arity) and preservation of the source in the output;
- specific error codes;
- `proof_required` blocked for both entry points;
- immutability and independence from document/field order;
- hand-computed evaluation against the baseline, with model P 35/36 and R 35/38 vs baseline 18/19 and 18/19, a precision difference of 17/684, discrepancy recall 1, FP review load 2 vs 2, and per-type recall and abstention;
- evaluation label withholding after the cutoff, plus label error codes.

Observed results: 12/12 for the module. The full quant suite ran 341 tests, all OK; that count includes other concurrently added slices.

## Not claimed
No UCP 600, ISBP or other compliance determination is made: rule ids are configuration supplied by the caller. No OCR, layout analysis, transliteration, sanctions screening or goods classification is performed. Confidence values come from the caller and are not calibrated here. The fixtures are small synthetic bundles. The metrics are arithmetic conformance on those fixtures, not evidence of extraction quality or operational utility. No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run. Extraction latency is not measured.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declaration (#126)

`declarations/trade-doc-recon-1.0.0.json` declares `reconcile_documents`. The producer is unchanged. The input schema allows a check to compare only fields of one kind, with the tolerance that check uses. The output schema ties `bundleStatus` to the discrepancies and the review queue, so a bundle with open items cannot be reported as clean.

Known defect: a list or object in place of a field name or check type raises an untyped `TypeError` instead of a typed refusal. The declared input schema rejects those inputs. A fix needs a new version, because `trade-doc-ocr-recovery-1.0.0` and `trade-document-review-1.0.0` pin this file.

`evaluate_extraction`, the second entry of this version, is not declared. No study is registered for this version.

## Version 1.1.0 and the evaluator (#126)

`gefi_quant.trade_doc_110` holds `trade-doc-recon-1.1.0` (`reconcile_documents`) and `trade-doc-extraction-evaluation-1.0.0` (`evaluate_extraction`). The 1.0.0 producer is unchanged, because retained results and `trade-document-review-1.0.0` pin its bytes.

A list or object in place of a check type or field name is now refused with the code for an unknown name in that place: `INVALID_CHECK_TYPE` or `UNKNOWN_FIELD`. In the evaluator, a malformed label gets `LABEL_UNKNOWN_DOCUMENT`, `UNKNOWN_FIELD` or `LABEL_UNKNOWN_RULE`. Every other result and refusal is the 1.0.0 one.

The evaluator's worked example is the two-case set worked by hand in `tests/test_trade_doc_recon.py`: precision 35/36, recall 35/38. These are arithmetic checks on synthetic labels. They say nothing about extraction accuracy.
