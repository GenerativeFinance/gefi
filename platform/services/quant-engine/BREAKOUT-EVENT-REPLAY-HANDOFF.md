# GF-M53 event-calendar replay — Refs #165

This registered, public-authored **synthetic mechanics** study passed all eight criteria and **62,786/62,786** exact comparisons. Its constructed high-volatility panel contains false breaks by design; rates are not estimates of real-market performance. No learned/calibrated confirmation score exists. Full catalogue GF-M53 remains `not_run`; the new study is `not_admitted`.

## Identity and preserved work

- Verified fetch/push origin: `https://github.com/GenerativeFinance/gefi.git`.
- Refreshed base: `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.
- Isolated branch: `codex/s03/165-breakout-event-replay`.
- Complete population/rule/baselines/metrics/thresholds committed and pushed before scoring: `aa4f4b3b04207f5c04a2fbcdc83fd2ab175666f7`.
- Scored source: `40a6133635a28a363c08a954272eb1e96efe7969`.
- Protocol SHA-256: `943ab8414447d43d833a5013b854444e9c26ce04de42d69a31d6f6fe5c699eda`.
- Fixture SHA-256: `7779a795c947b891f575be84e38247873de64961a75e71c07bc631646c55c9bc`.
- Retained attempt SHA-256: `b6ee1acea3ad0644f056b5edc84564f04703b2e11c51da7efd0faa78d8af399e`.
- Accepted #386 `breakout-1.0.0` and #409 `breakout-sensitivity-1.0.0` are unchanged. Their five-file source closure and four fixture/archive digests are enforced by the protocol. Both original breakout cases and the original sensitivity case actually reran, matching their unchanged expected fields and archived observed fields at zero tolerance.
- #386 merge `eadb1d7b764e049152844e913e17d7b299f4d17c`; #409 merge `9ea71a0a1897f4ec9b38b1a568e864728a0f3aba`. S08 released its claim. Its handoff, research documents, shared contracts/API/UI/CI and all old receipts are untouched.
- Component claims: #165 comment 7503963081, #57 comment 7503964535; owner coordination on #409 comment 7503966438.

## Frozen event and information policy

Four 64-bar panels: rising overlapping breakouts, intentionally high-volatility false breaks, calm-to-stress, and range reversal. Seeds 53001–53004 only describe small authored cent jitter; frozen integer-cent fixture bytes are authoritative. Dates are synthetic daily observations in Jan–Mar 2028, **not an exchange/session calendar**. Source IDs, fixture URIs, publication/receipt timestamps, OHLCV and hashes are retained. Hashes establish identity, not vendor authenticity or rights.

Primary event indices `[32,64)` on each panel are scored once. Earlier observations are warmup/context, with no fitting, search or selection. The event definition, baseline and all thresholds were committed before scoring; these publicly authored later periods do not support a blinded empirical holdout claim.

At close t: resistance is the maximum high of the prior four bars, support the minimum low. The trigger bar is excluded. A strict close beyond a level emits an event and freezes that level. Two later consecutive closes beyond it confirm; the first inside/equal close fails. Pending remains pending until an observing close exists. Same-direction crossings are suppressed through the **inclusive resolution bar**. Opposite-direction events and outcome windows may overlap.

The independent reference is a sequential state machine. It updates pending events with the current close before detecting new events; it never scans future confirmation bars. All 240 prefixes (k=4..63 across four panels) match the accepted kernel's emitted events, states, observations, metrics and frozen fields. At four frozen cutoffs per panel, independently source-truncated calls and valid future-price/volume mutations also leave as-of calculation output identical.

The kernel's `configurationSha256` binds the **whole submitted request**, including future catalogue bytes and `asOfIndex`. Different source-truncated/mutated requests correctly have different digests. Each digest is independently checked against its own exact request; every other output field must match in these controls. Initial manual preflight comparisons incorrectly compared those different digests; the comparison was corrected before scoring, without changing the registered population, numerical threshold, event policy or producer.

Every event's level, prior source IDs/hashes, event source, state-observation and outcome dates can be reconstructed. Evaluation event IDs are scoped to this frozen fixture and event definition; they are not global registry identities. The full source/configuration digests remain necessary to identify the evidence.

### Duplicates and availability

The supported producer accepts strictly increasing **daily dates**, not arbitrary intraday bars. Identical duplicate timestamps, conflicting same-date OHLCV, and out-of-order sources are separately retained as invalid controls. The source gateway refuses all three as `source_order`; the unmodified producer refuses all three as `BAR_ORDER`. Nothing is silently sorted, deduplicated or aggregated. Published/received clocks must match the bar's date and receipt cannot precede publication. No sub-day semantics are falsely attributed to the daily kernel.

## Observed event results

There are **36 held-out emitted events**, all structurally resolved: 20 confirmed and 16 failed. Six outcome horizons are still unobserved and remain null. Across the full synthetic context the kernel suppresses **97 crossings**. The held-out events contain **52 pairs of overlapping outcome windows**; these are not independent statistical observations.

The volatility index follows the accepted exact sample variance of prior closes **plus the event close**. Low means variance ≤ .01²; high means greater. Thus the event close is known when the regime is assigned; this is not a fitted forward regime forecast.

| Volatility | Events | Confirmed | Failed | False-break rate | Observed H-bar outcomes | Native mean net |
|---|---:|---:|---:|---:|---:|---:|
| Low | 20 | 20 | 0 | 0% | 16 | .030612409302 |
| High | 16 | 0 | 16 | 100% | 14 | −.040606255262 |
| All | 36 | 20 | 16 | 44.4444% | 30 | −.002622967495 |

False-break rate is failed/resolved under the two-close rule, **not the probability of losing money**. Precision is confirmed/resolved (55.5556% overall). All confirmations take two completed bars, leaving four bars to the native six-bar outcome. These are observation delays, not a forecast guarantee. No high-volatility event confirms, so its confirmation-delay mean is null. Failed observation timestamps are retained individually. Native mean above averages the displayed 12-place event outputs; exact unrounded per-panel arithmetic and sensitivity means are independently checked.

Volume ratio uses the prior four-bar mean; zero prior volume remains unavailable. The minimum ratio is 1.2. All volume-qualified breakdowns, source levels, distances, variance regimes and outcomes are retained; volume is never replaced by an invented average.

## Paper rules and exact reconciliation

The kernel's native outcome is `direction × (close[t+6]/close[t] − 1) − cost`. That event-close entry is evaluation arithmetic. It cannot be presented as a tradable entry selected using later confirmation.

- **Raw-event policy:** decide at event close, enter next bar close, exit at event+6. Failed events are included because confirmation is not a prerequisite for this policy.
- **Confirmed-only policy:** decide when confirmation is observed, enter strictly at the next bar close, exit at event+6. Failed/pending events cannot trade. If entry is at or after exit, report `not_entered_horizon_exhausted`.
- Round-trip costs are frozen at **20 bps**, with **60 bps** stress. Half is known on entry and half on exit. Unobserved exits have no realized gross/net value; known entry fees remain separately visible. Awaiting entry has no incurred entry fee.

| Policy | Volatility | Complete alerts | Gross sum | Base cost | Base net | Stress net |
|---|---|---:|---:|---:|---:|---:|
| Raw next-bar | Low | 16 | .418963611331 | .032 | .386963611331 | .322963611331 |
| Raw next-bar | High | 14 | −.197220647223 | .028 | −.225220647223 | −.281220647223 |
| Raw next-bar | All | 30 | .221742964108 | .060 | .161742964108 | .041742964108 |
| Confirmed-only | Low/all | 16 | .232748182998 | .032 | .200748182998 | .136748182998 |
| Confirmed-only | High | 0 | 0 | 0 | 0 | 0 |

These are **sums of independent unit-notional per-alert returns with overlaps**, not capital-constrained portfolio returns, compounded performance or executable market fills. The two policies have different entry clocks and exposure counts; their totals are not an equal-risk causal comparison. No margin, funding, borrow, capacity, spreads beyond declared costs, impact or fill realism is inferred.

Raw policy retains six `awaiting_outcome` alerts, with .006 known entry fees at base cost (.018 stress). Confirmed-only retains two `awaiting_entry` and two `awaiting_outcome` alerts, with .002 known entry fees (.006 stress), and 16 `not_entered_failed` events. Those open fees are not deducted from the table's complete-alert net to fabricate an all-position realized return. No-trade baseline is zero.

An independent original hand control illustrates the difference: event index3/confirmation5/horizon3. Native event-close gross is −1/27. Raw next-bar entry4/exit6 gives exact gross −3/55, cost1/1000, net **−611/11000**. Confirmed entry would be6, equal to the exit, so it correctly does not trade.

`paper-by-regime.json` is a **post-observation descriptive regrouping of retained bytes**, not another scored attempt. It binds the original attempt hash, emits exact rational totals, decimals and per-complete-alert means, and is reproduced without producer calls.

## Reused sensitivity arithmetic

#409 is rerun with only the frozen K2/H6 and costs `[0,20,60]`; every cell is retained. Its unconditional same-horizon long/short baseline uses all 54 comparable bars per panel, including context; it is explicitly a **full-context arithmetic comparator**, not a held-out trading policy. It must not be confused with the held-out paper table above.

Break-even round-trip costs: rising-overlap **307.640329 bps**, range-reversal **280.602228 bps**. High-vol-false-breaks and calm-to-stress return `no_positive_return_before_costs`, with null break-even, rather than inventing a negative cost. Corresponding direction-matched baseline excess means are `.000151017297`, `.028227062314`, `−.040130291138` and `−.011237582302` respectively. These are descriptive synthetic calculations, not selected or optimized policy settings.

## Actual execution, commands and tests

Original scoring ran once from clean committed `40a61336`, CPython **3.12.16**/macOS, **.8858s**, **283 new producer calls**, below the frozen 300-call/90-second bounds; no network or GPU. The three original fixture cases also reran unchanged. Complete actual output and expected/observed comparisons are retained in compact canonical JSON, with all eight source closure hashes, protocol/fixture identities and actual environment.

From repository root, Python 3.12 and full Git history:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python platform/evaluation/gfm53_event_replay.py /tmp/gfm53-new-attempt.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/evaluation/tests -p 'test_gfm53_event_replay.py' -v
python platform/evaluation/gfm53_event_replay.py --summarize-paper platform/evaluation/results/gfm53-event-replay/attempt-1.json
```

