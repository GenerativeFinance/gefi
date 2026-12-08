# GF-M67 factor contribution readback

Refs #179. This bounded slice adds the missing model-specific read-only consumer in the existing TypeScript workspace at `/evaluation/factor-reference`, linked from `/evaluation/evidence`. It does not change the accepted producer, walk-forward scorer, shared evidence contracts, registry, API or CI policy.

## Preserved evidence

Fresh main base: `f952a83eea48d1448d835ab6cbc4fd36af6304a3`. #406 exact head `e67808422d378c4abd64fc974d12017024a38f7d` / merge `c0f5169d00c24d791797b79121ecd6260a3f8b0d`; #801 exact head `d10b11f2f33c22eaadb12027b562d8e110932397` / merge `f8c6b3c6bcb7fbb26d538e9c6e0cdc35e50b2992` are contained in main. Original nine #406 cases, source files, protocol, reports and receipts are unchanged.

| Frozen file | SHA-256 |
|---|---|
| #406 reference inputs | `55953d3016c33fb91c3de21c1888dc6e43d5c22a0b10f6ca6536eed978ee1a6c` |
| #406 observed report | `8efef45227b4a806042e6814536f34d03faa2d2dd4cb6ea49ec6e097fc53bb13` |
| `multifactor_ranking.py` /1.0.0 | `b793936470d988da2599e5684b6bb72164ed9993dba2416db7b3b47d799da055` |
| `ranking_walk_forward.py` | `11d3706623d565ca98672f765ba036df05d2db0f680659cce74fff41f57c2809` |
| #801 protocol | `fca2fefb8b40be9322c6d504d9e81e8bcf8b71c6fd4a96b2a0684898e210920a` |
| #801 development | `c99bfb1a6b9a235656e8a5b6570f465f96d1298a7a700bd7620db79d9b6d4c21` |
| #801 final | `68b17292d67744e253ac95bdf869a3ee26c4c27625c062a9c42dfa018a55a0a5` |

The builder checks these bytes before extracting anything. It neither imports the Python engine nor regenerates the panel nor scores a walk-forward window. #801 development stays **inconclusive** (six windows), final **passed on its registered synthetic population** (12 windows). Their original metrics, units, denominators and uncertainty remain separately inspectable. The reports do not retain individual-security contribution and full normalization outputs; the consumer explicitly states that gap instead of attributing #406 fixture rows to #801's population.

## Independent policy-change fixture

`fixtures/gfm67-contribution-policy.json` and all expected values were committed in `d95ff882c17c9b0ab14d77f0a73d1e8385e60dcd` before execution. There is no holdout, optimization or new predictive study. Only the accepted `multifactor-ranking-1.0.0` producer executes two tiny numerical controls.

Three names A/B/C have value observations −1,0,+1; A/C alone have quality −1,+1. All weights are1/2. Independently, value mean0, population SD√(2/3); quality mean0, SD1. Thus A/C value contributions are ±√(3/2)/2 = ±0.6123724356957945; quality contributions ±1/2. Combined scores are ±(√(3/2)+1)/2 = ±1.1123724356957945.

Under `renormalize_available_weights`, B has known value z0 and effective value weight1; missing quality is omitted, not zero. Ranks are C1/B2/A3. Changing only `missingPolicy` to `exclude_security` excludes B with `insufficient_factor_coverage` and `availableFactors:[value]`, producing C1/A2. A/C contributions and normalization metadata remain identical. Producer1.0.0 fits normalization before the security coverage exclusions; this fixture documents that accepted relationship rather than silently refitting.

**16/16 independent expected-value checks** match, tolerance1e−12 for binary64 scores; categorical values, ratio strings, configuration IDs and ranks compare exactly. Six normal counted Python methods pass. Input immutability and serialization pass. Complete inputs, native outputs, expected/observed values, hashes and environment are in `results/gfm67-contribution-policy/observed.json`. It correctly records source revision d95ff882 with `sourceTreeDirty:true` and the exact runner digest: fixture execution preceded the implementation commit, not a fabricated clean historical run. Runtime CPython3.12.16 /macOS26.5.2 /arm64.

## Consumer semantics

Application source: `4d1294a0b3b7d4bbe24bd026ae24a14aeadc73b2`. Nine original records plus two independent policy records are selectable. Every selected record binds its report path/bytes/SHA, case ID, exact native configuration and consumer output-payload SHA. Changing the selection immediately clears the prior view; a generation guard refuses late results for another selection. Missing/mismatched controls become unavailable, without old ranks. Native rejected configurations remain refused.

