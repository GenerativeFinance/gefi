# Cryptographic assumptions

- Hash function: SHA-256 for commitments and domain separation labels (`gefi/v0/...`).
- Signatures: ed25519 in the Rust services (prototype keys must never be committed).
- SecAgg masks: derived via HKDF-SHA256 from pairwise seeds (prototype).
- ZK: the one defined relation, `fzknum-1.0.0`, uses FZKML BN254 Groth16 with one locally generated research key per verifier session, not a production setup ceremony; its status is `research_candidate` (`apps/web/src/lib/m8/public-proof-records.json`). Soundness inherits from Groth16, that circuit's correctness and the key setup. No EZKL/Halo2 circuit exists in this repository; EZKL was the original plan (see `protocol.md`, ZK tooling).
- Workers are **not** a trusted proving environment.

Separate experimental cryptography (`circuits/`, research notebooks) from the service paths (`services/secure-aggregation`, `services/zk-verifier`). Neither service path is production-ready: the API refuses production start-up until a committed security gate review records `decision: go`, and none does (`apps/api/src/runtime-config.ts` L20, L113-L141).
