# Private-context research regression gate (#80)

This isolated executable calls the **actual pinned Rust API** for FZKML's
protected scalar private-transition relation. It generates a real proof, checks
32 explicit outcomes and retains the proof plus per-case boundary/reason. It
adds no HTTP route, shared wire serializer, ledger, enrollment or GeFi acceptance
path. Source is immutable FZKML
`1a8192fb1552ae4e124ef305841e81f540079d43`; Cargo.lock retains the upstream locked
versions of shared registry dependencies. Upstream is Apache-2.0. Only GeFi test
harness source and public synthetic proof/diagnostics are included here.

## Actual boundaries

A trusted-key native proof for synthetic w=8,x=16,y=16 is checked under its real private
relation key. Features/labels and Pedersen blindings are internal to the native
witness API. The context, commitments and output proof are public; the fixture
inputs are deliberately public synthetic data, not private customer records.
There is no DP or financial-quality claim.

Eleven supported context mutations cover session, the coupled round/parent
sequence, parent model, policy, preprocessing, initialization, ordered roster
member, roster weight, recipient key, issuer and authority. Each first rejects
the old envelope at its context guard, **then still fails actual native proof
verification after context/child/weight identifiers are recomputed**. This
checks more than comparing a caller's supplied hash. Binding a policy ID does
not evaluate its policy semantics or authorize the policy. For a policy mutation, the
client also re-signs the rebound envelope: recipient validation reaches native
verification and rejects the old proof before examining the stale private packet.

Four envelope-only mutations (weight, child-state ID, client signature and
credential entity) deliberately leave the numeric proof valid. The recipient
rejects each at its lineage/authentication boundary. **A caller must not treat
`Parameters::verify == true` as authenticated contribution acceptance.** This
is the concrete Session 01 handoff; trusted expected context and complete
contribution validation are both required. It is not a new accepted-state
implementation in this test harness.

Additional cases reject unsupported dimension/encoding/optimizer/hidden state,
noncanonical roster, malformed/truncated/oversized proof and substituted output
commitment. A second real setup supplies a foreign verification key with spoofed
key-ID metadata; it cannot verify the original proof. A fresh proof created
under that rogue key is valid under the rogue key, but the trusted native key
and authenticated recipient reject it even with approved-looking metadata and
a genuine client signature. Both actual proof artifacts are retained. Identical recipient
redelivery is idempotent only in that process's memory. Durable replay/crash
research tests remain separately in PR #221; GeFi's durable acceptance is not
established by either fixture.

## Reproduce and retain evidence

Use the upstream Rust **1.85.1** profile. From the GeFi repository root:

```sh
cargo +1.85.1 build --release --locked --manifest-path platform/services/zk-verifier/fzkml-context-gate/Cargo.toml
cargo +1.85.1 clippy --release --locked --manifest-path platform/services/zk-verifier/fzkml-context-gate/Cargo.toml -- -D warnings
python platform/services/zk-verifier/fzkml-context-gate/run_gate.py --binary platform/services/zk-verifier/fzkml-context-gate/target/release/gefi-fzkml-context-gate --output /private/path/new-native-gate
```

Build the binary from the source being recorded; if using `CARGO_TARGET_DIR`,
pass that directory's binary to the collector. The POSIX collector requires a
clean committed checkout, the existing Python contract dependency, a fresh
output directory, 32 outcomes and a matching 128-byte proof artifact. Native
failure or a missing binary/toolchain is an error, never a skipped genuine gate.
It enforces 300 seconds wall/CPU and 16 MiB per child log. Measurements include
exact child CPU/peak RSS from `wait4`, exclude compilation, and do not claim a
memory ceiling. The collector emits existing v1 Evidence; diagnostic JSON is not
a GeFi service contract. No private packets, shares, signing keys or setup keys
are serialized.

The measured workflow includes two fresh setups and two proved contributions (trusted and rogue key),
not three-client aggregation. It must not be compared as the same workload as
PR #219's three-client/SQLite fixture. One retained run supplies neither a
latency distribution nor a scalability claim. The report measures both proof
files and the upstream Context/Contribution JSON sizes through upstream
Serialize implementations, without adding a wire serializer or dumping private
packets. Opaque private packet encoding, setup/key export and network/key-
distribution sizes remain unknown. No portable verification key is exported by this harness.

Session 02 retains CI and the approved backend/context contract; Session 01
retains expected-context authorization, API/DB state and atomic acceptance.
Cross-tenant access, application stale-policy/replay and authenticated transport
remain blocked integration tests. No independent protocol/security review or
#79 network pilot is claimed; #80 stays open.
