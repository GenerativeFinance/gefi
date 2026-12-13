# GF-M02 retained current-to-target reader

Refs #115. Plan/input committed at `d0041c29` before the new control executed.
Tested implementation `85dbc3f9f11c2abd69a512bc504d0d46d741d79c`; base
`6625746095e8f4ce96f0085d9c2d002ed41f4d4f`. Archive/report-only commits follow.

## Delivered scope

Existing `/portfolio` workspace, section `#pf-model-transition`: select a public
retained case, review starting/target weights, signed percentage-point changes,
zero-weight exits, one-way versus gross turnover, fixed-capital notional and
unsupported costs. Download includes the selected source file digest, input,
output/configuration digest and exact rational transition. URL `allocation` and
Back restore the prior case; unknown selection withholds the comparison and can
recover. This is read-only and distinct from PF-01's separate paper-account/order
workflow. No broker, credential or order action was added.

The producer supports one aligned 1–4 asset universe, long-only fully invested
continuous targets. An asset present with target zero remains a row. A missing
or duplicate asset row is refused, never inferred as zero. No claim about exiting
assets outside the selected universe. Missing starting allocation preserves known
targets while withholding current weights, changes, direction and turnover.

| Case | Current a/b | Proposed a/b | One-way / gross weight change | One-way notional on 1300 USD minor |
|---|---|---|---|---|
| Frozen turnover | 1/2,1/2 | 3/5,2/5 | 1/10 / 1/5 | 130 minor = USD1.30 |
| Frozen zero_turnover | 1/2,1/2 | 1/2,1/2 | 0 / 0 | 0 minor |
| Frozen two_asset | unavailable | 9/13,4/13 | unavailable / unavailable | unavailable |
| New synthetic zero-weight exit | 1/2,1/2 | 0,1 | 1/2 / 1 | 650 minor = USD6.50 |

One-way turnover = half the absolute weight-change sum. Its notional is at a
fixed supplied capital, not actual fills, gross buys plus sells, fees or post-cost
wealth. Percent weights, pp changes and currency minor units have separate labels.
Ratios remain exact BigInt fractions; display uses half-even rounding.

The exit input uses the original singular reference case with supplied 50/50
starting weights and maxTurnover1. Identical risk under the already-declared tie
policy gives0,1. It is a new separately retained synthetic numerical control, not
a result of #679. The new observation pins its fixture and original producer.

Transaction-cost estimates remain **unsupported/null** for every case. No prices,
spread, impact, fees, taxes or model are attached. A zero weight change does not
establish zero total costs. #679's original registered passed synthetic variance
comparison is preserved exactly and charged no transaction costs. No held-out
population is generated or rescored; no realised performance is claimed here.

## Executed checks

- Normal web Node test script:325 passed,0skips, including10 new transition methods.
- Python unittest:3 new transition/source/retention methods;8 original producer
  methods and11 original GF-M02 experiment development methods passed. No source
  changes to the producer, solver, infeasibility or regime-risk tests.
- Web typecheck, focused ESLint and production Next15.5.29 build passed.
- Real headless Chrome:1440/1024/390 against local production build,15 named
  success/recovery groups,0page errors. Checked displayed values, keyboard select,
  zero exit, same-case downloaded JSON/configuration, missing starting allocation,
  Back restoration, unknown selection/recovery, no document overflow, focusable
  table and actual mobile horizontal scroll. Existing PF-01 proposal still opens.
- Screenshots, actual downloaded bytes and browser revision are under `browser/`.
  Earlier successful browser outcome at66ab1c7a is retained separately.
- Screenshot review led to signed plus indicators and a mobile scroll hint;
  replay at85dbc3f9 includes those changes.

Initial validation failures are retained honestly: the new retention test guessed
nonexistent root/contract `status` paths and raised KeyError; it now checks the
original final archive's exact SHA-256. No historical evidence changed. Initial
build failed on sandbox DNS for existing Google Fonts; its raw log is retained,
and the authorized network build passed. Port3237 was occupied; its process was
left alone and this build used3347. No assertions, font code, CI or protections
were weakened. Local pnpm11.25.0 reused installed dependencies versus declared
10.33.3; exact environment and source hashes are in `validation.json`.

