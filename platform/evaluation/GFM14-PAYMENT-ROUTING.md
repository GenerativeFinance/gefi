# GF-M14 payment-routing experiment (#127)

**Question.** A declared synthetic corridor world has wires, hubs and fintechs, and it plays routes out with frictions the
router never sees. In that world, does `payment_router`'s `min_cost` recommendation deliver more realised landed amount
than the producer's own `cheapest_direct` baseline (the best feasible single-hop route) on held-out days? `maxHops` is
chosen on training days only. Both routes are executed in the same world, which adds:
- waits after a missed cut-off;
- unannounced failures followed by retries;
- settlement-time noise;
- undisclosed correspondent deductions;
- requotes when a quote has expired.

Alongside the primary question, the registered invariants check four things:
- every recommended route's arithmetic is exact;
- every recommended route is feasible under the declared rules;
- expired quotes and quotes issued after the request are never used;
- `evaluate_routes` agrees with the runner.

**Short answer: yes, on this world. Final attempt 1 has status `passed`.**

| Holdout (days 60–119, 1,200 payments) | Value |
|---|---|
| Payments with a recommended route | 1,005 |
| ... of which also had a feasible direct route (comparable) | 726 |
| ... routed although no direct route was feasible | 279 |
| `no_feasible_route` | 195 |
| Comparable payments where the recommendation **is** the baseline | 233 |
| Mean **predicted** savings, comparable payments | +110.5 bps |
| Mean **realised** savings, comparable payments (primary) | **+98.3 bps** |

Savings are measured in basis points of the reference landed amount. The 95% payment-day bootstrap interval for the
primary metric is **+77.8 to +125.4 bps**, over 60 days. The lower end is above 0, so the primary criterion passes.

`maxHops` was chosen on training data. The two grid values gave training means of 104.11 bps (2 hops) and 104.12 bps
(3 hops). That gap is 0.008 bps, so the choice of 3 makes almost no difference: only 10 held-out recommendations have 3
hops.

All eight invariant criteria passed:

| Criterion | Value | Checked over |
|---|---|---|
| Leg fee / conversion / chaining / landed mismatches (recommended and baseline routes) | 0 | every leg of 1,731 routes |
| Feasibility or `min_cost` ranking violations of the recommended route | 0 | 1,005 routes |
| Planted expired quote still used at or after its expiry | 0 | 1,001 plants |
| Planted after-request quote moves the recommendation or is not withheld | 0 | 1,200 plants |
| `evaluate_routes` vs runner (chosen, baseline, savings, landed error, settlement error) | 0 | 1,200 payments × 5 items |
| Exceptions other than declared `NumericalError` refusals | 0 | every holdout call |
| `proof_required` not blocked / `UNSUPPORTED_CAPABILITY` | 0 | 2 entry points |
| Payment ids, request days or quote ids shared between training and holdout | 0 | both partitions |

No `NumericalError` was raised. The development attempt (seed 14001) also passed: +103.2 bps, interval +91.3 to
+115.1.

This describes **this synthetic world only**. The size of the saving is set mostly by the declared spread and fee
parameters (see Limitations).

## What the number does and does not show

These figures are descriptive; no interval is attached.

**Most of the predicted saving survives execution, but not all of it.**
- On the 493 comparable payments where the recommendation differs from the baseline, mean predicted savings are
  +162.8 bps and mean realised savings +144.8 bps.
- On 43 of those 493 payments, the recommended route realised less than the baseline.
- Over all 1,005 recommended routes, the predicted landed amount exceeds the realised amount by 24.1 bps on average
  (mean absolute error 25.2 bps). The router cannot see undisclosed deductions or requotes, so its prediction is
  optimistic.

**Realised events on the 1,005 recommended routes:**

| Event | Count |
|---|---|
| Undisclosed deduction | 162 |
| Quote expired before the hop started; requoted at a worse rate | 153 |
| Long settlement delay (2–4× declared) | 99 |
| Failure and retry | 52 |
| Missed cut-off; next-day wait | 43 |

**Arrival times are not calibrated.** Only 419 of 1,005 recommended routes arrived on or before the predicted
time, and the median lateness was 16 minutes. `payment_router` treats declared settlement minutes as constants (one of
its stated limitations). The world adds noise with a median factor of 1 plus occasional long delays, so roughly half
of arrivals land late by construction.

**Most rejections come from expired quotes.** Candidate routes were rejected 7,084 times for `expired_quote` and 3,126
times for `missed_cutoff`; together these dominate. The declared quote windows (30–360 minutes) are short next to
hub settlement (1–8 hours), so a later FX hop can start after its quote has expired. The router rejects such routes,
as declared, instead of pricing a requote. This attempt did not break the rejections down by hop position.

