# Isolated authenticated transport component — #79

[Strict certificate correction and actual execution evidence](STRICT-TLS.md)
records the grant-HTTPS failure, fixed CA/leaf constraints and unchanged profile
boundaries. This public component does not execute the native Packet pilot.

Current-main follow-up: #505's [separate Packet pilot](../packet-transport/README.md)
now runs real upstream frames under a distinct pin. It does not make the
protected profile of this older public-artifact component available: packet
protection remains unreviewed and the frame is an unencrypted stand-in.
See [CURRENT-HANDOFF.md](../CURRENT-HANDOFF.md) for exact pins, owner boundaries
and fresh public-component evidence; historical reports below are unchanged.

This independently executable component exchanges **public artifact bytes**
between separate coordinator, participant and recipient processes over actual
mutually authenticated TLS 1.3. It fills the transport-test gap without claiming
that a native protected-aggregation deployment exists.

The pinned FZKML implementation at
`1a8192fb1552ae4e124ef305841e81f540079d43` exposes a private `Packet` with
crate-private fields and no supported serialization/import interface; native
proving/verifying keys are also resident and unexported. Passing Python objects,
JSON-wrapping hidden fields or sharing native process memory would not implement
that missing boundary. The required protected-pilot command therefore exits 2
with `blocked_native_packet_and_key_codec_unavailable`. The explicit `--component`
mode transports 128 public bytes; it does not verify that artifact's relation,
aggregate private contributions, disclose witnesses or create accepted state.

## Fixed component profile and observers

Three participant slots and three recipient slots are enrolled by exact SHA-256
fingerprints of distinct, ephemeral CA-signed certificates. The coordinator also
has a pinned certificate, with hostname verification and mandatory client
certificates. All actual channels require TLS 1.3. Enrollment is trusted host
configuration, not a claimed role in the message. Round, roster and policy digest
are independently frozen in the coordinator configuration; each process epoch
changes on restart. A CA-signed but unenrolled peer is rejected.

Each participant process stages the same declared public artifact. The coordinator
can see every staged artifact; recipients can see its public delivery after all
three participants, two enrolled recipient readiness records and an explicit
server-owned component release policy are present. This threshold checks public
transport authorization, not cryptographic threshold decryption. The coordinator
never receives raw customer data or private witnesses because this component has
none. Processes share a trusted host/filesystem; certificate files are not an
OS security boundary against that host. Ephemeral secret keys remain in a mode700
temporary directory, with key files mode600, and are deleted after execution.
Only public fingerprints, process observations and public delivery bytes are
retained in evidence.

Identical per-participant delivery is idempotent within an epoch; changed bytes
under the same identity reject. Public delivery retries return the same bits.
A changed delivery ID rejects. The harness actually kills the coordinator with
SIGKILL after an observed public delivery, starts a new process, and checks that
old-epoch requests fail and new-epoch state cannot recreate the delivery without
new enrollment/staging. This is fail-closed state loss, **not durable replay or
accepted-release recovery**. Research telemetry is snapshotted to a file for
inspection and never loaded as protocol state. Durable admission, external
exactly-once dispatch, exposure history and post-crash reconciliation remain
Session 01 integration requirements; no competing ledger is implemented.

## Execution and measurements

From repository root with CPython 3.11 and the OpenSSL command-line tool:

```sh
python3.11 -m unittest discover -s platform/services/secure-aggregation/isolated-transport/tests -v
python3.11 platform/services/secure-aggregation/isolated-transport/pilot.py
# The command above intentionally exits 2: protected pilot unavailable.
python3.11 platform/services/secure-aggregation/isolated-transport/pilot.py --component --artifact /absolute/public-proof.bin --out /tmp/public-transport.json
```

Use a public native artifact from PR231's retained evidence. The caller must
explicitly identify it as public; the harness checks size and transport digest
only. Output retains exact source revision, actual process IDs, TLS versions,
certificate fingerprints, wall/CPU time, per-process maximum RSS, protocol
outcomes and measured application bytes. Coordinator and client sent/received
counts must reconcile. Counts exclude TLS records, handshake certificates,
TCP/IP headers and retransmissions, so they are not network-wire bandwidth.
Wall timers begin at the role action after imports; CPU and maximum RSS are
process-lifetime observations. Killed-process data is the last pre-crash telemetry
snapshot.

