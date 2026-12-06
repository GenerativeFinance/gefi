# Current aggregation and isolated-role handoff — Refs #78 #79

Current main `e7e032f64eb2a83017abb9adf0e382b35ff8b0f3` contains #430,
#446 and #505. They supply distinct profiles, not one protected production
deployment. Earlier reports and failures remain retained at their original
sources. The original handoff was documentation/evidence only. The opt-in candidate
below adds native integration tooling without changing the accepted numeric pin,
upstream encoding, API, migration or shared CI.

| Profile | What actually executes | Assurance and limitation |
| --- | --- | --- |
| Legacy Rust HTTP boundary | Strict bounded input refusal; central mask410, structurally valid aggregate503 | No XOR/hash substitute, no accepted numerical cohort or central raw-update/seed masking |
| Scalar native research fixture, FZKML `1a8192fb1552ae4e124ef305841e81f540079d43` | One native process; three scalar clients, three recipients, two release shares; independent weighted reference36/4→9 | Genuine bounded research arithmetic; no isolated transport or GeFi application acceptance |
| `public-artifact-transport-component-v1` | Separate coordinator/participant/recipient processes and ephemeral role certificates on one trusted host, actual mutual TLS | Public128-byte artifact identity/delivery only; no native verification, numerical aggregation or private Packet/key execution |
| Upstream Packet pilot, FZKML `301d56cbc97da6090a3755f90a954dce71c9e184` | #505's separate Linux Unix users/netns, role-local keys and bridges; actual client→recipient frames, 2-of-3 recipient release and reference36/4→9 | TLS-channel confidentiality; upstream169-byte SealedPacket is unencrypted and packet-encoding/DEC-8/DEC-10 review remains pending. Upstream authority is not S01's application ledger |

| Opt-in HPKE candidate, FZKML `90c4bc94edbd48db827f4af1bbe33813e01f180a` | Separate native role processes over mTLS, upstream115-byte HPKE frames and typed persisted recipient keys; exact-byte retry and successful coordinator recovery | Unmerged upstream #272, unreviewed cryptography. Executed portable topology shares one UID/trusted host. No GeFi durable application acceptance or DP |

The GeFi numeric verifier remains on `1a8192fb`, public `fzknum-1.0.0`,
`numeric_statement_only` / `applicationBinding:not_proven`. The transport-only
pin does not upgrade that receipt or authorize application-round completion.

## New private Packet/key candidate

[V2-CANDIDATE.md](packet-transport/V2-CANDIDATE.md) records the explicitly
opt-in upstream #244/#272 implementation, exact pin/build artifacts and genuine
14-case execution plus the three-case revocation extension (two pass, one fails
because a revoked credential is refused only after recipient Packet delivery).
The unpatched default extended candidate gate remains red. A separately named
[Rust credential-preflight overlay](packet-transport/CREDENTIAL-PREFLIGHT.md) now
checks the same signed credential and current authority revocation store before
Packet delivery; the original failed profile remains retained. It supersedes neither the old Linux profile nor its retained
failures. Coordinator recovery succeeds in the candidate using cached exact
submissions; the older301d56cb run still fails as originally observed.
Software/key review, production enrollment and owner release composition remain
activation prerequisites. `blocked_sampler_unavailable` is unchanged.

## Earlier fresh main-profile checks

Executed source `92d3d03842f4704784e0b545e1e25cd757920daf` differs from the
main base only in native verifier observations/evidence; all aggregation,
simulation and transport source/lock/test files used here are byte-identical to
main. `evidence/current-main-handoff/source-parity.json` records that comparison
and exact hashes. That earlier repetition changed documentation/evidence only; the candidate
integration below has its own tested revision and does not inherit those checks.

- **20/20** Packet bridge parser/socketpair methods, zero skips. These include
  the merged malformed hello byte-array and nesting corrections. They are not
  a fresh execution of the Linux native roles.
- **26/26** actual separate-process public-component mTLS cases, zero skipped
  cases: successful public delivery, unauthorized role/context, participant and
  recipient quorum, duplicate/changed delivery, revocation and restart/epoch
  schedules. The full per-case names/outcomes are retained in `transport.json`.
  Seven coordinator process instances across scenarios and51 participant/
  recipient client invocations ran on one trusted macOS host. This is process
  separation, not Unix-user/netns isolation or independent-host measurement.
- **4/4** Rust HTTP aggregation boundary methods, zero skips: malformed/oversized
  input, invalid contributions never counted, and no central masking endpoint.
- **12/12** Python simulation boundary methods, zero skips. Simulation remains
  explicit and never reports private aggregation, DP or proof execution.

CPython3.11.14, macOS26.5.2arm64; Python TLS OpenSSL3.5.4 and certificate CLI
OpenSSL4.1.0 are separately identified. Rust1.91.1 used the unchanged locked
aggregation dependency set. The public transport repetition took4.0007315seconds
including scenario setup/certificate/process overhead. Its public artifact is
128bytes, SHA256`07514e6d3f10d33c08ff37803533e9a47e023a5b2a62527683fdf997578146cf`.
Per-edge actual application bytes and process observations remain in the report;
they exclude TLS records/certificates, TCP/IP and retransmissions. No general
network throughput, private-data performance or proof validity is inferred.

Retained setup failures: the first invocation named a nonexistent artifact path;
the first offline Rust command lacked locked crate `zmij`. Corrected invocation
and locked dependency fetch produced the successful results above. Neither
failure is counted as a pass. No existing shared process/database was altered.

## Earlier Linux native evidence and remaining criteria

#505's retained12-case Linux run remains the evidence for the upstream Packet
processes. It is not replaced by these portable parser/public-transport checks.
Its all-three-client requirement aborts participant dropout; two recipients
still suffice. Role/transport impersonation and changed-context cases reject at
their documented local or bridge boundaries, not at an invented proof boundary.
Authority and recipient restart recover on their own stores. Coordinator restart
retains authority admissions but loses the in-memory cohort; retry encounters
recipient-equivocation, and cancellation aborts with no disclosure. Earlier
accepted-release/exposure records are not composed with S01's application ledger.

#79 explicitly permits separate processes or environments. Independent hosts
are therefore not a missing acceptance criterion. The single-host kernel,
filesystem, clock and root remain trusted observers; two colluding recipients
can reconstruct a participant contribution under the declared research profile.
The clean aggregate itself can reveal information, and no DP is established.

Concrete next deliverables:

1. Review the Packet/key and explicit credential-preflight candidate profiles,
   preserving the existing codec and unpatched failure. The native pre-hello
   revocation correction adds no GeFi encoding or ledger.
2. Review/promote the candidate recovery profile. Successful coordinator
   reconstruction with exact cached resubmissions is now observed at90c4bc94;
   the old301d56cb profile still fails closed. Neither is a GeFi ledger receipt.
3. S01 project-authorized enrollment/current credentials, durable application
   admission and release/exposure composition, plus S02's separately approved
   application-aggregation receipt. The current numeric receipt is ineligible.
4. Actual protected-runtime/enrollment/sampler activation under #64; the existing
   public component/pilot cannot supply it. Mid-round upstream credential
   revocation and certificate lifecycle remain unexercised in the native pilot.

Those specific criteria keep #78/#79 open. Required native gates must fail when
their backend is missing. S02 owns canonical collection/promotion; S03 must keep
public transport, Packet research, numeric proof, privacy and application
acceptance separately labeled. No protected deployment is claimed here.
