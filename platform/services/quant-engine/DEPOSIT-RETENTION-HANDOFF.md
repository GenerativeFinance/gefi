# GF-M83 grouped account-retention companion

Refs #195, #81. `deposit-retention-grouped-1.0.0` is a separate research producer. Existing `deposit_behavior.py`, exact pricing beta/balance/cutoff semantics, accepted declaration from merged #694 and frozen7-case/12-execution passed GF-M83 study remain unchanged. New supplement experiment is `not_run`. FZKML is excluded.

## Contract and estimand

`gefi_quant.deposit_retention.deposit_retention` consumes cohortId/sourceId, informationCutoff,1..32 segments,1..16 increasing positive horizons<=36500 calendar days, and0..50000 unique account records with ID/segment/openDate/optional exit. Exit kinds: customer_closure or internal_migration. One record observed from opening per account; delayed entry, left truncation, recurrent events, sampling weights and clustered variance are unsupported. Missing/invalid/contradictory dates, unknown segments and excessive dimensions refuse, not impute. An opened-after-cutoff account is excluded; a future exit on an existing account is unknown/censored at cutoff. No later event informs an estimate.

Counts measure accounts, never cash, balances or liquidity survival. All supplied eligible accounts remain in the cohort, including migration and administrative censors. A segment with no observed accounts returns `no_cohort` and empty curves. Source/cohort identities are caller claims, not authorized snapshot evidence.

One aggregation by segment/observed age builds a sorted removal table. Pre-removal risk includes all observations with duration>=age. Customer closures are events; internal migrations censor in the primary curve. A separate migration-as-exit sensitivity uses both kinds as events. Events precede same-age censor removals, so tied censored accounts remain in that event denominator. Counts reconcile opening cohort -> each day removals -> remaining0. Horizon survival includes events on that day; atRisk is immediately before that day's removals. Event at age0 is allowed. With no observed follow-up at a horizon, carry the descriptive step with `beyond_follow_up`; it is not a forecast.

Exact equations: S(t)=product(1-d_j/n_j); G(t)=sum d_j/[n_j*(n_j-d_j)]; plug-in variance=S(t)^2*G(t). All counts/rationals exact, no float rounding. At d_j=n_j empirical S=0 remains visible but G/variance are null (`unavailable_all_at_risk_events`). With no events, plug-in zero is labeled `no_events_plugin_zero_not_certainty`. Non-informative independent censoring is unverified. No confidence interval or empirical forecast calibration is supplied; migration sensitivity does not prove censoring appropriate.

Hand example:4 accounts, closure+migration day10, closure day20, one administratively censored day30. Primary S10=3/4, variance3/64; S20=3/8, variance21/256. Migration-as-exit S10=1/2. Risk sets4,2,1 include tied migration before removal.

## Resource profile and actual validation

The accepted kernel rescans all rows twice for every distinct event age, for both event definitions. The companion groups/sorts once and updates risk counts; horizon lookups use binary search. Exact fraction work still depends on fraction size. Numerator/denominator4096-bit cap precedes decimal conversion, with cumulative rational text capped4000000 characters including horizon copies. Exceeding either refuses the entire call without truncating the cohort or returning partial results. No wall-time/process-memory/encoded-byte SLA is claimed.

- 10 new producer +6 original producer methods passed.4 new +4 existing declaration methods passed:24 focused methods total.
- 40 authored seed1952026 grids retain complete inputs/independently expected/observed outputs:4414 exact checks, tolerance0. Oracle rescans raw rows, independent of grouped tables/helpers.
- Ties, day0, all/no events, no cohort, future events/openings, permutation/segment isolation, missing/negative/duplicate inputs and immutability tested. A6000-row censor-heavy case produces controlled `EXACT_FRACTION_LIMIT`.
- Maximum50000-account complete case has36501 age rows. Every exact S equals remaining/50000, every nonterminal variance equals S*(1-S)/50000; terminal uncertainty null. Full output25817064 bytes SHA734e171e9be0d5d46fc1f7b2732e13e9c5154f25deab3c8861a914792a95873a. The complete maximum output is reproducible from the committed benchmark; the retained record stores its digest and first/last observations rather than all25.8MB.
- Observed macOS maximum computation+JSON0.647157375seconds, whole-process peak259440640bytes.5000-row comparison: unchanged old one-curve0.554758292seconds; new two-curve+variance0.054556792seconds, common curve exactly identical. Workloads differ; timings are descriptive, not thresholds or independent statistical evidence.
- Shared TS checker4 tests passed, complete source closure reports `separate_producer`; actual consumer7833 rational/count/digest assertions over40 grids passed. No registry admission inferred.
- Full quant prior to adding the separate natural-fraction-limit method collected1450, passed1445, retaining the same5 known macOS archived-output comparison failures. The final focused rerun includes that extra passing method. No archive/tolerance modified. Raw logs/commands/source hashes/environment are retained in `evaluation/results/deposit-retention-2026-12-07/`.

Initial unregistered maximum test found the proposed2million text budget too small; final explicit profile4million supports the complete50k case while exhaustion and bit controls still fail closed. Historical experiments and criteria were untouched.

## Reproduce and adopt

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/services/quant-engine/tests -p 'test_deposit*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_deposit*declaration.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python platform/services/quant-engine/tests/record_deposit_retention_reference.py --verify
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python platform/services/quant-engine/tests/benchmark_deposit_retention.py
```

Closed model-local input/output schemas, source closure, configuration digest and complete synthetic worked output are ready for S01/S02. This profile is distinct from the admitted old version; historical status cannot be borrowed. S01 must bind authorized current project/version/source snapshots, bounded job, durable attempt/receipt and read rights before product use. Remaining #195 criteria include permitted institutional rate/balance/exit panels, censoring/surge definition assessment, disjoint out-of-time predictive calibration, deposit stress/cash-runoff integration and genuine authorized availability. No regulatory certification or full issue closure is claimed.

Primary method context: [NIST KM risk sets/censoring](https://www.itl.nist.gov/div898/handbook/apr/section2/apr215.htm), [IMSL KM/Greenwood/ties](https://help.imsl.com/c/cnlstat/current/kaplan_meier_estimates.htm). No R/IMSL executable or independent spreadsheet engine was run.
