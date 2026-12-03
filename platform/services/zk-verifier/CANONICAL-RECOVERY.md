# Main-targeted service recovery — #74 / #75 / #80

PR231 (fde18d3), PR235 (a4eeffa), PR236 (193ce0e) merged into Session02 feature branches. At main d93fcb9332afebbdab367cc9be4eb858a36d483b, the root verifier still exposed only unavailable v1. This recovery restores the existing genuine adapter to the root executable, alongside its existing readiness and explicit unconfigured-demo guard. It does not promote the transport or contribution studies implicitly.

The approved Session02 v2 contract is cherry-picked unchanged from e3a47a4 (13514ad here). Main's package exports are preserved. The native implementation is recovered from fde18d3 and PR303's tested186dc9b, then strengthened with immutable-admission recovery tests. No API, ledger, accepted statement serializer or upstream relation is replaced. The pinned FZKML revision remains1a8192fb1552ae4e124ef305841e81f540079d43; supported relation is fzknum-1.0.0 (92-byte statement,128-byte Groth16 proof).

## Evidence and reproduction

Historical exact-source observations are distinct from the final integrated candidate:

- PR303 source186dc9b: actual Ubuntu24.04 x86_64/Rust1.91.1 run47105624424 passed36 resource/recovery cases with0skips, normal executable proving/verification, HTTP boundary, parent-death cleanup, strict Clippy and existing genuine suite. Artifact15720666562 is retained. Kernel7.0.0-1020-azure; production binary SHA256 c3da25d2be39e630efd3dcf098ed77ca74b580fd2ef13b8a4b3e8e5898492628.
- Recovery source0070a29: actual Mac arm64/Python3.11.14 root executable + independent authenticated broker passed10 cases,0skips. Binary SHA2562edc9ddaef221cc84b0e50f8620c89d9d7383b214d31567888b558a3085d41fd. Strict Clippy passed on Rust1.100.1. Source3b7eb5e passed10Rustmethods (6lib+4main); the Linux-only gate is not counted on Mac.
- Accepted contract checks:26TypeScript cases and1Python fixture method passed; schema/API typechecks passed. The contract source is unchanged from the owner commit.

The focused Linux workflow must execute the final candidate; older source results alone do not satisfy that gate. It now requires39 native cases, including actual rejection of each old admission before fresh genuine recovery, and10 root executable/broker cases in research_linux_process mode. Evidence contains source/runtime identities, actual public proof bytes, exit reasons and hashes. Missing backend/enforcement fails; no skip satisfies the required gate.

```sh
python3 platform/services/zk-verifier/resource-conformance/run.py --toolchain 1.91.1 --expected-source "$(git rev-parse HEAD)" --out /tmp/fresh-recovery-evidence
```

## Owner handoff and boundaries

Session01 supplies immutable authorized admission/context and approved active key from its durable API, and owns acceptance, exposure, release and payment. Failure invalidates the native key: a replacement requires newly authorized identities; historical admissions cannot be rebound. Periodic and final broker checks do not replace durable acceptance. Session02 owns shared contracts and canonical required-CI promotion; the separate focused workflow only produces service evidence.

All genuine results remain numeric_statement_only/applicationBinding:not_proven. RLIMIT_AS bounds per-process virtual address space, not aggregate RSS. This trusted worker is not an arbitrary-code network/filesystem sandbox. Keys are ephemeral; runtime identity is configured by the trusted host, not remote attestation. This recovery establishes no private Packet codec, multi-host private pilot, validated privacy sampler, financial value or production acceptance.
