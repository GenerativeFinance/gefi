# Immutable contribution artifacts — #68 / Session 01

Tested source `a62a325441241c470b3162af96a0bec1aa668e46`, based on main
`16a759ab020c8e6ea9a305fea0384097fe40a248` including merged #210/#220.
The existing user/participant authentication implementation is preserved.

After authentication, uploads validate a bounded JSON stream, finite float64
values, dimensions and positive integral sample counts. Encoding is explicitly
little-endian. Each immutable object key includes the actual SHA-256 and a fresh
write generation under the authenticated round/participant namespace. Conditional
R2 creation never repairs or overwrites accepted evidence. D1 upload intent
precedes R2; acceptance atomically checks the current lease, participant credential,
tenant/region/enrollment and round status before recording the receipt and state.

An identical accepted retry returns the original receipt after verifying stored
bytes. Changed bytes or weighting metadata conflict. Racing uploads can create
unreferenced objects, but the unique participant receipt has one winner. Accepted
rows and inventory entries are immutable. Reads check actual object size and SHA
before interpreting values, then enforce dimension/finite-value bounds before
aggregation. Legacy accepted objects are inventoried by migration 0004 and receive
the same read checks; corrupt legacy metadata requires explicit reconciliation.

Operator-only `reconcileContributionArtifacts` claims at most 100 expired intents
per call, preserves all referenced objects and retains tombstone history. Expired
cleanup claims can resume. Object generations are never reused: a late uploader
cannot accept after its intent was cleaned, and a late cleanup worker cannot
delete a new retry's accepted generation. No public deletion endpoint is exposed.
Unknown legacy objects without journal entries are not silently deleted.

Limits: 256 KiB request body, 4096 vector dimensions, 100 cohort members, 8 MiB
aggregate input and positive sample count up to 1e9. Invalid/oversized input fails
before object writes or computation. Neither metadata nor `dp_noise_applied` is
evidence that a privacy mechanism ran.

## Capability boundary

The #77 handler preflight now consumes Session 04's existing typed unavailable
capabilities. Private aggregation, differential privacy and hardware attestation
reject with 503 before artifact collection/execution. Masked payloads cannot fall
through to plaintext aggregation. Public synthetic reference artifacts require
server-owned `FEDERATION_PUBLIC_REFERENCE_MODE=true` and `ENVIRONMENT=dev`, with
private/DP requirements disabled. A frontend flag or request field cannot enable
this mode. Responses retain separate unavailable/not-evaluated assurance states.
No production config enables the reference flag.

## Actual evidence

- Project typecheck command passed all 30 scheduled tasks, including prerequisite
  builds; no frontend source was edited.
- 422 actual Vitest tests passed; one pre-existing live integration test skipped.
- 33 actual workerd/D1/R2 integrity/capability checks passed, plus the existing
  12 workerd identity checks with GitHub HTTP mocked.
- Wrangler dry-run packaging passed with workspace-owned configuration/cache paths.

The runtime suite exercises original receipts, conflicting/concurrent uploads,
stored corruption, dimensions, malformed/oversized bodies/vectors, upload crashes,
participant credential rotation, stale upload fencing, cleanup crash recovery,
retained accepted generations, immutable D1 receipts and explicit security gates.
Object keys, actual digests, receipt IDs and all named outcomes are retained in
[evidence/eng-15/artifacts.json](workers/api/evidence/eng-15/artifacts.json).

The first race-test barrier used an in-isolate promise that workerd correctly
canceled as hung; the test now waits on a real private service-binding operation.
Initial tool setup accidentally reached the host's pnpm 11 fallback after a cache
path failure; correcting the workspace cache and using the project's pinned
pnpm 10.26.1 completed the frozen install without policy flags or lockfile changes.
Wrangler initially lacked a writable home config directory; `XDG_CONFIG_HOME`
fixed that without changing HOME or permissions.

Reproduce from `infrastructure/cloudflare` with Node 24.22.3 / pnpm 10.26.1:

```sh
pnpm test
pnpm typecheck
pnpm test:artifact-runtime
pnpm test:auth-runtime
```

All runtime payloads are public synthetic vectors. #61's live OAuth/resource
acceptance remains open despite its merged implementation. No remote R2/D1
migration, private aggregation, production DP/attestation, live identity or networked
federation pilot ran. Refs #68/#77; no issue closure or deployment is claimed.

## Current-main integration

Integration source `e27d03b2fef0c79e9df1095e535bdd611a3a71dd` joins main
`602281bc` and the original `68bfe02` implementation. The workerd gate
reproduced 33 artifact checks and 12 identity checks on disposable D1/R2.
Vitest passed 422 cases with one existing live identity skip. Workspace
typecheck passed all 30 tasks and Wrangler dry-run packaging passed.
See [current-main observations](workers/api/evidence/eng-15/artifacts-main-integration.json).

## Session 15: criteria trace and capability table

Source `6eac223` (main `bffe5235` plus this change). Evidence came from **local
workerd via Miniflare 5.20261127.1-beta / Wrangler 4.169.1 on Node 22.23.5**,
with disposable D1 and R2. It is **not** from a deployed Cloudflare environment.
The report is
[evidence/eng-15/artifacts-s15-trace.json](workers/api/evidence/eng-15/artifacts-s15-trace.json),
with 56 named checks. CI now runs `pnpm test:artifact-runtime` in the Cloudflare
verify job. Vitest passed 426 cases (1 existing live skip), typecheck passed all
30 tasks, the 18 identity workerd checks passed, and the Wrangler dry-run passed.

