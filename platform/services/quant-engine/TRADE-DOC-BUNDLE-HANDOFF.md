# GF-M13 slice 3: trade-document bundle integrity and latency (issue #126)

`gefi_quant.trade_doc_bundle.check_bundle`, `evaluate_page_integrity` and `measure_latency`, version `trade-doc-bundle-1.0.0`. This is a deterministic, model-local integrity layer for the Trade Finance Doc AI catalogue item. It covers the bundle integrity checks named in the issue:
- a declared page manifest per document, detecting swapped, missing and duplicated pages, and requiring every field's source page to belong to its own document;
- transliterated party names, matched only through a declared, versioned transliteration table and routed to review, never accepted;
- a versioned screening-source registry, where unknown or stale source versions are rejected. No screening is performed;
- extraction/reconciliation latency through the shared latency probe (`latency-probe-1.0.0`), reported as environment-dependent.

No OCR, page rendering, fingerprinting, screening, goods classification or transliteration inference is performed. Every `check_bundle` result carries `extraction: caller_supplied_not_performed`, `screening: not_performed`, `complianceDetermination: not_made` and `exportStatus: requires_reviewer_approval`. GF-M13 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY` for all three entry points.

Slice 1 (`trade-doc-recon-1.0.0`) and slice 2 (`trade-doc-presentation-1.0.0`) are unchanged, and so is `latency_probe.py`. This slice reuses from slice 1:
- `_party`: party normalisation (NFKD, marks removed, uppercase, declared suffixes stripped; remaining non-ASCII text is `unsupported_characters`);
- `_source`: page and bbox provenance validation;
- `DOCUMENT_TYPES` and `FIELD_KINDS`;
- `_config`, `_field_results` and `reconcile_documents`, but only as the measured workloads in `measure_latency`.

It reuses `measure` from `gefi_quant/latency_probe.py` for every timing.

## Scope and inputs
- `check_bundle`: `{bundleId, informationCutoff, partySuffixes, transliterationTable, screeningRegistry, screeningReferences, partyChecks, documents, requestedAssurance}`.
  - `documents`: 1–20 entries `{documentId, documentType, receivedDate, pageManifest, receivedPages, fields}`.
    - `pageManifest`: 1–500 unique page fingerprints in declared order. These are caller identifiers such as `sha256:<hex>` of the page bytes. A fingerprint may be declared by only one document.
    - `receivedPages`: 1–1000 fingerprints in the order the pages were received.
    - `fields`: up to 100 entries `{field (slice-1 catalogue), rawValue, source {page, bbox}}`, where `source.page` is a position in `receivedPages`.
  - `transliterationTable`: `{tableId, version, entries [{entryId, source (non-Latin), latin}]}`, up to 2000 entries.
  - `screeningRegistry`: `{registryId, version, sources [{sourceId, maxAgeDays 0..3660, versions [{version, effectiveDate}]}]}`.
  - `screeningReferences`: up to 100 entries `{referenceId, sourceId, version}`.
  - `partyChecks`: up to 200 entries `{ruleId, left {documentId, field}, right {documentId, field}}`, where both fields are party fields.
- `evaluate_page_integrity`: `{cases [{caseId, bundle, defectLabels [{documentId, kind}]}], baseline: page_count_only, requestedAssurance}`, with 1–100 cases.
- `measure_latency`: `{reconciliationBundles (1–20 slice-1 bundles), integrityBundles (1–20 check_bundle inputs), repetitions (1..1000, validated by the probe), warmup (0..10), requestedAssurance}`.

## Decision rules (also returned in `rules`)
- Point in time: documents with `receivedDate > informationCutoff` are withheld together with their manifests. They are counted, listed and treated as absent. A withheld document's pages found elsewhere therefore count as `unknown_page`.
- Missing page: a manifest page whose fingerprint is not among the document's received pages.
- Duplicated page: a manifest page received more than once; the result gives its received positions.
- Foreign page: a received page declared by another present document; the result gives the owner and its manifest page.
- Unknown page: a received page that no present document declares.
- Order: the manifest page numbers of the document's own pages, in received order (first occurrence only), are compared with their sorted order. Pages whose rank differs are displaced. Exactly two displaced pages gives `swapped_pages`; more gives `pages_out_of_order`. Both report `observedOrder`.
- Cross-document swap: documents A and B that each hold a page of the other are listed in `crossDocumentSwaps`.
- Source-page ownership: `source.page` must lie within the received pages, else `SOURCE_PAGE_RANGE`. A source on a page outside the document's own manifest (foreign or unknown) routes the field to review (`source_page_not_in_document`), and the field is never used. Verified fields report the resolved `manifestPage`.
- Latin party names: both sides normalise under the slice-1 rules. Identical names are a `match` (accepted); different names are a `mismatch`, which is an issue.
- Transliterated party names: a side with non-Latin characters is looked up exactly in the declared table, after NFC normalisation and whitespace collapsing; nothing is inferred. With no entry the check goes to review (`no_transliteration_entry`). With entries, the Latin forms are compared and the outcome is `transliteration_match` or `transliteration_mismatch`. Both outcomes go to review (`transliteration_requires_review`), cited as `tableId@version#entryId`, and are never accepted.
- Screening registry: for each source, the current version is the registered version with the latest `effectiveDate <= cutoff`. A reference is rejected for any of these reasons:
  - `unknown_source`;
  - `unknown_version`;
  - `version_not_effective_at_cutoff`;
  - `superseded_version` (stale: a later version is effective);
  - `stale_age_exceeded` (cutoff − effectiveDate > maxAgeDays).
  Otherwise the reference is `accepted_reference`. Acceptance validates provenance only.
