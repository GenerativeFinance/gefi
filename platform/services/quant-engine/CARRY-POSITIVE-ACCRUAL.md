# GF-M56 positive accrual candidate

The opt-in `gefi_quant.carry_trade_110.carry_trade` entry point screens the
exact simple accrual factor `1 + annualRate × actualDays / basis` before using
the pinned 1.0.0 arithmetic. A zero or negative base or quote leg yields
`NONPOSITIVE_ACCRUAL_FACTOR` with its field and interval dates. The check covers
the quoted maturity, each realised mark interval at its starting rates, the
cumulative simple accrual balance, and each scenario leg over the full horizon.

The candidate retains both ACT/360 and ACT/365F and the observed
quote/mark range of −10% to 100%. Scenario shifts remain eligible outside that
range when their exact factor is positive. This is the proposed factor-only
scenario policy described in the owner decision packet. It adds no product
tenor cap and leaves the frozen 1.0.0 result, numerical method and archived
experiments unchanged. The new version is declared separately with the exact
source and dependency pins.

The 21-tenor boundary sweep preserved all ten positive cases apart from the
model version. At 3,600 days and −10% under ACT/360, the zero factor is refused
for either leg. Under ACT/365F the analogous refusal occurs at 3,650 days.
The tests also use synthetic severe shifts and a sequence of individually
positive mark intervals that exhausts the cumulative accrued balance.

From `platform/` with Python 3.12.14:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/quant-engine \
  python3 -m unittest discover -s services/quant-engine/tests -p 'test_carry_trade*.py' -v
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m unittest discover -s evaluation/tests -p 'test_carry_trade*declaration.py' -v
```

The suites passed 24 and 7 tests. The owner accepted the domain policy on
24 December 2026 and made 1.1.0 the current version. Independent review is still
needed before activation. Market-data provenance, empirical carry and
drawdown evidence, and approved hedge policy remain open. No order is routed.
