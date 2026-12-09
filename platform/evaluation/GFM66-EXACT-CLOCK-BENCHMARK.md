# GF-M66 seeded exact-clock replay benchmark

This synthetic benchmark exercises the merged #725 producer `l2-replay-exact-clock-1.0.0` without changing its inputs, contracts, or existing reference receipts. Seed 178 generates 48 blocks and 432 events on a decimal-string capture clock above `2^53`. The registration fixes an independent phase-table baseline, the diagnostic and partition criteria, and the workload and timing methods. [Registered protocol](protocols/gfm66-exact-clock-benchmark-v1.json) · [Producer handoff](../services/quant-engine/HFT-EXACT-CLOCK-HANDOFF.md)

## Causal reconstruction and workload

- The independent phase table matched all 128 sample/delay rows, including exact book features, capture cutoffs, labels and loss denominators. It matched 48 sequence gaps, 48 out-of-order events, 48 dropped duplicates and 96 snapshots. The book emitted 80 rows, suppressed 32 unreliable rows and suppressed 16 crossed rows. Forty-five emitted rows had observed labels and three had labels unavailable at the declared coverage boundary.
- The full artifact matched byte for byte after canonical JSON transport through 20 ordered arrival batches. Independently repeating the same full capture history for sample batch widths 1, 7 and 19 preserved every sample, aggregate count, weighted loss and replay diagnostic. Request identity and work estimates are per invocation. This is sample-batch invariance and ordered transport reassembly for a stateless producer.
- On the same stream and delays, 72 samples passed at 1,977,456 estimated work units. Adding a 73rd raised the estimate to 2,004,912 and triggered `REPLAY_WORK_LIMIT`. The 20,001-message case returned `MESSAGE_LIMIT` and the 20,001-snapshot-level case returned `SNAPSHOT_LEVEL_LIMIT`. A test substitutes a sentinel for the underlying kernel and confirms all three workloads stop before replay.

## Host performance

CPython 3.12.14 on Linux 6.18.64 x86-64. The three fresh subprocesses timed just the in-memory adapter call, at 30.86, 31.69 and 29.60 ms. The median was 30.86 ms, or **13,999.72 input events per second** for this workload. A fourth, separately measured subprocess reported **16,252,928 bytes of peak RSS (15.5 MiB)**, including the interpreter, input and output. All four subprocesses returned the same artifact digest. These timings summarize the full repeated-sample adapter calculation, including validation, across the fixed 432-event population. Predictive performance, live venue latency, exchange queue position and actual fills remain unmeasured.

## Evidence and commands

The registration was pushed at `8a89093266b6b9e657b9f306e7a5f3b0d6892fdd` before running the benchmark at `d9f4ccc09becab3672339a2b3cbcafe050ef3d1a`. Retained report SHA-256 `47495d25019746e872cc798d9166bb65120bd5fa627b664e6f711cbb57d77c9a`. Deterministic producer artifact SHA-256 `c4410927644d67b3906cb477d55d27e930ae99b86587bf2c5ff061df9d8f52de`. The verifier replays deterministic evidence and checks the stored performance arithmetic. A fresh run writes a new receipt with independent performance measurements. [Retained report](results/gfm66-exact-clock-benchmark-v1.json)

```bash
cd platform
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python -m unittest discover -s evaluation/tests -p 'test_hft_exact_clock*.py'
PYTHONPATH=services/quant-engine \
  python -m unittest discover -s services/quant-engine/tests -p 'test_m66_hft*.py'
node services/quant-engine/tests/hft-exact-clock-wire-check.mjs \
  services/quant-engine/declarations/l2-replay-exact-clock-1.0.0-example.json
timeout 30s python evaluation/hft_exact_clock_benchmark.py \
  --verify evaluation/results/gfm66-exact-clock-benchmark-v1.json
out=$(mktemp -d)
timeout 30s python evaluation/hft_exact_clock_benchmark.py --out "$out/benchmark.json"
```

Empirical GF-M66 stays `not_run`. Completing it requires permitted venue-stamped L2 feeds with documented capture chronology, resynchronization and coverage. A preregistered out-of-time study still needs predictive baselines, Hawkes fitting where applicable, calibration and signal decay under declared delays. The product still needs authorized runtime adoption of the exact-clock declaration, durable result and attempt admission, workspace availability and failure presentation, and the broader study tier with declared resource bounds. [#178](https://github.com/GenerativeFinance/gefi/issues/178)
