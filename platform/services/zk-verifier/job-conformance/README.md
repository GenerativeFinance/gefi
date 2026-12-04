# Authenticated durable/native composition — #84 / #75 / #80

The Rust job_worker client consumes Session01 PR335's unchanged authenticated
worker commands at316b4cd: claim, heartbeat, observation, active receipt retrieval
and transitions. Host configuration binds tenant/project/job/worker; a successful
claim registers the exact attempt and fence. The adapter rejects binding drift,
obtains128proof bytes through the active-attempt owner route, compares an
independently supplied approved key, and invokes the existing native supervisor.
No accepted statement encoding, policy resolver, database or ledger is replaced.
Before native startup, the supported host profile derives page-rounded address
limits and wall bounds from the approved claim. It conservatively divides the
approved CPU ceiling over at most two resident contexts per allowed attempt;
the kernel hard limit fits that share. Unsupported small budgets fail before
startup. This static allocation is not a second cost/exposure ledger. Fractional
wall budgets retain their bound. The verifier rechecks that configured native
limits fit the current approved claim.

Heartbeats renew the lease within its owner wall bound. Authority rejection or
expired response cancels native execution. Results are checked against authority
again after native shutdown. A late observed numeric result is distinct from a
result eligible to return. Owner cancellation has a distinct local control reason.
Capacity remains held through native cleanup; the owner reservation remains held
until its independent executionStopped callback observes exact attempt, worker
and fence. No worker command can supply stopped:true.

The supervisor now retains actual shutdown wait4/group cleanup observations.
The fixture's trusted host reads those over its private child pipe, waits for the
driver to exit, verifies reaping/cleanup and absence of observed PIDs, and only
then registers its local stop observation for the owner callback. This is a
controlled trusted-host observer, not remote attestation or a public stop API.

The required hosted gate runs actual PostgreSQL17.12, all15unchanged owner
migrations, authenticated owner HTTP routes, Session01's pinned Python accountant
and exact manifest-bound `manifestJobExposureIds` resolver, plus five Rust/native
executions:
cancellation; lease/policy-authority loss; actual native-child SIGKILL; rejection
of old receipt/key before verification; fresh normal-worker genuine recovery.
Completion requires the active attempt's admitted output and confirmed stop.
Stale credentials/fences/results, forged stop flags and early acknowledgements
reject. Resource observations and prior attempt records survive recovery. The
owner fixture reserves one public synthetic release through its real pinned
accountant, marks possible exposure before simulated dispatch, resolves that
receipt through the admitted manifest and checks its PostgreSQL event history
after native recovery. This demonstrates conditional owner-ledger composition
for public synthetic bytes; it does not activate private production release.
The owner accountant adapter deliberately launches its child with a restricted
environment; the hosted harness wraps the exact setup-python 3.11.14 interpreter
to restore only its own shared-library directory, retaining the adapter's other
environment restrictions. It also resolves the pinned accountant checkout to an
absolute path because the adapter sets that path as `PYTHONPATH` after changing
the child working directory.

Negative schedules use a feature-only bounded workload: verify the admitted
proof, then repeatedly generate and verify actual native proofs under the same
approved statement/key, at most512iterations and the existing OS/wall bounds.
The controller waits for a completed extra real proof and another call in
progress before cancellation, authority loss or SIGKILL. Reports retain real
progress counts and nativeStarted:true/nativeFinished:false. This is an explicit
test workload, not natural single-proof latency. Existing held-result HTTP gates
remain unchanged and separately cover late verdict rejection.
Fresh successful recovery uses a separately built normal executable. The fixture
example and held binary are excluded from the normal distribution profile.

VmHWM is observed resident-key process peak RSS; RLIMIT_AS is per-process virtual
address space. wait4 user/system CPU covers the resident lifetime, including setup
and earlier native calls. Per-job CPU and cost remain null. Durable measurements
carry the conservative observed RSS maximum without decreasing prior observations.

Missing Linux/backend/owner authority fails the required gate, never skips. The
Python launcher retains exact source, binary hashes, migration identities, stage
outcomes and earlier attempt observations. Session02 owns canonical promotion.
Public local credentials/storage/grants require deployment provisioning before
production use. All success stays numeric_statement_only/applicationBinding:not_proven;
private Packet/key transport, validated sampling and financial/payment approval
remain separate. Production privacy release stays blocked_sampler_unavailable.

## Evidence measurement handoff

Each trusted host execution now retains source, the actual selected native executable hash (normal or bounded genuine-work fixture) and the driver hash with the exact tenant/project/job/attempt/worker/fence tuple. `measurements.py` maps the existing Rust supervisor observations into evidence records with a per-execution observation sequence, PID/key context, lifecycle event and native operation ID. This is an offline evidence projection, not a proof serializer, accepted interface or additional ledger. It cannot supply `executionStopped` or promote accepted state.

Configured per-process virtual address space, observed `/proc` VmHWM and wait4 peak RSS are separate fields. wait4 user/system CPU belongs to that resident key process lifetime, including setup and earlier native operations. Native operation wall time excludes setup; it is not an attempt CPU measurement. Per-attempt CPU, cost and GPU usage remain null. Setup-only replacement processes and failed attempts retain their own initialization/exit events. Previous attempts are preserved separately, even with reused OS PIDs.

Evidence records deduplicate by source/executable/driver/execution/sequence identity and reject changed payloads at the same observation identity. Reordered records reconcile deterministically, retaining observed maxima rather than adding duplicate lifetime counters. A reused execution tuple with another source binding rejects. This projection relies on the trusted host's retained report; its content hash is not remote attestation or evidence of container-wide isolation.

The existing required Linux/PostgreSQL launcher runs six mapping methods and maps the five actual native executions. It replays all real records twice in reverse order and requires identical records/attempt summaries. Outputs include `measurement-records.json` and `measurement-tests.txt`, hashed by the existing receipt. Session01 owns any durable observation ingestion/idempotency policy; Session02 owns stable contract/canonical promotion. No new owner migration or mutable acceptance state is created.
