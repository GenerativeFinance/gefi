# Synthetic option replay qualification

This reference preserves the entire timestamped underlying and economic
terms frame across calibration and holdout, so both sides of put-call
parity and all strikes in a same-time frame stay together. Calibration
ends before holdout begins. The timestamp's UTC date must agree with the
existing Black-76 evaluator's valuation date. The caller supplies economic
terms and same-size displayed contract counts. The scope is European
cash settlement using the same forward and discount factor, with no early
exercise, fee or execution guarantee.

For a call vertical, the executable credit from selling the low strike
and buying the high strike is bid(low) − ask(high). For a put vertical,
use bid(high) − ask(low). In either case the upper payout bound is the
discounted strike gap. A credit of 10 exceeds 9.50 for strikes 100 and 110
at discount 0.95, so the affected quotes are withheld from eligibility.
Equality is accepted by this bound. A wide displayed ask alone does not
establish an executable violation. Zero depth at either required side
withholds that execution diagnostic.

The reader reports price observations, successful solver inversions and
eligible inversions separately. One completed holdout fixture has two
observations and one identifiable inversion. A different fixture has
two mathematical inversions and zero eligible results after the vertical
check. These synthetic controls do not replace the retained SVI study.

From `platform/` with Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_options_replay_qualification.py -v
```

Six tests passed. Permitted timestamped venue data, synchronised executable
depth, empirical model admission and independent derivatives review remain
open. This reader cannot route orders or certify an arbitrage.
