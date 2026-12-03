# Linux native execution conformance — #74 / #75 / #80

This service-owned slice extends the existing genuine verifier from PR231 and
Session02's integration branch. Main at cc735f8 still has the unavailable v1
boundary. The shared contract, FZKML pin and canonical statement encoding are
unchanged. Session02 owns contract/main promotion and the canonical required CI
gate; `Native Linux resource conformance` is a separate candidate-evidence job.

## Implemented profile; validation status

`GEFI_GENUINE_VERIFIER_MODE=research_linux_process` selects the supervised worker
on 64-bit Linux and requires the existing loopback binding, independent service
and broker credentials, authorized admission resolver and exact source identity.
Missing OS enforcement or native initialization fails startup. It never falls
back to the older `research_loopback` in-process profile. The latter remains an
explicit research capability without OS resource enforcement.

Actual hosted Linux evidence is available: source186dc9b passed36resource cases
in [run47105624424](https://github.com/GenerativeFinance/gefi/actions/runs/47105624424).
Integrated recovery e6c9593 passed39resource cases plus10root executable/broker
cases with0skips in [run47112335303](https://github.com/GenerativeFinance/gefi/actions/runs/47112335303).
Artifact15723840423 retains exact runtime/source, public proof bytes and signals;
all28retained hashes were independently checked. Earlier a9 failure/28partial
cases and Mac's explicit unsupported-runtime exit2 remain historical outcomes.
Local Mac compilation never counted as Linux enforcement. These results concern
the supported public numeric relation, not private deployment or DP.

## Bounds and lifecycle

One supervisor thread owns one resident native child, its pipes and key context.
One job is admitted; the waiting queue is zero. HTTP admission remains bounded
separately. Cancellation drops signal the supervisor; the native admission
permit remains owned until termination/reaping and replacement initialization
complete. The normal service build contains no resource-probe operations.

Before exec, the worker gets a separate process group, parent-death SIGKILL,
no-new-privileges, no core dumps,32 file descriptors, a512MiB virtual address
space limit and a10second lifetime CPU soft limit with11second hard limit.
Setup and each job have independent10second wall limits, further restricted by
the request deadline. A trusted operator may select bounded values using
`GEFI_NATIVE_LIMITS_JSON`; unknown/coerced/out-of-range configuration rejects.
The worker reads back its actual kernel limits before native setup and the
parent checks them before exposing the key context.

RLIMIT_AS bounds **per-process virtual address space**, not aggregate RSS or a
container. CPU accounting is cumulative for the resident key context, including
setup; it is not reset per job. The native relation is trusted pinned code with
one Rayon worker; this is not arbitrary-code, filesystem, network or host-admin
isolation. A container cgroup memory/PID ceiling is not claimed. Runtime source
and executable identities are trusted host configuration, not remote attestation.

On deadline, cancellation, lost admission, child exit or malformed IPC, the
supervisor invalidates the old key, kills the process group and reaps the direct
child plus adopted group descendants. Admission stays occupied during cleanup.
New native setup creates a different ephemeral key context; old admissions
cannot be rebound to it. The owner must authorize the replacement context and
proof artifacts. No proving/verifying key export or durable key storage is added.
Kernel tasks stuck in uninterruptible I/O are outside this pure-computation
profile; admission is not released optimistically without cleanup.

While native verification runs, the existing independently authenticated broker
is checked again. Revocation, changed context, expiry or unavailable authority
cancels work and prevents a late numeric result from being published. Session01
still owns durable authorization, contribution acceptance, keys/policies,
exposure and payment decisions. Results retain `numeric_statement_only` and
`applicationBinding:not_proven`.

## Required executable gate

From a clean committed checkout on64-bit Linux:

```sh
python3 platform/services/zk-verifier/resource-conformance/run.py \
  --toolchain 1.91.1 --expected-source "$(git rev-parse HEAD)" \
  --out /tmp/fresh-native-resource-evidence
```

The launcher builds the normal production worker separately, runs the existing
genuine suite, strict Clippy and the fault-enabled Rust integration gate. A
missing worker/enforcement mechanism fails, and non-Linux execution exits2 with
`requiredGateSatisfied:false`. No skip or stub satisfies the required gate.

The Rust gate executes real wall termination, ENOMEM under the address-space
bound, soft and hard CPU signals, zero-queue rejection, cancellation, lease loss,
descendant cleanup, supervisor SIGKILL/parent-death handling, malformed worker
frames and recovery. It repeatedly creates and verifies fresh genuine proofs.
The normal build is also proved/verified directly and rejects fault operations.
Actual HTTP cases hold a real numeric verification result in the **test-only**
worker schedule, then exercise broker lease loss, request deadline and client
cancellation before a result can be returned. Recovery uses a fresh key and
new authorized statement/proof record over the same HTTP service.

Fault probes measure real kernel behavior, not a claim that the small FZKML
relation naturally exhausts memory. Their records distinguish native-call start
and completion from explicit resource fixtures. `wait4` retains actual exit
code/signal, CPU and maximum RSS. Application bytes use the accepted statement
and proof encodings inside bounded private IPC; no second cryptographic
serializer, accepted-state ledger or private Packet codec is introduced.

`receipt.json`, native report, real public proof/statement bytes, command logs,
source/toolchain/runtime identities and hashes are retained. They do not
establish private aggregation, DP, financial value or production acceptance.

Kernel semantics used by this profile:
[resource limits](https://man7.org/linux/man-pages/man2/setrlimit.2.html),
[parent death](https://man7.org/linux/man-pages/man2/PR_SET_PDEATHSIG.2const.html),
[subreapers](https://man7.org/linux/man-pages/man2/PR_SET_CHILD_SUBREAPER.2const.html),
[reaping](https://man7.org/linux/man-pages/man2/wait.2.html).
