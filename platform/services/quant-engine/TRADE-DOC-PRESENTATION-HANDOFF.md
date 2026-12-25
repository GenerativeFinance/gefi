# GF-M13 slice 2: multi-shipment presentation checks (issue #126)

`gefi_quant.trade_doc_presentation.check_presentation` and `evaluate_field_types`, version `trade-doc-presentation-1.0.0`. This is a deterministic, model-local presentation layer for the Trade Finance Doc AI catalogue item. It works on multi-document, multi-shipment bundles: one letter of credit plus, for each declared shipment, its own invoice, bill of lading and (optionally) inspection certificate. It does four things:
- aggregates partial-shipment amounts and quantities against the credit totals with declared tolerances;
- checks the latest-shipment, presentation-period and expiry dates on a declared business-day calendar;
- applies declared non-business-day extensions;
- reports per-field-type extraction metrics with abstention.

No OCR is run. Every result carries `extraction: caller_supplied_not_performed`, `complianceDetermination: not_made_rule_ids_are_declared_configuration` and `exportStatus: requires_reviewer_approval`. GF-M13 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`trade-doc-recon-1.0.0`, `gefi_quant/trade_doc_recon.py`) is unchanged. This slice reuses the following from it:
- `_field_results`: point-in-time withholding plus field normalisation and review routing, which wraps the slice-1 date/money/quantity/party/code normalisers;
- `_source`: page and bbox provenance validation;
- `decimal_text`, `DOCUMENT_TYPES` and `FIELD_KINDS`.

The field rules, reasons and canonical label formats are therefore identical to slice 1.

## Scope and inputs
- Presentation fields:
  - `presentationId`, `informationCutoff` and `minConfidence` in (0,1];
  - `currencyMinorDigits`, `quantityUnits` and `partySuffixes` (as in slice 1);
  - `calendar` `{calendarId, version, weekendDays (ISO 1..7, unique, at most 6), holidays (unique, inside coverage), coverageStart, coverageEnd}`;
  - `credit` (described below);
  - `ruleSet {ruleSetId, version, ruleIds}`;
  - `shipments` (1–20 unique ids), `requiredPerShipment` (non-credit document types), `documents` (1–80) and `requestedAssurance`.
- `credit` fields:
  - `amountTolerance` and `quantityTolerance` `{lower, upper}` in [0,1];
  - `quantitySource` (`commercial_invoice` | `bill_of_lading`);
  - `partialShipments` (`allowed` | `prohibited`) and `presentationType` (`partial` | `final`);
  - `presentationPeriod {days 0..366, basis calendar|business}`;
  - `nonBusinessDayExtension {latestShipmentDate, presentationPeriodEnd, expiryDate}` (booleans).
- `ruleIds` maps exactly these keys to unique declared ids: `aggregateAmount`, `aggregateQuantity`, `partialShipments`, `latestShipment`, `presentationPeriod`, `expiry` and `requiredDocuments`.
- Document: `{documentId, documentType, shipmentId, receivedDate, pageCount, fields}`, where fields use the slice-1 format. There must be exactly one `letter_of_credit`, and it has `shipmentId: null`. Every other document names a declared shipment, with at most one document per (shipment, type).
- Values used: the credit's `amount`, `quantity`, `latestShipmentDate` and `expiryDate`; the invoice `amount`; the `quantity` from the quantitySource document; and the bill of lading `shipmentDate`.
- `evaluate_field_types`: 1–100 cases `{caseId, presentation, fieldLabels [{documentId, field, canonical}], discrepancyLabels [{ruleId, shipmentId|null}]}` and `baseline: accept_all_parseable`.

## Decision rules (also returned in `rules`)
- Point in time: documents with `receivedDate > informationCutoff` are withheld, counted and treated as absent. Labels on withheld documents are excluded from the metrics and counted.
- Presentation date: a shipment is presented on the latest `receivedDate` of its documents present at the cutoff. The presentation is complete on the latest such date across shipments.
- Calendar: a business day is one whose ISO weekday is not a weekend day and that is not a holiday. A date outside the coverage window makes the check `review_required` (`calendar_coverage_exceeded:<date>`). It is never assumed.
- Extension: a limit that is flagged in `nonBusinessDayExtension` and is not a business day moves to the next business day. Unflagged limits are never moved.
- Aggregate amount: the sum of every shipment's invoice amount, which must be in the credit currency; otherwise it is a `currency_mismatch` discrepancy and no FX is applied.
  - A `partial` presentation passes when total <= credit*(1+upper).
  - A `final` presentation passes when credit*(1-lower) <= total <= credit*(1+upper).
  - The result reports the aggregate, credit, undrawn (= credit - total), exact bounds, deviation (total-credit)/credit, and per-shipment values with their sources.