Actual cases include a public delivery, identical retries, altered artifact,
impersonation, an unenrolled signed peer, participant release attempt, changed
release/round/roster/policy, SIGKILL/restart and missing state, participant dropout,
insufficient recipients, denied release policy and revoked participant. These
are component transport checks, not a protected aggregation or DP gate. No
financial quality, production privacy or payment approval follows from them.
#79 remains open for supported private Packet/key transport and durable owner
admission/release integration across independent hosts.

## Independent artifact authorization

The coordinator now requires a trusted `expectedArtifactDigest` before listening.
The digest is also included in the frozen transport context. Agreement among all
three enrolled participants does not authorize a different artifact: substituted
bytes reject before staging, cannot form a release quorum, and are rechecked at
delivery. The actual mTLS suite exercises coordinated substitution by all three
peers, denial of release and subsequent recovery with the approved public bytes.
Five policy methods and26transport cases are exercised. This is artifact identity
authorization, not native proof verification or protected aggregation. The
operator-supplied artifact remains public; the protected pilot stays blocked.

Release policy must be an explicit boolean; missing, numeric and string flags fail before listening.

## Canonical recovery provenance

PR236 head193ce0ee3094653a4d9f91f4c7b6d98ce8c3ad0c merged only to the Session02 feature stack. This main-targeted recovery restores its component source unchanged. Evidence already under evidence/ is historical exact-source evidence, not a claim about this recovery revision. A fresh recovery run uses the public native proof produced by the root verifier at0070a29e38233a1a9a06ddc3ebab43ce7492b68d; native verification was separately observed there. Transport itself checks only the approved public byte identity. No approved dataset or financial model is involved.

The pinned upstream interface still lacks public private-Packet serialization/import and resident proving/verifying-key export/import. At roles.rs:84, Packet fields are crate-private and the type derives only Clone; ResearchSession keeps pk/vk private and exposes no key persistence API. No codec is invented here. The protected-pilot gate must continue to exit2. Session01 durable admission/release and independent-host deployment remain integration gaps.

## Trusted configuration and credential gate

`configuration_gate.py --out /tmp/public-transport-configuration` executes the fixed profile validation, actual TLS date/EKU/rotation schedules and the existing 26 public transport cases. Commit source before retaining its evidence; use CPython 3.11.14 and the recorded OpenSSL tool/runtime. Missing tools, modified source, optimized assertions, skips and failures cannot satisfy this gate. Session02 owns canonical promotion.

The coordinator now requires six distinct lowercase SHA256 fingerprints mapped one-to-one to participant-1..3 and recipient-1..3, a unique list of revoked enrolled roles, and the exact context derived from the public artifact, roster and fixed 3/3/2 release policy. Duplicate JSON configuration keys fail. A bad trusted profile fails before creating a listener. Rotation replaces the approved role fingerprint and consequently the roster/context digest; the old certificate is unenrolled and the prior context is invalid. The role list is a per-run trusted snapshot; live revocation/reconfiguration is not implemented.

The TLS test signs ephemeral public certificates with expired/future validity or server-only purpose, then checks the coordinator's observed verification codes, not merely a failing client command. Valid baseline traffic and a newly approved rotated credential execute successfully. The prior impersonation, quorum/dropout, substitution, replay/restart and release-denial schedules are reused. The result still describes separate processes on one trusted host and public fixture delivery, with no durable or exactly-once exposure assertion. The private Packet/key codec remains unavailable.

Initial runs retained a local bind denial from the sandbox and a fixture CA duplicate-subject rejection; the latter was fixed by explicitly permitting multiple public test certificates for one subject. Those outcomes do not count as executed TLS rejections.

## Recipient trust and coordinator rotation

The configuration gate now requires15methods, including three additional real TLS schedules, followed by the unchanged26public transport cases. The recipient verifies a coordinator certificate's expiry, activation date and server purpose even when its exact fingerprint is approved. Those failures occur before any application bytes are received, readiness is recorded or delivery is observed. A validly issued replacement coordinator certificate also requires an explicit new pin; automatic certificate enrollment is not supported. After pin approval, the prior process epoch still rejects and the fresh epoch succeeds.