### #68 criteria and the checks that cover them

| Criterion | Named checks |
|---|---|
| A racing duplicate cannot replace accepted bytes | conflicting retry cannot overwrite accepted bytes; different concurrent payloads have exactly one winner; raced winner digest remains bound; identical concurrent retries idempotent; new generation safe from old cleanup |
| Corruption is rejected before consumption | corruption rejected before aggregate state changes; identical retry over substituted bytes is refused, not re-receipted; stored vector dimensions checked; trace: verified read-back returns the submitted vector |
| D1 and R2 identities agree across failure and retry | trace: response receipt equals the D1 row; upload journal accepted with the same digest; object key binds round, participant, digest and generation; R2 bytes match digest, size and metadata; failure: object written and intent staged, but no receipt; retry accepted under a new generation; cleanup deletes the orphan and keeps a tombstone; cleanup keeps the accepted generation and its receipt; crash cases for both fault points; credential rotation and stale-uploader fencing |
| Malformed or oversized input gets a bounded response | invalid or oversized vector rejected (×3); zero sample count rejected; streaming body limit enforced (413); invalid inputs create no accepted receipt; invalid inputs write no object or upload intent |

**Accepted trace (`trace.accepted`).**
1. `POST /v1/federation/rounds/r8/updates` returns 201 with receipt `fu_26860d1f…`.
2. That receipt is equal to the `federation_updates` row: same key, digest `525533e6…`, and 24 bytes.
3. The `contribution_artifacts` journal row is `accepted`, with the same digest and size and no lease.
4. The R2 key is `…/r8/updates/p8/<sha256>/<generation>.f64le`, with generation `8d952ad6…`. The object's bytes are the little-endian vector, and they hash to the receipt digest; its `customMetadata.sha256` matches too.
5. `readVerifiedContribution` returns `[0.5, -1.25, 3]`.

**Failure between object upload and D1 commit (`trace.failureBetweenUploadAndCommit`).**
1. A fault injected `after_object_write` leaves the object and a `staging` journal row, but no receipt.
2. The retry gets 201 under a new generation with the same digest.
3. Cleanup inside the 600 s grace period leaves the orphan in place.
4. After the grace period, cleanup deletes the orphan object and marks its row `tombstone`. The accepted generation is not touched: cleanup only selects rows with no `federation_updates` reference, and migration 0004 protects accepted rows.
5. A later identical retry returns the same receipt with 200.

### #77 capability table (normal Worker entry point)

Every refusal row also checked: no R2 object, no upload intent, no receipt, participant
still `accepted`, round still `collect`. Each 503 body carries the separate assurance
statuses.

| Request | Expected | Observed |
|---|---|---|
| Submit to a round with `secure_aggregation=1` | 503, nothing collected | 503 `privateAggregation_unavailable`; 0 objects / intents / receipts |
| Submit to a round with `dp_noise_multiplier=1` | 503, nothing collected | 503 `differentialPrivacy_unavailable`; 0 / 0 / 0 |
| Submit with `dp_noise_applied=0.5` | 503, nothing collected | 503 `differentialPrivacy_unavailable`; 0 / 0 / 0 |
| Submit with `attestation_kind=sgx` | 503, nothing collected | 503 `hardwareAttestation_unavailable`; 0 / 0 / 0 |
| Submit with `attestation_kind=nitro` | 503, nothing collected | 503 `hardwareAttestation_unavailable`; 0 / 0 / 0 |
| Masked payload to a public round | 400, no plaintext fallback | 400 `unexpected_masked_payload`; 0 / 0 / 0 |
| Submit with reference mode off | 503, nothing collected | 503 `public_reference_mode_required`; 0 / 0 / 0 |
| Aggregate a private round | 503, round unchanged | 503 `privateAggregation_unavailable`; round `collect` |
| Create a round, `secure_aggregation` omitted | 503, no round | 503 `privateAggregation_unavailable`; 0 rounds |
| Create a round, DP multiplier omitted | 503, no round | 503 `differentialPrivacy_unavailable`; 0 rounds |
| **Control:** create a public round | 201 with statuses | 201 |
| **Control:** submit, `attestation_kind=stub` | 201 receipt with statuses | 201; 1 object, 1 intent, 1 receipt |
| **Control:** aggregate, no chain configured | 200, no chain hash | 200; `chain_tx_hash` null (response and D1), `chain_commit: not_committed` |
| Distribute rewards, no payment rail | 503, no payout | 503 `payment_rail_unavailable`; 0 payout rows; round stays `distribute` |

All success responses report `{protocol: simulated, numericalVerification: not_run,
differentialPrivacy: unavailable, hardwareAttestation: unavailable,
financialEvaluation: not_evaluated}`. A 201 does not promote any of these statuses.

Responses fixed here because they overstated assurance:
- The aggregate route used to return and store the stub ledger's `0xstubcommit…` as `chain_tx_hash`.
- Reward distribution with no payment rail used to record stub payouts as `confirmed`, return `0xstubreward…` hashes and close the round.
- The KYC mirror used to store the stub hash.
- `REFERENCE_ASSURANCE` had no separate numerical-verification status.