- Aggregate quantity: the same bounds, applied to the quantitySource quantities in the declared base unit.
- Partial shipments: when they are prohibited and more than one shipment is declared, the result is `multiple_shipments_prohibited`.
- Latest shipment (per shipment): BL shipmentDate <= the (extended) latestShipmentDate. Otherwise `shipment_after_latest_date`, with `daysAfter`.
- Presentation period (per shipment):
  - on the calendar basis, the limit is shipmentDate + days, then the extension is applied;
  - on the business basis, the limit is the days-th business day after shipmentDate (with days 0, the first business day on or after it);
  - the shipment's presentation date must be <= the limit, otherwise `presented_after_period`.
- Expiry: the presentation completion date must be <= the (extended) expiryDate, otherwise `presented_after_expiry`.
- Required documents (per shipment): any declared type absent at the cutoff is a discrepancy listing `missingDocumentTypes`.
- Preconditions: a missing credit or document, a missing field or a field under review makes the check `review_required` with reasons (e.g. `field_under_review:S2.commercial_invoice.amount`). Such a check is never `consistent`.
- Citations take the form `ruleSetId@version#ruleId` and are declared configuration only.
- `presentationStatus` is `discrepancies_found`, else `review_required`, else `no_discrepancy_detected`.
- Ordering: the credit first, then documents by (shipmentId, type); checks by declared rule order, then shipmentId; discrepancies by (ruleId, shipmentId).
- Evaluation by field type (`dates`, `amounts`, `parties`, `quantities`, `codes`) and pooled:
  - precision = correct accepted / accepted;
  - recall = correct accepted / labels;
  - abstention = review-routed / extracted;
  - discrepancy recall is over labelled (ruleId, shipmentId) pairs;
  - false-positive review load = unlabelled detected pairs + review-routed fields that were in fact correct.
  The baseline `accept_all_parseable` ignores confidence. `modelMinusBaseline` is given pooled and per type. Extraction latency is `not_measured`.

## Units and exactness
Money is in integer minor units, with no FX. Quantities are exact decimals in the declared base unit. Day differences are integer calendar days. Tolerances, bounds, deviations and rates are exact `{numerator, denominator}` ratios. A top-level `units` dict declares each unit. Inputs are never mutated, and the output does not depend on the order of documents, fields or shipments.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `INVALID_INTEGER`, `INVALID_CURRENCY`, `CURRENCY_TABLE`, `UNIT_TABLE`, `INVALID_UNIT`, `UNIT_FACTOR_RANGE`, `INVALID_PARTY_SUFFIX`, `CONFIDENCE_THRESHOLD_RANGE`, `CONFIDENCE_RANGE`, `TOLERANCE_RANGE`, `INVALID_QUANTITY_SOURCE`, `INVALID_PARTIAL_POLICY`, `INVALID_PRESENTATION_TYPE`, `INVALID_DAY_BASIS`, `INVALID_FLAG`, `COVERAGE_WINDOW`, `WEEKEND_POLICY`, `HOLIDAY_COUNT`, `DUPLICATE_HOLIDAY`, `HOLIDAY_OUTSIDE_COVERAGE`, `DUPLICATE_RULE_ID`, `SHIPMENT_COUNT`, `DUPLICATE_SHIPMENT_ID`, `UNKNOWN_SHIPMENT`, `SHIPMENT_ASSIGNMENT`, `CREDIT_DOCUMENT_COUNT`, `INVALID_DOCUMENT_TYPE`, `DUPLICATE_DOCUMENT_TYPE`, `DOCUMENT_COUNT`, `DUPLICATE_DOCUMENT_ID`, `FIELD_COUNT`, `UNKNOWN_FIELD`, `DUPLICATE_FIELD`, `INVALID_RAW_VALUE`, `SOURCE_PAGE_RANGE`, `INVALID_SOURCE_BBOX`, `BASELINE_POLICY`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `LABEL_FIELDS`, `LABEL_UNKNOWN_DOCUMENT`, `LABEL_UNKNOWN_RULE`, `INVALID_LABEL`, `DUPLICATE_LABEL`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. Unnormalisable fields and calendar coverage gaps are not errors: they are routed to review.

