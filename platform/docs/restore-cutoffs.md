# Restoring a ledger and an object store from different moments (#1526)

**Status:** the check and the hold are tested with synthetic jobs on real PostgreSQL copies. The object store in those tests is a map
in memory. **Nothing in the running platform calls them, and no hosted backup or R2 restore has been tried.**

PostgreSQL and the object store are backed up separately, so a restore can mix two moments. Neither store can show what it has lost.
A **recovery checkpoint** is therefore kept apart from both: the audit head, each job's revision and each published object's key.

1. `captureCheckpoint` records one organisation's references. It holds ids, sizes and digests, and no result.
2. After a restore, `verifyAuditChains` checks the audit chain against the checkpoint's head.
3. `verifyRestored` compares ledger, objects and checkpoint. It changes nothing.
4. `recoveryHold` wraps `approveRun`, so jobs stay closed until a new report clears them.

| Finding | Meaning | Effect of the hold |
|---|---|---|
| `audit_chain_broken`, `ledger_behind_checkpoint`, `ledger_diverged` | The ledger is damaged, older or from another history | No job is admitted, dispatched or advanced |
| `job_missing_from_ledger`, `attempt_uncertain` | A job went back in time, or held a lease at the cut-off | That job stays closed |
| `object_missing`, `object_changed` | A published result has no valid bytes | None. `download` already refuses it |
| `output_missing_from_ledger` | The ledger forgot a published result | None by itself. An older ledger also closes everything |
| `removed_object_returned` | Removed bytes came back with the object restore | None. `reconcile` removes them again |

The hold covers jobs only. **Do not open the service to users unless the report says `usable`.**

## Not done

- Settlement with a lost response, because no settlement exists yet (#1523).
- Engine, tool and image identities, retention markers and dispatch position in the checkpoint.
- Where checkpoints are kept, how often they are taken, and the recovery objectives. These follow the hosting decision (#1256).
- Permissions changed after the cut-off. An older ledger brings back a grant that was revoked later. The audit head shows that the ledger
  is older, but it does not name the grant.
- Reopening the venture pack, reproducing GF-M38, and measured recovery time.