- Bundle status is `integrity_issues_found` if there is any page finding, party mismatch or rejected reference. Otherwise it is `review_required` if there is any review item, otherwise `no_integrity_issue_detected`.
- Evaluation is at the document level. A positive is a present document with at least one labelled page defect. The model flags a document with at least one page finding. The `page_count_only` baseline flags a document iff its received page count differs from its manifest count. The result also gives recall per finding kind and the number of unlabelled findings. Labels on withheld documents are excluded and counted.
- Latency stages:
  - `fieldNormalisationByDocumentType`: slice-1 normalisation and review routing, one input per bundle holding only that type;
  - `reconciliation`: slice-1 `reconcile_documents`;
  - `bundleIntegrity`: `check_bundle`.
  Each stage is one probe call, bounded by the probe's `MAX_REPETITIONS` and `MAX_TOTAL_NS`. OCR extraction is not performed, so its latency is `not_measured`.

## Units and exactness
- Pages: `manifestPage` is a 1-based manifest position, and `receivedPosition` / `source.page` is a 1-based received position. Fingerprints are caller-declared identifiers.
- Dates are ISO dates, and ages are integer days.
- Rates are exact `{numerator, denominator}` ratios, or null when undefined.
- Latency is integer nanoseconds, given as nearest-rank p50/p95/p99, min and max, together with the probe's environment identity.

A `units` dict is returned with each result. Inputs are never mutated, and `check_bundle` output does not depend on the order of documents, fields, references or table entries.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `INVALID_INTEGER`, `DOCUMENT_COUNT`, `DUPLICATE_DOCUMENT_ID`, `INVALID_DOCUMENT_TYPE`, `MANIFEST_PAGE_COUNT`, `DUPLICATE_MANIFEST_PAGE`, `MANIFEST_FINGERPRINT_SHARED`, `RECEIVED_PAGE_COUNT`, `FIELD_COUNT`, `UNKNOWN_FIELD`, `DUPLICATE_FIELD`, `INVALID_RAW_VALUE`, `SOURCE_PAGE_RANGE`, `INVALID_SOURCE_BBOX`, `INVALID_PARTY_SUFFIX`, `TRANSLITERATION_COUNT`, `DUPLICATE_TRANSLITERATION_ID`, `INVALID_TRANSLITERATION_SOURCE`, `INVALID_TRANSLITERATION_LATIN`, `DUPLICATE_TRANSLITERATION_SOURCE`, `REGISTRY_SOURCE_COUNT`, `DUPLICATE_SCREENING_SOURCE`, `REGISTRY_VERSION_COUNT`, `DUPLICATE_SOURCE_VERSION`, `DUPLICATE_EFFECTIVE_DATE`, `REFERENCE_COUNT`, `DUPLICATE_REFERENCE_ID`, `CHECK_COUNT`, `DUPLICATE_RULE_ID`, `UNKNOWN_DOCUMENT`, `NOT_PARTY_FIELD`, `BASELINE_POLICY`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `INVALID_LABEL`, `LABEL_UNKNOWN_DOCUMENT`, `DUPLICATE_LABEL`, `LATENCY_BUNDLE_COUNT`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. The probe adds `REPETITION_RANGE`, `WARMUP_RANGE` and `LATENCY_INPUTS`, and slice-1 validation of reconciliation bundles raises its own codes unchanged. A name that cannot be compared is not an error: the check goes to review with a reason.

