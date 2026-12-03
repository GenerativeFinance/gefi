# Session 03 numerical queue handoff — 1 December 2026

The ordered queue has fifteen independent numerical slices, including conventions
and fourteen GF-M model cores. This does **not** mark the complete catalogue
products or experiments passed. Every GF-M experiment remains `not_run`; all
complete-workload proof statuses remain `unsupported_complete_workload`.
Implementation changes stay in `platform/packages/calc/**` and
`platform/services/quant-engine/**`. No competing shared schema, API, UI, registry
or shared CI implementation was introduced.

| Issue | Component / model | Reviewable PR | Python entry point |
|---|---|---|---|
| #65 | Exact units/calendar cash | [#224](https://github.com/GenerativeFinance/gefi/pull/224), merged | `cash.project_cash` |
| #113 | GF-M38 Runway | [#225](https://github.com/GenerativeFinance/gefi/pull/225), merged | `runway.plan_runway` |
| #161 | GF-M49 Working capital | [#228](https://github.com/GenerativeFinance/gefi/pull/228) | `working_capital.working_capital_period`, `forecast_working_capital`, `schedule_collections` |
| #160 | GF-M48 Debt | [#230](https://github.com/GenerativeFinance/gefi/pull/230) | `debt.debt_schedule` |
| #144 | GF-M31 Startup | [#232](https://github.com/GenerativeFinance/gefi/pull/232) | `startup.startup_model` |
| #153 | GF-M41 Capital budgeting | [#233](https://github.com/GenerativeFinance/gefi/pull/233) | `capital_budgeting.capital_budget` |
| #145 | GF-M32 VC valuation | [#234](https://github.com/GenerativeFinance/gefi/pull/234) | `vc_valuation.vc_valuation` |
| #147 | GF-M34 Cap table | [#237](https://github.com/GenerativeFinance/gefi/pull/237) | `cap_table.cap_table` |
| #149 | GF-M36 SAFE/note | [#239](https://github.com/GenerativeFinance/gefi/pull/239) | `conversion.convert_instruments` |
| #148 | GF-M35 Waterfall | [#240](https://github.com/GenerativeFinance/gefi/pull/240) | `waterfall.distribute_waterfall` |
| #151 | GF-M39 Fund cash | [#241](https://github.com/GenerativeFinance/gefi/pull/241) | `fund_cash.fund_cash_flow` |
| #152 | GF-M40 Fund performance | [#242](https://github.com/GenerativeFinance/gefi/pull/242) | `fund_performance.fund_performance` |
| #159 | GF-M47 Lease/buy | [#243](https://github.com/GenerativeFinance/gefi/pull/243) | `lease_buy.lease_vs_buy` |
| #154 | GF-M42 Project finance | [#246](https://github.com/GenerativeFinance/gefi/pull/246) | `project_finance.project_finance` |
| #158 | GF-M46 RE underwriting | [#248](https://github.com/GenerativeFinance/gefi/pull/248) | `real_estate.underwrite_acquisition` |

All Python modules are beneath `gefi_quant`. After #225, PRs are stacked on the
preceding numerical branch so each diff is focused. Integrate in dependency
order and retarget children after merging parents. No force-push or merge of
another session's changes is needed to inspect this stack.

## Executed final verification

Tested code/artifact head: `e463549f6595dd6b52eba5aea627077317aa36f7`.
Environment: Python 3.12.16, Node 24.22.3, pnpm 10.33.3 on macOS arm64.

- 62 collected Python unittest methods passed, zero skipped.
- 43 TypeScript tests passed across four calc test files; the suite also invokes
  Python discovery, rejects an empty suite and checks TS/Python conformance.
- Calc `tsc --noEmit` passed with the pinned frozen workspace lockfile.
- All 83 committed fixture observations replayed through fifteen Python
  components/models and matched their full recorded outputs exactly.
- Seeded suites include 100 cash, 100 debt and 100 waterfall conservation cases,
  in addition to the independent hand/Decimal/Fraction/polynomial references.
- Every numerical PR's service-contract and dependency/platform CI was observed
  green at its published numerical head. Final #248 runs:
  [service contracts](https://github.com/GenerativeFinance/gefi/actions/runs/46639702094),
  [dependency/platform](https://github.com/GenerativeFinance/gefi/actions/runs/46639702113).

`tests/session03-stack-observed.json` records actual collection counts, all replay
case IDs, source/environment and verification scope. Each model's observed JSON
also preserves its own tested source, expected criteria and complete actual
outputs. These are partial numerical artifacts, not invented shared run IDs or
accepted full-experiment envelopes. The expected/observed fixture values must not
be relabelled as measured forecast utility.

## Conventions and integration ownership

Canonical money uses explicit currency, explicit minor digits and exact int64
integer strings. There is no implicit FX. Cash/principal arithmetic uses integers;
ratios/discounting use Fraction and bounded irregular returns use Decimal.
Half-even rounding points, signed domains and horizon limits are model-specific
and documented in each handoff. Rates/multiples name their PPM scale and period.
Calendar-month cash, actual-day hiring/debt and fixed-day appraisal/annual-property
grids are deliberately distinct; an adapter must not silently substitute one.

Required inputs never inherit demonstration values in these pure APIs. Missing
contracts, invalid domains, stale observations, undefined denominators, multiple
roots and incomplete coverage remain explicit. Runway charts/crossings share
one cash series; static current-burn ratios stay separate. Debt draws/settlements,
receivables, reserves, shareholder allocations and sponsor/property economics
retain their documented timing and conservation rules.

Session 01 owns authorized API/persistence; Session 02 owns #81 registry/numerical
contracts, #72 manifests, #73 result ingestion and #67 shared CI tiers; Session 05
owns truthful UI availability. Handoff messages were sent to Sessions 01/02.
Use the per-model `*-HANDOFF.md` files to build those adapters, preserving exact
money, model/config versions, actual artifacts and unavailable/blocked states.
The legacy ordinary execution/demo-default migration in #65 remains open:
the old prototype adapters have not been silently declared migrated by these PRs.

## Deferred experiment and next task

#87 was checked in queue order and explicitly deferred: #72/#73/#86/#81/#84 were
still open, with no ready preregistered dataset/evaluation/results execution path.
An issue comment records this dependency block. No deterministic sensitivity
table was described as a trained generator, and no improvement was invented.

Next task: review/integrate the numerical stack, then connect the assigned
API/registry/result/UI adapters through #81/#73/#67 and remove ordinary demo
defaults under #65. Revisit #87 once its dataset, split/cutoff, baseline, evaluation
criteria and bounded execution/result dependencies are ready. Freeze those
choices before holdout evaluation. The full GF-M experiments require their
registered executions and integration acceptance; these PRs use `Refs`, not
automatic closure of those model issues.
