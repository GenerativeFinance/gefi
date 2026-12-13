# GF-M25 transition and stranded-cost sensitivity

Refs #138. This appendix uses public synthetic cases from the frozen
[`spin-off-2026-12-04` profile](../services/quant-engine/tests/reference_studies/spin-off-2026-12-04-inputs.json)
and the [`spin-off-1.0.0` declaration](../services/quant-engine/declarations/spin-off-1.0.0.json).
The original [registered study](GFM-EXPERIMENTS-S03.md#gf-m25-spin-off-model-138-passed)
retains its six cases, 11 executions and passed outcome. This appendix has its
own [scenario grid and expected values](protocols/gfm25-transition-stranded-sensitivity-v1.json),
committed at `315f7347a5bea809b20038d870b414f901e271d5` before replay.

The [retained appendix](results/gfm25-transition-stranded-sensitivity/appendix-v1.json)
records twelve scenarios, including three exact frozen-output replays. All
108 predeclared field comparisons matched, all twelve combined cash residuals
were zero, and repeated outputs agreed in every case. Values below are USD
minor units. Closing cash and funding gaps are measured at the modeled period
end. Each entity needs enough cash to cover its own deficit.

| Scenario | In-horizon fee | Parent closing | SpinCo closing | Combined closing | Parent / SpinCo funding gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frozen reference | 20 | 245 | 115 | 360 | 0 / 0 |
| Transition ends March 1, 59 of 365 days | 3 | 228 | 132 | 360 | 0 / 0 |
| Transition extends 90 days beyond the forecast | 20 | 245 | 115 | 360 | 0 / 0 |
| Transition starts at the exclusive forecast end | 0 | 225 | 135 | 360 | 0 / 0 |
| Stranded reporting label rises from 10 to 25 | 20 | 245 | 115 | 360 | 0 / 0 |
| Parent keeps 10 of previously eliminated cost | 20 | 235 | 115 | 350 | 0 / 0 |
| Parent eliminates its 10 stranded cost | 20 | 255 | 115 | 370 | 0 / 0 |
| Liquidity stress baseline with fixed Parent opening cash of −230 | 20 | 15 | −155 | −140 | 0 / 155 |
| Same liquidity stress, with March end and cost retained | 3 | −12 | −138 | −150 | 12 / 138 |

March 1 means 31 January days plus 28 February days. The 20-unit full-period
fee becomes `20 × 59 / 365`, rounded to 3. SpinCo's lower payment adds 17 to
its cash and removes 17 from Parent's receipts. Retaining 10 of the cost
previously eliminated removes a further 10 from Parent and from combined cash.
The combined bridge reconciles opening cash plus unseparated operating cash
plus documented separation adjustments. The stranded label already sits
inside Parent cost and incurs no additional charge.

The modeled period is `[2026-01-01, 2027-01-01)`. Service beginning at
`2027-01-01` and ending at `2027-04-01` gives 90 days outside the forecast
and a zero in-horizon fee. The appendix also covers 31 days in December 2025
with service ending at the forecast start. The dates and day counts are known
in both cases. The outside-horizon fee is explicitly unavailable because the
forecast supplies fee inputs only for its modeled period.

Reproduce from `platform/` with CPython 3.12.16.

```sh
scratch=$(mktemp -d)
python3 -B evaluation/gfm25_transition_sensitivity.py --output "$scratch/appendix.json"
cmp "$scratch/appendix.json" evaluation/results/gfm25-transition-stranded-sensitivity/appendix-v1.json
PYTHONPATH=evaluation python3 -B -m unittest discover -s evaluation/tests -p test_gfm25_transition_sensitivity.py -v
```

The appendix measures scenario arithmetic. Full accrual statements, working
capital and debt allocation, authorized production execution and workspace
result retrieval, and evaluation on permitted realized standalone outcomes
remain open. [Authorized runtime candidate](https://github.com/GenerativeFinance/gefi/pull/704)
and [public reconciliation reader](https://github.com/GenerativeFinance/gefi/pull/811).
