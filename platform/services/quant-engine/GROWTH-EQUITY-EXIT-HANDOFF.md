# GF-M29 dated growth and exit valuation scenarios

`gefi_quant.growth_equity_exit.growth_equity_exit_scenarios` composes
caller-supplied operating assumptions with the existing mixed investment and
preference waterfall. Supply the existing entry fields, excluding exit date
and exit proceeds, and also opening revenue, a seed, 1–10,000 draws, requested
assurance and the base, upside and downside cases. Each case has a positive
weight in ppm and the three weights sum to 1,000,000. Each growth rate is for
its explicit dated step, with 1–60 increasing dates and no implied annualization.

- Apply each growth multiplier to the previous period revenue. Post once at
  each step with half-even minor-unit rounding.
- Use final revenue times supplied EBITDA margin to get exact EBITDA. For
  nonnegative EBITDA, post EBITDA times the supplied decimal exit multiple
  once to get indicated enterprise value.
- Signed equity = enterprise value + available cash − gross debt − other
  debt-like claims − exit fees. Positive equity is distributed using the
  existing preference and dilution rules. A negative balance gives zero
  shareholder proceeds and an explicit uncovered senior-claims amount.
- Negative EBITDA leaves the multiple-based exit unavailable. A gap in issuer
  funding also leaves investor returns unavailable. These cases contribute
  to unavailable weight. A resolved zero recovery is a known investor loss.
- Draw from the declared three-case population with seeded MT19937 uniform
  integers and disclose sample counts independently from exact supplied
  weights. The scenario mix is conditional, with no predictive calibration.

With the worked assumptions, base enterprise/equity are 1,200/1,100,
upside 2,250/2,150, downside 500/−50 minor units. On the original 20-unit
primary investment against 100 existing shares, the investor owns 1/6 after
conversion and receives 200, 358, and zero respectively. The downside has
25% supplied weight. The exit uses only the scenario's available cash, which
already represents its stated perimeter. Issuer cash from the investment
is shown by the existing waterfall and is not automatically added to exit value.

This is a conditional valuation and return scenario. The existing registered
experiment has its own scope. Every call keeps `experimentStatus: not_run`;
proof-required runs cannot produce an accepted workload result. The existing
project admission and publication pipeline must bind any authorized serving.

From `platform/services/quant-engine`, run
`PYTHONPATH=. python -m unittest discover -s tests -p 'test_growth_equity*.py' -v`.

## growth-equity-sensitivity-1.0.0 (#142)

`gefi_quant.growth_equity_sensitivity.growth_equity_sensitivity`. The exit model's base, upside and downside cases move every assumption together. This separate producer changes growth, EBITDA margin or exit date one at a time around one case, using the unchanged exit and entry arithmetic.

- Growth changes apply to every step. Exit-date changes move only the final date and keep its growth, so they isolate timing.
- A change that leaves an input's domain is refused, not clipped. Rows without a value have null returns, not zero.
- Combined effects are not measured. `investorIrr` is unchanged, including the known -9e-13 residue at exact break-even.

No study was run on this version.
