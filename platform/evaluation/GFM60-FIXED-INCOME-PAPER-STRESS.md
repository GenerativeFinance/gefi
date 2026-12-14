# GF-M60 paper fixed-income stress

Seven synthetic paths use the bonds, opening yields, funding, settlement and hedge lot from the merged #730 worked example. The matched coupon-window path keeps those inputs fixed. The other paths vary the yield curve, execution costs or funding conditions independently. The existing producer and original #389 and #730 evidence are preserved. [Registered protocol](protocols/gfm60-fixed-income-paper-stress-v1.json) · [Declaration PR](https://github.com/GenerativeFinance/gefi/pull/730)

The #730 independent Decimal reference matched 441 numerical fields across 26 marks. The 10,000,000 long face sizes to 102 short hedge lots of 100,000 face each, leaving 19.10752 currency units/bp of residual DV01. Entry accrued interest is exactly `17/80` per 100 long face and `1819/1448` per 100 short face. Long accrual resets from `179/80` to zero on August 15 and reaches `1/40` on August 17. The May 15 short coupon costs 216,750 and the August 15 long coupon pays 225,000, for net coupon carry of 8,250 through August 17.

| Path | Dirty mark change | Coupon cash | Net financing | Peak marked margin | Paper net outcome |
| --- | ---: | ---: | ---: | ---: | ---: |
| Coupon window | −5,832.58 | +8,250.00 | −2,252.53 | 405,255.76 | −3,846.70 |
| Converged control | +62,743.87 | +8,250.00 | −2,252.53 | 405,255.76 | +64,722.88 |
| Curve twist | −232,174.96 | +8,250.00 | −2,252.53 | 405,255.76 | −230,181.65 |
| Wide execution spread | −5,832.58 | +8,250.00 | −2,252.53 | 405,255.76 | −39,940.88 |
| Funding spike | −5,832.58 | +8,250.00 | −239,469.65 | 1,317,562.96 | −241,063.83 |
| Funding withdrawn on August 14 | +219,048.08 | −216,750.00 | −234,272.54 | 1,317,562.96 | Unavailable |
| Curve twist with no exit quote | −232,174.96 | +8,250.00 | −2,252.53 | 405,255.76 | Unavailable |

All amounts are in common synthetic currency units. The curve twist widens the annual yield difference from 10 to 40 bps. The wide execution spread raises entry and exit costs from 1/1 to 6/14 bps on identical marks, coupons, financing and margin. The funding shock is declared on April 1, so the first interval still accrues −402.24 under opening terms. Later intervals apply 9% repo and 2.5% reverse repo to the original principals. Higher haircuts raise marked margin, which remains separate from P&L.

The funded paper paths include declared entry/exit costs in net outcome and use gross opening dirty market value as the return denominator. The withdrawn-funding path stops at the August 14 diagnostic mark. The no-exit path retains its August 17 mark. Both retain non-convergence, coupon and funding history and margin demand, while exit cost, terminal net outcome and return remain null. [Full date-by-date evidence](results/gfm60-fixed-income-paper-stress/attempt-1.json)

## Verify and replay

Registration `f5e0744dd366fd0b58c7f520883303355e1763b1` was published before scoring at `57829e6eeada92961097ca05fb2d30fc088406c1` on CPython 3.12.14/Linux. Retained result SHA-256 `997ba0b7d50323fd0baa1e0e599cd39e535077305c599cd513369dec56342e6c`. From `platform`:

```bash
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_fixed_income_paper_stress.py'
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_fixed_income_arb.py'
python evaluation/fixed_income_paper_stress.py --verify evaluation/results/gfm60-fixed-income-paper-stress/attempt-1.json
out=$(mktemp -d)
timeout 20s python evaluation/fixed_income_paper_stress.py --out "$out/replay.json"
cmp "$out/replay.json" evaluation/results/gfm60-fixed-income-paper-stress/attempt-1.json
```

Empirical GF-M60 remains `not_run`. It requires permitted, time-stamped bond marks, executable bid/ask costs, observed repo availability and financing terms, and independent market validation that includes unpriced exits and non-convergence. Authorized execution, immutable per-attempt evidence and workspace availability and failure states also remain open. [#172](https://github.com/GenerativeFinance/gefi/issues/172)