The recorder refuses an existing attempt or dirty source. Use a new output path in another isolated checkout for independent reproduction; do not overwrite this attempt or rerun to seek a preferred result. Source revision/environment/time change on a reproduction. The third command reads retained bytes only and exactly reproduces the descriptive artifact.

Normal entry `platform/ci/run.py:run_python_suite` actually collected and passed **13 new replay/retention methods**, **6 original breakout methods**, and **8 directional-sensitivity methods** (3 breakout, 3 trend, 2 reversion), zero skipped. New tests independently check the hand controls, exact rounding, source clocks, duplicates, source/as-of equivalence, future controls, entry/confirmation/censoring and retained-source/prefix/provenance identities. Shared discovery uses the existing `node --import tsx --test ../../ci/tests/registered-studies.test.mts` command from `platform/apps/api`; it must retain `passed`/protocol-bound/`not_admitted`, not claim shared result admission.

## Acceptance disposition and next gates

Delivered: preregistered event/timing/population/cost policy; all-prefix online replay; prior-only level/source reconstruction; daily duplicate/order refusals and crossing suppression; changing-volatility/false-break controls; exact native and sensitivity arithmetic; explicit post-decision paper entries/costs/open outcomes; reproducible expected/observed artifacts and meaningful collected tests.

Still required for #165: suitable permitted point-in-time historical sources and trusted receipt/source admission; preregistered empirical event/false-break/lead-time evaluation with uncertainty; trained/calibrated confirmation only if that capability is pursued; reviewed model-specific contracts and authorized durable snapshots/runs/artifacts/shared per-attempt admission; genuine UI availability and failure states; independently reviewed session/adjustment and realistic capital/liquidity/funding/execution policies. Keep #165 open, use **Refs #165**, and preserve the negative high-volatility and censored outcomes. No production/API/UI/shared-contract/CI/protection or unrelated subsystem changes are included.

## Evidence packet (S15-T06)

GF-M53's confirmation lag (`timing-errors` 0/38,755), duplicate events (`duplicate-errors` 0/250) and prior-only levels (`prior-level-errors` 0/18,978) are mapped to their collected tests. The new consumer-only test `apps/api/src/model-results/breakout-retained-reader.test.mjs` reads this attempt back through the shared `discoverRegisteredStudies` at its exact bytes as `passed` and `not_admitted`. The full GF-M53 experiment stays `not_run`. The packet, the blockers and their decision owners are in `platform/evaluation/GFM51-53-54-EVIDENCE-PACKET.md`. **Refs #165**.