## Replay (repository root)

```sh
# Read retained inputs/outputs only; does not overwrite any observation.
PYTHONPATH=platform/services/quant-engine python3 platform/evaluation/portfolio_transition.py
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
 python3 -m unittest discover -s platform/evaluation/tests -p test_portfolio_transition.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
 python3 -m unittest discover -s platform/services/quant-engine/tests -p test_portfolio_optimiser.py -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
 python3 -m unittest discover -s platform/evaluation/tests -p test_gfm02_portfolio_experiment.py -v
pnpm --config.verify-deps-before-run=false --dir platform/apps/web test
pnpm --config.verify-deps-before-run=false --dir platform/apps/web typecheck
pnpm --config.verify-deps-before-run=false --dir platform/apps/web exec eslint \
 src/lib/m8/portfolio-transition.ts src/components/m8/portfolio-allocation-transition.tsx \
 src/components/m8/portfolio-workspace.tsx
pnpm --config.verify-deps-before-run=false --dir platform/apps/web build
GEFI_MODE=demo pnpm --config.verify-deps-before-run=false --dir platform/apps/web exec next start -p 3347
# In another shell; output directory must not exist. Use an installed Chromium/Chrome binary.
cd platform/apps/web
WEB_TEST_URL=http://127.0.0.1:3347 WEB_TEST_EVIDENCE=/tmp/gfm02-transition-replay \
 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
 node scripts/portfolio-transition-browser-check.mjs
```

`--web-output` regenerates the committed extract from retained files. `--record-exit`
only creates a nonexistent observation (exclusive write); use a new reviewed
version/path for any subsequent control. It does not overwrite this retained case.
No statistical thresholds were selected from an outcome. All cases are fixed
synthetic conformance, not a new scored study or real financial account.

## Original acceptance and remaining owner gates

| #115 criterion | What this slice establishes / remaining requirement |
|---|---|
| Version, schemas, units, missingness | Existing portfolio-optimiser-1.0.0 unchanged; this view checks relevant identity/unit/budget/exposure/turnover passthrough, missing start and exact display. It does not re-solve optimality or replace #901's general artifact/declaration checks. |
| Authorized version/snapshot/artifact preservation | Public pinned reference source/configuration is preserved in view/download. No authorized project run, production receipt or rights grant. S01 must enable the supported runtime/current-rights/snapshot/attempt/receipt path. |
| GF-M02 collected checks | Ten new ordinary web and three Python display/control tests; original eight producer and eleven development-experiment methods pass. #679 retained result unchanged; no new holdout scoring. Hosted CI collection remains to be observed on this PR. |
| Shared envelope and retained attempts | Original study/development/final bytes preserved and pinned. The new exit file is explicitly a numerical control, not an invented admitted shared experiment or durable retry. S01/#73 owns production admission. |
| Numerical CI and statistical tiers | Tests use normal repository entry points. No workflow or tier edits; S02 retains canonical CI and broader research promotion. |
| Genuine UI availability, failure and evidence | Existing /portfolio now reads four exact retained cases, with unknown/missing/cost-unavailable states, source identity and real downloadable JSON. Actual project activation and permitted empirical validation remain unavailable. |

#901 stays open at verified `b64361c1e8616c5f2b2112b7e0e8542de95e21b3` with its
API/declaration reader unchanged. To connect its accepted artifact to this view,
S01 should preserve `market.assetIds`/`limits.currentWeights` from the same selected
manifest, all output weight rows including zeros, period/currency/capital,
configuration and current-authorized result/attempt/receipt identity. No new source
permission or portfolio activation is invented by this public fixture adapter.

The ordinary API valuation allowlist still excludes portfolio; its output adapter
mapping needs owner review. Regime-risk #728 and public research #748 remain
separate. Reviewed cost/liquidity/return/covariance policies and permitted
point-in-time empirical data, actual authorized UI/API runs/durable recovery and
complete original-issue acceptance remain outstanding. Keep #115 open.
