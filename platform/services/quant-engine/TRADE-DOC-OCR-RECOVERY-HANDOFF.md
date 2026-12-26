# GF-M13 OCR metadata recovery — versioned interface

Refs #126. New producer **trade-doc-ocr-recovery-1.0.0**, entry `gefi_quant.trade_doc_ocr_recovery.capture_review_packet`, definition `model-trade-finance-doc-ai`, version ID `trade-doc-ocr-recovery-1_0_0`. Final producer/declaration/probe source36d53091; initial candidate source461f2435 and test-layout sourcef21a1cd3 remain historical stages. Base current mainccc31199. This is a JSON adapter over the unchanged `trade-doc-labeled-ocr-1.0.0` field mapper; it consumes caller-supplied OCR observations, does not invoke an OCR engine and makes no new accuracy claim.

## Actual defect and bounded change

Actual probes of the existing mapper raise `KeyError('confidence')` or `KeyError('valueBox')` for omitted keys, although an explicit null confidence already supports review. `evaluation/results/s06-ocr-recovery/before.json` retains both inputs/errors. The new adapter normalizes missing metadata in copied inputs:

- Missing/null/invalid confidence is unavailable and requires review, even if the caller's threshold is zero. It is never imputed as zero or a high score.
- Missing/null/invalid location remains `value_box_unavailable`. Ambiguous labels and erased values remain unresolved; no expected values or boxes are supplied to the extractor.
- The legacy eight-place `displayConfidence` can round0.899999999999 to0.90000000. `sourceConfidence` retains the exact score, and `confidence` is conservatively floored to twelve places for the existing bundle interface. Exact source gating and the compatible field give identical decisions at all supported thresholds (at most twelve places). A new actual bundle integration test refuses a13-place score below0.9 and catches substitution of the rounded display, which would wrongly permit party comparison. Equality at0.9 passes the confidence gate only.
- Root/line shapes, unique supported field mappings, canonical uppercase labels, page1..1000, at most1000lines,8192characters per line and confidence representations are bounded. Confidence exponents outside±400 become unavailable before conversion to a fraction. Non-finite JSON and malformed configuration refuse through existing numerical errors. Raw monetary/date text is not normalized by this operation.

The legacy producer, bundle checker and original full-page receipt are byte-identical to main; `source.json` retains their hashes. The12-page Vision revision3 record (31/32 exact located fields, zero wrong accepted,4 erased abstentions) remains evidence for its original **trade-doc-labeled-ocr-1.0.0** implementation. Those numbers are not assigned to this adapter. Original TM/blinded, caller-supplied corpus and Tesseract crop results are untouched.

## Concrete integration example

`declarations/trade-doc-ocr-recovery-1.0.0.json` contains exact JSON Schemas, the complete pinned import closure, units, bounds, missing-value/rounding policy, permitted research use, limitations and original receipt identity. `...-example.json` is an actual request/response with missing confidence on amount and missing location on shipper. Configuration SHA-256 **b20309a4aeee3b4b41013d14053124407ff9efcd86a7960ee4b6c74fffa19971**.

```python
from gefi_quant.trade_doc_ocr_recovery import capture_review_packet
result = capture_review_packet({
    "lines": [{"line": "AMOUNT: USD 150", "valueBox": [0.1,0.1,0.8,0.2]}],
    "labels": {"AMOUNT": "amount"}, "page": 1,
    "minConfidence": "0.9", "requestedAssurance": "none",
})
# fields[0]: confidence=None, sourceConfidence=None,
# reviewStatus="review_required", reviewReasons=["confidence_unavailable"].
```

`confidence_gate_passed` means only that the supplied score reaches the supplied cutoff. It does not establish correct text, location truth, document identity, data rights, source verification, export permission or legal/compliance acceptance. All candidate results retain `experimentStatus:not_run`, `ocrExecution:not_run`, caller-declared source identity and `exportAction:not_supported`. A proof-required request returns blocked/UNSUPPORTED_CAPABILITY, with no fields.

S01 must bind actual authorized source/page/receipt identities and current rights outside this component before admitting or exposing a product execution. S03 may show raw value, page, box, source confidence, unresolved reason and human-review status only in that supported context. S02 owns shared admission/result/CI policy. The declaration is planned, and the new candidate has no registered full-accuracy experiment or admitted model result.

## Actual verification and commands

