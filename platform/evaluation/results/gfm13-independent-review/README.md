# GF-M13 independent synthetic review pack

This pack evaluates the deterministic draft from `trade-document-review-1.0.0` at exact [#773 head](https://github.com/GenerativeFinance/gefi/commit/ce6e695a82ad16848959902721834ce7b626830f). It uses an invented ceramic-lantern shipment with synthetic OCR observations. Page fingerprints stand in for submitted source identities. No image bytes, private records, trained model, or representative holdout enter the pack.

The [protocol and population](../../protocols/gfm13-independent-review-v1.json), [synthetic inputs](../../fixtures/gfm13-independent-review-v1.json), and [hand-authored labels](../../fixtures/gfm13-independent-review-v1-labels.json) were committed at `c788c80b30f2ab1b6f05e4ccebffaecd1fd89995` before scoring. The evaluator receives only inputs for model execution and scores the returned draft separately. The original supplied-field corpus and native OCR attempts remain under their original identities.

## Observed results

- The equal-unit control reconciled 2.50 MT and 2,500 KG. The literal quantity baseline flagged that equivalent pair.
- Both count-preserving page defects reached review with the exact page positions and cross-document owners. The page-count baseline missed both.
- A declared Cyrillic alias produced a transliteration match with a versioned table citation and remained in review.
- The 2,485 KG manifest conflicted with two separate declared 2,500 KG sources. Both discrepancy records retained the normalized values, configured rule citation, and original field links.
- In the simulated degraded extraction, an altered invoice amount at confidence 0.42 and a bill quantity without a box were withheld. The draft kept the low-confidence location and recorded the missing-box location as unresolved. Every handoff remained a draft with export approval unrecorded.

[Attempt 1](attempt-1.json) passed all ten exact criteria. It recorded 13/13 coordinates, 24/24 rule states, eight required abstentions, two of two labeled discrepancies, and zero false discrepancy flags across 22 other labeled rules. Eleven of 78 declared field slots were sent to review. These are routing observations on the invented shipment variants. Qualified reviewer disposition, OCR accuracy, OCR latency, and performance on representative documents remain unmeasured. First-attempt median composition time was 1,372,854 ns on CPython 3.12.14 with Darwin arm64. The full GF-M13 experiment remains `not_run` for this candidate.

The SHA-256 of `attempt-1.json` is `886a461b1c776c8710c458341d8ea381ec8e96d633eee64a3a4b4f88304acb43`. Every case includes its input and complete canonical draft digest alongside the actual scored values and evidence references. The scorer used for Attempt 1 has SHA-256 `99aa079a6031fc938393f381871c80a6cdfd71780c308cf26c1f7e1fff45960a`.

## Reproduction

From repository root:

```sh
python platform/evaluation/gfm13_independent_review.py
python -m unittest discover -s platform/evaluation/tests -p 'test_gfm13*.py'
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_trade_doc*.py'
```

The existing evaluation test discovery collects the pack. A regression test mutates a draft to verify that the scorer rejects a substituted coordinate, a hidden discrepancy, and an invented approval. The replay test checks the retained observations and excludes measured runtime.

#126 still needs permitted representative documents with separately adjudicated labels and qualified reviewer decisions. Authorized activation, durable result and retry admission, and the integrated UI review and export gates remain with their owners.
