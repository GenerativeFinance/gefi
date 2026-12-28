# Where institutional data is processed (#1520)

**Status:** the check exists and is tested with two fictional institutions. **No real matrix, policy or region is recorded, and nothing
in the running platform calls it.** The owner must first choose jurisdictions (#1254), hosting (#1256) and data classes (#1257).

A storage region alone does not show where a run is processed. A route therefore names every service that touches the data: ingress and
TLS, identity, database, queue, dead-letter queue, container, image registry, snapshots, object storage, backups, logs and support
access. AI is optional and always needs its own approval. **One unproven service refuses the whole route.**

| Part | File |
|---|---|
| Capability matrix, institution policy and decision | `packages/schemas/src/domain/processing-location.ts` |
| Gate for admission, dispatch, running jobs and export | `apps/api/src/processing-gate.ts` |

## Rules

- Only a **jurisdiction restriction** limits a location. A placement hint counts as global, whatever region it names.
- Evidence needs a digest, an owner, a verification date and an expiry date. Missing or expired evidence refuses.
- A licence or project permission can only narrow the policy.
- Both queues must be in the same place, even if the policy allows two.
- **A job keeps the route it was admitted with.** The decision never suggests another region. If the route changes, the job is refused.
- `compareDeployment` freezes every service whose settings changed, were not seen or are not in the matrix. Its records quote no setting,
  so they can go into the #1287 packet.

## Before real use

1. The owner decides jurisdictions, hosting and data classes.
2. Someone records each service's plan, settings and evidence, and a named reviewer checks them. Settings must come from the account,
   because the local runtime does not implement jurisdictions (observed in the #1519 trial).
3. Counsel confirms that the chosen settings meet the institution's obligations. A passing check is not a legal finding.
4. `approveRun` is added to the job services, and `approveExport` to every output reader.
