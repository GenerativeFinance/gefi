# Units and cash behind the GF-M51 and GF-M52 equity curves

Refs #163, #164. `strategy_position_ledger.py` replays the positions reported by `trend-following-1.0.0` and
`cross-sectional-reversion-1.0.0` as units and cash. It imports nothing from `gefi_quant`, and neither producer changes.

**Reconciles.** Under each producer's own cost rule the ledger reproduces net return and turnover: to 1e-12 for GF-M51
(60 seeded series, with rolls) and to 1e-9 for GF-M52, whose weights are reported rounded (30 seeded panels, with
borrow fees and delistings).

**What the rule leaves out.** Both producers charge costs on the change in target weight. Three kinds of trade happen
while the target stays the same, and are free:

- a short held at a fixed weight is cut back as it loses and added to as it gains;
- a long and short book is pulled back to its weights every date between rebalances;
- a futures roll sells one contract and buys another, about twice the position.

Average over 20 synthetic series each, at 10 bps, without rolls or borrow fees:

| Case | Turnover charged | Turnover traded | Net return reported | Every trade charged |
|---|---:|---:|---:|---:|
| Trend, 5-bar momentum, 250 bars | 100.9 | 102.8 | -11.75% | -11.92% |
| Trend, 20-bar momentum, 250 bars | 48.9 | 50.6 | -6.64% | -6.80% |
| Reversion, 3-date holding, 60 dates | 25.9 | 26.6 | -1.43% | -1.51% |
| Reversion, 10-date holding, 60 dates | 7.9 | 8.9 | 0.02% | -0.09% |

The gap is small on these random series. It grows with volatility, holding period and the number of rolls. The declared
units do say that cost applies to the change in exposure or weight, so this is a limit of the declared rule and not a
calculation error. The table describes the rule; it is not evidence about either strategy.

**For the model owners.** Decide whether a successor version should charge these trades, or whether the declarations
should state that they are free. No version, declaration, retained result or registered outcome is changed here.

The ledger measures traded notional on equity before the cost. With costs charged, positions are resized after it, so
units differ from that measure by the cost rate times the turnover.
