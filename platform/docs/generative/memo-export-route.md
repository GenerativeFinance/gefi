# Memo export route conformance — #189

Scope: existing `POST /v1/generative/drafts/:id/exports`, recipient authorization,
selected-revision download identity, draft/approval separation, corrected sources
and superseded revisions. No provider, quality scoring, producer, database or
migration work. #833 stays separate: exact head
`5f7f3f5e2e937481014aa98071cc674dea6e7995`; #702's owning-project guard is on main
at `9ae9f0eabd57372fc567bdcbe033761934974dd6`.

This is deterministic route-contract conformance, not a quantitative holdout,
professional review or GF-M77 quality evaluation. The fixtures use existing
`sourceBundle` admission primitives, fictional GitHub subjects, an explicitly
scoped in-memory test repository and a citation-only fixture planner. Source
values 12 and corrected 14 are authored test inputs, not observed financial data.
No original evaluation protocol, study outcome or receipt is altered.

## Fixed contract expectations

- Successful JSON download names the selected draft ID/digest, tenant, project,
  model and **currently checked recipient subject**. No implicit latest-revision
  substitution. The exact response bytes have an independent SHA-256 header;
  that hash differs in purpose from the retained draft-body digest.
- Draft export remains `draft`/`DRAFT`; approved-only export refuses it. Actual
  independent synthetic review is required before a fixture becomes reviewed.
  Review does not establish a final credit/committee or provider-quality approval.
- A revised child is a distinct draft and never inherits parent approval.
  A reviewed parent retains its exact per-revision approval and original content,
  while the export explicitly lists child revisions and `superseded` state. A leaf
  reports `no_recorded_successor`, not an assertion of globally latest/current
  model output. It
  may be retrieved as history only while its sources remain currently authorized
  and unchanged. This is not a claim that the superseded revision is current.
- Corrected source bytes invalidate the old export. Regeneration binds corrected
  source identities, creates a new draft and leaves old bytes/review rows intact.
- Caller and recipient grants are checked independently. Disabled recipient,
  lost recipient project access, revoked source rights and wrong model project
  cannot yield an attachment or financial source content. Scope denial is 403,
  not a transient-backend 503.
- Missing backend is 503 with no attachment. Missing planner records a blocked
  attempt, no draft and no manufactured approval; exporting does not invoke it.

The tests use the full `createApp` route middleware, trusted **test** identity
adapter, actual grounding/source verification and normal service transactions. A separate composed case downloads through an
actual loopback Node HTTP API and the existing web control-proxy function.
They do not claim real GitHub authentication, PostgreSQL durability, deployed
transport, an authorized deployed provider, PDF/DOCX rendering, or a complete
workspace/browser journey. JSON is the supported artifact format for this slice.
Recipient metadata records the export-time authorization check, not continuing
access control over bytes after download; distribution remains `not_performed`.

## Replay

From the repository root:

```sh
pnpm --dir platform/apps/api test src/generative/memo-export-route.test.ts
pnpm --dir platform/apps/api test src/generative
pnpm --dir platform/apps/api typecheck
```

Test populations are fixed conformance cases, not a new language-quality score.
The initial regression and final results are retained with their source revisions.
Loopback permission is required for the composed HTTP case and existing HTTP API
tests; a denied listener is a failed gate, never silently skipped.

## Remaining acceptance gates

#189 stays open. The owner must configure an approved planner identity/permitted
corpus, authorize source admission and production runtime, validate the durable
boundary and shared result admission, and connect the selected-revision artifact
through the supported workspace consumer. The bounded control-proxy correction preserves
  an attachment filename only for the successful selected-draft export with JSON
  media type and valid byte-digest metadata. A complete browser workspace journey
  is unverified and remains product-owner integration work. Independent permitted document quality,
professional-review measurements, threshold-stack adoption and broader scheduled
validation remain outside this assignment. JSON attachment support does not
complete the catalogue's requested DOCX/PDF export formats.
