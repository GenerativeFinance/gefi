# Isolated authenticated transport component — #79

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
