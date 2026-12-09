# Disclosure revision and artifact lineage

Refs #192. Fixed conformance plan, registered before execution on 8 December 2026.
No new statistical/holdout or language-quality evaluation is performed.

Use current main's authenticated Hono `/v1/generative` routes, synthetic identity
verification and serialized in-memory repository adapter. Source financial facts
come from #584's unchanged approved-chain worked example (original comparative
USD400, corrected USD390, current USD500). Current fixture clock is fixed to
2026-12-08; requirements are synthetic, not an approved jurisdiction pack.

Expected checks (all required, no tolerances or skips):

1. Independent fixture review binds the exact saved draft ID/digest. Exported
   JSON binds that ID/digest, source receipts and period. Hash returned bytes
   separately: saved-draft digest is not the exported JSON hash.
2. Corrected immutable financial source produces a distinct draft/attempt;
   parentAttemptId links the retry, approval is not inherited. Retain the original
   saved body/digest/review/bytes. A same-source revision links parentDraftId and
   also requires a fresh review. Neither link establishes latest-approved status.
3. Corrected source substituted under the old locator blocks stale read/export.
   Requested recipient without current access and revoked reviewer fail closed.
4. Missing risk evidence blocks approval and approved-only export; an explicitly
   requested draft export remains DRAFT. Missing planner records a blocked attempt
   without a draft; missing backend returns503 with no downloadable package.
5. Inspect the actual export response and persisted record kinds: requested
   recipient is an authorization input, not evidence of a recorded destination.
   Distribution remains not_performed; no delivery receipt or durable export
   record is available. This precise S01 integration gap must remain visible.
6. Consumer accepts only the pinned public synthetic archive; invalid selection,
   missing/changed bytes and failed requests withhold content and download.
   Verify original/corrected/revised/held/unavailable cases at1440/1024/390,
   keyboard selection/disclosure/history and exact selected downloaded bytes.

Keep #795's failed omission study and both attempts, #584 declaration/worked case,
original GF-M80 and supersession studies, financial producer and shared review
contracts byte-identical. Do not change legal authorization or introduce delivery
records into review rows. #580's earlier reader merged into a historical stack,
not current main; this bounded reference is not a duplicate production reader.

## Remaining owners and gates

S01: accepted durable generated-artifact identity and destination/readback port,
current recipient/jurisdiction/source authorization, project model activation and
per-attempt failure/retry persistence. Current DB grounded_record_kind permits
only attempt/draft/review, not export/delivery. Pending #888 improves response
scope/HTTP artifact identity separately; neither a response nor local download
proves durable distribution. Do not infer a successful filing from REVIEWED.

Provider/review owners: #795 omitted-risk-section finding, approved provider and
rights-bound corpus, independent human/applicability/legal review. This slice does
not score redlines or establish professional approval. Hosted/deployed tenant
acceptance and assistive technology remain separate from local fixture checks.

## Executed scope and interpretation

Route: `/reports/disclosure-lineage`, linked from Reports. It reads only the
build-pinned public reference, not user/tenant files or a production API fallback.
The archived JSON includes actual authenticated Hono response bytes, immutable
saved records and fixture review events from the new normal-entry test. These
source bundles use synthetic manifest/result/receipt identities; they are not
activation/admission of a production disclosure model. The six presented states
are original-reviewed, corrected-draft, corrected-reviewed, citation-revision
DRAFT, held409 and unavailable503. The same-source revision adds a prior-filing
quote selection, not generated language.

Observed original/corrected comparative values are USD400/USD390; both current
net income values are USD500. The corrected source also retains the −USD10
restatement. Original draft, source receipt and review hashes remain attributable.
Corrected retry records parentAttemptId while parentDraftId is null; this is
reported as an attempt link, never invented as a draft-parent link. A citation
revision has an explicit parentDraftId. All fresh versions start unreviewed.
An outer REVIEWED response records fixture workflow status; its embedded draft
still says DRAFT, and neither label establishes production legal authorization.
The captured request's recipient was authorized at the fixture export boundary;
there is no durable destination or distribution receipt. Returning or downloading
a package is not delivery. Missing-risk approval is409 unresolved_evidence_gaps;
approved-only export is409 approved_revision_required. Denied/revoked recipients
currently return generic503 grounding_or_policy_unavailable with no package;
this error classification remains a separate API-owner correction.

Commands from repository root (use locked supported toolchains):

```sh
# New, unique output path: UUIDs/event timestamps differ per replay. Do not replace
# the pinned archive or earlier captures. Compare semantics and retained bindings.
GEFI_DISCLOSURE_LINEAGE_ARCHIVE=/tmp/new-disclosure-capture.json \
  pnpm --dir platform/apps/api exec vitest run src/generative/disclosure-lineage-route.test.ts
pnpm --dir platform/apps/api exec vitest run src/generative
pnpm --dir platform/apps/api typecheck
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/evaluation/tests -p test_disclosure_declaration.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/services/quant-engine/tests -p test_disclosure_facts.py -v
# Start the built app with GEFI_MODE=demo on 127.0.0.1:45692, then from apps/web:
WEB_TEST_SERVER_KIND='Local Chrome against Next production server; public reference only' \
WEB_TEST_URL=http://127.0.0.1:45692 WEB_TEST_EVIDENCE=/tmp/disclosure-browser \
CHROMIUM_EXECUTABLE_PATH=/path/to/chrome node scripts/disclosure-lineage-browser-check.mjs
```

Measured:321 web methods (6 new),53 grounded API methods (5 new),6 existing
#584 declaration methods and5 existing producer methods pass, zero skips/failures.
Web/API types, web lint and standard Next production build pass. One preexisting
unrelated lint warning remains in state-contrast-browser-check.mjs:109. Restricted
Google Fonts fetch failed first; the unchanged build succeeded with network access.
Initial browser selectors collided with shell details/Next's route announcer;
logs are retained and selectors were scoped to the actual disclosure elements.
The underlying assertions were retained.

Chrome against both local dev and production Next passed1440/1024/390: exact
selected package bytes/digest, original/correction/revision states, held/unavailable
withholding, keyboard form and disclosure, Back/Forward, unknown/repeated selection,
503 and substituted archive recovery, Reports navigation, zero page overflow/errors.
Native select popup and screen-reader acceptance remain unexecuted. This is a
component + local browser topology, not PostgreSQL persistence, real identity,
private tenant, hosted preview, provider or delivery acceptance.

The original #584 declaration, worked example, financial producer and all GF-M80
frozen protocols/receipts remain unchanged. #795 at1212f6b1 remains a separate open
PR with its failed omitted-risk-section result and retained attempts; no redline
scoring, source-policy, legal approval, shared serializer, API/service, DB or CI
implementation is changed here. #888's response scope/header improvement is kept
separate. Clean read-only merge simulations preserve #888 and #804; the Reports
entry is placed after ReportBuilder to avoid #804's insertion before ReportReopen.
No merge was performed.

Criterion disposition: this delivers reference-reader availability/failure and
version/review/artifact attribution checks only. Full model declaration/activation,
authorized runs/shared envelopes, durable attempts/retry/destination records,
production jurisdiction grants, provider/corpus/omission/human/applicability work,
CI promotion and deployed browser/assistive acceptance remain. Keep #192 open.
Exact source/test revisions, source hashes, actual counts, screenshots and retained
failures are in `evidence/disclosure-lineage-2026-12-08/verification.json`.
