# Renewable project-run admission and refusal

Refs #156. Main `209dbde2054a62e0e4e741f6fc237f3af53fa164` includes
[#548](https://github.com/GenerativeFinance/gefi/pull/548),
[#706](https://github.com/GenerativeFinance/gefi/pull/706) and
[#806](https://github.com/GenerativeFinance/gefi/pull/806).
Tested source `beaac8998258ecab918a46e4983a6f45ffdf050f`. A prepublication refresh
to `d841b9bfd6ab0e7dfa4723bcc5609f4cd480a91f` adds unrelated portfolio/reversion
work; the exercised runtime, producer and reader files are unchanged.
[Plan committed before these checks](renewable-project-run-plan.md),
[evidence index](evidence/renewable-project-run-2026-12-09/index.json),
[complete synthetic requests and actual responses](evidence/renewable-project-run-2026-12-09/live-observed.json).

## Actual outcome

The configured current service cannot run the selected `renewable-1.1.0`
scenario. It has a model-owner declaration, but no shared admitted 1.1.0 evidence
was supplied to this project fixture, and the current executable loader supports
only liquidation, real-options and runway. A public worked case does not supply
that missing project authority. No renewable producer was added or substituted.

The live diagnostic used a fresh disposable PostgreSQL18.6 database on macOS
arm64, existing migrations, two independent repository connections and the
canonical Hono API `app.request`. The actual loader performed its Python3.12.14
identity/source/declaration checks. The server-side identity verifier and input
rights were explicitly synthetic. No external identity provider, HTTP listener,
browser, deployed service, database restart or restore was exercised.

| Operation | Observed result | Stage and scope |
| --- | --- | --- |
| Append 1.1.0 candidate with public case ID as accepted evidence | `model_version_evidence_unavailable` | Registry evidence binding; no version appended |
| Current loader eligibility for well-shaped candidate descriptor | `blocked / valuation_version_unsupported` | Direct existing eligibility function, distinct from route response |
| Authorized registry discovery | HTTP200, no versions/activations/active capabilities | No admitted project execution inferred from catalogue maturity |
| POST selected curtailment scenario through ordinary project run route | HTTP404 `not_found` | Registry lookup, before financial input validation and producer execution |
| POST copy missing financing `dayCount` through same route | HTTP404 `not_found` | Same earlier registry gate; not claimed as service detection of missing finance input |
| Missing identity | HTTP401 `unauthorized` | Authentication |
| Remove current project `runs:write` grant and retry | HTTP404 `not_found` | Shared project authorization intentionally hides existence |
| Attempt registry write after removing write grant | `not_found` | Current grant checked before evidence lookup |
| Independent repository reopen | Exact same model snapshot and counts | Not restart or restore |

Before and after the refused requests: **0 attempts, 0 experiment results and
0 output receipts** for the new fixture organization. The audit records the full
synthetic requests, wire-JSON SHA256s, selected model tag/registry ID, public case
and source identities, declaration digest and persisted draft model snapshot.
It is a test audit, **not a new shared manifest, result or durable service receipt**.
The snapshot's source/evidence fields remain caller-selected fixture facts, not
independent provider approval or execution admission.

## Selected input and separately executed financial validation

The unchanged accepted #548/#806 `negative-price-250000` record selects
`renewable-1.1.0`, 25% supplied curtailment,1MW capacity and negative merchant
price−5 USD minor/MWh. Independent normal Python execution reproduces its entire
retained output:18MWh and−90 USD minor (−0.90USD) electricity settlement.
This is synthetic numerical conformance, not optimal dispatch, calibrated
resource probability, investable performance or an authorized project run.

The separate missing-financing candidate removes facility `dayCount`. The
accepted JSON Schema rejects it at `/project/facilities/0`, required field
`dayCount`; the unchanged producer independently rejects it as `INPUT_FIELDS`.
It receives no output, and the retained ACT/360 input is unchanged. These are
**schema/producer-stage checks**, whereas the service refused earlier.

Historical identities remain distinct:

- Declaration SHA256 `a5b20d5671fc95d0d67fd13ab2b4b9630aa44bb8f3668b5993e10a52e32fb405`.
- All8 existing reader artifacts and manifest remain byte-exact. Manifest SHA256
  `1cb58955a6b8b72128930f1bdd18cb0b87463de7006de0030231bdd971b0af3b`.
- Selected public artifact SHA256 `4276ba840a8a3865d84dc130f20b4e542315eba06ce9719bdfc16edf31a83927`.
- Original GF-M44 study remains `renewable-1.0.0`, SHA256
  `419c9701313a2487d6933ad1112c1581360e3949ff70b288dcf4d265ca282979`.
  The registered protocol and original outcome are preserved; the declaration's
  newer-version study status remains `not_run`. No historical service receipt
  was adopted or retrieved in this diagnostic.
- Separate #706 `renewable-ppa-project-1.0.0` archive SHA256
  `f3bd35367d460440bed688dcefa65e6f429d904d3ffab5a941ecf67dd9d2f1f2`.
  Its supplied-block source and cash mapping are unchanged; physical assumptions
  cannot be inferred from its settlement quantities.

All declared producer/dependency pins match. The existing static import-closure
tool additionally reports `gefi_quant/__init__.py` missing from the1.1.0
declaration's dependency list, with no extra declared imports. This is a retained
owner handoff, not a claim of complete release provenance. The declaration,
producer and runtime were not edited to change that scope.

## Reproduction and actual checks

Node24.22.3, locked pnpm10.33.3, Python3.12.14, Vitest4.1.12. From `platform/`:

```sh
pnpm --filter @gefi/db test tests/renewable-run-boundary.test.ts
# Fresh disposable local database; existing migrations only.
TEST_RENEWABLE_DATABASE_URL=postgres://USER@127.0.0.1:PORT/FRESH_DATABASE \
TEST_RENEWABLE_PYTHON=/absolute/path/to/python3.12 \
TEST_RENEWABLE_SOURCE_REVISION=beaac8998258ecab918a46e4983a6f45ffdf050f \
TEST_RENEWABLE_OBSERVATION=/absolute/writable/path/observed.json \
pnpm --filter @gefi/db test tests/renewable-run-boundary.test.ts
pnpm --filter @gefi/db test
pnpm --filter @gefi/db typecheck
pnpm --filter @gefi/db exec tsc --noEmit --strict --target ES2022 \
  --module ESNext --moduleResolution Bundler --skipLibCheck --esModuleInterop \
  --resolveJsonModule --allowImportingTsExtensions tests/renewable-run-boundary.test.ts
pnpm --filter @gefi/web test
PYTHONPATH=services/quant-engine:services/quant-engine/tests:evaluation \
  python -m unittest discover -s evaluation/tests -p 'test_renewable*.py' -v
PYTHONPATH=services/quant-engine:services/quant-engine/tests \
  python -m unittest test_renewable test_m44_renewable_acceptance \
  test_renewable_ppa_project test_m44_ppa_settlement test_project_finance -v
PYTHONPATH=services/quant-engine:services/quant-engine/tests:evaluation \
  python -m unittest discover -s evaluation/tests -p test_gfm_s03_project.py -v
pnpm --filter @gefi/api exec node --import tsx --test ../../ci/tests/model-declarations.test.mts
python ci/import_closure.py services/quant-engine \
  gefi_quant/renewable.py gefi_quant/renewable_ppa_project.py
```

Actual results:
- Focused live file:3/3 pass, including2 archive tests and1 configured
  PostgreSQL/API case. No skips. Without the database variable only2 tests are
  collected; ordinary collection cannot establish live execution.
- Normal DB:14 passed,327 existing environment-gated skips. Those skips are not
  claimed as executed database scenarios. DB typecheck and strict test-file
  typecheck pass using the repository's Bundler resolution.
- Normal web:450/450 pass, preserving the existing energy/financing reader.
  No UI code changed and no new browser, download or layout run is claimed.
- Renewable evaluation:11/11; unchanged producer group:21/21; registered project
  group:5/5; declaration helpers:4/4. No failures or skips in those executions.
  Counts are separate suites, not a deduplicated total. All8 old reader outputs
  replay exactly. No thresholds, statistical protocol or outcome was changed.

The first live run expected403 for a revoked project grant; existing shared
`authorize()` intentionally returns `not_found`. Its assertion was corrected
without modifying authorization, and the initial failure log is retained. A
standalone typecheck initially used NodeNext rather than the repository's
Bundler mode; the matching strict invocation passes. The initial helper test
could not resolve `tsx` at platform root; the existing API-package entry passes.
The offline install lacked a locked tarball; frozen online install succeeded
without lockfile changes. Local disposable PostgreSQL was stopped after checks.

## Exact owner dependencies and issue criteria

[#706 owner coordination](https://github.com/GenerativeFinance/gefi/pull/706#issuecomment-7534215738)
and [#81 runtime handoff](https://github.com/GenerativeFinance/gefi/issues/81#issuecomment-7534235836)
preceded execution. No approved runtime candidate/owner response was supplied.
No other owner's branch, schema, migration, activation or shared CI was edited.

The runtime owner must supply:
1. Current authorized version-specific dataset/source snapshots and a1.1.0
   admitted result/registry version and activation. The1.0.0 historical result
   or a public worked-case ID cannot approve1.1.0 or the separate PPA producer.
2. Reviewed dispatch to `renewable_v1_1`, not the current generic module-named
   function assumption. PPA/project is a separate entry/profile.
3. Accepted nested `project.currency/minorDigits` identity and complete output
   admission for `blocked_default_terms_required` and `blocked_terminal_debt`.
   Current generic admission expects top-level input money context and another
   blocked status. A finance stop must not become a passing run.
4. Complete approved source/import/runtime identities, followed by genuine
   successful execution, new receipt retrieval and retry/current-rights tests.

| Original #156 criterion | Evidence and remaining gate |
| --- | --- |
| Version declares schemas/units/horizon/missing behavior/use | Accepted1.1.0 declaration checked; import-closure omission retained for owner |
| Authorized runs preserve version/data/environment/artifacts | Actual refusal and fixture snapshot retained; no successful renewable execution or approved source binding |
| Distinct GF-M44 collected tests/registered experiment | Existing checks and original protocol replay pass; numerical scope preserved |
| Every attempt emits shared result; retries retain outcomes | No attempt admitted here; no manufactured blocked receipt; original archives unchanged |
| Numerical PR CI and broader tiers/bounds | Normal entries executed locally; new local result is not a hosted check or predictive study |
| Shared UI genuine availability/failure/evidence | Existing reader preserved and450 tests pass; current project activation/private consumer remains unavailable |

Keep #156 **open**. Calibrated resource/weather-price evidence, reviewed
project-specific PPA/default/tax terms and deployed private workspace acceptance
also remain gates. This assignment completes a bounded current-path refusal
check, not the whole renewable capability.
