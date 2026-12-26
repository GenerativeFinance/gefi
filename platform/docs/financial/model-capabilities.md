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

## Adding an approved version to a project

An owner or admin with `models:write` on the project adds a version (#1276). Only versions in this release's pinned
producer list can be added. The project must first hold the version's passed evidence, adopted through
`POST …/model-evidence/admission-bundles`. Adding a version activates nothing.

| Route | Result |
|---|---|
| `GET /v1/projects/:projectId/approved-model-versions` | The approved versions, each with `inProject`. |
| `POST /v1/projects/:projectId/model-registry/:versionId` with `{ experimentResultId }` | `201` with the version, and an audit event. The same request again returns `200`. |

Refusals: `409 model_version_not_approved`, `409 model_version_evidence_unavailable` (the project does not hold that
evidence, or it is for another version), `409 model_version_exists` (added earlier on other evidence), and `403` for
any other role. The caller cannot state the engine, configuration or capabilities.

## What a screen needs to know about a version

`GET /v1/projects/:projectId/model-registry/:versionId/contract` needs `models:read`. It describes one version that the
project holds and this release can run. The API reads it from the producer's pinned declaration, so a screen keeps no
copy of a model's inputs, refusals or results, and calculates nothing.

| Field | Content |
|---|---|
| `id`, `version`, `contract.modelDefinitionId`, `contract.experimentId` | Which model and version this is. |
| `evidenceStatus`, `execution` | Whether the evidence is still bound, and whether a run can start now. A blocked version states its reason. |
| `contract.inputSchema`, `contract.validation` | The JSON Schema of the input, its required fields and the model's refusal codes. |
| `contract.dataRequirement` | `none`, `snapshot` (a run must bind a dataset) or `undeclared`. |
| `contract.units`, `horizon`, `rounding`, `missingValues`, `permittedUse`, `limitations` | As the declaration states them. |
| `contract.outputSchema`, `contract.result` | The result's JSON Schema, its summary fields and its tables, each with field kinds and units. |
| `run`, `stored` | The run route, its limits, final statuses and errors with their HTTP status, the run history and the replays. |

`null` or `undeclared` means that the declaration does not say. It never means "no refusals" or "no data needed". The
declarations of six of the ten versions that this release can run state no data need.

A table has an `axis` only if every row has a date or a period number and the rows have no ids of their own. Only those
tables can be drawn as a line. `resultSeries` in `@gefi/schemas/domain/model-contract` turns such a table and the `output`
of a stored artifact into points. Each point has the `exact` published value, for tables and exports, and a `plot` number,
for drawing only. A missing value stays `null`. A row that the model left open-ended has `x: null`; show it, but not on the line.

Refusals: `404` for a version that the project does not hold, `409 valuation_version_unsupported` for one that this release
cannot run, `409 valuation_version_binding_mismatch` when the stored version is not the pinned one, and
`503 valuation_runtime_unavailable` when no producer is configured. The contract is not evidence that a model is accurate.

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
`parameters.producer.version`, and its `engine` and `environment` digests are the manifest's. The id, the tag and the
engine bytes therefore name the same producer version. Because tags are unique per project and definition, no other
row can claim that evidence.

The tag rule applies to **writes only**: appending a version (`model_version_evidence_unavailable`) and recording a new
activation (`409 activation_evidence_rejected`, reason `experiment_version_binding_mismatch`). Capability and activation
reads re-evaluate the stored records exactly as before (`producerTagMismatch` in `apps/api/src/registry-model-versions.ts`
is not called on read paths). A version or activation recorded before the rule therefore keeps resolving unchanged; it
cannot be activated again under a mismatched tag once revoked. The suite inserts such a legacy row
(`runway-1.0.0-legacy`) directly and checks both.

**Existing registry IDs.** Registry rows are immutable and are never renamed. A version appended under another id
(for example `runway-v1` in the fixtures) keeps its own evidence and any cash-component binding. It can never accept
GF-M catalogue evidence, because that evidence names `runway-1_0_0`. If a project already holds tag `runway-1.0.0`
under another id, it cannot add `runway-1_0_0`. Adopt the evidence into a project that has no such row, or adopt the
next producer version.

## Adopting a hosted admission bundle into a project (#81, #113, #427)

The financial tier admits GF-M results in its own synthetic scope (`synthetic/financial-conformance`) and exports each
one as a [GF-M admission bundle](gfm-admission-bundles.md). Session 02 owns the export and its verifier
(`ci/gfm-admission-bundle.mts`). Adoption into a project is an authorized API operation:

```
POST /v1/projects/{projectId}/model-evidence/admission-bundles
Content-Type: application/json
X-Content-SHA256: <sha256 of the exact retrieved bytes>     (optional; must match when sent)
<body: the retrieved gfm-admissions/GF-M38.json, byte for byte, at most 512 KiB>
```

Only an organization `owner` or `admin` may call it (`403 permission_denied` otherwise). The repositories also require
the caller's project grants `runs:write` and `evidence:write`. Without them, or for an unknown project, the answer is
`404 not_found`. The route answers `201` with the adopted identity ([example](examples/gfm38-adoption.json)), and `200`
with `status: "already_adopted"` when the same records are already present. Adoption authorizes nothing by itself: the
capability stays `blocked` until an owner or admin records an activation through the routes above.

Before any write, `adoptAdmissionBundle` (`apps/api/src/admission-bundle-adoption.ts`) checks the following. Every
failure is `422 admission_bundle_rejected` with a `reason`.

| Check | How | Reason |
|---|---|---|
| Artifact identity | sha256 of the exact request bytes equals `X-Content-SHA256` | `bundle_sha256_mismatch` |
| Bundle integrity | the tier's `verifyAdmissionBundle` re-derives every identity (manifest digest, report digest, criteria, configuration, lineage, outcome, publication); the API then re-records it in the project scope (`projectAdmissionBundle`) | the verifier's own, e.g. `report_digest`, `outcome` |
| Project identity | manifest, plan, receipt and result name the target project; the manifest body is otherwise unchanged | `project_identity` |
| Environment | `digest("environment", bundle.environment.runtime)` equals the manifest's environment digest | `environment_digest` |
| Producer digest | the engine sha256 and length equal the module this checkout holds at `producer.path` (under `services/quant-engine`) | `producer_digest`, `producer_unavailable` |
| Model version | `modelVersionId` is the producer version with dots as `_`, and the receipt names it | `model_version` |
| Receipt | the report bytes match the receipt artifact and the result cites that receipt | `receipt` |
| Datasets | the bundle reads none | `datasets_not_supported` |
| Conflicts | a different bundle for the same experiment is already in the project | `409 conflicting_adoption` |

The records are then written through the run and evidence repositories with the tier's attempt, receipt and result ids.
Only the scope, and with it the manifest id, differ from the export. Permitted use is not part of the evidence. The
owner states it on the activation, and it is returned in the activation's `record.permittedUse`.

**Provisioning.** The server loads the verifier and the producer modules from the checkout at `GEFI_SOURCE_ROOT` (the
platform directory). Unset, the route answers `503 admission_bundle_adoption_unavailable`.

**Tests.** `packages/db/tests/cash-runs.test.ts` drives this on PostgreSQL 17, live and after a `pg_dump` restore. It
uses the pinned export by default, or a hosted artifact when `TEST_GFM38_BUNDLE` names its `gfm-admissions/GF-M38.json`.
It covers:

- refused digests, report and metric tampering, a rewritten runtime, a foreign producer module, a reviewer-role caller
  and an unknown project, all before any write;
- the legacy-id and wrong-tag versions;
- adoption, a repeated adoption, version append and activation in the authorized project;
- an unrelated project whose member lacks `models:activate` (`403 model_activation_permission_required`), and a result
  id from another project (`404`);
- revoked access: once the member's project grant is removed, adoption, evidence, activation and capability all answer
  `404`, including after restore;
- revocation and renewal of the activation;
- a later failed attempt of the same plan, which blocks the activation with `superseded_by_later_attempt` and is not
  displaced by adopting the bundle again;
- the legacy registry row and activation described above;
- after restore, a new API instance reopens the renewed activation with its record digest, and re-adopting the same
  bytes answers `already_adopted` with the same receipt and result.

**Responses for Session 04.** These were captured from the hosted artifact:

- run 47510172558 (`tier=financial`), artifact 15929350962 (`financial-conformance-summary`), zip sha256 `ccb9eaf276115709ac5f07004b4ee08bf91d2967d18fd26bde44ab94c3bd2faa`, equal to the artifact digest the API reports;
- bundle `gfm-admissions/GF-M38.json`, sha256 `161f97037ab008f424e8bbb2441b37ed581ee5c5d38fc0fba57916c8d00f2f0b`, equal to the job's `uploaded-sha256.txt` line;
- source revision `d1ed99e0b3a68f7bbe0b0d88cacf9767fc2cf3e6`, tier manifest `fa88997c92c433368eeded969078673d85fefbfb292e92499e0f2766eccd4e41`, report sha256 `5301bb62ace86635209d24a31404604d7c45ecf0ea481a9bce46fa1dfbf0c7d9`.

The tenant and project ids are fixture values.

- [Origin](examples/gfm38-origin.json): the bundle, source, environment, engine, report, receipt and result identities.
- [Adoption](examples/gfm38-adoption.json): the `201` response of `POST …/model-evidence/admission-bundles`.
- [Authorized capability](examples/gfm38-authorized.json): `GET …/model-registry/runway-1_0_0?definitionId=model-startup-runway-tracker&capability=deterministic`
  for a caller with `models:read` and `evidence:read`. Its `record` carries the exact metrics, the receipt and report
  digest, the producer, source and environment, and `permittedUse`.
- [Authorized, `models:read` only](examples/gfm38-authorized-readonly.json): availability and the activation id only.
- [After revocation](examples/gfm38-after-revocation.json): `{ status: "blocked", reason: "model_not_implemented" }`.
  The shared catalogue entry still reads `planned`.
- [Version detail after revocation and renewal](examples/gfm38-revoked-activation.json): the revoked activation and
  its replacement, each with its own status and record digest.
- [Superseded](examples/gfm38-superseded.json): version detail after a later failed attempt, with the activation
  `blocked` by `superseded_by_later_attempt`.
