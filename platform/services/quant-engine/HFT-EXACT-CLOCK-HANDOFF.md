# GF-M66 exact-clock replay adapter — partial #178 / #81 delivery

Base: `96b63e1df53e26a050f95de73aef2bec23ca5eef`. Producer
`gefi_quant.hft_exact_clock.hft_exact_clock`, version
`l2-replay-exact-clock-1.0.0`, definition `model-hft-signal-research-engine`.
This is a separate model-local declaration, not an API activation. The existing
`hft_signal.py` and 5-case/19-check owner admission remain byte-identical.

## Contract and independent result

All sequence and nanosecond values are canonical unsigned decimal strings.
Runtime ranges are 0..2^62 for clocks/sequences, 1..10^12 for label horizon and
Hawkes unit, 0..10^12 for delays. `missingMessages` is also a string; sums of
sequence gaps may exceed JavaScript's exact integer range. Prices, sizes and
feature/Hawkes math retain the accepted kernel's semantics. Artifact version2
marks the changed wire representation; old version1 receipts are untouched.

Required `dataCoverageEndNs` is **caller declared**, not a verified feed or clock.
All messages, samples and Hawkes windows must lie within it. Labels at
sample+horizon beyond it are null with `unavailable_declared_coverage_end`.
They are excluded from both model and zero-forecast loss denominators. Count0
means both losses null. Inside declared coverage the last-known book may still
produce a flat label: this does not establish feed completeness or calibration.
Unavailable or unreliable future books remain unavailable.

Hand reference: let N=9007199254740992. At N-1 the snapshot is bid99x10,
ask101x10. A bid100x30 arrives at N+1. At N the visible mid is100, imbalance0;
at N+1 mid100.5, imbalance1/2, microprice100.75. Horizon1/forecast0 gives label
1/2 and squared loss1/4 at the first sample. With coverageN+1 the last label is
unavailable and loss remains1/4. Explicit coverageN+2 allows a second flat label
and loss1/8. No future message enters the earlier feature.

The actual Node26.8.1 JSON check demonstrates numeric9007199254740993 collapsing
to9007199254740992 and the new string values surviving distinctly. This is a
transport precision hazard, **not a reproduced production API incident**.
64 wire assertions pass. The `.mjs` script is an independent local consumer
check, not a deployed TypeScript integration or browser journey.

## Resource boundary

N messages<=20000, S samples<=1000, D delays<=16; total snapshot levels L<=20000.
For B=N+L and T trade rows, the conservative work estimate is
`B*(1+2*S*D) + 2*S*D*B*bit_length(B) + T*(2+S)`; the last term applies only with
Hawkes. This covers root/observation/label replay visits, snapshot rebuilding,
conservative book sorting comparisons and Hawkes likelihood/intensity visits.
The Hawkes likelihood is linear recurrence, not quadratic.

Estimated work>2000000 or total snapshot levels>20000 is refused before copying
or parsing all snapshot levels and before the legacy call. Tests mock the
legacy entry to prove early refusal. Reduce the supplied population explicitly
or use a separately reviewed bounded worker; no sample is silently dropped.
This estimate is not an elapsed-time, process-memory, API-byte or isolation SLA.
Authentication, request size and worker limits remain control-plane duties.

## Executed evidence

Under CPython3.11.16 on macOS:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_m66_hft_exact_clock test_m66_hft_signal test_hft_exact_clock_declaration -v
node platform/services/quant-engine/tests/hft-exact-clock-wire-check.mjs \
  platform/services/quant-engine/declarations/l2-replay-exact-clock-1.0.0-example.json
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
  /private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_hft_exact_clock_reference.py
```

23 unittest methods pass (12 new producer,6 declaration/retention,5 legacy).
10 authored synthetic cases /40 independent checks pass: high-clock cutoff,
coverage boundary and null losses, observation delay, legacy causal features,
duplicates, gaps/out-of-order, snapshot recovery, crossed suppression and
Poisson-null Hawkes likelihood. Exact comparisons use tolerance0; the one
Hawkes log-likelihood comparison uses1e-14 (observed difference0).
Original owner admission executes5 cases/19 checks, `passed` and `not_run`.

`tests/reference_studies/hft-exact-clock-2026-12-07/` retains full inputs,
independent expected values/formulas, all observed outputs/differences,
commands, engine/environment, test log, actual Node wire output and file hashes.
The declaration pins the producer's complete local import closure. Its worked
example is marked observed output, never used to construct expected answers.

## Adoption / remaining issue criteria

S01/S02 can review the closed declaration and exact entry above. Parse clocks
as strings/BigInt at the application boundary, never Number. Preserve current
run/configuration/dataset/tenant identity and the exact artifact bytes on any
future admission. Required proof returns `blocked/UNSUPPORTED_CAPABILITY`;
ordinary output remains `unsupported_complete_workload`, caller-declared source
identity and full `experimentStatus:not_run`.

Still needed for complete #178: permitted historical tick snapshots and clock/
venue provenance; preregistered time-separated experiment, Hawkes fitting and
baselines, reconstruction error, calibration, predictive loss/decay and measured
throughput/resources; durable authorized execution/shared per-attempt admission
and genuine UI availability. No historical data, trained model, queue position,
fill/PnL, financial approval or microsecond routing capability is established.
All execution remains research-only; no live order endpoint exists here.

## Version 1.1.0: late snapshots (#178)

In 1.0.0 only level and trade messages are checked for arrival order. A snapshot that arrives after a message with a
higher sequence number replaces the newer book and restores its reliability, and `outOfOrder` stays 0.

`gefi_quant.hft_exact_clock_110.hft_exact_clock`, version `l2-replay-exact-clock-1.1.0`, treats that snapshot as out of
order: it is dropped and counted, and the book is unreliable until a current snapshot arrives. A snapshot is late only
against messages visible at the same cutoff. Inputs and output fields are those of 1.0.0. When no snapshot is late, only
`modelVersion`, `replayPolicy` and one added limitation differ.

- **Stricter than before.** A venue that restarts its numbering stays unreliable until its numbers pass the highest one
  seen. A snapshot numbered below buffered updates is dropped too; 1.1.0 does not reorder messages.
- **Work bound.** A late snapshot needs a second replay, so `estimatedUnits` doubles and must still fit the limit.
- **Not included.** 1.0.0, its sources, declaration, recorded studies and benchmark are unchanged. 1.1.0 has no
  declaration yet, because a new one must name an accountable owner, and no API route or experiment result.
