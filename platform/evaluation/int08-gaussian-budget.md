# Declared Gaussian sequential budget reference

`int08-gaussian-sequential-budget-1.0.0` is a synthetic reference for sequential
composition of full, unsampled Gaussian mechanisms. Declare one participant
adjacency convention across the transcript. Each release supplies an exact
L2 sensitivity and a positive Gaussian standard deviation in the same units
as that release's query. Scaling both in the same proportion leaves the
dimensionless accounting term unchanged. Use a distinct release identifier for
each transcript item. Repeated identifiers are refused because this profile
cannot infer whether an item was a retry or another exposure.

For release `i`, define `rho_i = sensitivity_i² / (2 * stddev_i²)`. The declared
mechanism has RDP `alpha * rho_i` at order `alpha > 1`. Sequential composition
adds the terms. On the declared order grid, the profile minimizes
`alpha * sum(rho_i) + ln(1/delta)/(alpha-1)`. Exact rational arithmetic preserves
`rho` and RDP; the decimal conversion rounds the reciprocal and subsequent
arithmetic upward and advances the rounded logarithm upward before use.
The minimum of the per-order upper bounds is still an upper bound. An empty
or zero-sensitivity transcript under these assumptions returns zero.

The two-release synthetic example uses sensitivity/scale pairs 1/2 and 3/4.
The hand result is `rho = 13/32`. At delta 0.01 and orders 2, 4, 8, 16,
order 4 gives `13/8 + 2 ln(10)/3`, approximately 3.1600567287.
A budget of 3 is below the bound; 3.161 covers the bound. The former says
that this certificate cannot establish compliance with the tighter budget.

These calculations depend on supplied sensitivity, mechanism, transcript and
adjacency declarations. They give no independent guarantee of those inputs.
No sampling amplification, data-dependent schedule, privacy ledger, noise
implementation, participant isolation, or proof is tested by this profile.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p test_int08_gaussian_budget_oracle.py -v
```
