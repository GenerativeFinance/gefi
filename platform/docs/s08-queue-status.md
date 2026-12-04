# Session 08 queue status

Slot: issues #158–#165. Branch `claude/kind-johnson-9w97rx`, base `main` @ `ab9ce08`.

| Issue | Item | State in this slot | Evidence |
|---|---|---|---|
| #158 | GF-M46 RE acquisition underwriter | Session 03 numerical slice already on main (`real_estate`); not duplicated | `REAL-ESTATE-HANDOFF.md` |
| #159 | GF-M47 lease vs buy | Session 03 slice on main (`lease_buy`); not duplicated | `LEASE-BUY-HANDOFF.md` |
| #160 | GF-M48 debt schedule | Session 03 slice on main (`debt`); not duplicated | `DEBT-HANDOFF.md` |
| #161 | GF-M49 working capital | Session 03 slice on main (`working_capital`); not duplicated | `SESSION03-NUMERICAL-HANDOFF.md` |
| #162 | GF-M50 securitization | New numerical slice `securitization` | `SECURITIZATION-HANDOFF.md`, 3 hand cases, 7 methods |
| #163 | GF-M51 trend following | New numerical slice `trend_following` + `directional_common` | `TREND-FOLLOWING-HANDOFF.md`, 1 hand case, 7 methods |
| #164 | GF-M52 cross-sectional reversion | New numerical slice `cross_sectional_reversion` | `CROSS-SECTIONAL-REVERSION-HANDOFF.md`, 2 hand cases, 7 methods |
| #165 | GF-M53 breakout | New numerical slice `breakout` | `BREAKOUT-HANDOFF.md`, 2 hand cases, 6 methods |

All handoffs live in `platform/services/quant-engine/`. The quant-engine suite collects
270 methods locally (243 before this slot + 27 new), all passing. Every experiment
stays `not_run`: no authorized market, pool or transaction data is connected, and no
predictive, trading or investment utility is claimed. Proof-required calls return
`blocked` / `UNSUPPORTED_CAPABILITY`. API, persistence, registry and UI adoption plus
the #81/#73/#67 gates remain with their owning sessions.

For #158–#161, what is left needs authorized data (held-out transactions,
rolling-origin history), a reviewed accounting/tax policy pack, or the owner
contracts and shared UI, so this slot did not add work there.

## Slice 2 (claimed after #166–#204 were all claimed by other sessions)

| Issue | Addition | New evidence |
|---|---|---|
| #162 | `securitization-1.1.0`: `pro_rata_until_trigger_v1`, `cumulative_net_loss` trigger, realised tranche yield from supplied prices | 1 hand deal, 3 methods |
| #163 | `trend_cost_sensitivity`: cost grid, break-even cost, walk-forward fold aggregation | 1 hand case, 3 methods |
| #164 | `reversion_cost_sensitivity`: cost × borrow-fee grid, break-even trading cost, fold aggregation | 1 hand case, 2 methods |
| #165 | `breakout_sensitivity`: confirmation × horizon × cost grid, break-even cost, no-signal baseline | 1 hand case, 3 methods |

Full quant-engine suite on this branch (current main plus slice 2): 1007 tests, all
passing. Every experiment is still `not_run`.
