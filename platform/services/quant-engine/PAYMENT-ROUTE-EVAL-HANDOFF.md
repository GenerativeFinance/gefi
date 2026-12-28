# GF-M14 slice 3: route availability under outages, settlement calibration and selection latency (issue #127)

`gefi_quant.payment_route_eval` provides `evaluate_route_availability`, `evaluate_settlement_calibration` and `measure_selection_latency`, version `payment-route-eval-1.0.0`. This is a deterministic, model-local replay layer for the Cross-Border Payment Router catalogue item. It does three things:
- reports route availability under declared partial outages (by corridor);
- scores declared settlement intervals against observed settlements;
- times route selection with the shared latency probe.

It is recommendation only. No payment is authorised, initiated or transmitted, and every result carries `paymentInitiation: not_supported_recommendation_only`. GF-M14 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY` from every entry point.

Slices 1 and 2 are unchanged. This slice reuses from slice 1 (`payment-router-1.0.0`):
- `_config` (full router validation);
- `_route` (bounded enumeration, evaluation and ranking);
- `recommend_route` (the timed function);
- `instant` / `_text` (strict UTC timestamps).

Latency is measured only through `gefi_quant/latency_probe.py` (`latency-probe-1.0.0`, unchanged). The module also reuses `fields`, `decimal`, `identity`, `ratio`, `metadata`, `blocked` and `integer`.

## Scope and inputs
- `evaluate_route_availability`:
  - `cases` (1–200): `{caseId, corridorId, router}`. `router` is a slice-1 config with `requestedAssurance: none`.
  - `outages` (0–500): `{outageId, targetKind: hop|provider, target, startsAt, endsAt}`.
- `evaluate_settlement_calibration`:
  - `intervals` (1–1000): `{paymentId, corridorId, requestTime, declaredAt, earliestSettlement, latestSettlement}`.
  - `observations` (0–1000): `{paymentId, settledAt}`, at most one per payment.
  - `nominalCoverage`: null or a decimal in (0, 1].
  - `baseline: upper_bound_only`.
- `measure_selection_latency`:
  - `routers` (1–50 slice-1 configs);
  - `repetitions` (1..1000, the probe's bound);
  - `warmupPasses` (0..10).

## Decision rules (also returned in `rules`)
- Routing: each case is routed by slice 1 unchanged.
- Outages:
  - An outage is active on `[startsAt, endsAt)` UTC. `hop` matches the hopId, and `provider` matches the hop's provider.
  - A leg of a feasible route is affected when `legStart < endsAt` and `legArrival >= startsAt`, so its activity interval meets the window. The route then becomes infeasible with `declared_outage`, and the affected hops and outages are listed.
  - Infeasible routes stay infeasible. An outage never makes a route feasible.
  - An outage whose target matches no hop in any case is an error (`OUTAGE_UNKNOWN_TARGET`), not a silent no-op.
- Chosen route: the first remaining feasible route in the slice-1 ranking order. `rerouted` is true when it differs from the no-outage choice.
- Case status:
  - `available` when at least one route is feasible;
  - otherwise `undetermined_search_truncated` when the slice-1 search was not exhaustive;
  - otherwise `unavailable`.
- Availability share = available / requests, per corridor and pooled. Undetermined cases stay in the denominator and are never counted as available. The declared baseline is `no_outage` (the same cases with no outage applied), and `modelMinusBaselineShare` is reported, together with `casesLosingAllRoutes`, `casesRerouted` and `routesRemovedByOutages`.
- Settlement intervals:
  - An interval declared after its requestTime is withheld (`withheld_declared_after_request`), counted and not scored. This is the point-in-time rule.
  - Each scored payment is `inside` when earliest <= settledAt <= latest (both ends inclusive), `early` when it settles before earliest, and `late` when it settles after latest.
- Calibration is reported per corridor and pooled:
  - counts (intervals, withheld, unobserved, scored, inside, early, late);
  - `coverageRate` = inside / scored, plus the late and early rates;
  - `latenessBeyondIntervalSeconds` (sorted), the mean given late, the mean over all scored (0 when not late) and the max;
  - earliness before the interval, and the mean interval width;
  - `coverageMinusNominal` when a nominal coverage is declared.
- Settlement baseline `upper_bound_only`: a payment is covered when settledAt <= latest (the slice-1 on-or-before rule). `modelMinusBaselineCoverage` is reported.
- Selection latency:
  - Every router is validated and routed once before any timing, so invalid input fails without a measurement.
  - `latency_probe.measure(payment_router.recommend_route, routers, repetitions, warmupPasses)` is returned verbatim: nearest-rank p50/p95/p99, min/max, sample count, the compute bound and the environment identity.
  - The result has `reportedAs: environment_dependent`.
- Ordering: cases, corridors, outages and payments by id, and lateness lists ascending.

## Units and exactness
Instants are UTC `YYYY-MM-DDTHH:MM:SSZ`. Lateness, earliness and width are integer seconds. Shares, rates and means are exact `{numerator, denominator}` ratios. Latency is integer nanoseconds of wall-clock time. A top-level `units` dict declares each unit. Inputs are never mutated, and the availability and calibration outputs do not depend on input order.

## Failure states
- Input structure and identifiers: `INPUT_FIELDS`, `INVALID_ID`, `INVALID_TIMESTAMP`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `CASE_COUNT`, `DUPLICATE_CASE_ID`.
- Outages: `OUTAGE_COUNT`, `OUTAGE_TARGET_KIND`, `OUTAGE_WINDOW`, `DUPLICATE_OUTAGE_ID`, `OUTAGE_UNKNOWN_TARGET`.
- Settlement intervals and observations: `INTERVAL_COUNT`, `INTERVAL_ORDER`, `INTERVAL_BEFORE_REQUEST`, `DUPLICATE_PAYMENT_ID`, `OBSERVATION_COUNT`, `OBSERVATION_UNKNOWN_PAYMENT`, `DUPLICATE_OBSERVATION`, `SETTLEMENT_BEFORE_REQUEST`.
- Policy and latency: `NOMINAL_COVERAGE_RANGE`, `BASELINE_POLICY`, `ROUTER_COUNT`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.
- Every slice-1 router validation code, for example `INVALID_OBJECTIVE`.

Truncated searches, outages and withheld intervals are reported as statuses, not errors.

## Tests
`tests/test_payment_route_eval.py` has 11 methods:
- hand-computed availability by corridor:
  - O1 (prov-H2, 09:30–09:45) meets the H2 leg [09:00, 10:00], so case A is rerouted H2>H3 -> H1 and case B loses its only route;
  - US-JP share 1/2 vs a baseline of 1 (difference -1/2);
  - pooled 1/3 vs 2/3;
- a truncated search (maxPaths 1) is `undetermined_search_truncated`, never available;
- outage window boundaries: an outage starting at the leg arrival hits, and one ending at the leg start does not;
- availability error codes;
- hand-computed settlement calibration:
  - C1 coverage 1/2, lateness [1800], mean over scored 450, baseline 3/4, coverage minus nominal -2/5;
  - C2 with a zero-width interval hit exactly;
  - pooled coverage 1/2, late [1800, 7200], baseline 2/3;
- an interval declared 1 s after its request is withheld, not scored;
- settlement error codes;
- latency structure via the shared probe, with no timing values asserted: sample count, percentile ordering and environment identity;
- latency validation before timing;
- `proof_required` blocked for all three entry points;
- immutability and order independence.

Observed results: 11/11 for the module. The full quant suite ran 1206 tests, all OK; that count includes other concurrently added slices.

## Not claimed
- No payment is initiated and no availability or settlement is guaranteed.
- Outages are caller-declared scenarios, not observed provider status.
- Coverage rates describe the replayed fixtures only. They are not calibrated probabilities, a delay model or settlement evidence.
- Selection latency is a single-environment wall-clock measurement. It depends on machine, load and Python build. It is not a service-level objective or a cross-machine comparison, and tests never assert timing values.
- No nominal coverage, tolerance or acceptance threshold is invented. The nominal coverage is an optional caller input.
- No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement. Latency belongs in a scheduled tier, not in PR gating.

No TypeScript/UI integration is included.

## Declarations

Two entries of `payment-route-eval-1.0.0` are declared, each under its own name:

- `declarations/payment-route-eval-availability-1.0.0.json` declares `evaluate_route_availability`.
- `declarations/payment-route-eval-settlement-1.0.0.json` declares `evaluate_settlement_calibration`.

`measure_selection_latency` is not declared. It reads a wall clock, so its result cannot be replayed.

`evaluation/tests/test_evaluator_declarations_b.py` replays each example, checks its values by hand arithmetic and runs seeded input changes. No accountable owner is recorded yet (#1255). GF-M14 stays `not_run`.

Two limits are recorded in the declarations. The producer is unchanged.

- Dates must be in years 1001 to 9998, for the same reasons as in the payment calendar.
- `maxPaths` limits complete routes only. A graph with many partial routes that never reach the destination can run for hours. This comes from `payment-router-1.0.0`.
