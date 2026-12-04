# GF-M10 slice 3: environment-dependent scoring latency and disconnected-holdout check (issue #123)

`gefi_quant.fraud_graph_latency.measure_scoring_latency` and `check_disconnected_holdout`, version `fraud-graph-latency-1.0.0`.
- `measure_scoring_latency` measures the wall-clock latency of slice 1's scoring on deterministic synthetic graphs of declared sizes. It uses only the shared probe `latency-probe-1.0.0` (`gefi_quant/latency_probe.py`) and reports nearest-rank p50/p95/p99 with the environment identity and a declared compute bound. The latency is environment-dependent: no service-level objective is claimed (`serviceLevelObjective: none_claimed`), and the tests never assert a timing.
- `check_disconnected_holdout` verifies that the declared holdout entities share no admitted path with the declared training entities.

GF-M10 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`fraud-graph-1.0.0`), slice 2 (`fraud-graph-eval-1.0.0`) and `latency_probe.py` are unchanged. This slice reuses, unchanged:
- `fraud_graph.evaluate_time_split`, the measured call;
- `fraud_graph._edges`, `_entity` and `_ts`, for edge, entity and timestamp validation and tenant isolation;
- `latency_probe.measure` and `environment`.

## Scope and inputs
- `measure_scoring_latency`:
  - `tenantId`, `currency`, `minorDigits`, slice-1 `ruleBaseline` and `alertBudget`;
  - `graphSizes` (1–10): `{id, accounts >= 2, devices >= 1, merchants >= 1, accountLinks <= accounts, payments >= 1}`, with at most 50000 edges each;
  - `repetitions` (1–1000) and `warmup` (0–10).
- `check_disconnected_holdout`: `tenantId`, `admissionCutoff` (UTC timestamp), slice-1 `edges`, and `trainingEntities` and `holdoutEntities` (typed entity ids, 1–50000 each, no duplicates).

## Decision rules (also returned in `rules`)
- Synthetic graph: edge k is at 2026-01-01T00:00:00Z + k s.
  - first `accounts` uses_device edges `a<i> -> d<i mod devices>`;
  - then `accountLinks` account links `a<i> -> a<(i+1) mod accounts>`;
  - then `payments` payments `a<(7j+3) mod accounts> -> m<j mod merchants>`, amount 100 + (j mod 97) minor units.
  
  `splitAt` = base + floor(E/2) s and `evaluationEnd` = base + E s, for E edges. Payment j is labelled fraud iff j mod 10 = 0; all labels are dated at the last edge.
- Measured call: slice-1 `evaluate_time_split` on that config. One reference run per size is digested (`outputSha256`, deterministic, equal to a direct slice-1 call) before timing.
- Timing: `latency_probe.measure` with the declared repetitions and warmup, one input per size. Reported: nearest-rank p50/p95/p99, min, max, sample count, truncation flag and environment identity (Python version, implementation, platform, machine, CPU count).
- Measurement unit: one sample is one complete `evaluate_time_split` call. That call builds the graph and scores every test payment of the size. It is **not** per-transaction decision latency, because slice 1 has no per-transaction scoring entry point.
- Compute bound: the sum over sizes of edges * (repetitions + warmup) must be <= 2,000,000, else `COMPUTE_BOUND` before anything runs. Each size is also capped by the probe's own 30 s bound (`truncatedAtComputeBound`).
- Holdout admission: tenant isolation as in slice 1 (`CROSS_TENANT_ACCESS`). An edge is admitted iff `at < admissionCutoff`; later edges are withheld and counted.
- Holdout check: a holdout entity violates iff it is also a training entity (`shared_entity`, path length 0) or an admitted undirected path joins it to any training entity (`admitted_path`). The shortest path is reported with its entities and edge ids, using a multi-source BFS from sorted training entities over edges in (at, id) order.
- Holdout entities joined to training entities only through withheld edges are listed in `connectedOnlyViaWithheldEdges`; they are not violations at the cutoff. Holdout entities absent from the admitted graph are listed as `unseenHoldoutEntities`.
- Status is `disconnected_holdout_verified` iff there is no violation, else `holdout_connected_to_training`.

## Units and exactness
Latency is in integer nanoseconds (`time.perf_counter_ns`), and percentiles are nearest-rank (the ceil(p/100*n)-th smallest sample). Edge counts and path lengths are integers. A top-level `units` dict declares each unit. Inputs are never mutated. Holdout results do not depend on input order (tested).

## Observed measurement (environment-dependent, not a conformance value)
One run on the session container: CPython 3.13.18, Linux 6.18.44 x86_64, 4 CPUs, 20 repetitions, 1 warmup pass, the slice-1 test baseline and budget 50.
- 1,000 edges (200 accounts, 120 devices, 50 merchants, 100 links, 700 payments; 500 test payments): p50 17.6 ms, p95 21.2 ms, p99 34.4 ms per call.
- 10,000 edges (10x each count; 5,000 test payments): p50 235 ms, p95 280 ms, p99 287 ms per call.

These numbers will differ on any other machine, load or Python build. They are not a service-level objective, not production latency and not per-transaction latency.

## Failure states
- Latency: `INPUT_FIELDS`, `SIZE_COUNT`, `DUPLICATE_SIZE_ID`, `INVALID_ID`, `INVALID_INTEGER`, `EDGE_COUNT`, `COMPUTE_BOUND`, `INVALID_CURRENCY`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`, plus the probe codes `REPETITION_RANGE` / `WARMUP_RANGE` / `LATENCY_INPUTS`. These probe codes are unreachable after this module's own validation.
- Holdout: `ENTITY_COUNT`, `DUPLICATE_ENTITY`, `INVALID_ENTITY`, `INVALID_TIMESTAMP`, plus every slice-1 edge code (e.g. `CROSS_TENANT_ACCESS`, `DUPLICATE_EDGE_ID`, `NONPOSITIVE_AMOUNT`, `EDGE_ENDPOINT_TYPE`).

## Tests
`tests/test_fraud_graph_latency.py` has 11 methods:
- the hand-computed synthetic graph (8 edges, split at +4 s, labels);
- the measured call is unchanged slice-1 scoring: hand-computed scores 6/6/4/3, precision 1/2, recall 1, digest equal to a direct call;
- latency structure without asserting timings: sample counts, min <= p50 <= p95 <= p99 <= max, environment keys, no SLO, measurement unit, declared work 752;
- compute-bound and size error codes;
- holdout shortest violating paths (t1 -> m1 -> h3, and h2 at length 3);
- an edge at the cutoff is not admitted: the holdout is verified disconnected, the withheld connection is listed, and it becomes a violation one second later;
- shared and unseen holdout entities;
- holdout error codes, including cross-tenant edges;
- `proof_required` blocked for both functions;
- holdout immutability and input-order independence;
- latency inputs not mutated, with deterministic output digests.

Observed results: 11/11 for the module. The full quant suite ran 1171 tests, all OK (this includes concurrently added modules).

## Not claimed
No p95 latency target, service-level objective, production latency or cross-machine comparison is claimed. The synthetic graphs carry no fraud signal, and their structure (uniform modular assignment) is not representative of real payment graphs. Graph-size scaling is not characterised beyond the declared sizes measured. The holdout check is structural, over declared entity sets and admitted edges only; slice-2 link-confidence, replay and device-cap filters are not applied. It does not establish that a holdout is statistically representative. No data split, cutoff registration or acceptance thresholds exist yet: these must be preregistered before any statistical run, and timing runs belong in a scheduled or release tier, not pull-request CI.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
