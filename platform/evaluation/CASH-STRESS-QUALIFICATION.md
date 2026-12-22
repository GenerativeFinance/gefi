# Synthetic reserve reverse stress and tail readback

This independent #1544 slice uses the existing exact dated liquidity producer
and the accepted Scenario Studio synthetic cash-flow fixture. Repeated generation
uses the same held inputs. The simulated omission exercises the summary boundary
without claiming an actual worker fault or a historical stress run.

## Declared shock grid

Use USD minor units, 100 opening free, 40 restricted, one 100-unit receipt and
fixed payments of 80 and 50. Settlement is inflows before outflows. Delay the
receipt from February 29 to March 1 and vary only the receipt decline across
0%, 10%, 20%, 40%, 60%, 70% and 80%. The reserve condition is fully settled
end-of-day free cash strictly below 60 minor units. Balances of 60 satisfy the
condition. Restricted balances cannot fund these payments.

| Last included day | Previous grid point | First breaching grid point |
| --- | --- | --- |
| March 1 | 60% decline, closes at 60 | 70% decline, closes at 50 |
| March 2 | 10% decline, closes at 60 | 20% decline, closes at 50 |

The threshold is the first tested grid point. The calculation makes no claim
about a unique continuous threshold. When a two-day delay puts the receipt
after an unfunded payroll, the truncated day's closing cash is not used to
infer a reserve threshold. The one-minor-unit funding gap is retained.

## Complete and partial path deliveries

Use the existing stress fixture, January–June 2025, synthetic conditioning and
seed 7. Increase the original 40-path request to 1,000. On CPython 3.12.14,
the unchanged `cashflow-generator-1.3.1` produced identical results across
two calls for configuration SHA-256
`b3c977b012d033a634b441d60347dbdd58e048361676944f12cb08b9a0c6eae5`.
All 6,000 receipts-minus-payments closing balances reconcile independently.
The fifth-percentile nearest rank is 50, at 8,576,350 USD minor units. The
mean under explicitly supplied equal weights is 8,576,352.487 minor units.
These are conditional synthetic sample statistics. No probability of a
business outcome or worst-case bound follows.

Omit delivery of path IDs 613–1000. The 612 accepted paths and 388 reasons
remain identified, and both tail and weighted expectation are unavailable.
With a complete population, absent or incoherent weights leave the weighted
expectation unavailable while retaining the unweighted sample quantile. No
weights are silently normalized.

From `platform/`:

```sh
export PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH=evaluation:services/quant-engine
python3 -m unittest discover -s evaluation/tests -p test_cash_stress_qualification.py -v
python3 apps/web/scripts/verify-scenario-stress-pair.py --output /tmp/gefi-scenario-pair-check.json
```

These checks leave approved historical stress, durable scenario manifests,
authorization, the Scenario Studio user journey, and review by the quantitative
risk owner open.
