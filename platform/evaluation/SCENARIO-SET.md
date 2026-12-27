# Scenario set (#1544)

`scenario_set.py` holds one set of scenarios against the same dated obligations. It is a synthetic reference and does not activate Scenario Studio.

- **Kinds stay apart.** A management assumption needs a rationale, an observed history needs its source, digest and past months, and a simulation needs its seed, path count, moments, correlations and a written dependence assumption. Fields of one kind are refused on another.
- **Two factors**, in parts per million: revenue change, and the share of a month's receipts collected late. No scenario can change an obligation. Every path is checked as opening cash plus billed, less still owed, less obligations.
- **Weights.** A negative probability is refused. If one is missing, they do not total exactly one, or a simulation is incomplete, the weighted closing is withheld. Nothing is rescaled.
- **Tails** come from `cash_stress_qualification.summarize_path_closings`: a sampled quantile, withheld if any path is excluded.
- **Repeat.** `seal` keeps the specification with its result; `replay` recomputes it. Deterministic paths must match exactly and simulated closings within the stated tolerance (0 on the same build).

## Smallest breaching decline

`breach_boundary.py` finds the smallest revenue decline, to one part per million, that takes cash below the reserve or breaks a covenant.

- **Both sides are checked.** Each boundary comes with the largest safe decline, one part per million lower, and the first limit breached, with its month and shortfall.
- **Every horizon is listed**, from one month to all of them. Adding months can only lower the boundary. A covenant counts only in the months it is tested.
- **One number only when there is one.** With several late shares the boundary differs for each, so the result is `not_unique` and lists every combination with the lowest and highest found. If the reference already breaches, or nothing breaches in the declared range, no number is given.
- The decline is the same in every month and has no probability.
- **Covenants** are a minimum cash balance, a minimum debt service coverage or a maximum leverage. Both ratios use cash collected over the last few months less every obligation not named as debt. A ratio exactly at its limit is met, and no cash flow at all breaks a leverage limit.

Ratio covenants use cash, not reported earnings, and a real agreement may define its terms differently. A test needs all its months inside the plan. The debt balance for leverage is declared and does not move with the decline.

## Limits

Simulated months are independent of each other. Draws beyond a factor's range are held at the limit and counted. There is no real history here, no database storage, and no probability of a real outcome.
