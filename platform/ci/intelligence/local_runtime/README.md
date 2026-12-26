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
| `registry.py` | #1648 | `gefi.intel-local.model-entry.v1` model entry, acquisition and routing decisions; `gefi.intel-local.revocations.v1` |
| `budget.py` | #1649 | `gefi.intel-local.memory-estimate.v1` memory estimate from `gefi.intel-local.budget-profile.v1`; `InferenceBudget` |
| `qualification.py` | #1650 | `gefi.intel-local.qualification-suite.v1` pinned suite; `gefi.intel-local.exposure-attestation.v1`; `gefi.intel-local.benchmark-receipt.v1` |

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

## Model registry (`registry.py`)

An entry names one exact model revision. The revision is a 40-hex commit or `sha256:<64 hex>`. A branch, tag or
`latest` is refused with `model_revision_not_exact`. Each entry records the following:

- **Format and quantization.** The format is `gguf`, `mlx` or `safetensors`. Quantization is a scheme plus bits per weight, in thousandths of a bit.
- **Every weight file.** Each file has a relative path, a SHA-256 and a byte count. These give a `weight_digest`.
- **Architecture.** `total_params` and `active_params` are stored separately.
  - A dense model must have equal values.
  - An MoE model must declare `experts {total, active_per_token}`, and its active parameters must be below its total.
  - Layers, KV heads, head dimension and maximum context are stored for the budget calculator (#1649).
- **Licence.** `status` is `resolved` or `unresolved`, with an SPDX id and an evidence reference.
- **Rights.** A decision (`approved`, `denied` or `unresolved`) and its reference, plus one grant per use: `local_inference`, `commercial_use`, `redistribution`, `training` and `fine_tuning`. Grants without an approval are refused.

`acquisition_decision(entry)` reports `eligible` or `blocked`. It always reports `authorization: "not_granted"`:
eligibility is a precondition for an acquisition request, not permission to download.

`Registry.route_decision(...)` routes only when every input is present and clean. Otherwise it refuses with every reason:

| Missing or failing input | Reason |
|---|---|
| No revocation state (#1628 not yet available) | `revocation_state_unavailable:#1628` |
| Revoked by weight digest, by revision or by model | `model_revoked:<reason>` |
| Licence not resolved | `license_unresolved` |
| Rights decision missing (#1623 not yet available) | `rights_unresolved:#1623` |
| Rights denied, or this use not granted | `rights_denied`, `use_not_granted:<use>` |
| Weights not observed, or observed weights differ | `weights_unverified`, `weight_digest_mismatch` |
| No qualification, one for another entry, or not passed | `qualification_missing`, `qualification_not_for_this_entry`, `qualification_not_passed:<status>` |
| Passed only in simulation | `qualification_not_measured:simulated`. `MockAdapter` runs no model, so its receipts never open a route |

Registering the same model and revision with different content is refused with `revision_content_conflict`.

The fixtures in `fixtures/models/` are synthetic. Their model names, digests and licence references describe no real model.

A revocation names weights (`weight_digest`), files (`file_sha256`, a list) or a model (`model_id`, optionally with an
exact `revision`), and gives a `reason`. Unknown fields and values that cannot match anything are refused. An entry that
shares a weight file with a revoked entry of the same registry is revoked too, whatever its names are. A `weight_digest`
that no registered entry has cannot be traced to files, so such a revocation should also list `file_sha256`.

## Memory and inference budget (`budget.py`)

`estimate(entry, hardware, profile)` reports four parts of memory separately, in integer bytes:

| Part | Formula |
|---|---|
| Resident weights | ceil(`total_params` × bits per weight ÷ 8). Every MoE expert stays resident, so **total**, not active, parameters count. If the entry's weight files are larger, their size wins. |
| KV cache | 2 × layers × KV heads × head dimension × bytes per element × context tokens × concurrency |
| Runtime overhead | declared fixed bytes + declared scratch per sequence × concurrency |
| OS reserve | declared; subtracted from system or unified memory |

Active parameters are reported apart from memory, as per-token estimates: about 2 × active operations, and
ceil(active × bits ÷ 8) weight bytes read.

The profile names one memory pool:

- `unified`, for Apple Silicon;
- `system`, for CPU inference on discrete-memory machines;
- `accelerator:nvidia_cuda`, `accelerator:amd_rocm` or `accelerator:dedicated`.

A pool the machine lacks is refused (`memory_pool_mismatch`, `accelerator_missing`). Weights are never split across
devices or offloaded. The result is `fits` or `insufficient_memory`, with headroom, the largest concurrency at the
chosen context and the largest context at the chosen concurrency. Every profile value is a declared assumption
(`source: "assumed"`).

`InferenceBudget` holds fixed limits on calls, tokens, simulated microseconds and, optionally, millijoules. A charge
that would cross any limit is refused whole with `budget_exhausted:<dimension>`, and so is every later charge. An
energy limit with no energy value is refused (`budget_unenforceable:energy_mj_unmeasured`), not counted as zero.

## Qualification and benchmark receipts (`qualification.py`)

`qualify(...)` runs one pinned synthetic suite against one registry entry, through one adapter, under one fixed
`InferenceBudget`. Tasks run in `task_id` order with the suite seed. The result is one of:

| Status | When |
|---|---|
| `refused` | The runtime is incompatible or the memory estimate does not fit. No task runs. |
| `contaminated` | The exposure attestation lists the suite, a task digest or a task's content digest (`content_digest`, which ignores the task id) (no task runs), or a suite canary appears in an output (the run stops). A canary in an output that exhausts the budget still counts. |
| `failed` | The budget is exhausted (later tasks are `not_run`), or the exact-match score is below the suite threshold. |
| `inconclusive` | The score passes, but there is no exposure attestation for this entry. |
| `passed` | An attested-clean run reaches the threshold. |

The receipt binds the following, and is byte-identical for the same inputs:

- the source revision and the caller-supplied `observed_at`;
- the entry, hardware, runtime, capability receipt and memory estimate digests;
- the suite digest, the budget record and the exposure attestation digest;
- every task outcome, with its output hash, tokens, latency and energy.

`verify_receipt` recomputes the digest, re-derives the score and every status, and refuses parts that contradict each other. The digest is not a signature: someone who can rewrite the whole receipt consistently can still forge one.
`registry_qualification(receipt)` turns a verified receipt into the `qualification` input of `route_decision`.

Latency and energy carry the adapter's `measurement` label, which is `simulated` for `MockAdapter`. Energy is `unavailable` unless every task reported it.

## Limits

- **Requirements are stated, not measured.** The table above is this contract's statement of what each runtime needs. It was not checked against a real MLX, llama.cpp, CUDA or ROCm install.
- **Mock latency is not a measurement.** `MockAdapter` latency is a declared per-token constant, marked `measurement: "simulated"`. Energy is `None` unless a constant is declared. Neither is a measurement.
- **Revocation and rights are interfaces only.** Revocation sync (#1628) and the rights policy (#1623) are not implemented. Without their data, routing refuses; nothing treats their absence as approval.
- **Memory formulas are estimates.** They omit activation buffers beyond the declared scratch, allocator fragmentation and runtime-specific KV layouts. They were not checked against a real runtime.
- **The suite is synthetic.** Four fixed tasks with exact-match scoring qualify nothing about real engineering ability. A real suite, its canaries and exposure attestations need their own owners.
- **Token counts are word counts.** The mock adapter counts whitespace-separated words, not a tokenizer's output.
- **Qualification age is not checked.** A receipt has `observed_at` but no expiry, so `route_decision` accepts an old one for the same entry. The maximum age is an open owner decision.

## Rollback

The change adds files only. Reverting the commit removes them. Nothing else imports this package.
