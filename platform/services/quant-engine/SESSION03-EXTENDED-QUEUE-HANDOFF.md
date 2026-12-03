# Session 03 extended queue delivery — 2 December 2026

All 18 requested additional models have reviewable numerical slices and connector-verified PRs. This does not complete the catalogue products or full GF-M experiments. Every full experiment remains `not_run`; complete-workload proof is unsupported. Changes are confined to calc/quant-engine. All local numerical branches/commits were preserved.

## Model-by-model delivery

| Issue | Model | PR | Preserved numerical branch | Remaining model work |
|---|---|---|---|---|
| #200 | Monte Carlo | [#252](https://github.com/GenerativeFinance/gefi/pull/252) | `codex/s03/200-monte-carlo` | calibrated resource/decision use and shared integration |
| #146 | VC portfolio | [#253](https://github.com/GenerativeFinance/gefi/pull/253) | `codex/s03/146-vc-portfolio` | fees/benchmark/security rights and empirical data |
| #150 | Follow-on | [#254](https://github.com/GenerativeFinance/gefi/pull/254) | `codex/s03/150-follow-on` | preferred rights, executable reserve workflow and experiment |
| #132 | Liquidation | [#255](https://github.com/GenerativeFinance/gefi/pull/255) | `codex/s03/132-liquidation` | jurisdiction/contested-priority review and integration |
| #141 | Purchase allocation | [#256](https://github.com/GenerativeFinance/gefi/pull/256) | `codex/s03/141-purchase-allocation` | approved tax/accounting journals and purchase review |
| #134 | Merger | [#257](https://github.com/GenerativeFinance/gefi/pull/257) | `codex/s03/134-merger` | multi-period accounting/debt and independent spreadsheet |
| #135 | Accretion / dilution | [#258](https://github.com/GenerativeFinance/gefi/pull/258) | `codex/s03/135-accretion-dilution` | multi-year sensitivity and spreadsheet experiment |
| #140 | Recapitalization | [#259](https://github.com/GenerativeFinance/gefi/pull/259) | `codex/s03/140-recapitalization` | partial refinancing/conversion and lender definitions |
| #136 | LBO | [#262](https://github.com/GenerativeFinance/gefi/pull/262) | `codex/s03/136-lbo` | interim equity flows, detailed covenants and sensitivity grids |
| #137 | MBO | [#263](https://github.com/GenerativeFinance/gefi/pull/263) | `codex/s03/137-mbo` | preferred structures, award register and vesting schedules |
| #142 | Growth equity | [#264](https://github.com/GenerativeFinance/gefi/pull/264) | `codex/s03/142-growth-equity` | conversion provenance, existing classes and operating forecast |
| #143 | IPO | [#265](https://github.com/GenerativeFinance/gefi/pull/265) | `codex/s03/143-ipo` | lockup/holder adapters, borrowed greenshoe and comparables |
| #138 | Spin-off | [#266](https://github.com/GenerativeFinance/gefi/pull/266) | `codex/s03/138-spin-off` | balance-sheet/debt perimeter and approvals |
| #139 | Carve-out | [#267](https://github.com/GenerativeFinance/gefi/pull/267) | `codex/s03/139-carve-out` | accrual/working capital and source/TSA audit |
| #155 | Infrastructure | [#268](https://github.com/GenerativeFinance/gefi/pull/268) | `codex/s03/155-infrastructure` | calibrated benchmarks, variable grids and downside attribution |
| #156 | Renewable | [#269](https://github.com/GenerativeFinance/gefi/pull/269) | `codex/s03/156-renewable` | resource calibration/PPA/tax rules and weather-price experiment |
| #157 | RE development | [#270](https://github.com/GenerativeFinance/gefi/pull/270) | `codex/s03/157-re-development` | presales/mixed units/leasing and unsold appraisal |
| #133 | Real options | [#271](https://github.com/GenerativeFinance/gefi/pull/271) | `codex/s03/133-real-options` | calibrated volatility, multiple actions and dated policies |

Each model has its own `*-HANDOFF.md`, strict runtime validation, independent fixture inputs/expected values and complete `tests/*-observed.json` output. The handoffs declare units, dates/horizon, rounding/tolerances, missing/invalid/undefined outcomes and permitted limitations. PRs are stacked in the requested order. Retarget/review children after their parents merge.