For computed records the reader checks contribution sums (absolute tolerance1e−12), deterministic order, competition ties, model/version, cutoff, input identity and typed normalization/coverage fields. A combined rank is not an additive factor-rank sum: contributions sum to the dimensionless score and scores determine competition ranks. The all-tied accepted case retains opposing nonzero contributions and rank1 for every name.

Requested weights, exact effective numerator/denominator strings, source IDs and coverage remain distinct. Omitted factors have null contribution/weight/source and an explanation from the selected input; known zero values retain0 and their source. Source exclusion codes and available-factor lists remain inspectable. Global versus sector normalization, clipping, mean, population SD, degenerate state and counts are retained.

The native contract supplies **no separate semantic weighting-policy version**. The UI says unavailable and displays exact configuration, weighting and normalization/coverage-policy digests instead of inventing one. A later policy does not rewrite an earlier result. The synthetic approver is caller-declared, not an authority grant.

Native binary64 output can contain −0.0. JSON transport canonicalizes that to0 solely for the separately named consumer payload digest. Original file-byte hashes stay unchanged; no shared canonicalizer or accepted artifact is rewritten. Nonfinite payloads are rejected.

This is repository evidence, not source-service byte verification or an authorized durable admission. It grants no current rights or model availability.

## Executed checks and reproduction

From repository root, CPython3.12.16:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -B -m unittest discover -s platform/evaluation/tests -p test_factor_contribution_fixture.py -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -B platform/evaluation/factor_contribution_fixture.py --out /tmp/gfm67-policy-fresh.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -B -m unittest discover -s platform/services/quant-engine/tests -p test_m67_multifactor_ranking.py -v
```

The normal `platform/ci/run.py:run_python_suite` collector was also invoked with `test_factor_contribution_fixture.py`: **6 collected /6 passed /0 failed /0 skipped**. The unchanged accepted producer suite passed **5/5**. No local #801 scorer or panel generator was invoked.

From `platform/apps/web`, Node24.22.3 and repository-pinned pnpm10.33.3:

```sh
node --import ./scripts/ts-extension-hook.mjs scripts/build-factor-contributions.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/factor-contributions.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
npm run build:pages
node --import ./scripts/ts-extension-hook.mjs scripts/record-factor-contributions.mjs
```

**15 focused /378 normal web tests** pass. Typecheck, lint and final production/Pages package pass (one existing unrelated unused `dashes` warning). The first production build lacked font DNS access; the authorized network build passed. The first Pages attempt used the local fallback pnpm11 and stopped on its generated ignored-build placeholders before compiling. Using the repository's actual10.33.3 fixes that tooling mismatch; no dependency-policy edits remain. Final OpenNext1.20.19 /Wrangler4.171.0 offline dry-run passes:223 assets,7493.70KiB worker/1627.43KiB gzip. No deployment by this command.

The readback recorder retains **13/13** matching states (11 records plus missing/mismatched controls), **0 producer calls /0 walk-forward scorings**. Original #406/#801 computations and outcomes remain intact.

Connected Chrome against the final **local production build** passed **154/154 assertions in51 observations** at1440/1024/390, including ties, omission versus zero, independent policy change, normalization explanation, exact source binding, missing/mismatched recovery, clearing old results, Tab/Enter and status focus. No page overflow or captured console errors. Tables scroll within labeled focusable regions. Normal evidence navigation was verified with the documented visible AX link control after two browser-bridge Playwright clicks did not navigate; this tool diagnostic is retained rather than characterized as an app fix. Browser version was not collected because navigator is not exposed in the read-only DOM scope. Full observations and actual JPEGs are in the result directory.

Hosted exact-head CI and Pages state are read back on the PR; local production browser evidence is not hosted acceptance.

## Remaining #179 criteria

This delivers contribution/normalization/policy/result identity readback and independent numerical controls. Keep #179 open. Genuine exact-version authorized execution and durable shared manifest/attempt/output admission, reviewed weighting/source policies, permitted as-published equity filings, effective-dated universe/sector/delisting history, adjusted forward returns and matched costs remain required. #801 is a registered synthetic study, not empirical investment performance or catalogue availability. Full empirical GF-M67 remains `not_run`. No live execution or excluded-system work.
