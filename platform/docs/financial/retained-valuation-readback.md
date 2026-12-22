# Read retained valuation evidence offline

Refs #1265 and #1266.

`@gefi/schemas/domain/retained-valuation` reads records already returned by the
authorized project valuation path. Preserve the full `manifest`, `attempt` and
`receipt` from the original execution response. The attempt and receipt read
routes can supply their respective records again. Obtain the original artifact
bytes through the authorized project receipt artifact route. The projection from
the project runs route contains provenance summaries and omits the full manifest.

Prepare a local JSON file with the existing `manifest`, `attempt` and `receipt`
objects, plus an `anchor` from an independent authorized record. The anchor has
`scope` (`tenantId` and `projectId`), `receiptId`, `manifestId`,
`artifactSha256`, and `attemptSha256`. The last digest is SHA-256 over the
UTF-8 bytes of `canonical(Attempt.parse(authorizedAttempt))`; use the independent
attempt read to bind the parent link. Use the independent project receipt and
authorized artifact digest for the other fields. A self-issued
anchor provides only a self-consistency check. The command reads local files.
Authorization to access, retain or share the financial evidence is established
outside the command.

From `platform/`, using the workspace dependencies and CI Node 24 runtime:

```sh
node --import ./apps/web/scripts/ts-extension-hook.mjs scripts/read-retained-valuation.mts \
  original-records.json original-artifact.json

node --import ./apps/web/scripts/ts-extension-hook.mjs scripts/read-retained-valuation.mts \
  original-records.json original-artifact.json candidate-records.json candidate-artifact.json
```

The first command writes the verified output and its scope, exact identities
and recorded cutoff and input-origin metadata to stdout. Existing v1 records
return null for missing provenance. Keep stdout in the same permitted location
as the original artifact.

The comparison requires two independently anchored receipts from a single run,
a distinct child attempt, and the identical immutable manifest. Both stored
files must match their own receipt, including the run, attempt, manifest and
model identities. Comparison evaluates the canonical financial payload. The two
stored files naturally have distinct artifact digests when their attempt
identifiers differ. A mismatch returns the first differing top-level field
without printing its value. Missing bytes, failed validation and a mismatch
return exit 1. Incorrect argument count returns exit 2.

This supports authorized retained-evidence readback and comparison. Both modes
report `executed: false` and `proofAssurance: not_evaluated`. A retained payload
match is distinct from executing an exact replay under the original approved
runner, reconciling a new financial result, and checking a proof. Durable
valuation replay and a twelve-item bundle reproduction command remain in #1265.