A revoked enrolled recipient cannot become ready or release the staged public artifact, even after two other recipients are ready and all three participants contributed. A currently authorized recipient can then recover public delivery. The stage observations distinguish TLS verification, recipient coordinator-pin checking, coordinator role authorization and epoch binding. These are volatile public component schedules on one trusted host; certificate rotation is an operator-configured test snapshot, not live configuration reload or owner durable release approval.

Fresh observations and source/runtime hashes are retained separately under `evidence/recipient-trust`. Historical configuration-lifecycle evidence retains its earlier12-method source. `configuration_gate.py` is the same executable handoff for Session02; it hashes the new recipient test file and fails if those methods are absent, skipped or failing. No private certificates, keys or restricted artifacts are exported.

## Durable dispatch grants (#419) in the actual coordinator

With a `dispatch` block in its trusted configuration, the coordinator calls Session01's
`POST /internal/v1/transport-grants/:grantId` route around every physical release send. Without one, behaviour
and the 15-method / 26-case gate are unchanged.

```json
"dispatch": {"apiUrl": "https://api.example or http://127.0.0.1:<port>", "tokenFile": "/path/mode600",
             "ledgerReleaseId": "<uuid>", "grants": {"recipient-1": "<grantId>"}, "minLeaseMs": 2000, "timeoutSeconds": 5}
```

Order inside `Coordinator.handle` `release`:
1. **Existing checks first.** Enrollment, epoch, release identity, policy, recipient quorum, participant count and agreement on the trusted artifact digest.
2. **Rebuild the grant binding.** The coordinator rebuilds the exact binding from its own trusted state: round, context, roster and policy digests; its own certificate fingerprint; the requesting recipient's role and **actual peer certificate fingerprint**; the artifact digest; and `ledgerReleaseId`. It hashes the binding with Session01's canonical JSON.
3. **Open the attempt.** `open_attempt` carries that hash, the coordinator's process epoch and a fresh `secrets.token_hex(32)` nonce. Only `201` is accepted. Any other status, a timeout or a non-JSON reply returns `dispatch_refused` with the route's error code, and no artifact byte is sent.
4. **Check the reply.** The returned `grantId` must be the requested grant, `attemptNumber` an integer from 1 to 5, `replay` false and `releaseState` `possible` or `disclosed`. The returned `bindingHash`, `recipientFingerprint`, `artifactDigest` and `transportEpoch` must match the pending delivery. `leaseUntil` must be a timezone-aware ISO timestamp with at least `minLeaseMs` left. Otherwise the coordinator records `not_sent` (`attempt_binding_unusable` or `lease_insufficient`) and sends nothing. `python3 dispatch_reply_check.py` exercises these refusals against a controlled loopback responder (replies the PostgreSQL route does not emit). It lives outside `tests/` because the configuration gate counts exactly 15 tests there.
5. **Send and record the outcome.** `record_outcome` is:
   - `handed_off` after `sendall` returns;
   - `send_error` if `sendall` raises;
   - `not_sent` if the process aborts after opening but before `sendall`.

   The delivery response carries `dispatchAttempt {grantId, attemptNumber}`, so a recipient can see which attempt it received.

`handed_off` means the local `sendall` returned. It is **not** confirmation that the recipient processed the bytes: this protocol has no recipient acknowledgement, and the coordinator event records `recipientProcessing: "unconfirmed"`. A process that dies after opening records no outcome. The next `open_attempt` settles that attempt as `lease_expired_unknown` (possibly sent).

Interruption hooks are test-only. `testFault` takes `after-open`, `after-send` or `send-raises`. It is refused unless `dispatch` is configured **and** `GEFI_TRANSPORT_TEST_FAULTS=1` is set in the environment.

### Real-process evidence and command

