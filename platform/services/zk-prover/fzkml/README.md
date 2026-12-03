Current additive integration: Session02's verifier-v2 contract is approved and
implemented by [PR231](https://github.com/GenerativeFinance/gefi/pull/231).
Session01's [actual native/PostgreSQL evidence](https://github.com/GenerativeFinance/gefi/blob/159d0f9/platform/docs/evidence/issue-76-v2-native-postgres.md)
now contains eight passing service-boundary checks, including a real valid numeric
proof with an invalid contribution signature rejected independently. The local
v1 adapter below still omits a native ProofManifest because v1 enums are unchanged;
a numeric-only v2 receipt cannot establish private application acceptance.
Original proposal/blocked-integration statements below describe the earlier local
fixture stage, not the current additive HTTP integration.

# Pinned local FZKML adapter — Session 04 / #74

This adapter invokes actual Rust-owned BN254 Groth16 proving and verification
through FZKML's existing PyO3 binding. It supports one **public synthetic research
relation**, not the 92 complete financial workloads or a production proof service.
Refs #74/#75/#80; no application acceptance completion is implied.

## Pin and scope

`upstream.lock.json` pins FZKML main at
`1a8192fb1552ae4e124ef305841e81f540079d43` with source/lock/license hashes.
This was the actual main revision at inspection, not inferred from a feature
branch's merged badge. `capabilities.json` is queryable without key setup:

```python
from adapter import capability
print(capability())
```

`Adapter(configuration)` requires exactly the declared relation, shape, scale,
optimizer and one step, with exact configuration types. Unsupported configurations
fail before importing the native backend or allocating a research keypair.
All public statements use **existing `gefi.contracts.v1` PublicStatement**,
`canonical_statement_bytes` and `canonical_statement_digest`. There is no second
statement serializer. The upstream batch is the first 84 bytes of that 92-byte
statement; proof bytes remain upstream's canonical 128-byte encoding.

Implemented relation: exactly three ordered clients, one feature/sample each,
common scalar weight, no bias, one SGD step with learning rate 1/4, scale 16,
inputs [-32,32], public aggregation weights 1..4 and output [-80,80]. Apply
round-to-nearest/ties-to-even at each specified division, without saturation,
field wrap or reordered rounding. A separate exact Fraction reference checks the
declared output before expensive proving. Counts are aggregation weights, not
claims that those sample counts trained. Full spec is upstream
`specs/numeric-contract-v1.json`; its digest is checked against the compiled wheel.

**Visibility:** weights, features, labels, counts and output are all public.
Derived arithmetic witnesses being internal does not make the training data
private. No DP, hardware attestation, participant identity, authorized roster,
model quality, durable replay or production setup guarantee follows.

## Key and resource policy

One operator-local `ResearchSession` owns a fresh OS-random research keypair.
There is no imported/caller key API. Key and proving-parameter digests must match
that session; a different key cannot verify even if artifact metadata is changed.
This is not an audited ceremony. Upstream exposes key digests but not serialized
keys: after restart the old verification session is unavailable. Key sizes are
reported unknown rather than fabricated or omitted from claimed workflow costs.

Strict byte/dimension/range checks bound each call: batch 84 bytes, statement
92 bytes, proof 128 bytes. The diagnostic runs a separate process with a 300-second
wall deadline and CPU hard limit; no public unbounded proving endpoint is added.
The adapter class itself is local, synchronous and not a production scheduler.
Memory is measured, not claimed to be capped. One local research key session is
used; concurrency/service resource admission remains an integration requirement.

## Reproduce

Start with the upstream documented CPU profile: Python **3.11.14**, Rust
**1.85.1**, uv **0.9.11**, maturin **1.8.3**. Use a separate checkout and build
environment; do not mutate active upstream worktrees. Clone FZKML, check out the
exact pinned SHA, install upstream's hash-locked `tools-requirements.txt`, then
`uv sync --locked` without the optional ML group. This fixture needs no PyTorch.

From the GeFi repository root, with that environment's Python/maturin/Rust on PATH:

```bash
python platform/services/zk-prover/fzkml/build.py \
  --source /path/to/clean/pinned/fzkml --output /path/to/empty/wheels
# Install the reported fzkml_native wheel into the same isolated Python environment.
python -m pip install --no-deps /path/to/wheels/fzkml_native-WHEEL.whl
python platform/services/zk-prover/fzkml/test_adapter.py -v
python platform/services/zk-prover/fzkml/run_fixture.py --output /path/to/new/fixture
PYTHONPATH=platform/services/contracts python -m unittest discover \
  -s platform/services/contracts/tests -v
```

The build helper checks clean tracked upstream source, immutable revision, pinned
file hashes, Python/Rust/maturin versions, locked Cargo build and actual wheel
license/notice bundle. It builds from upstream's `bindings/` directory and records
wheel SHA-256/toolchain provenance. Output must be empty to prevent stale-wheel
reuse. This is a reproducible dependency/source procedure; bit-identical wheel
bytes across hosts are not claimed. Local macOS arm64 validation is supplementary
to upstream's initial Linux CPU profile, not a universal wheel-support claim.

Required native tests **fail**, rather than skip or mock a successful proof, when
the wheel is absent. No fallback proof is emitted. `run_fixture.py` writes real
proof bytes, existing-format statement bytes/JSON, validated v1 Evidence and a
local measurement report. Only the public synthetic golden case is published.
Measurement/provenance JSON is an operator diagnostic, not a new service contract.

Upstream reference/conformance can additionally be run from its clean checkout:

```bash
cargo test --release --locked -p fzkml-core proof::tests -- --nocapture
cargo build --release --locked -p fzkml-core --bin fzkml-contract
python scripts/conformance.py target/release/fzkml-contract
```

## Integration handoff and blocked work

The current v1 `ProofManifest` and `VerifyResult` enums only allow `ezkl` and
`deterministic_stub`. This adapter does **not** mislabel Groth16 as either, or
silently broaden v1. A genuine ProofManifest/VerifyResult wire integration remains blocked until
Session 02 publishes an agreed correctly named backend/context/key contract.
The existing v1 Evidence envelope still records the actual local fixture. Session 01 owns
trusted expected statement, tenant/round/roster/policy binding, durable replay,
atomic acceptance and the API verifier client. No API client files are edited here.

The local `verify(expected_statement, artifact)` method compares against the
operator-supplied expected statement and current key, then invokes actual Rust
cryptography. Caller hash/URI/verified flags alone never verify it. This **public
arithmetic relation does not cryptographically bind application round/policy**.
Do not publish a proof-required application acceptance receipt from this local
result. Re-verifying the same valid proof succeeds cryptographically; durable
single-consumption belongs to Session 01. #75/#80 remain incomplete until those
expected-context, backend and persistence boundaries are integrated.

#70 is an architecture/migration dependency still under review. This follows its
canonical direction and does not revive a separate product shell. #69 runtime
configuration and common contracts/CI remain with their owners. A real federation
pilot (#79) must wait for participant identity, acceptance, aggregation and
confidential authenticated transport; this in-process FFI fixture is not a pilot.

## Source and notices

Upstream code/specification authors retain their rights. `UPSTREAM-LICENSE` is the
unmodified FZKML Apache-2.0 text at the pinned revision. No upstream source code or
native wheel is vendored into this directory. The wheel retains upstream's full
Rust dependency and standard-library notices, checked by `scripts/check_wheel.py`
in the pinned source. Do not infer dataset/model rights from this code license.
