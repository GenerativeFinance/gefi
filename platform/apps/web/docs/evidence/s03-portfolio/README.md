# S03 portfolio browser evidence — #107 / #460

Latest continuation: [hosted readback and recovery layout/focus correction](hosted-2026-12-06/README.md). The original numerical/lifecycle evidence below is preserved. Exact old Pages readback exposed additional blocked-state overflow and account-recovery focus defects; the current finishing revision is separately tested and still needs its own hosted readback.

Local production source: `cd79da9a3008a4a287854e696be9dca4af722517`; parent implementation `d0555d439e9a79dcee47dbd17be4ec0c0f7de679`. Based on main `60aee5472c41bc33550086cdc95a3eceb0fb2b30`, preserving author head `b47d6d937b953c7454a8365a84f62170a255f1bc`. Tested 2026-12-06 using the connected Chrome extension and CUA, against `GEFI_MODE=demo next start --port 3247` after a production build.

## Operating scope

`/portfolio` is a labelled paper/research fixture. No owner API, brokerage, live quotes, real order, money movement, current license entitlement or measured investment return is claimed. Account availability options and order lifecycle transitions are explicitly labelled examples. The separate lifecycle begins from the original PF-01 fixture and never mutates the rebalance or receipt. Live controls remain disabled. Existing accepted whole-share rebalance formulas and author changes are preserved.

## Commands actually run

From `platform`, using Node 24.22.3 and pnpm 10.33.3:

- `pnpm --filter @gefi/web test`: **77 passed, 0 failed**. Exact monetary identities, quantity identities, invalid/missing/negative/fractional/oversized inputs, unsupported configurations and fixture immutability covered. See `unit.txt`.
- `pnpm --filter @gefi/web typecheck`: passed. See `typecheck.txt`.
- Scoped `eslint` on changed components, pure model and tests: passed. See `lint.txt`.
- `pnpm --filter @gefi/web build`: passed; current mobile correction included. See `build-layout.txt`.
- Browser actions below used CUA. The author's standalone `test:portfolio-browser` script was preserved but **not rerun in this execution**.

## Expected and observed results

| Case | Expected | Actual browser result |
|---|---|---|
| Original fixture | cash 12,750; holdings 95,454; total 108,204 USD | Matches overview; unrealised cost difference 6,190.50, no realised P&L or period return inferred |
| 10 bps rebalance | ending cash 5,433.9945 + holdings 102,755.9000 + fees 14.1055 = 108,204.0000 | Exact UI reconciliation, difference 0.0000, proposal `PF01-4C8A0845`; largest residual drift 0.11 pp |
| Review → submit simulated orders | same proposal and explicit paper receipt | `SIM-PF01-4C8A0845`, labelled SIMULATED; no order sent/stored or account changed |
| 101 bps and blank | discard preview; retain invalid input; focus field; no Keep | Both observed, `aria-invalid=true`, raw values retained |
| Reserve 13,000 USD | block instead of trimming orders | Focused retained reserve; no review action |
| Prices loading / stale / unavailable / unsupported asset | block proposal, withhold total and weights | All four observed, holding-specific reasons; no partial total represented as complete |
| Pending BND 136 | no fill, cash/holdings unchanged | UI pending state, no fee |
| Partial BND 136 | 90 filled, 46 open; notional 6,579; fee 6.5790; cash 6,164.4210; holdings 102,033 | Exact UI matches, cash + holdings + fees = 108,204 |
| Cancel partial remainder | retain 90 fills and fee; cancel only 46 | Exact UI matches; no rejection action after partial fill |
| Full BND 136 | fee 9.9416; cash 2,798.4584; holdings 105,395.6000 | Exact UI matches; sum 108,204 |
| Reject / cancel before fill | zero fills and fees; unchanged cash | Both observed, rejected/cancelled quantities separately named |
| Fractional 0.5 / unaffordable 1000 | retain size, focus error, no example | Both observed; 1000 would require 73,173.1000 vs 12,750 cash |
| Account examples | no account, no holdings, permission denied, disconnected, recovery | Each hides proposal; non-cash-only failures hide balances; Return PF-01 restores proposal |
| Bot/performance emptiness | no NaN, artificial ROI or fills-as-profit | Zero executing bots; period return/TWR/MWR/benchmark/drawdown unavailable; no historical series supplied |

Readbacks are adjacent TXT/JSON files, not model-generated expected outputs. `rebalance-preview.txt` and `rebalance-receipt.txt` capture the actual browser. Lifecycle amounts are four-decimal fixed-point examples; the rebalance retains its accepted arithmetic, independently checked by existing integer oracle tests.

## Layout, keyboard and navigation

1440 / 1024 / 390 at height 900 all had document scroll width equal to viewport width. At 390 the holdings region is 322 px wide, its table 780 px, and its sticky name column 180 px. ArrowRight focuses and scrolls the named region. An initial visual check found an overly wide sticky name column; the one correction wraps names and preserves numeric-column width. Corrected screenshots and `layouts.json` are included. Review, submit, lifecycle transitions, recovery buttons and disclosure were exercised with keyboard Enter as well as clicks. New state headings receive focus, invalid input receives focus. No console error was observed. Local landing → Demo workspace → `/home` passed.

## Remaining acceptance gate

The exact-head hosted Pages preview has **not yet been tested**. CI/deployment must complete, then verify its deployed commit and landing-to-dashboard navigation. This is local production evidence, not hosted preview evidence. #107 remains open (Refs #107); real broker/API execution is unavailable and outside this labelled sample flow. No issue closure or merge is claimed.