## Tests
`tests/test_trade_doc_presentation.py` has 12 methods:
- a hand-computed two-shipment presentation:
  - 6,000,000 + 4,400,000 = 10,400,000 minor against a 10,000,000 credit, within the final band [9.5M, 10.5M], with deviation 1/25 and undrawn -400,000;
  - 60,000 KG + 44 MT = 104,000;
  - shipments -12 and -1 days before a Saturday latest date that is not extended;
  - 21-day periods ending 03-23 and 04-03;
  - a Sunday expiry extended to 04-06;
- an aggregate overdraw (10,600,001 > 10,500,000). A single-shipment drawing is `below_tolerance` when final but consistent when partial (undrawn 4,000,000);
- partial shipments prohibited;
- a latest-shipment extension applies only when declared (2 days late vs extended to Mon 03-16);
- a business-day presentation period around a declared holiday (limit 03-10 met exactly; 03-20 vs 03-23 is 3 days late);
- a calendar-basis period end on Sat 03-28 extended to 03-30 (2 days late without the extension). Expiry extension on vs off, and a coverage gap routed to review;
- review routing (`field_under_review:S2...`), currency mismatch, a BL withheld after the cutoff producing a REQ-DOCS discrepancy and missing-document preconditions, and a withheld credit;
- specific error codes;
- `proof_required` blocked for both entry points;
- immutability and independence from order;
- a hand-computed field-type evaluation:
  - model P 30/31, R 15/17, abstention 3/34 vs baseline P 31/33, R 31/34; precision difference 29/1023;
  - per type: amounts R 5/6 and abstention 1/6, parties P 8/9 and R 4/5;
  - the baseline's false-positive AGG-AMT from accepting a low-confidence wrong amount; model FP review load 1 (unnecessary review) vs baseline 1 (FP discrepancy);
- evaluation label withholding after the cutoff, plus label error codes.

Observed results: 12/12 for the module. The full quant suite ran 690 tests, all OK; that count includes other concurrently added slices.

## Not claimed
No UCP 600, ISBP or other compliance determination is made. Rule ids, tolerances, presentation periods, day bases, extensions and calendars are configuration supplied by the caller. Whether several transport documents count as one shipment (same vessel and voyage) is not inferred; shipments are as declared. Drawings under earlier presentations are not tracked. No OCR, transliteration, sanctions screening, goods classification or FX is performed. The fixtures are small synthetic bundles. The metrics are arithmetic conformance on those fixtures, not evidence of extraction quality or operational utility. No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run. Extraction latency is not measured.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declaration (#126)

`declarations/trade-doc-presentation-1.0.0.json` declares `check_presentation`. The producer is unchanged. The input schema requires exactly one letter of credit and a shipment on every other document. The output schema ties `presentationStatus` to the discrepancies and the review queue, so a presentation with open items cannot be reported as clean.

Known defects, both rejected by the declared input schema:
- A shipment date in year 9998 or 9999 can push the presentation-period date past the last date Python supports, which raises an untyped `OverflowError`. The date can come from the text of a document. A calendar that ends in those years has the same problem.
- A list or object in place of a field name or shipment id raises an untyped `TypeError`.

A fix needs a new version, because `trade-document-review-1.0.0` pins this file.

`evaluate_field_types`, the second entry of this version, is not declared. No study is registered for this version.

## Version 1.1.0 and the evaluator (#126)

`gefi_quant.trade_doc_110` holds `trade-doc-presentation-1.1.0` (`check_presentation`) and `trade-doc-field-type-evaluation-1.0.0` (`evaluate_field_types`). The 1.0.0 producer is unchanged, because retained results and `trade-document-review-1.0.0` pin its bytes.

- A shipment date whose presentation period would end after 9999-12-31 goes to review with the reason `presentation_period_end_out_of_range`. The checks that need the date are `review_required`. The date comes from the text of a document, so one misread year does not refuse the whole presentation.
- The evaluator refuses such a date in a labelled case (`SHIPMENT_DATE_RANGE`). Sending it to review would change the rates being measured.
- `CALENDAR_COVERAGE_RANGE`: the calendar ends on 9999-12-31 and no business day is left before that date.
- A list or object in place of a field name or shipment id is refused with `UNKNOWN_FIELD` or `UNKNOWN_SHIPMENT`. One code changes from 1.0.0: a list or object as the shipment id of the letter of credit was `SHIPMENT_ASSIGNMENT` and is now `UNKNOWN_SHIPMENT`.

Every other result is the 1.0.0 one, plus one rule text, `presentationPeriodRange`.
