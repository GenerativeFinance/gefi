# ADR-0003: Bias-control layer for backtests, and the demo quant service

- **Status: Proposed (draft). Not accepted. Neither row below is decided.**
- Decision issue: #1258, rows 1258-5 and 1258-6 in [`decisions.md`](decisions.md). Decider: owner.
- Drafted 22 December 2026 against `main` at `e4ecc3ca` (Refs #1258). On that date #1258 had no
  owner answer and no default had applied; the earliest date for one is 29 December 2026.
- This is the research strategy's ADR-008, renumbered. ADR-0002 is on `main`.
- On 23 December 2026 the owner answered rows 1258-1 to 1258-4. Rows 5 and 6 are still open.
- Merging this file records no answer.

## How this draft becomes a decision

The owner answers rows 5 and 6 on #1258, or #1250 records them as "default applied, not decided"
on or after 29 December 2026. A follow-up PR then amends the status line here and the two register
rows together. If the answer differs from the recommendation, that PR rewrites the section.

## 1. Backtest engine (row 1258-5)

### Context on `main`

| Fact | Evidence |
|---|---|
| Folds, purging, embargo, vintage checks, point-in-time prices and declared trading costs already exist, on the standard library only | `platform/evaluation/backtest.py`: `rolling_origin`, `point_in_time_prices`, `execute_trades` |
| Only one study builds its folds with it | `platform/evaluation/cashflow_generator_experiment.py`; no other non-test caller of `rolling_origin` |
| The other time-dependent entry points apply their own availability rules. 15 of them now face the same leakage fixtures | `platform/evaluation/tests/test_leakage_conformance.py` (#1237): 15 entry points by 9 cases |
| Six of those cells are recorded as not accepted, each with the model issue that owns the fix | same file, `test_recorded_not_accepted_inventory`: GF-M01 (two), GF-M63 (two), GF-M55, GF-M68 |
| No proposed first workflow is a trading strategy | #1255 part 1 (open); GF-M32, GF-M38 and GF-M31 use no market data |

### Options

| Option | What it means | Cost and risk |
|---|---|---|
| A. Build an event-driven engine | Own order handling, fills and portfolio accounting | Rebuilds what mature engines provide, for a workflow nobody has chosen |
| B. Integrate a mature engine after a spike | Adopt an outside engine and its dependencies | An engine does not by itself prevent leakage: the data handed to it still decides what was knowable. Needs a licence and dependency review |
| **C. Own the bias-control layer (recommended)** | Keep `backtest.py` and the shared leakage fixtures as the layer every evaluation meets. Run the option B spike only if a strategy workflow is chosen | Fill and execution realism stay limited to the declared cost model |

### If option C is accepted

1. The layer is `backtest.py` plus the shared fixtures of #1237. It decides what a study could have
   known. It does not simulate a market.
2. A new time-dependent evaluation either builds its folds with `rolling_origin` or adds a row to the
   conformance table. Existing entry points keep their own rules and stay in the table.
3. A cell that is not accepted stays visible with its owning issue. It is never recorded as a pass.
4. Making the table's discovery rule fail a build (`GEFI_LEAKAGE_DISCOVERY_ENFORCE`, off today) is a
   separate owner decision.
5. An outside engine, if one is adopted later, sits behind this layer and receives only data that has
   passed it.

### What would reopen this

The owner chooses a trading-strategy workflow, or a study needs order-level behaviour that
`execute_trades` cannot express.

## 2. Demo quant service (row 1258-6)

### Context on `main`

| Fact | Evidence |
|---|---|
| The service refuses to start unless `GEFI_MODE=demo` and calls itself "an unauthenticated demonstration" | `platform/services/quant-engine/main.py`, `lifespan` |
| It reports `mode: demo` and `productionReady: false`, under the name `gefi-quant-engine` | same file, `/ready` |
| The API readiness check probes it under that same name | `platform/apps/api/src/readiness.ts` |
| In the API source, its address is used only by that check. Model runs use the API's own producers | `config.quantUrl` has no other reader in `platform/apps/api/src` |

### Options

| Option | Effect |
|---|---|
| a. Retire it | Removes a service, an image and a readiness dependency. The compose stack and its checks change with it |
| **b. Keep it, named and labelled as a demo (recommended)** | No second execution path. The name in the readiness report should say "demo" |
| c. Grow it into a job service | Adds an execution path beside the API's producers, with its own authentication, evidence and replay |

### If option b is accepted

The rename touches `main.py`, `readiness.ts` and the compose checks. `readiness.ts` has one writer,
#1271, so the rename goes through that issue and not through this ADR. Until then the service keeps
its current name and its demo-only start-up refusal.

## Not decided here

Thresholds, retrospective access, review scopes, independence, gate approvers, rollback and external
testing (rows 1258-1 to 1258-4 and 1258-7 to 1258-9) stay in the register. This ADR changes no code,
gate, study or retained result.
