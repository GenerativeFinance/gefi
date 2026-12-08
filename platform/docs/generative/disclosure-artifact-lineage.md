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