**Coverage.** For 279 held-out payments the router found a route although no direct route was feasible. This attempt
did not count why the direct routes were infeasible. These payments are outside the primary metric, which needs a baseline.

**Realised savings by destination currency** (comparable payments):

| Currency | Payments | Mean bps |
|---|---|---|
| EUR | 72 | 152.7 |
| GBP | 110 | 58.1 |
| INR | 157 | 99.4 |
| JPY | 119 | 108.8 |
| MXN | 171 | 105.3 |
| USD | 97 | 76.9 |

## Design

- **World** (`synthetic_payment_corridor_dgp.py`, `synthetic-payment-corridor-dgp-1.0.0`):
  - There are three source currencies and six destination currencies, with hourly random-walk mid rates.
  - Per corridor there are one or two bank wires: spread 0.6–1.5%, USD 15–45 fixed, cut-off 15:00–17:30 UTC,
    12–36 hours to settle.
  - Two hubs each convert into the hub currency and then pay out with a second conversion: spread 0.2–0.6% per
    conversion, cut-off 18:00–20:30 UTC.
  - Two fintechs take funds in the source currency and convert on payout: spread 0.3–0.8%, fee 0.2–0.6%, liquidity
    limit, late cut-off.
  - Quotes are 0–120 minutes old and valid for 30–360 minutes. 30% are stated inverted, and 2% are quoted after the
    request.
  - Outages, compliance flags and sanctions flags are declared per day and hop.
  - Execution draws are keyed by seed, payment and hop, so a hop that two routes share executes identically on both.
- **Split by time:**
  - Training covers days 0–59 and holdout covers days 60–119 of the same world, with 20 payments a day.
  - `maxHops` ∈ {2, 3} is chosen by the training mean of realised savings; `maxPaths` is 500. Every held-out search
    was exhaustive.
- **Plants:**
  - Expired-quote plant: the recommended route's first FX hop has its quote expire at that hop's start, and
    `recommend_route` is called again.
  - After-request plant: a free direct hop is added whose rate is 1.5× the reference rate but whose quote is issued
    1 minute after the request. The recommendation must not change, and the quote must be reported as withheld.
- **Bootstrap:** 1,000 replications that resample payment days; the nearest-rank percentile; seed 14001.

## Limitations

- **The saving reflects the declared prices.** Wires are declared with wide spreads, hubs and fintechs with narrow
  ones. The experiment shows that the router picks the cheaper declared route and that the advantage survives the
  declared frictions. It does not show that real corridors price this way.
- **The frictions are the generator's.** Their sizes, and which provider types carry them, set how much of the
  predicted saving is realised. Another friction mix could shrink or reverse the result.
- **The baseline only exists when a direct route is feasible.** The 279 payments routed without one are reported,
  not scored.
- **Averaging is across currencies.** Savings are bps per payment, averaged across destination currencies, with no FX
  conversion across payments.
- **Not modelled:** holidays, weekends, intraday liquidity and real sanctions screening. Selection latency is not
  measured.
- **Proof is unsupported.** `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`, and the contract's proof
  state stays `not_run`.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm14_payment_routing_experiment.py --stage development
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm14_payment_routing_experiment.py --stage final
```

Each stage takes about 25 seconds. A rerun appends a new attempt file and never overwrites earlier ones. The
final stage refuses to run on a dirty tree, an unregistered or uncommitted protocol, or versions that differ from the
registered ones.

**Erratum.** The protocol's `registeredAt` field reads `2026-12-07T15:40:00Z`, which is a typing error. The
authoritative registration time is the commit time of aebc3faf, `2026-12-07T13:07:22Z`. The development and final
attempts were committed at 13:07:51Z and 13:08:18Z. The field is left unchanged: editing it would change the
registered protocol and its sha256, which the stored attempts record.

**Erratum (pre-registration disclosure).** The protocol's `declaredStructure` says that before registration no
realised execution, savings or error was computed. That is inaccurate. Before committing the registration, a smoke
run of the whole runner on seed 999 (4 days, 5 payments a day) checked that it executes, and it computed those
quantities. Only the invariant metric names, plant and replay counts and error lists were displayed. The savings and
error values were not looked at, and nothing was changed afterwards. Seed 999 is used by neither stage. The protocol
is left unchanged so that its sha256 still matches the stored attempts.

Files:
- protocol: `protocols/gfm14-payment-routing-v1.json`, registered in commit aebc3faf;
- attempts: `results/gfm14-payment-routing/`;
- tests: `tests/test_gfm14_payment_routing_experiment.py`.
