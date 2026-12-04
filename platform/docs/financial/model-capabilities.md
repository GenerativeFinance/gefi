# Project model registry and exact cash capability

The project registry uses the same bearer token and scoped membership as
[cash runs](cash-api.md). Responses carry `Cache-Control: private, no-store`.

- `GET /v1/projects/:projectId/model-registry` returns the 92 catalogue definitions and versions visible to the current project. Use `?definitionId=...` to narrow the response.
- `GET /v1/projects/:projectId/model-registry/:versionId` returns the admitted version, its bound evidence identities and approved source provenance when present. Treat `exactCash.status: "available"` with profile `deterministic_calendar_cash` as availability for the exact cash component. Obtain the corresponding current scenario and run inputs from cash discovery.
- Add `?definitionId=...&capability=deterministic` to request a full catalogue capability. Catalogue availability and component readiness are separate response fields. Full-model availability requires an active project activation (below).

A bound version independently checks each referenced result's tenant, project,
manifest, model definition/version, engine, source and environment. The cash
component additionally requires a match to the configured pinned producer and
an admissible current scenario. Missing producer configuration, current
rights, or an applicable scenario yields a blocked capability. Treat a scoped
404 as unavailable for that caller.

## Project activation of an admitted capability

A passed catalogue experiment does not make a capability available by
itself. An owner or admin with the project permission `models:activate`
(plus `models:read` and `evidence:read`) records an activation for one
version and one capability. Migration 0019 adds `models:activate`. The
operator provisions it like the other project permissions.

| Route | Who | Result |
|---|---|---|
| `POST /v1/projects/:projectId/model-registry/:versionId/activations` | owner/admin with `models:activate`; `Idempotency-Key` required | `201` with the activation view. Repeating the same key and body returns it again; a changed body returns `409 idempotency_conflict`. A second active activation of the same capability returns `409 activation_exists`. |
| `POST …/activations/:activationId/revocations` | same | `200` with `status: "revoked"`. Revocation is permanent; a new decision creates a new activation. |
| `GET /v1/projects/:projectId/model-registry/:versionId` | `models:read` | Adds `activations[]`, each re-evaluated on read. |
| `GET /v1/projects/:projectId/model-registry` | `models:read` | Each definition keeps the shared catalogue `availability` and adds `projectAvailability` and `activeCapabilities`. Adds `activations[]` (active only). |

Request body: `{ capability, experimentResultId, permittedUse[1..8], limitations[0..16], reason }`.

The policy accepts a result only if all of these hold. Otherwise it returns
`409 activation_evidence_rejected` with a `reason`.

- The capability is not `genuine_proof` or `federation` (`capability_not_activatable`). The version lists it (`unsupported_capability`).
- The result was admitted with this version: it is in `acceptedEvidenceIds` (`evidence_not_admitted_with_version`). Newer evidence needs a new version.
- The result is the definition's own catalogue experiment (for the runway tracker, `GF-M38`) in the same tenant and project (`catalogue_experiment_mismatch`).
- No later result of the same plan exists, including a failed retry descending from the attempt (`superseded_by_later_attempt`).
- The result passed. Its criteria digest matches the frozen plan, and re-evaluating the plan's criteria against the recorded metrics passes (`experiment_not_passed`).
- The manifest binds this definition, version, engine, environment, source revision and source digest (`experiment_version_binding_mismatch`). The result's configuration digest matches the manifest parameters (`experiment_input_mismatch`).
- A receipt from the same attempt and manifest exists for every artifact role the plan requires (`experiment_outputs_unavailable`).

The stored `record` preserves the provenance of the adopted version:

- definition, experiment id and version, and capability;
- model version id, tag, engine, configuration and environment identities;
- source revision, source digest and environment digest;
- manifest, attempt and result ids;
- `inputDigest` (configuration digest) and the output receipts with artifact digests;
- `evidenceDigest` and `criteriaDigest`;
- the outcome with metrics, `permittedUse` and `limitations`;
- `proof: { capability: "unsupported", status }`.

`recordDigest` covers the whole record.

Every read re-runs the policy. An activation shows `status: "active"`,
`"revoked"` or `"blocked"` with a `reason`. A superseding retry, a missing
receipt or a record that no longer matches the evidence makes it blocked without
rewriting history. Capability queries are `available` only for the version
that holds an active activation, and the response includes `activationId`
and the `record`. The `record`, approver and revoker identities, and reasons
are returned only to callers who also hold `evidence:read`, matching the
experiment evidence routes. Without it, a caller sees `activationId`,
`capability`, `status`, `reason`, `recordDigest` and `createdAt`. A definition is `projectAvailability: "implemented"` while
any of its project versions is active. The shared `catalogue.v1.json` entry is
unchanged. Activation and revocation rows are append-only. PostgreSQL
triggers reject:

- a version or result outside the project and definition;
- a result that did not pass;
- a manifest bound to another version;
- a capability the version does not list;
- any record that claims proof support.

Session 02's admitted catalogue evidence must therefore use manifests whose
`modelVersionId` names the registry version and whose `engine` is the model
producer, for example `gefi_quant/runway.py` for GF-M38. A manifest
whose engine is only the experiment runner cannot activate a model version. The financial tier exports each admitted experiment in that form; see
[GF-M admission bundles](gfm-admission-bundles.md) for retrieval and project import.