## Tests
`tests/test_trade_doc_bundle.py` has 13 methods:
- a clean bundle: every source verified (with the manifest page resolved), Latin party matches through suffix stripping, status `no_integrity_issue_detected`;
- swapped pages: observed order [1, 3, 2] gives `swapped_pages` [2, 3], and a field on the moved page still verifies as manifest page 3; a rotation gives `pages_out_of_order`;
- missing, duplicated (positions [1, 2]), foreign (owner and pages), unknown pages, and a cross-document swap between the bill of lading and the invoice;
- source-page ownership: a field on a foreign page goes to review, its party check becomes `review_required`, and an out-of-range page raises `SOURCE_PAGE_RANGE`;
- transliteration: a table match is reviewed with citation `translit-ru@2026.1#E1` (whitespace collapsed first); a table mismatch is reviewed; a name with no entry is reviewed; a Latin mismatch is an issue;
- transliteration table validation codes;
- the screening registry at cutoff 2026-03-20: accepted (age 19 <= 30), superseded, not yet effective, unknown version, unknown source, and stale (age 28 > 10);
- point in time: a withheld credit, its page counting as unknown inside the invoice, and party checks with `missing_document`;
- error codes;
- evaluation against the page-count baseline over 9 documents: model recall 2/3, precision 1; baseline recall 1/3 (the swap keeps the page count); per-kind recall; label validation and baseline policy;
- latency through the shared probe, checking structure only: stage and type keys, sample counts, percentile ordering and environment identity. No timing value is asserted. It also checks the probe's `REPETITION_RANGE` and an empty bundle list;
- `proof_required` blocked for all three entry points;
- immutability, order independence, and the declared rules, units and not-claimed text.

Observed results: 13/13 for the module. The full quant suite ran 1184 tests, all OK; that count includes other concurrently added slices. Latency figures depend on the environment and are not recorded as conformance values.

## Not claimed
These are deterministic conformance tests on small synthetic fixtures. They are not evidence of OCR or extraction quality, page-fingerprint reliability, transliteration accuracy, screening coverage or operational utility.

Page fingerprints, manifests, transliteration tables and registry contents are caller-declared. No sanctions or other screening result is produced, and an accepted reference only means it cites the current, fresh registered version. No UCP 600, ISBP or legal compliance determination is made.

Latency is a single-environment wall-clock measurement of model-local Python code, not of OCR or a service. It is not a service-level objective or a cross-machine comparison.

The registered data split, information cutoff, baseline and acceptance thresholds must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations (#126)

`declarations/trade-doc-bundle-1.0.0.json` declares `check_bundle`, and `declarations/trade-doc-bundle-confidence-1.0.0.json` declares `check_bundle_with_extraction_confidence`. The producer is unchanged. The output schemas tie `bundleStatus` to the issue count, the findings and the review queue, so a bundle with open items cannot be reported as clean.

Known defect: a list or object in place of a field name, or of a document id inside a party check, raises an untyped `TypeError`. The declared input schemas reject those inputs. A fix needs a new version, because `trade-document-review-1.0.0` pins this file.

`evaluate_page_integrity` and `measure_latency` are not declared. No study is registered for these versions.

## Version 1.1.0 and the evaluator (#126)

`gefi_quant.trade_doc_110` holds `trade-doc-bundle-1.1.0` (`check_bundle`), `trade-doc-bundle-confidence-1.1.0` (`check_bundle_with_extraction_confidence`) and `trade-doc-page-integrity-evaluation-1.0.0` (`evaluate_page_integrity`). The 1.0.0 producer is unchanged, because retained results and `trade-document-review-1.0.0` pin its bytes.

A list or object in place of a field name, or of a document id in a party check, is now refused with `UNKNOWN_FIELD`, `UNKNOWN_DOCUMENT` or `NOT_PARTY_FIELD`. Malformed evaluator labels get `LABEL_UNKNOWN_DOCUMENT` or `INVALID_LABEL`. Every other result is the 1.0.0 one.

`measure_latency` stays undeclared. Its output is a wall-clock measurement of one machine, so no worked example of it can be replayed.
