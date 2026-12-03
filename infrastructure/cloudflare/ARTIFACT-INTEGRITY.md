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
