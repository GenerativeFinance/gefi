# First genuine local relation evidence

Tested adapter source: `3bada709836e5cc41a5709c2c6871f5c89c9af22`; dirty: `False`.
Upstream pin: `1a8192fb1552ae4e124ef305841e81f540079d43`. This is one local public synthetic
fixture, not a network pilot, privacy guarantee or supported full financial model.

Actual native output: **9**. Genuine positive and nine negative checks passed:
flipped/zero/malformed/truncated/oversized proof, wrong output, wrong approved
key/parameter identities, and substituted statement even after recomputing its
hash. `proof.bin` is the actual 128-byte compressed Groth16 proof;
`statement.bin` is the existing 92-byte GeFi canonical statement. Public inputs
are in `statement.json`; no setup trapdoor, private blindings or key bytes are
published. Exact proof, statement, key and parameter digests are in measurements.
The ephemeral upstream session key is not exported, so exact retained proof
reverification after restart is unavailable. Re-running makes a fresh proof/key.

Eleven required native/adapter tests passed (`adapter-tests.log`), plus three
Python contract test methods across 93 shared fixtures and both canonical golden
hashes, two upstream Rust proof regressions, and upstream CLI conformance:
261 accepted, 11 rejected, 1,040 rounding cases. No missing-backend test is skipped.

Single local diagnostic: setup+prove 0.912074 s,
verify 0.012512 s, process peak RSS 37568512 bytes.
Witness/proving phases are separately recorded. These are **one repetition** on
macOS arm64 / Python 3.11.14 / Rust 1.85.1; no scalability conclusion.
Key/parameter byte sizes and network cost remain unmeasured, explicitly null.

A fresh native wheel built using the locked source and upstream's binding build
configuration. Wheel notices passed the pinned upstream checker; wheel/source/
toolchain hashes are in `build-provenance.json`. The first build attempt from
upstream's root failed because its root pyproject is not the binding's build
configuration; rerunning from the documented `bindings/` directory succeeded.
Rustup bootstrap also required its conventional executable name; no cryptographic
claim or passed build was inferred from either corrected setup failure.

Existing v1 Evidence is used without a ProofManifest because its current prover
enum cannot correctly label FZKML Groth16. HTTP expected context/backend/key policy
and durable replay/acceptance remain integration blockers. Reverification of the
same proof is intentionally reported as cryptographic success, not replay safety.
