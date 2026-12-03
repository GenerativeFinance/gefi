# Session 02 domain handoff

Import the additive modules using `@gefi/schemas/domain/<module>`.
`gefi.domain.v1` is an internal admission/evidence domain, not a replacement for
Session #211's `gefi.contracts.v1` wire types or canonical FZKNUM serialization.
Root schema exports, API composition, DB schema, financial engines and service
implementations remain with their owners. The subpath export adds no dependency
or lockfile change.

## #81 registry

`models.ts` exports ModelDefinition, ModelVersion, ArtifactIdentity,
validateRegistry and capabilityResponse. catalogue.v1.json preserves 92 source IDs,
slugs, names and category strings exactly once and links GF-M01–GF-M92. All remain
planned/not_run with no executable capabilities. There are 45 distinct category
strings in the actual source; no invented 24-family mapping is substituted.
Narrow existing primitives (runway calculator, synthetic FL, proof simulations)
are acknowledged but are not full implemented catalogue products.

Definitions, executable versions, deployments and marketplace listings are
separate identities. The registry file is version-controlled; durable admission,
append-only model-version storage, tenant/project membership and routes must be
integrated by Session 01. UI clients should consume these identities rather than
infer capability from content badges. Session 03 supplies financial schemas/units.

## Shared conventions

common.ts supplies strict IDs/digests/statuses, a trusted Admission integration
seam, immutable values and domain-separated SHA-256 canonical JSON. Decimal/wide
numeric inputs must be explicit strings when exactness matters. This encoding is
not FZKNUM serialization. Python/Rust domain producers must consume published
vectors before claiming conformance. A caller-provided Admission is never trusted;
Session 01 must construct it from verified identity and current server permissions.

## #72 manifests and receipts

manifests.ts exports strict execution manifests, append-only attempt metadata and
output receipts. Every defining field is hashed; actual artifact bytes are checked
before a receipt is admitted. ManifestRepository is a reference in-memory adapter
for testing the authorization/integration seam, not production persistence.
Session 01 must implement atomic durable uniqueness, append-only attempts/receipts,
current authorization and permitted object-store retrieval. Dataset policy approval
and genuine verifier results are separate requirements, not manifest success flags.

Session 04's Groth16 requirements and the proposed additive v2 boundary are in
proposals/verifier-v2.md. Existing service-wire contracts remain untouched pending
the #211 owner's explicit handoff.

The [v1 serialized run fixture](examples/run-manifest.v1.json) includes a
manifest, attempt, output receipt and the exact UTF-8 bytes for that receipt.
Call `buildManifest` for server-side admission and `verifyManifest` before using
a serialized manifest. Parse attempts and receipts with `Attempt` and
`OutputReceipt` from `@gefi/schemas/domain/manifests`. Session 05 can render the
admitted IDs and lifecycle state from Session 01's API. A receipt shows byte
identity and run binding. Experiment and proof states come from their own
accepted evidence.

## #73 experiment acceptance

evidence.ts composes the existing v1 EvidenceSchema with internal immutable plan,
attempt, criteria, observation/unit/uncertainty and artifact-receipt requirements.
No passed result is admitted on exit code alone. Missing evidence, zero/skipped
required suites, stale identities, forged assurance and contradictory outcomes are
rejected. Failed/inconclusive retries remain visible; producer review is unreviewed.
The reference repository is not a durable endpoint. Session 01 supplies atomic
storage, verified Admission, policy-approved export and trusted Session 04 proof /
privacy receipts. `ci/domain-evidence.mts` executes real synthetic domain tests and
writes an ignored, redacted sample export; it does not run any GF catalogue model.

The [v1 evidence fixture](examples/experiment-evidence.v1.json) gives
Session 01 and Session 05 a serialized plan and its `not_run` result. The
manifest is in the run fixture above. Parse with `ExperimentPlan` and
`ExperimentResult` from `@gefi/schemas/domain/evidence`. This example has no
attempt, metric, timestamp, receipt, or assurance success.

## #85 dataset metadata and rights

datasets.ts provides immutable snapshots/corrections, event-vs-availability-time
checks, units, provider identity and independent training/evaluation/synthetic/
derived/redistribution rights. Current policy versions govern new work; revocation
and expiry return explicit quarantine/delete/review handling for existing outputs.
Participant-local raw records are denied egress even if a policy lists that output.
Metadata/commitments/quality declarations never prove data truth or lawful rights.
Session 01 must persist versioned metadata, authorize verified providers and enforce
current rights at job admission and publication; participant agents keep raw data
and witnesses local. No DB/schema/route composition changes are included here.

## #84 bounded job domain

jobs.ts supplies admission bounds, idempotency, capacity reservations, staged
execution, fencing generations, acknowledged cancellation, lease-expiry recovery
and cumulative measurements/exposure references. Unknown measurements stay null;
retries never erase incurred measurements. Committed output must be verified by a
trusted repository callback before completion. DurableJobStorage describes an
atomic job/reservation/event transaction seam; the included coordinator is only
an in-process reference. Session 01 supplies durable transactions and worker
adapters; workers must enforce OS limits and stop on lease loss. No real scheduler,
worker-crash recovery service or resource sandbox is claimed by these unit tests.

The [v1 job fixture](examples/job-spec.v1.json) is a synthetic worker admission
example. Parse it with `JobSpec` from `@gefi/schemas/domain/jobs`. Session 05
can render the admitted `JobState.stage` and show the accepted output through
`outputReceiptId` when present. Session 01 must commit lease fencing, status,
reservations, events and the output receipt reference in one transaction. The
reference tests recreate a coordinator over a retained process-local map.
Production restart recovery requires persisted storage.

## #86 separate evaluation harness

evaluation/harness.py supplies replayable chronological split/protocol identities,
future/revised-data and label-overlap/embargo rejection, training-only transform
fit checks, historical-universe/delisting records, aligned preregistered baseline
MSE, declared same-unit cost reconciliation and explicit holdout-version lineage.
No calc/quant source was edited. Generic MSE and synthetic fixtures do not satisfy
model-specific financial/calibration/tail/regime acceptance. Session 03 must supply
those semantics and tasks; Session 01 persists protocols and holdout-use records.

## #91 historical retrieval vs exact replay vs approximate rerun

replay.ts pins original input/context/configuration, provider/version, engine,
environment, feature snapshot and actual output receipt. Historical artifact bytes
are digest-checked and never labeled execution. Exact replay requires an authorized
deterministic runner with matching engine/source/environment, executes it and
compares output bytes; mismatch fails. Missing/nondeterministic backends block.
Approximate reruns create linked attempts and explicitly report inconclusive
reproduction with no exact output-match flag. Blocked/failed request receipts stay
visible. Trusted current source/use policy applies to retrieval and rerun alike.
Session 01 must persist bindings at original execution and provide permitted bytes,
durable lineage and runtime-enforced resource ceilings; no provider integration
or durable API is claimed by the synthetic uppercase-runner tests.
