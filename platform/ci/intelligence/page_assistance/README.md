# Page assistance contract (INT-10, #1602)

This package defines what a qualified financial model page may show from GeFi's general financial AI, or from one of the
five specialists in `../specialists/`. Nothing here runs a model, calls a tool or changes a record. No model has a measured
qualification today, so every real answer abstains with `route_refused`.

## The exchange

A page sends a request of `gefi.intel.page-assistance-request.v1`:

| Field | Meaning |
| --- | --- |
| `experiment_id` | The catalogue model, such as `GF-M49` |
| `version_id`, `declaration_sha256` | The exact version the page shows |
| `answerer` | `general-financial` or one specialist role: `corporate-finance`, `quant-research`, `portfolio-risk`, `financial-data`, `federation-platform` |
| `question_sha256` | The question's digest. The text is not part of the contract. |

The answering runtime returns `claims`, the specialist `receipts` it relied on and a `usage` record. Each claim has text, its
`citations` (knowledge candidate identity and digest) and its `figures`. A figure names a receipt, a path into that receipt's
result, and the value. Claim text writes each number as a `{name}` placeholder for one of its figures. Other digits in the
text are refused, so the page shows no number that has not been validated.

The trusted caller supplies the rest. Request and answer content cannot change any of it:

- `PageGrant`: the source revision, the qualified pages with the answerers allowed on each, the granted models, the
  specialist policy digest, the budget, and the knowledge trust keys.
- `model` and `route`: the answering model, and what `local_runtime.registry.Registry.route_decision` returned for it.
- `Knowledge`: the signed generation, its member bytes and the signed revocations feed.

## When it answers

`respond` returns `gefi.intel.page-assistance-response.v1` with status `answered` only when all of these hold:

| Requirement | Abstention reason |
| --- | --- |
| The page is a qualified version the caller lists | `page_not_qualified`, `page_version_differs` |
| This answerer may speak on that page | `answerer_not_permitted`, `answerer_unknown` |
| The model is granted, and the registry routes it | `model_not_granted`, `route_refused:<registry reasons>` |
| The generation verifies and has not been revoked | `knowledge_unverified:<code>`, `knowledge_generation_revoked` |
| Every claim cites a candidate in that generation that has not been revoked | `citation_missing`, `citation_unknown`, `citation_revoked` |
| Every receipt is unaltered and completed, under the granted policy and revision | `receipt_altered`, `receipt_policy_differs`, `receipt_revision_differs`, `receipt_not_completed:<reason>` |
| A specialist uses only its own role's tools (the general AI may use any granted tool) | `receipt_tool_outside_answerer` |
| Every figure equals the value at its path in a usable receipt | `figure_unvalidated` |
| Text holds no number of its own, and its placeholders match its figures | `number_without_figure`, `figure_placeholders_differ` |
| Usage is an `InferenceBudget` record under the granted limits | `budget_exhausted:<dimension>`, `usage_not_under_granted_budget`, `usage_record_invalid` |

Otherwise it abstains, names every reason, withholds the claims and escalates to `model-page-owner`. Malformed content
gives `answer_malformed`. Every response records the request digest, the model, the knowledge generation identity, the
policy digest, the receipt digests and the usage. It also carries a `response_digest`. `authority` is always
`advisory_synthetic`. An answer is never an approval, and it does not mean the claims are financially correct beyond what
the cited receipts computed.

## Limits

- There is no API route, no product page and no model. A product integration needs its own issue, with identity and
  authorization from the API.
- Which pages are qualified, and which answerers each page allows, is the caller's decision. Catalogue qualification is not
  decided here.
- The question text, answer prose quality and citation relevance are not checked. A citation is only checked to exist
  in the verified, unrevoked generation.
- The figure check confirms a value came from a receipt. It does not confirm the claim describes that value correctly.

Run from `platform/ci`:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=. python3 -m unittest tests.test_intelligence_page_assistance -v
```

Reverting the change removes the package and its test. Nothing else imports it.
