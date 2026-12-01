# Operator-local prover commands

The canonical command exposes the pinned **public synthetic FZKML research
fixture** and its capability query. Client-update and aggregation proof coverage
for application rounds is unavailable; those command names cannot silently emit
simulated evidence. Refs #74/#75/#80. Shared `gefi.contracts.v1` wire schemas and
numeric vectors are preserved.

From the repository root, with the isolated Python 3.11.14/native wheel build
profile in [fzkml/README.md](fzkml/README.md):

```sh
python platform/services/zk-prover/prove.py capabilities
python platform/services/zk-prover/prove.py fzknum-fixture --out /private/path/new-fixture
```

`capabilities` needs the existing Python contract dependency but neither a native
wheel nor key setup. `fzknum-fixture` delegates to the existing bounded child
runner, which actually proves and verifies, runs tampering checks and writes
`proof.bin`, the existing 92-byte canonical statement, v1 `Evidence` and local
measurements. The relation is three ordered clients, one feature/sample, one SGD
step, scale 16 and ties-to-even rounding; its fixed fixture output is 9. All input
weights/features/labels/counts/output are **public**. This is not private training,
a financial workload, an authenticated roster or accepted production evidence.

Unsupported `--relation`, `--features`, `--clients`, `--scale`, `--optimizer` or
`--steps` fails before native setup and output creation. Existing output
directories are rejected. Missing native infrastructure is an error, never an
EZKL/stub fallback. The child has a 300-second wall deadline and CPU ceiling;
the delegating CLI has a 310-second deadline. Memory is measured, not capped.
Local randomized keys are session-owned and not exported: saved proof bytes do
not acquire a portable post-restart verifier by being written to disk.

## Explicit legacy simulation

Existing client/aggregation manifest helpers are retained for shared contract
fixtures. They create only `prover: deterministic_stub` metadata, never actual
proof bytes or a `verified:true` result. Their CLI requires `--simulation`:

```sh
python platform/services/zk-prover/prove.py client-update --simulation \
  --model-hash aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  --update-commitment bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb \
  --out /private/path/simulation
```

Without that flag, both legacy commands fail before artifact writes. Hashes
must be 64 lowercase hex, simulation clipping finite and in (0,1e9], cohort an
exact integer in [1,64], and round ID 1–128 ASCII identifier characters. Invalid
input is rejected before directories are created. These are fixture bounds,
not a privacy sensitivity or production cohort policy. Direct legacy helper
calls remain simulation-only for compatibility; the API must continue rejecting
stub success for required proof acceptance as implemented by Session 01.

There is no implemented EZKL/ONNX compiler, so help no longer advertises an
optional EZKL path. The real FZKML fixture cannot use the current v1 `ezkl` or
`deterministic_stub` labels; no misleading `ProofManifest` is emitted. The named
backend/trusted expected-context/key wire contract remains with Session 02,
and API/DB authorization, atomic acceptance and replay remain with Session 01.

## Verification

```sh
python platform/services/zk-prover/fzkml/required_native_gate.py --output /private/path/new-gate
PYTHONPATH=platform/services/contracts python -m unittest discover -s platform/services/contracts/tests -v
```

The native gate includes the canonical command: genuine proof/tampering output,
unsupported-shape rejection, explicit simulation compatibility, invalid-parameter
no-write behavior and default unavailable behavior. A separate negative injects
only verifier failure under `python -O`; the actual native prover still runs,
and no artifacts may be written after that failure. Runtime verification uses
an explicit error, so interpreter optimization cannot erase it. This injected
failure is not represented as a cryptographic-negative result.

Retained evidence identifies the tested implementation, exact wheel/upstream
revision, Python/contract dependency, commands and actual native/missing-backend
outcomes. It does not certify production routing, full workflow privacy or
financial quality. See the existing [research boundary map](fzkml/REGRESSIONS.md).
