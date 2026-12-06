# GF-M11 grounding and GF-M13 extraction follow-up

## GF-M11 candidate

`gefi_quant.tm_explainer.explain_alert_attributed` is the separate `tm-explainer-attribution-1.0.0` candidate. It normalizes the tested English long-form dates and checks date/amount ownership for bounded clauses led by an exact transaction ID with direct citation. A missing-evidence statement in one clause no longer excuses an unsupported evidence claim in another. The synthetic tests include swapped amounts and dates even when both transactions are named and cited, and a control with correct values. Legacy checker results and the original blinded evaluations are preserved. The new candidate has no independently blinded generalization or analyst validation. Paraphrase, indirect reference and ambiguous clause attribution still require review.

## GF-M13 confidence and actual OCR probe

`gefi_quant.trade_doc_bundle.check_bundle_with_extraction_confidence` is the separate `trade-doc-bundle-confidence-1.0.0` candidate. Each field has a decimal extraction confidence in [0,1] or explicit null, and the caller supplies the threshold. Low or missing confidence requires review and cannot pass the party comparison. The input page and bounding box are preserved. Page-ownership checks and manual export requirements still apply. This candidate consumes extraction inputs. It does not change the archived caller-supplied corpus results.

The [separate OCR probe](results/gfm13-synthetic-ocr-probe/attempt-1.json) ran Tesseract 5.5.0 and ImageMagick on the [fixed protocol](protocols/gfm13-synthetic-ocr-probe-v1.json), committed at `94c33cbd` before code or measurement. Five of twelve synthetic single-field crops were exact accepted, seven abstained, and none was wrong accepted. The report preserves per-document-type results, engine text, word boxes, confidences and measured processing wall time. The four erased controls abstained. The probe starts at known field crops and does not measure document layout detection, full-page OCR, operational accuracy or reviewer load. Use the existing authoritative reviewer workflow for product decisions.

Bounded PR tests ran 41 transaction-monitoring and 43 trade-document checks with Python 3.12.14. Run from `platform/` with `PYTHONPATH=services/quant-engine` using unittest patterns `test_tm*.py` and `test_trade_doc*.py`. The crop runner `evaluation/gfm13_ocr_probe.py` uses explicitly selected font and language data and writes a fresh result per invocation.

## GF-M11 bounded claim review

`gefi_quant.tm_claim_review.explain_alert_with_claim_review` is the separate
`tm-explainer-claim-review-1.0.0` candidate. It retains the attributed date
and amount checks. For its supported sentence forms, it checks a pair's
counterparties against both exact cited transactions and compares a claimed
threshold decision with the rule result recomputed on admitted evidence.
Missing or masked parties, aggregate relationship claims and claims about
historical rule firing require manual review.

The candidate also routes hedged crime or mule characterizations, proposals
to close an alert, and descriptions or source-of-funds language used as
unsupported substantiation to review. It preserves analyst authority and
the unsupported submission state. Some patterns are intentionally routed to
review when their meaning or evidence falls outside the small checked grammar.

The four new tests use invented development cases. They cover valid controls
and rejected claims, including an unsupported assertion followed by a
question, without scoring the original blinded set against this candidate.
That set and its outcomes remain frozen. An independently authored and
preregistered fresh holdout, qualified analysts, and authorized runtime
and review presentation are required for broader acceptance.
