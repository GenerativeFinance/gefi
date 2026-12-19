# Local runtime and model qualification (GEFI-INT-09, #1601)

This package is offline, stdlib-only Python. It decides whether a local runtime can serve a model on a machine, and
records each decision so it can be reproduced. It performs **no inference**.

- **No model files.** Nothing here downloads, installs, opens or runs model weights.
- **Only a mock adapter.** The only adapter is `MockAdapter`, which returns deterministic synthetic tokens.
- **Authorization first.** Real adapters, and any model acquisition, need separate authorization.

| Module | Issue | Contract |
|---|---|---|
| `common.py` | #1601 | Canonical JSON (no floats), domain-tagged SHA-256 digests, named `Refusal` |
| `hardware.py` | #1647 | `gefi.intel-local.hardware.v1` hardware snapshot; offline local probe |
| `runtime.py` | #1647 | `gefi.intel-local.runtime.v1` runtime spec, compatibility check, `MockAdapter`; `gefi.intel-local.capability-receipt.v1` |

Tests: `platform/ci/tests/test_intelligence_local_runtime_*.py`, collected by the existing `python-ci-tests` group.
Synthetic fixtures live in `fixtures/`. No fixture describes a real machine.

## Hardware snapshot (`hardware.py`)

A snapshot holds the following:

- OS (`darwin`, `linux`) and architecture (`arm64`, `x86_64`).
- The memory kind:
  - `unified`, as on Apple Silicon, where the GPU shares system memory;
  - `discrete`, where system RAM and accelerator memory are separate.
- Total system bytes.
- The accelerators present (`apple_gpu`, `nvidia_cuda`, `amd_rocm`, `dedicated`), each with its own memory in bytes. An Apple GPU has none of its own.
- The logical CPU count.
- How the accelerators were found: `observed`, `declared` or `not_attempted`.

`probe_local()` reads only what the standard library can see without a subprocess or network:

- total memory, from `/proc/meminfo` or `sysconf`;
- OS, architecture and CPU count.

It cannot see GPUs, so it lists none and records `not_attempted`. A GPU runtime then refuses with
`accelerator_missing:<kind>:not_discovered`. To use a GPU, an operator declares it in a snapshot with `source: "declared"`.

Contradictions are refused by name. For example:

- an Apple GPU on Linux;
- a CUDA device on unified memory;
- accelerators listed while discovery was `not_attempted`;
- unknown fields.

## Runtime compatibility (`runtime.py`)

| Kind | OS | Arch | Backends → accelerator | Formats |
|---|---|---|---|---|
| `mlx` | darwin | arm64 | `metal` → `apple_gpu` | `mlx` |
| `llama_cpp` | darwin, linux | arm64, x86_64 | `cpu` → none; `metal` → `apple_gpu`; `cuda` → `nvidia_cuda`; `rocm` → `amd_rocm` | `gguf` |
| `linux_gpu` | linux | x86_64, arm64 | `cuda` → `nvidia_cuda`; `rocm` → `amd_rocm` | `safetensors` |
| `dedicated` | reserved for future dedicated inference infrastructure | | | always `runtime_reserved_not_available` |

`check_compatibility(spec, hardware, format)` returns `compatible` or `refused` with every reason:

- `os_unsupported`
- `arch_unsupported`
- `backend_unsupported`
- `accelerator_missing`
- `format_unsupported`
- `network_required`, for a spec with `offline: false`

It never falls back to another runtime or backend.

A capability receipt binds one decision to:

- the runtime spec;
- the hardware snapshot digest;
- the weight format;
- the 40-hex source revision.

`verify_capability_receipt` recomputes the digest, so an edited status or reason list is detected.

## Limits

- **Requirements are stated, not measured.** The table above is this contract's statement of what each runtime needs. It was not checked against a real MLX, llama.cpp, CUDA or ROCm install.
- **Mock latency is not a measurement.** `MockAdapter` latency is a declared per-token constant, marked `measurement: "simulated"`. Energy is `None` unless a constant is declared. Neither is a measurement.
- **Token counts are word counts.** The mock adapter counts whitespace-separated words, not a tokenizer's output.

## Rollback

The change adds files only. Reverting the commit removes them. Nothing else imports this package.