Python3.11.14/jsonschema4.23.0, Node24.22.3/pnpm10.33.3. From `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests python -m unittest \
  test_trade_doc_recon test_trade_doc_bundle test_trade_doc_corpus_eval test_trade_doc_presentation \
  evaluation/tests/test_gfm13_full_page_ocr.py evaluation/tests/test_gfm13_ocr_recovery_declaration.py test_trade_doc_ocr_recovery
PYTHONPATH=services/quant-engine python evaluation/results/s06-ocr-recovery/observe-recovery.py
# After the ordinary locked workspace install, from the repository's platform workspace:
pnpm --filter @gefi/api exec node --import tsx \
  ../../evaluation/results/s06-ocr-recovery/verify-declaration.mts /absolute/path/to/platform
```

**56/56 conformance tests passed**, including9new tests (not56+9). They cover omission/null/zero, invalid confidence and malformed input, page boundaries, exact threshold/rounding, duplicate/erased labels, schemas/example/source pins, proof refusal and input immutability. Four existing full-page tests use invented observations; no native OCR run occurred. The eight runtime tests also pass under system Python3.9.6 with `-S` (site packages disabled); this repeat is not added to56. `tests.txt` retains the initial eight-test focus run before moving the schema-only test to evaluation. Seven worked interface cases record complete expected/observed outputs with zero mismatches; the exact below-threshold relation is independently checked using Fraction.

The actual current shared declaration checker verifies the new declaration's seven file pins and complete import closure, without missing/extra imports. The shared Capability schema also accepts its `deterministic` capability; an initial unsupported `extraction` label was corrected before qualification. This is a pin/import probe with empty admitted/protocol inputs, **not admission or validation of all other declarations**. It reports the broader inventory separately, including existing incomplete closures. The first probe from the fresh worktree failed because zod was not installed there. The successful probe used the byte-identical shared checker from the already-installed isolated audit checkout with this candidate's files as its target; no dependencies or shared checker were altered. The reusable script supports that checker-root argument and `GEFI_PYTHON`. Logs, observed outputs, source identity and hashes are in `evaluation/results/s06-ocr-recovery/`.

Eight new runtime tests use the existing quant discovery; the one JSON Schema declaration test uses the dependency-equipped evaluation discovery. This preserves the calc package's bare-Python producer checks without importing jsonschema there. #473's collection is reused with no workflow edit or duplicate valuation registration.

## Remaining original model acceptance

#527 already recovered the full s10 branch; ancestorbbe9e445 is contained in main. #555 added transaction relationship/rule/speculation controls without rescoring the original independent blind set. #554 measured full-page synthetic OCR; “OCR unmeasured” remains true for the old supplied-field corpus, not for that separate native receipt.

#124 still needs a fresh independently authored frozen set and qualified analyst review for the revised claim checker; existing probes must not be called independent generalization for a tuned candidate. #126 needs permitted representative document bundles, independent value/layout/party annotations, discrepancy ground truth and reviewer outcomes, plus authorized runtime/evidence/UI integration. No independent analyst, real document access or new empirical acceptance result was supplied. Both model issues remain open. This partial interface fix neither upgrades operational accuracy nor closes those gates.

The retained `test-command-cwd-error.txt` is an initial wrong-directory invocation, not model execution. `initial-consumer-outcome-expectation.txt` preserves a test expectation correction: the bundle reports `outcome:not_compared` with `status:review_required`, rather than an outcome named review. Final56tests and the corrected actual consumer/mutation checks pass. Earlier focus/conformance runs are not added to final counts.

## Review draft 1.1.0 (#126)

`gefi_quant.trade_document_review_110` is `trade-document-review-1.1.0`. It composes the 1.1.0 rules from `trade_doc_110`. `trade-document-review-1.0.0` is unchanged, and the API adapter `apps/api/src/trade-document-review.ts` still runs it by its pinned bytes. Moving the adapter is a separate decision.

- `requestedAssurance` is a required input. `proof_required` returns a blocked result; 1.0.0 refused it as an unknown field.
- A malformed document type, check type, field name or document id is refused with a code. The input schema of 1.0.0 admits some of these, and its producer then raises `TypeError`.
- A shipment date whose presentation period would end after 9999-12-31 is shown as read, with status `review_required` and reason `presentation_period_end_out_of_range`. 1.0.0 raises `OverflowError`.
- The input schema now describes the nested rule inputs, not only their outer type.

Every other draft is the 1.0.0 one, apart from the versions and the input digest. No document is approved by this check, and the examples are synthetic.