`platform/scripts/test-transport-coordinator.sh` (Session02's bounded command):
- builds disposable PostgreSQL with all migrations and the pinned accountant;
- runs the actual grant route over loopback HTTP;
- spawns real `role.py` coordinator, participant and recipient processes over mTLS (TLS 1.3) through `dispatch_harness.py`;
- checks the ledger independently in `packages/db/tests/transport-coordinator.integration.ts`.

The artifact is the documented 128-byte public proof in `evidence/canonical-recovery/public-proof.bin` (SHA-256 `07514e6d…46cf`).

| Case | Recipient observed | Durable attempts |
|---|---|---|
| Normal delivery, `maxAttempts=1` | 1 delivery, attempt #1; second request `grant_attempts_exhausted` | #1 `handed_off` |
| Lease below coordinator minimum | `dispatch_refused: lease_insufficient`, no bytes | #1 `not_sent` |
| Grant bound to another round / another recipient | `grant_binding_mismatch`, no bytes | none |
| Transport worker membership revoked | `transport_worker_revoked`, no bytes | none |
| `sendall` raises (injected), `maxAttempts=2` | no response; ordinary retry delivers attempt #2 | #1 `send_error`, #2 `handed_off` |
| SIGKILL after open, `maxAttempts=2` | no response; in-lease restart `attempt_in_flight`; after lease, attempt #2 delivered | #1 `lease_expired_unknown`, #2 `handed_off` |
| SIGKILL after open, `maxAttempts=1` | no response; `attempt_in_flight`, then `grant_attempts_exhausted` | #1 `lease_expired_unknown` |
| SIGKILL after send, `maxAttempts=1` | **1** delivery (attempt #1); then `attempt_in_flight`, `grant_attempts_exhausted` | #1 `lease_expired_unknown` |
| SIGKILL after send, `maxAttempts=2` | **2 physical deliveries** of identical bytes: attempt #1 (killed process), attempt #2 (restarted process) | #1 `lease_expired_unknown`, #2 `handed_off` |

In every case the release stays `possible`, with one exposure at the single-release accountant cost, and `cancelBeforeDispatch` stays refused. No outcome confirms, cancels or refunds the charge.

**Guarantee per grant:** `maxAttempts=1` gives at most one physical delivery. A send that was possibly made is never retried, and another delivery needs a new owner grant, which shows in the release history. `maxAttempts>1` gives at least one delivery, with duplicates possible; each duplicate is identified by its attempt number.

All roles ran as separate processes on **one host** (one Linux container), sharing its filesystem. This is not independent-host isolation.

**Remaining deployment prerequisite for independent hosts** (as of the one-host run above; see the next section for what is now configurable):
- the coordinator binds, and clients connect to, `127.0.0.1` only;
- certificates carry `localhost` / `127.0.0.1` SANs only;
- the grant route is accepted over loopback HTTP, or over HTTPS verified against the system trust store.

Running across independently provisioned hosts needs host addresses in the trusted configuration, per-host certificates with those SANs, and the API served over HTTPS with a trusted CA. None of that is exercised here. The private Packet/key codec is still unavailable, so the protected pilot still exits 2.

## Distinct addresses, verified names and recipient deadlines

### Configuration
All keys are optional. Without them, the one-host loopback profile above is unchanged.

| Role | Key | Meaning |
|---|---|---|
| Coordinator | `listen: {"host": "<IP literal>", "port": <0-65535>}` | Bind address (default `127.0.0.1`, port 0). |
| Client | `host` | Address or hostname to connect to (default `127.0.0.1`). |
| Client | `serverName` | Name verified against the coordinator certificate's SANs (default `localhost`), in addition to the pinned `serverFingerprint`. |
| Client | `deadlineMs` (100–60000) | The recipient's own deadline. With it, the client writes its own record: request sent; artifact bytes received or no receipt (deadline, or connection closed); and its local processing check against `expectedArtifactDigest`. |
| Coordinator `dispatch` | `apiCa` | Private CA bundle for the HTTPS grant service. The chain and hostname are verified with TLS 1.2 or later. Without it, the system trust store is used. |

Other behaviour:
- **No ambient proxy:** the grant client ignores `HTTPS_PROXY` and the like, so the bearer token goes only to the configured service.
- **Departure check:** after an attempt opens and immediately before `sendall`, the coordinator checks whether the recipient has closed or written anything. A recipient that left (for example, its deadline expired) gets no bytes, and the coordinator records `not_sent` / `recipient_departed_before_send`.
- **Certificates:** `pilot.certs(root, sans)` issues per-role certificates with the SANs given.

### Deployment command (network namespaces, one host)
```
sudo TEST_ACCOUNTANT_PYTHON=... TEST_ACCOUNTANT_ROOT=... TEST_ACCOUNTANT_SOURCE_REVISION=... \
     [TEST_TRANSPORT_COORDINATOR_DATABASE_URL=postgres://.../x_test] [TEST_TRANSPORT_POSTGRES_RESTART_COMMAND=...] \
     [TEST_TRANSPORT_EVIDENCE_DIR=...] platform/scripts/test-transport-netns.sh
```
The script runs `topology.py setup`, which creates the bridge `gefi-br0` (10.77.0.1, which also hosts the grant service) and one namespace per role:

| Role | Address |
|---|---|
| coordinator | `10.77.0.10` |
| participant-1..3 | `.11`–`.13` |
| recipient-1..3 | `.21`–`.23` |

Each role has a `<role>.gefi.test` name in its own `/etc/hosts`. The script then runs `topology.py probe`, the 10-case `transport-netns.integration.ts`, and `teardown`. It requires root and iproute2.

**Isolation actually tested** (`topology-probe.json`):
- **Separate per role:** a network namespace with its own interfaces (`lo` plus one veth), loopback, routes and sockets, and its own hosts file. Observed: a recipient cannot reach the coordinator's `127.0.0.1` listener (connection refused), but reaches its address.
- **Shared:** kernel, clock, filesystem, PID namespace and user. This is **not** independent hosts.

### Delivery ambiguity: what each party knows
For every attempt, the evidence separates:
1. **Local send completed:** the sender's durable outcome; `handed_off` means `sendall` returned.
2. **Peer received the artifact bytes:** the recipient's own record.
3. **Recipient processed them:** the recipient checked the digest locally.

The protocol has **no recipient confirmation**, so 3 is always **unknown to the sender and to the durable record**.

| Case (recipient deadline 1 s, lease 6 s) | `maxAttempts` | Durable attempts | Recipient observed | Duplicate |
|---|---|---|---|---|
| Grant service delays `open_attempt` 2 s | 1 | #1 `not_sent` / `recipient_departed_before_send` | no receipt (deadline); retry: `grant_attempts_exhausted` | — |
| same | 2 | #1 `not_sent`, #2 `handed_off` | no receipt; retry receives attempt #2 | no |
| Coordinator stalls after its departure check, sends after the deadline (test fault) | 1 | #1 **`handed_off`** | **no receipt**; retry exhausted | — |
| same | 2 | #1 `handed_off`, #2 `handed_off` | no receipt for #1; receives #2 | no (2 sends, 1 receipt) |
| SIGKILL before send | 1 | #1 `lease_expired_unknown` | connection closed, no bytes; then `attempt_in_flight`, `grant_attempts_exhausted` | — |
| same | 2 | #1 `lease_expired_unknown`, #2 `handed_off` | no bytes; then receives #2 | no |
| SIGKILL after send, before the outcome is recorded | 1 | #1 `lease_expired_unknown` | receives #1 and processes it | no |
| same | 2 | #1 `lease_expired_unknown`, #2 `handed_off` | receives **#1 and #2** (identical bytes) | **yes**, attempts 1 and 2 |

In every case:
- the release stays `possible`, with exactly one exposure at the single-release accountant cost;
- the attempt history and exposures are identical after restarting the grant service **and** PostgreSQL.

**What this means:**
- `handed_off` is not proof of receipt: the stalled send reached a recipient that had already given up.
- `lease_expired_unknown` covers both "never sent" and "sent and processed".
- A one-attempt grant never duplicates, but it can deliver nothing.
- A retrying grant delivers when the peer comes back, but it can duplicate after a crash between send and record.

### Remaining requirements for independent hosts
- **Host topology:** distinct machines (or VMs) with their own kernels and clocks, and a real DNS name per role. The hostnames above are hosts-file entries.
- **Certificate issuance:** per-host certificates from a provisioned CA. Here, `pilot.certs` and the grant-service CA are ephemeral and created locally.
- **Revocation:** a live revocation channel (here, the trusted role list).
- **Grant service:** an operated deployment of the HTTPS grant service with its CA distributed to coordinators. Here it is a test fixture on the bridge address.
- **Clocks:** clock-skew bounds across hosts. Lease checks assume close clocks, and here the clock is shared.
- **Security boundary:** firewalling between roles. Namespaces here share one bridge with no filtering.
- **Payload:** the transported artifact is the documented 128-byte public native proof, `evidence/canonical-recovery/public-proof.bin` (SHA-256 `07514e6d…46cf`), produced by the root verifier at `0070a29`.
  - The relation is `transported_bytes_only_unverified_relation`: coordinator and recipient check only its byte identity and digest, and no proof is verified in these harnesses.
  - Private Packet/key transport is still unavailable, and the protected pilot still exits 2.
