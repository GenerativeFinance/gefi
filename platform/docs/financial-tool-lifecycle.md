# Financial tool lifecycle — s01 / Refs #66

This branch is stacked on #63 to keep the shared schema migration sequence linear.
It preserves Session 03's calculation engine and the current shared calculation
schema. Numerical/unit policy acceptance still depends on #65. It does not close
#66 or claim a new shared model/run/result contract or deployed OAuth integration.

## Operations and permissions

`tool-routes.ts` is a feature-route module registered by canonical API composition.
All references use the authenticated tenant repository and server-side principal.
The outer route allowlist, current membership and per-action checks apply before
execution. No retrieved text, proposed role, tenant header or model-generated action
can change authority. Public tool names are a closed enum; external action/payment
names are not supported.

All tool requests have operation-specific runtime schemas. Missing/non-finite
numeric inputs, numeric coercions, duplicate assumptions, unknown authority/action
fields and excessive lists are rejected. A successful result cannot contain
NaN/Infinity. Read-only evaluations use the existing deterministic engine and label
their basis as request arguments at the current model version; they are not an
accepted mutation or a newly introduced run/evidence contract.

The pure `@gefi/ai-tools` evaluator returns create/add results as explicitly
unapplied proposals. It cannot claim an export without a store. The canonical
repository-backed route supplies the actual lifecycle and artifact store described
below; library evaluation by itself is not application.

## Durable propose → review → apply/cancel

POST `/v1/ai/tools/create_model` or `/v1/ai/tools/add_assumption` accepts that tool's
arguments. Authenticated mutation proposals require `Idempotency-Key` (1–128 ASCII
letters/digits/colon/underscore/hyphen). Optional `X-GeFi-Tool-Source` is bounded,
stored as untrusted provenance text and never executed. Repeating the same scoped
key/input returns the original proposal; conflicting input returns 409.

The response is a persisted change with `state=proposed`, frozen arguments/input
hash, source, proposing actor and expected model version. It has **not** changed
the model. GET `/v1/ai/changes/:id` retrieves a permitted tenant change.

POST `/v1/ai/changes/:id/review` requires an independent owner/admin and
`{ "decision": "approve" | "reject", "reason": "..." }`. The proposer cannot
approve their own request. Rejected changes become cancelled; review actor/reason
are retained. POST `.../:id/apply` requires the proposer or an owner/admin, an
approved change, a still-authorized reviewer, unchanged expected version and the
same current operation contract. A schema/role/version change requires a new
review, not reinterpretation of earlier approval. Applied retries return the
original stored result without another model/version/artifact/application.

POST `.../:id/cancel` requires a reason and the proposer or owner/admin. Cancellation
is persisted without applying the change; it cannot rewrite the review reason or
cancel an already applied mutation. Every accepted transition has immutable
actor/time/source/version audit evidence. Rejected AI requests are logged in a
separate post-rollback transaction with status/route/resource policy only, never
credential or financial request bodies. Failure to write rejection telemetry is
reported to runtime logs; it does not turn a failed mutation into success.

Apply and its model/assumption update, version snapshot, result and audit event
commit in one tenant transaction. Assumption changes maintain one current row per
model/scenario/key and preserve earlier accepted values in immutable version
snapshots. New models stay draft: a tool-change review is not model qualification,
proof approval, deployment permission or live trading authority.

## Real JSON artifacts

POST `/v1/ai/tools/export_model` with `{ "modelId": "...", "format": "json" }`
creates immutable UTF-8 JSON bytes in PostgreSQL before returning a successful
receipt. It includes current owned model/scenario/assumption/calculation data.
Repeating an unchanged export returns the same content receipt. The result contains
an authenticated relative URI `/v1/artifacts/:id`, SHA-256, byte length, media type
and model version. GET that URI rechecks membership/tenant access and returns the
actual stored bytes with private/no-store caching, digest metadata and nosniff.
Cross-tenant lookup is 404. PostgreSQL checks the digest against stored bytes and
refuses mutation of an artifact. Version history uses the same real byte store.

Parquet is explicitly unsupported until a real encoder/storage contract is added;
no R2 URI or fabricated receipt is returned. JSON's internal export envelope is
`gefi.financial-export.v1`, proposed for integration with Session 02's authoritative
manifest/result work. It is not a new native proof serialization.

AI bodies are limited to 256 KiB, strings/lists are bounded by the operation
schemas, sensitivity lists to 101 entries, and stored artifacts to 4 MiB. This is
not a global tenant storage/quota or background-job cancellation system. The
foundation repository still loads its tenant control-plane working set; pagination,
retention and subscription resource policy remain separate integration work.

## Migration/recovery implications

Apply #59 0000–0002, #58 0003, #63 0004, then this branch's 0005. The new migration
adds tool changes and actual artifact bytes, model/tenant ownership constraints,
state/history/digest checks and current-assumption uniqueness. Existing duplicate
legacy assumption rows require audited reconciliation; the migration does not
silently delete history. Confirm the current-assumption/financial time semantics
with #65 before production rollout. Back up all tables and the migration journal.

The recovery gate dumps/restores a separate tool fixture after PostgreSQL restart
and compares every tenant row, proposal/review/version and exact artifact byte
hash. JSON artifacts are in that backup; older external R2 proof/masked-byte URIs
still require independent object-store recovery. No genuine proof, OAuth/private
bridge deployment, approved financial policy or production restore SLA is claimed.
