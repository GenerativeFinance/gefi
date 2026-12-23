# Paper performance and benchmark attribution

This #1545 research reader consumes long-only, same-currency boundary
valuations, each with a named snapshot. Supply closing values net of fees
and including the effect of distributions. External flows can occur only
at the next portfolio period's opening boundary. The opening valuation
must reconcile to the prior close and that flow. Missing or zero opening
group values are outside this bounded attribution contract.

Time-weighted return compounds the flow-free return of each period.
The separate investor money-weighted measure uses the existing bounded
ACT/365F root solver on opening investment, external flows and final
liquidation. The solver preserves its unavailable state for flows with
multiple sign changes.

Brinson–Fachler computes allocation, selection and interaction per group.
For multi-period active attribution, each effect is scaled by portfolio
wealth before the period and benchmark wealth after it. These linked
effects sum exactly to portfolio cumulative return less benchmark
cumulative return. The sum of displayed effects also reconciles after
adding the named half-even rounding residual in basis points. The reader
withholds all effects when a matching benchmark window or group is
missing, while keeping available portfolio performance.

The invented two-period fixture has 100 minor units at opening, then
112 before a 28-unit contribution. The terminal value is 135. Portfolio
time-weighted return is 8%, benchmark time-weighted return is 5%, and the
linked active return is 3 percentage points. The investor root is the
positive solution to 100(1+r)² + 28(1+r) − 135 = 0, about 3.0299% per year.
A separate rounding fixture produces a −0.01 bp residual.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_paper_attribution_reference.py -v
```

This synthetic arithmetic check relies on the source valuations supplied
by its caller. Durable asset, FX, trade and corporate-action ledger
readback, reviewed benchmark data rights, mandate checks, and authorized
paper presentation remain separate criteria. No broker connectivity,
trade or performance claim is supplied.