## Verified publication and preservation

`tests/session03-publication-receipts.json` records the connector-returned PR URL, current head/base SHAs, preserved local numerical head, ancestry verification, commits, files and observed workflow runs for all 18 PRs. Every current PR head contains its intended original numerical commits. Some remote heads now include subsequent numerical stack merges or dependency maintenance, while local numerical heads remain preserved; the receipt explicitly records those differences. The local conformance branch tests the original numerical stack plus the strict hand-back maintenance validation fix, not unrelated remote dependency edits. Publication is available and is not blocked.

## Actual verification

- Final stack: 131 collected Python unittest methods, no skips; 43 TypeScript calc tests, plus calc typecheck.
- 143 complete recorded fixture outputs across 35 components replay unchanged, with input immutability checked. New and recovered older cores share this stack.
- `tests/session03-queue-observed.json` records the exact tested source/environment, actual command exits/counts, artifact digests and replay case IDs. Logs are in `tests/session03-queue-evidence/`.
- Existing seeded cash/debt/waterfall/property checks and new boundary/conservation/reference checks are collected. No forecast accuracy or investment utility is inferred.
- Monte Carlo: frozen PCG seed42/stream54,8192 paths. Observed terminal mean105.11418508593941 versus analytic105.12710963760242; observed second moment11498.856091156822 versus analytic11502.737988572273. Both meet the predeclared analytic-SE limits. This is an untrained simulation reference.
- Real options: independent closed-form10.45058357218555 minor; lattice errors at128/256/512 steps0.0156074154383 /0.00780757236152 /0.00390474536822 minor, below frozen0.03/0.015/0.008 and decreasing. Midyear abandonment boundary width0.149013519045 minor<5. Actual runtime is in the pinned artifact.

The final conformance fix rejects noncanonical terminal maintenance amounts before adding hand-back costs. Valid model outputs and all preserved fixture observations remain unchanged.

## CI and integration limits

The inspected `origin/main` was `cc735f82daeb22eb16e7181bf07be351a0ebb198`. Its schema package has service/proof contracts but no accepted #73 experiment-result envelope or #81 model registry/numerical execution contract. Those issues remain open. No competing contract or invented run IDs were introduced. #67 shared experiment tiers and API/persistence/UI adapters remain assigned to Sessions01/02/05. Proof-required adapters must return blocked/UNSUPPORTED_CAPABILITY until the exact supported relation exists; these pure APIs do not claim that adapter is released.

Observed GitHub CI is distinct from local numerical verification. Earlier PR heads have passing service/platform workflows. At LBO head75ad207b66ed24755df3e98ba2b57257c1904a16, service contracts and the platform audit/typecheck/tests/build job pass, while root tooling, Cloudflare and playground dependency audits fail in [run46765697627](https://github.com/GenerativeFinance/gefi/actions/runs/46765697627). No Actions run was returned for the later PR heads at the recorded check. These are not reported green. Dependency repairs remain with their owning session.

## Recovered queue and next executable work

The previous queue was recovered before adding models. See SESSION03-NUMERICAL-HANDOFF.md: #224/#225 were merged; numerical slices #228,#230,#232,#233,#234,#237,#239,#240,#241,#242,#243,#246,#248 remain preserved, as do financed-startup #249 and sparse dated returns #250. Previously local assembly was published as [#251](https://github.com/GenerativeFinance/gefi/pull/251), preserving both followups.

#65 was investigated beyond its stale blocked label: #62 is closed, but its accepted scope is service/proof evidence rather than financial numerical conventions. Current legacy calc/index.ts and quant/main.py still contain prototype default numbers and divergent revenue timing (the quant endpoint is explicitly demo-gated). Strict new cores do not inherit those defaults. Production migration needs the owners’ financial execution contract and API adapters, not a declaration that #62 already supplied them.

#87 remains blocked on a ready dataset/manifest, split/cutoff, registered baseline/criteria and authorized evaluation/result/job path. Monte Carlo was not substituted for a trained generative experiment.

Next independently executable model work: extend #135 with a bounded multi-period sensitivity component using the existing merger/EPS policies and independent spreadsheet references. Integration work can review this numerical stack in dependency order while Session02 supplies #81/#73 and Session01 wires the strict #65 execution adapters. Model-specific gaps above remain explicit rather than closing entire issues.
