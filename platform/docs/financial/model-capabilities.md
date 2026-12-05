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

## Producer version IDs and adopting financial-tier evidence (#81, #113)

**ID mapping.** GF-M catalogue admission (`ci/gfm-experiment-admission.mts`) measures one producer version and names it in
the manifest:

| Manifest field | GF-M38 value |
|---|---|
| `parameters.producer.version` | `runway-1.0.0`, from the study's admitted reference plan |
| `modelVersionId` | `runway-1_0_0` (`producerVersionId`: dots become `_`, because domain ids allow only `[A-Za-z0-9_-]`) |
| `engine` | `gefi_quant-runway`, the sha256 and length of `services/quant-engine/gefi_quant/runway.py` |

A registry version accepts such evidence only when its `id` is the manifest's `modelVersionId`, its `version` tag is
`parameters.producer.version`, and its `engine` and `environment` digests are the manifest's. The tag check applies
both when a version is appended (`model_version_evidence_unavailable`) and on every activation read
(`experiment_version_binding_mismatch`). The id, the tag and the engine bytes therefore name the same producer version.
Because tags are unique per project and definition, no other row can claim that evidence.

**Existing registry IDs.** Registry rows are immutable and are never renamed. A version appended under another id
(for example `runway-v1` in the fixtures) keeps its own evidence and any cash-component binding. It can never accept
GF-M catalogue evidence, because that evidence names `runway-1_0_0`. If a project already holds tag `runway-1.0.0`
under another id, it cannot add `runway-1_0_0`. Adopt the evidence into a project that has no such row, or adopt the
next producer version. No deployed registry rows exist: production startup is blocked and there is no append route.

**Adoption.** The financial tier admits GF-M results in its own synthetic scope (`synthetic/financial-conformance`).
`adoptCatalogueEvidence` (`apps/api/src/catalogue-evidence-adoption.ts`) is the operator step that takes one admitted
result into a project. Its inputs are the tier's manifest and result publication from `summary.json`
(`gfmExperiments[]`), the admitted report bytes (`gfm-experiment-GF-M38.json`), and the producer bytes from the
checkout being bound. Before any write it re-verifies all of the following:

- the manifest digest;
- the catalogue scope, experiment and numerical semantics;
- the producer version;
- the configuration digest over the parameters;
- the environment and source identity;
- the engine against the producer bytes;
- the report digest against the published artifact;
- the report's experiment, definition, status and metrics against the publication.

Only the scope changes. The same manifest body, plan criteria, attempt, report receipt, metrics, states and
limitations are admitted again through the PostgreSQL repositories, which apply every ordinary project check.
Activation then proceeds through the routes above.

`packages/db/tests/cash-runs.test.ts` exercises this on PostgreSQL 17, live and after a `pg_dump` restore:

- adoption and activation in a disposable authorized project;
- a second project whose member lacks `models:activate` (`403 model_activation_permission_required`);
- a second activation while one is active (`409 activation_exists`);
- revocation and renewal;
- a failed retry of the same plan, which blocks the activation with `superseded_by_later_attempt` and refuses a new one;
- refused substitutions of the report, producer or metrics;
- refused legacy-id and wrong-tag versions.

By default the test runs the tier's own `admitGfmExperiments` over every registered protocol. With
`TEST_GFM38_TIER_DIR` set to a `ci-results/financial-conformance` folder, it adopts that run's output unchanged.

**Responses for Session 04.** These are captured from the suite with `TEST_GFM38_EXAMPLES_DIR`. Identifiers are
fixture values.

- [Authorized capability](examples/gfm38-capability-authorized.json): `GET …/model-registry/runway-1_0_0?definitionId=model-startup-runway-tracker&capability=deterministic`
  for a caller with `models:read` and `evidence:read`. Its `record` carries the exact metrics, the report receipt and
  artifact digest, the producer and environment, and `permittedUse`.
- [Authorized, without `evidence:read`](examples/gfm38-capability-authorized-redacted.json): availability and the
  activation id only.
- [After revocation](examples/gfm38-capability-after-revocation.json): `{ status: "blocked", reason: "model_not_implemented" }`.
  The shared catalogue entry still reads `planned`.
- [Version detail after revocation and renewal](examples/gfm38-version-after-revocation-and-renewal.json): the revoked
  activation and its replacement, each with its own status.
