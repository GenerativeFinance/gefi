# Scenario set (#1544)

`scenario_set.py` holds one set of scenarios against the same dated obligations. It is a synthetic reference and does not activate Scenario Studio.

- **Kinds stay apart.** A management assumption needs a rationale, an observed history needs its source, digest and past months, and a simulation needs its seed, path count, moments, correlations and a written dependence assumption. Fields of one kind are refused on another.
- **Two factors**, in parts per million: revenue change, and the share of a month's receipts collected late. No scenario can change an obligation. Every path is checked as opening cash plus billed, less still owed, less obligations.
- **Weights.** A negative probability is refused. If one is missing, they do not total exactly one, or a simulation is incomplete, the weighted closing is withheld. Nothing is rescaled.
- **Tails** come from `cash_stress_qualification.summarize_path_closings`: a sampled quantile, withheld if any path is excluded.
- **Repeat.** `seal` keeps the specification with its result; `replay` recomputes it. Deterministic paths must match exactly and simulated closings within the stated tolerance (0 on the same build).

## Limits

Simulated months are independent of each other. Draws beyond a factor's range are held at the limit and counted. There is no real history here, no database storage, and no probability of a real outcome.
