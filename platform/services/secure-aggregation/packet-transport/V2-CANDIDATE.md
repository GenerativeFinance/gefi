# Opt-in HPKE Packet/key integration candidate — Refs #78 #79

This page retains the **unpatched** upstream candidate and its failed revocation
gate. The separately selected [credential-preflight overlay](CREDENTIAL-PREFLIGHT.md)
corrects that native pre-delivery refusal using the same codec, relation and store.
It does not erase the unpatched result or imply production/profile approval.

This profile consumes FZKML's existing Rust HPKE codec and typed persisted keys,
without adding a GeFi serializer or cryptography. It exercises actual participant,
coordinator, recipient and authority processes through the existing mutually
authenticated TLS bridge. It is synthetic research integration on a trusted host.
The default legacy pilot and its earlier Linux evidence remain available.

## Exact implementation and scope

- Profile: `gefi.upstream-hpke-candidate.v1`.
- Upstream: `90c4bc94edbd48db827f4af1bbe33813e01f180a`, the unmerged
  [FZKML #272](https://github.com/FZKML/fzkml/pull/272) composition candidate,
  incorporating [#244](https://github.com/FZKML/fzkml/pull/244)'s HPKE work.
- Upstream packet specification says implemented but `reviewed:false`.
  Policy/review approval is not inferred from this run.
- Rust1.85.1, upstream `Cargo.lock --locked`. Build helper refuses a dirty tree
  or any other revision. Binaries, relevant source/spec/lock files and copied
  software notices have exact hashes in the retained provenance.
- Upstream HPKE0.13.0 base mode: X25519-HKDF-SHA256, HKDF-SHA256,
  ChaCha20-Poly1305. The upstream sealed frame is115 bytes: format/version,
  recipient index,32-byte encapsulated key and81-byte ciphertext. Plain Packet
  content is65 bytes. AAD binds context, serial, contribution and recipient.
- Each recipient gets only its own typed signing/encryption key files. The
  candidate validates key-role/public-manifest binding. GeFi copies no new
  cryptographic implementation. The fixture operator bootstraps and can access
  all keys: this is an explicit trusted observer, not an independent custodian.
- The accepted GeFi numerical verifier remains at `1a8192fb`, public
  `fzknum-1.0.0`, `numeric_statement_only`, `applicationBinding:not_proven`.
  The candidate public receipt is upstream aggregation-v2, **not** that DTO or
  authorization for a GeFi application round.

## Executed cases and rejection boundaries

The initial complete matrix passed14/14 at GeFi source
`6a538051272ab36218b91af159c29fc9760c68a0`, with zero skips. The stricter complete14/14 run at
`364deec29f05e85626f063e56b9c637e0238491a` also passed, requiring absent release,
no pre-trigger aggregate disclosure, successful final clients/coordinator and
identity-preserved possible-exposure rows. Exact observations are retained under
`evidence/hpke-candidate`.
No unavailable backend, filtered test or earlier failure is counted as a pass.

| Case | Observed decision and scope |
| --- | --- |
| release | Three real client proofs and nine115-byte sealed frames;36/4→9 matches an independent reference; upstream native receipt verifier accepts |
| recipient-dropout | After acknowledgements, recipient3 dies; two surviving recipients release the same result |
| insufficient-recipients | Only one recipient runs; every participant fails, no release, explicit cancellation |
| participant-dropout | Only two of three required participants submit; no release; cancellation. This fixed profile does not silently lower quorum |
| threshold-failure | Two recipients die after admission but before release; native coordinator refuses; no release. Cancellation retains all existing possible-exposure rows and adds an abort observation |
| duplicate-delivery | Participant1 resubmits its cached exact contribution/frames before final cohort admission; retry succeeds without changing cached material or duplicating the aggregate |
| recipient-restart | Recipient2 is killed/restarted on its durable store and same typed keys; successful release |
| authority-restart | Authority is killed/restarted on its durable store before release; successful release |
| coordinator-restart | Authority admissions persist; restarted coordinator reconstructs its cohort from both admitted participants' exact cached retries, then participant3 completes the round; successful release |
| changed-context / changed-roster | Modified participant manifest is rejected locally before delivery; valid participants2/3 are controls. This does not exercise an authorized live roster replacement |
| wrong-recipient-key | Recipient2 receives recipient3's typed encryption key; native role/key/manifest validation refuses startup; no quorum or release |
| transport-identity | TLS client2 certificate with forged client1 hello key is refused by the bridge before the native role receives the submission |
| postrelease-restart | Authority restart preserves the exact public receipt and14 observer rows; native verifier accepts the retained receipt again |

Six separately executed upstream Rust `sealed_packet` tests passed: addressed
recipient positive, wrong key, ciphertext tampering, changed context, oversized
frame and recipient restart/exact redelivery.92 other Rust methods were filtered,
not executed passes. Seven retained public receipts were independently reverified with the actual
pinned native binary. The bridge/gate Python suite passed25 methods, zero skips,
including actual missing backend, substituted binary/wrong revision and required
explicit opt-in controls. A missing native backend exits2 before success evidence.
These Python controls do not substitute for the real Rust matrix.

Earlier failed runs are retained: portable ownership incorrectly inherited a
root-only step; the next run passed12/13 but waited for the killed coordinator
instead of its replacement. Both harness defects were corrected. The focused
coordinator recovery then passed1/1, followed by the complete14/14 run. The old
301d56cb Linux run's genuine retry-equivocation failure remains separately true
for that old pin.

## Retained native revocation failure — required gate remains red

A separate three-case extension at GeFi
`876fdcab` passed certificate withdrawal and revocation of an accepted
participant before freeze. It **failed** native credential revocation before
admission: client3 returned `revoked-credential` and was never accepted, but all
three client3→recipient edges already carried sealed Packet messages. Clients1/2
were valid controls and their admissions survived authority restart. The
upstream journal still reported aggregate disclosure `none`; that does not mean
no recipient saw a share. The gate exits1 and retains this failure. A fresh targeted rerun at
`d640a8756dcf714b7c4e605732151c41f637b1a1` confirmed the same three deliveries,
with required and observed rejection stages recorded separately. The original
extension report's `rejectionBoundary` field described the expected stage; the
confirmed report corrects that label without altering the failed result.

The native operator CLI needs its fenced writer, so the harness reaps authority,
revokes credential3 on the same ledger and restarts authority before the next
client or freeze. This is an actual operator-controlled revocation schedule,
not a tested online GeFi identity API or instantaneous mid-flight revocation.
The 14-case complete matrix remains independently passing. The default extended
17-case candidate gate is **not qualified**:16 distinct cases pass and this one
fails. No canonical promotion or issue closure is justified by counting only the
passing subset.

Required owner/upstream boundary: make current credential authorization decisive
before delivery, or agree an explicitly different reviewed disclosure policy and
receipt. GeFi must not invent another issuer, revocation ledger, serializer or
success flag. S01's live credential/enrollment boundary and S02's profile review
must resolve that composition. The candidate's aggregate journal is not evidence
that a revoked participant's Packet never reached a recipient.

## Topology, observers and measurements

The executed profile is `trusted-processes`: one macOS host, one UID, separate
native role processes and per-role Python bridges. Each connection uses actual
TLS1.3, role hostname verification, pinned ephemeral certificates and enrolled
hello-key binding. Mode0700 role directories contain only that role's keys, but
same-UID processes are **not** isolated against hostile code or the host operator.
Kernel, clock, filesystem, PID space and bootstrap operator remain trusted.

Upstream recipient-i decrypts only its addressed share/blind; two colluding
recipients can reconstruct an individual contribution. Coordinator and authority
receive no Packet messages, but learn contribution/admission metadata and the
released clean aggregate/forwarded release shares under the upstream profile.
Client-i knows its own witness/update. The operator knows bootstrap keys and
public status/receipts. Bridges are inside each role's trust boundary; their
message-marker checks record routing, not a cryptographic confidentiality proof.
Raw TCP readiness probes are retained as TLS refusals and carry no role frames.

The initial release run observed101,960 outbound application bytes sent and19,210
received over17 spliced connections (counted only at the outbound endpoint, not
both ends). This excludes TLS/certificate/TCP/IP overhead and retransmissions.
The longest waited native process lived11.340s; peak native RSS23.859375MiB,
peak bridge RSS25.796875MiB. These are observations for this fixture, **not**
resource enforcement bounds or general throughput. Raw historical `maxRssKiB`
fields carry an explicit `rssUnits`: Darwin values are bytes, Linux values KiB.
The companion summary normalizes them to bytes. Missing costs remain unavailable.

The upstream native authority's observer journal is not S01's PostgreSQL ledger.
Released cases retain14 observer rows, `accounted_count:0` and
`accountant_root:null`; no randomized privacy mechanism runs. The clean sum is
exposed. `blocked_sampler_unavailable` and protected-unit enrollment prerequisites
are unchanged. Software notices confer no dataset/model redistribution rights.

## Executable handoff

From this committed GeFi checkout, provide a separate clean exact upstream tree:

```sh
python3 platform/services/secure-aggregation/packet-transport/build_v2.py \
  --upstream /path/to/fzkml-at-90c4bc94 --out /tmp/new-hpke-bin
python3 -m unittest discover \
  -s platform/services/secure-aggregation/packet-transport/tests -v
python3 platform/services/secure-aggregation/packet-transport/pilot_v2.py \
  --allow-unreviewed-upstream --bin /tmp/new-hpke-bin --out /tmp/new-hpke-run
```

Use the upstream Rust toolchain's environment for `build_v2.py`. The helper
copies the upstream license and Rust dependency notices alongside the binaries.
Local provenance verifies operator build identities; it is not remote attestation.
Commit core driver sources before running; the runner records exact source hashes
and fails if they change during execution. Private temporary key/runtime state is
deleted; public receipts, public anchors, frame hashes and observations remain.

S02 may explicitly require `--topology linux-users-netns` on a root Linux runner
with the original pilot prerequisites. This mode reuses existing Unix-user/netns
isolation and refuses unavailable Linux/root rather than falling back. **It was
not executed in this macOS run.** No hosted candidate CI success is claimed.
S02 owns canonical collection/promotion. S01 owns project-authorized enrollment,
trusted application bindings and durable admission/release/exposure composition;
S02 must approve a distinct application-aggregation receipt before that boundary
is composed. S03 should display these guarantees separately.

#78/#79 remain partial pending the native revocation/delivery boundary, an
approved/reviewed candidate profile and owner
application-boundary composition. Separate processes satisfy the issue topology;
independent hosts are not an invented acceptance requirement. This patch supplies
the previously missing executable private Packet/key and successful recovery
candidate, rather than claiming production approval from a passing research run.
