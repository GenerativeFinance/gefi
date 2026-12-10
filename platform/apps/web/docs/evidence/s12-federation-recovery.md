# Federation recovery walkthrough

On `/federations`, use **Review simulated setup**, **Preview Meridian restore**, then **Preview retry after restore**. The separate FR-118 readiness fixture remains blocked after its own Harbor restore. The training walkthrough uses run `SIM-FED-03` and input version `MDL-0012 v0.5`, configuration `C-12` and policy `SIM-AGR-FED-03 v2`.

| Step | Attempt | Participants available | Aggregated story rounds |
| --- | --- | --- | --- |
| Meridian dropout | `SIM-FED-03-DROPOUT` | 3 of 4 | 7 of 10 |
| Meridian restore | `SIM-FED-03-DROPOUT` | 4 of 4 | 7 of 10 |
| Retry after restore | `SIM-FED-03-RETRY-2` | 4 of 4 | 4 of 10 at the checkpoint |

The retry shows the source attempt alongside its own ID. The original dropout and restored states stay inspectable in the page-session snapshots. Opening a snapshot preserves the current setup draft. Verification remains unavailable for the workload and evaluation has not run. The fixture creates no output model version. The keyboard regression is part of `platform/apps/web/scripts/federation-readiness-browser-check.mjs`.

## Fields needed from the live adapter

The current `GET /v1/federation/rounds/:roundId` provides `round.id`, `round.modelId`, `round.modelVersionHash`, `round.status`, `round.minCohortSize` and, when present, `acceptance.operationId`, `acceptance.stage`, `acceptance.revision`, `acceptance.failure` and `history`. The round-create response supplies `policyHash` and `approvedParticipantIds` when it freezes an approved roster. These round-level fields do not provide the full recovery readback. The following fields describe the minimum projection needed by this UI. Field names for the outstanding portions identify the requested data and do not define a new wire contract.

| Readback | Required fields and binding |
| --- | --- |
| Selected input and attempt | The existing `RunManifest.manifestId`, `body.scope`, `body.modelVersionId`, authorized version content hash, configuration identity and policy/roster identity. The existing `Attempt.id`, `runId`, `manifestId`, `parentAttemptId` and `createdAt`. Include the round IDs that belong to that attempt. |
| Readiness and freshness | `observedAt`, an observation revision, known or unavailable readiness, the required quorum, eligible count, and permitted per-participant identifiers with bound dataset version, readiness and reason code. Return the owner's allowed action and reason for any refused action. |
| Restore and retry response | Operation identity, disposition (`same_attempt` or `new_attempt`), source run and attempt, resulting run and attempt, and accepted checkpoint identity with its round and digest when used. Return the authoritative outcome on retry of the same operation, including any refusal and reason. |
| Independent stage observations | For local training, aggregation, verification and evaluation, return the attempt/round binding, status, reason and observation time separately. Aggregation needs completed and planned round counts when known. Verification needs supported relation/scope and receipt identity when available. Evaluation needs its registered experiment, result and evidence identity when executed. Keep unavailable states explicit. |
| Result publication | When an output exists, return the existing `OutputReceipt.id`, `runId`, `attemptId`, `manifestId`, `modelVersionId` and artifact identity including `id`, `sha256` and `bytes`. Return an explicit no-output state before publication. |

The UI consumes authorized summaries. Participant data and private update payloads stay outside the shared walkthrough. A round ID, elapsed progress or a successful aggregate cannot establish an attempt lineage, a verified result or a completed evaluation.
