# GF-M13 exact draft annotation readback

This check reuses the [#773 composed review](https://github.com/GenerativeFinance/gefi/pull/773) at `ce6e695a82ad16848959902721834ce7b626830f` and the [#818 frozen synthetic inputs and independent labels](https://github.com/GenerativeFinance/gefi/pull/818) at `314aac1d51932bc7d5eb11a98810a276aaffb8cb`. It uses three existing cases and validates the regenerated draft bytes against the digests of the retained #818 attempt. It never runs or rewrites the study attempt, changes discrepancy labels, or invokes OCR.

## Observed on reopen

| Existing case | What survived a fresh reader process |
| --- | --- |
| Equivalent units | The bill of lading quantity reopened with the declared document artifact and page SHA-256, received and manifest page 2, exact box `[0.39000000, 0.67000000, 0.78000000, 0.73000000]`, and status `eligible_for_reconciliation`. |
| Swapped bill pages | The case supersedes the expected page position in its received order. Its citation retained received page 1 and manifest page 2, the exact box, the new case's declared artifact and page hashes, and `review_required`. The clean case's hashes do not match this case. Substituting the reordered draft under the clean filename was rejected before readback. The two synthetic cases provide a version-substitution check and do not contain a durable succession event. |
| Simulated degraded extraction | The bill quantity stayed `review_required`, received page 2, with `value_box_unavailable`. The reopened draft supplied no citation or inferred coordinates. |

All three reopened as `trade-document-review-1.0.0` drafts with `exportApproval: not_recorded`. The declared document hash is the available fixture identity. An authorized, immutable document version ID is outside the current draft contract. Two fresh readback processes produced byte-identical [observations](observed.json), SHA-256 `5aa42abdbb7b9a6299815e73af6c48e44cbca125394b5dc0ee77f99ab7295199`.

## Existing flow and missing binding

Current main and the tested dependency have no mounted GF-M13 review reader or decision route. The private #773 adapter can prepare source-bound bytes after checking source rights. It supplies no admitted attempt/receipt or persisted reviewer decision. Automated field status in the draft cannot provide independent approval, and the fixtures contain no human decision to reopen. Browser reload, owner-backed document supersession, and decision/export verification require an authorized durable run and review reader that return the exact source document version, page and box binding, draft or artifact receipt, and independent reviewer decision identity and status under current rights.

Permitted representative pages, independent OCR/layout/entity labels, and qualified reviewer outcomes remain separate acceptance gates. The existing synthetic experiment and historical OCR evidence keep their original scope.

## Reproduce

In a disposable checkout of this branch, compose the exact pending dependency. The merge is for local testing.

```sh
git fetch origin refs/pull/818/head
git merge --no-commit --no-ff 314aac1d51932bc7d5eb11a98810a276aaffb8cb
export PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/evaluation:platform/services/quant-engine
scratch=$(mktemp -d)
python3 -m gfm13_annotation_readback prepare "$scratch"
python3 -m gfm13_annotation_readback readback "$scratch" | \
  cmp - platform/docs/financial/evidence/gfm13-annotation-readback/observed.json
python3 -m unittest discover -s platform/evaluation/tests -p 'test_gfm13*.py'
python3 -m unittest discover -s platform/services/quant-engine/tests -p 'test_trade_doc*.py'
(cd platform/apps/api && GEFI_TEST_PYTHON="$(command -v python3)" pnpm exec vitest run src/trade-document-review.test.ts)
git merge --abort
```

Observed with main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`, readback implementation `429624b2`, and exact #818. All 10 evaluation, 65 quant and nine private API adapter tests passed. The readback process also rejected substitution with “saved draft bytes do not match the retained attempt.” No browser review or human decision was available for this check.
