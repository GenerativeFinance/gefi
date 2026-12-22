# Offline INT-09 runtime preflight

`gefi.intel-local.backend-profile.v1` names the engine, exact version, expected
runtime artifact SHA-256, backend, offline requirement and, for CUDA or ROCm,
one accelerator by its inventory name. The runtime hash is a caller-provided
pin. The planner does not resolve or verify the executable. Profiles cover
these bounded configurations.

| Engine | Backend | Weight format | Planning pool |
| --- | --- | --- | --- |
| MLX | Apple Silicon Metal | MLX | Unified |
| llama.cpp | CPU, Metal, CUDA, ROCm | GGUF | System, unified, or one selected accelerator |
| Ollama | CPU, Metal, CUDA, ROCm | GGUF | System, unified, or one selected accelerator |
| vLLM | Linux CUDA or ROCm | Safetensors | One selected accelerator |

Ollama reuses the existing llama.cpp compatibility rules for this GGUF
subset. vLLM reuses the existing Linux GPU rules for this single-device
subset. No launch flags, endpoints, backend fallback, conversions, model
pulls, or network calls occur. Declared compatibility is not a validation
of an installed runtime. Unsupported combinations stay blocked.

Model prereview reuses the same registry rights, revocation, and observed
artifact checks as runtime routing. This is a prerequisite check only. It
does not open files to verify the supplied weight observations, grant
acquisition, substitute for an approved revocation feed, or turn a mock
quality receipt into execution authority.

## Host limits

Run from the repository root to repeat Linux discovery.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.local_runtime.host_limits
```

The observation is bound to the original hardware snapshot. The capacity
ceiling uses the lesser of reported host capacity and finite memory limits
in the process's visible cgroup v2 ancestry. Headroom uses the lesser of
host `MemAvailable` and every observed ancestor's `memory.max - memory.current`,
floored at zero. Effective CPU millicores use the smaller of process affinity
and the most restrictive visible quota, rounded down. Unknown limits and
unsupported hosts produce an unavailable observation. Limits above the
visible cgroup namespace are outside the measurement. Headroom is an
instantaneous observation with no allocation reservation.

The budget still accounts for total resident weights including MoE experts,
KV cache for context and concurrency, per-sequence scratch and fixed
overhead. On system or unified pools, the planner also holds back the
declared reserve from observed headroom. For a selected discrete device,
the estimator uses that device's capacity rather than the largest device.
Additional device headroom must be provided explicitly and is labeled
caller-declared. CUDA, ROCm and Metal occupancy, allocator overhead, GPU
identity verification and live memory enforcement require backend-specific
qualification. An unavailable Apple headroom observation remains a blocker.

`gefi.intel-local.preflight.v1` records the comparison, reasons and source
and artifact identities. Its best result is `planning_candidate` and it
always records `authorization: not_granted` and `inference: not_run`.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_local_runtime*.py'
```
