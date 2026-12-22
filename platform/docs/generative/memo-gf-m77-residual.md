# GF-M77 credit memo: residual state after PR #888 (#189)

Scope: a read-only reference readback of the export evidence that
[PR #888](https://github.com/GenerativeFinance/gefi/pull/888) retained, and the
list of #189 gaps with their decision owners. Producers, the generative service,
routes, the web proxy, the protocols and the retained evidence are unchanged.
Base: `origin/main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`.

**No generated memo text, credit judgment, committee recommendation or measured
reviewer correction rate exists.** Every retained artifact records
`draft.languageGeneration: "not_run"`, `specific.judgment:
"professional_review_required"` and `distribution: "not_performed"`. The source
values 12 and 14 are authored synthetic test inputs, not observed financial data.

## What this slice proves

[`memo-export-evidence-readback.test.ts`](../../apps/api/src/generative/memo-export-evidence-readback.test.ts)
reads [`evidence/memo-export-route-2026-12-08/`](evidence/memo-export-route-2026-12-08/verification.json)
back from the committed files. It writes nothing. Every check is exact equality,
with no tolerance and no skip. The expected status and error code for each file
come from the capture order of `memo-export-route.test.ts` at source revision
`3f44d1a7`, where each `download` call wrote the next numbered file.

| Check | Observation |
| --- | --- |
| Index and file set | `downloads.json` lists exactly the 20 retained files, and the directory holds nothing else. |
| Tallies | 9 × 200, 7 × 403, 3 × 409, 1 × 503 of 20 equal `verification.json` `downloadResponses`, including `composedHttpProxySha256` recomputed from `http-proxy-download-200.json`. |
| Artifact hashes | All 31 entries of `verification.json` `artifacts` match their retained SHA-256 and byte length. |
| Byte identity (200) | `x-content-sha256` and the ETag `"sha256-<hash>"` equal the hash of the retained body. The attachment filename is `gefi-document-<id>-<digest>.json` for that body's own draft id and digest. |
| Review separation | Draft exports carry `draft`/`DRAFT`. The one approved export (`export-04`, a superseded parent) carries `approved`/`REVIEWED` outside, and its inner `draft.watermark` stays `DRAFT`. No draft export carries `REVIEWED`. |
| Scope and lineage | `exportScope` names tenant, project, model and the checked recipient (`github\|1402` only for `export-19`). `revision.state` is `superseded` only for `export-04`, whose child `export-05` points back to it and stays an unapproved draft. |
| Adverse risks | Every 200 artifact keeps the 5 critical covenant facts (`deal_file`, `financials`, `risk`, `template`, `valuation`), each `value "1"`, unit `breach`, qualifier `adverse`, and lists the same 5 in `specific.criticalRisks`. `approvalBlockedReasons` is empty and `reconciliation` is `engine_reconciled`. |
| Cited figure | Exactly one cash fact cites `financials/cash` as `USD`, basis `historical`: `"12"`, or `"14"` for the corrected-source regeneration `export-08`, which is bound to a different financials artifact digest than every other export. |
| Receipt binding | Within each artifact, all facts of one source share one run, result, receipt and artifact digest, and the result and receipt ids embed that digest. |
| Refusals | Each non-200 body is exactly `{"error":"<code>"}`, with no attachment, byte-hash or ETag header and no draft, facts, scope or cited value. |

Two of the six `sourceFiles` hashes in `verification.json`
(`apps/web/src/lib/control-proxy.ts` and `docs/generative/memo-export-route.md`)
no longer match current `main` because those files were edited after source
revision `3f44d1a7`. They describe the source at capture time, so this readback
does not assert them against the working tree.

## Readback commands

From the repository root:

```sh
pnpm --dir platform/apps/api test src/generative/memo-export-evidence-readback.test.ts
pnpm --dir platform/apps/api test src/generative
pnpm --dir platform/apps/api typecheck
```

Recorded local results on base `7ea8ec55` plus this change (Node 22.23.5, pnpm
10.33.3, Vitest 4.1.12):

- focused readback: 1 file, 92 tests passed, 0 skipped;
- `src/generative`: 12 files, 177 tests passed, 0 skipped. The composed
  HTTP/proxy case in `memo-export-route.test.ts` needs the web package's
  dependencies installed, because it imports `apps/web/src/lib/control-proxy.ts`;
- full API suite: 56 files passed and 1 skipped, 525 tests passed and 1 skipped.
  The skip is the existing optional Rust HTTP-service test, not part of this slice;
- `typecheck`: exit 0.

This is local evidence only. Hosted CI evidence needs an observed hosted run on
the PR head (S02 owns CI).

## #189 criteria after #888

| #189 criterion | State |
| --- | --- |
| Version declares schemas, units, horizon, rounding, missing values, permitted use and limitations | Partial. Producer declarations `credit-memo-facts-1.0.0` and the threshold projection `credit-memo-facts-1.1.0` (#1071) are on `main`. The catalogue entry `model-ic-credit-memo-generator` is still `planned`, with empty `inputSchema`/`outputSchema`. |
| Authorized runs preserve versions, datasets, provenance, environment and artifacts | Open. Only synthetic in-memory route fixtures and retained responses exist. No authorized workspace draft → review → export run with durable evidence has been read back. |
| GF-M77 checks exist as collected tests or registered experiments | Checked on the issue. GF-M77 v1 passed in the financial lane: 25/25 reference checks, 0 citation violations over 142 facts, 0 identity and covenant residuals, 0 omitted critical risks. That is deterministic grounding, not memo-language quality. |
| Every attempt emits the shared result envelope | Open. Generation attempts are stored records. Blocked provider attempts end as `model_provider_unavailable`. Shared result admission of attempts is not done. |
| PR-tier invariants, scheduled-tier statistics | Partial. Route, grounding and this readback run in the normal API suite. No scheduled memo-quality or provider evaluation exists. |
| UI availability, failure states and documentation | Partial. The proxy carries the selected-revision JSON attachment with exact bytes. The full browser workspace selection and download journey is unverified, and DOCX/PDF export is not implemented (JSON only). |

## Gaps and decision owners

| Gap | Decision owner | State |
| --- | --- | --- |
| Approved planner/provider identity, permitted corpus, and whether customer data may reach a language model | Repository owner with counsel, DEC-04 [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | Blocked. Until decided, attempts end `model_provider_unavailable` and no memo text is generated. |
| Professional, independent reviewer study, review scopes and independence, measured reviewer correction rate | Repository owner, DEC-05 [#1258](https://github.com/GenerativeFinance/gefi/issues/1258); then evaluation/reference admission to run the study | Blocked. The retained reviews are synthetic fixture reviews and claim no professional judgment. |
| Authorized workspace draft/review/export run, durable run evidence, bundle export | S06, [#82](https://github.com/GenerativeFinance/gefi/issues/82); real identity and production gate per DEC-03 [#1256](https://github.com/GenerativeFinance/gefi/issues/1256) | Blocked on S06. |
| Shared result-envelope admission of generation attempts | S13; [#73](https://github.com/GenerativeFinance/gefi/issues/73) closed on 6 December 2026, so it no longer tracks this gap | Open. No open issue for it is named here (not re-checked on 15 December 2026). |
| Catalogue schemas and registration for `credit-memo-facts-1.1.0` | S09; [#81](https://github.com/GenerativeFinance/gefi/issues/81) closed on 7 December 2026, so it no longer tracks this gap | Open. `catalogue.v1.json` is not edited here. No open issue for it is named here (not re-checked on 15 December 2026). |
| API adoption of the 1.1.0 threshold projection | API owner (S01) | Blocked. No API code references `credit_memo_thresholds`. Adopting it changes the shared generative service's behaviour and needs owner approval as a successor; 1.0.0 stays pinned. |
| Browser workspace selection and download journey | S12 | Open. |
| DOCX/PDF export formats requested by the catalogue | Product owner | Open. JSON is the only implemented format. |
| Hosted CI evidence for this slice | S02 | Not run here. No workflow was dispatched. |

## Handoff outside S15 scope

`platform/packages/db/tests/document-workflow-report.integration.ts`
(board/LP report, #190) still expects `503 grounding_or_policy_unavailable` for an
export to a recipient whose project grant was revoked. Since #888,
`apps/api/src/generative/service.ts` maps a failed recipient authorization to
`403 recipient_access_required`. That PostgreSQL- and Python-gated test may now
fail when run. It is not part of `pnpm --filter @gefi/db test:integration`
(whose configuration includes only `src/postgres.integration.ts`). It runs through
`vitest.document-workflow.config.ts` with `TEST_DOCUMENT_DATABASE_URL` and
`GEFI_DOCUMENT_PYTHON`, as recorded in
[`document-workflow-evidence.md`](document-workflow-evidence.md). It was not run in
this slice. Owner: the #190/document-workflow test owner, with S04 for the DB
integration lane. Confirm with an actual run before changing the expectation.
