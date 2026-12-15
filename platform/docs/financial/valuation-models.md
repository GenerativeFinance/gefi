# Liquidation (GF-M19) and real options (GF-M20): versions, evidence and status

This page links #132 and #133 to their producer versions, declarations, experiments and worked examples. It also
records which acceptance criteria are supported on `main` and which still wait for shared integration. Nothing
here activates either model: availability comes only from a project activation
([model capabilities](model-capabilities.md)).

## Versions and declarations

| | GF-M19 Liquidation Valuation | GF-M20 Real Options Valuation |
|---|---|---|
| Definition | `model-liquidation-valuation` | `model-real-options-valuation` |
| Producer version / registry id | `liquidation-1.0.0` / `liquidation-1_0_0` | `real-options-1.0.0` / `real-options-1_0_0` |
| Producer | `gefi_quant.liquidation.liquidation` (`services/quant-engine/gefi_quant/liquidation.py`) | `gefi_quant.real_options.real_options` (`services/quant-engine/gefi_quant/real_options.py`) |
| Engine sha256 (bytes) at this revision | `146513091a4fb0e83bf400e3998976ff7853d4fc228daec6ea3698b9d5dedeb1` (5844) | `35bc7359082ef884ad284b54a68f628e275bf7c99653c64bfc028f69bfb72209` (6778) |
| Declaration | [`declarations/liquidation-1.0.0.json`](../../services/quant-engine/declarations/liquidation-1.0.0.json) | [`declarations/real-options-1.0.0.json`](../../services/quant-engine/declarations/real-options-1.0.0.json) |
| Configuration SHA-256 (bytes) | `6b61235d67b4f279b4f0b37cc564170394209a1fbf2ea6d69bf0434202a0f31a` (10,638) | `cb0f94725e825d121e98f2fc2b4c511d7989d3fd9efad01fb3d8b3d93808f988` (10,161) |
| Worked example | [`gfm19-worked-example.json`](examples/gfm19-worked-example.json) | [`gfm20-worked-example.json`](examples/gfm20-worked-example.json) |
| Worked example SHA-256 | `ad4e6061715d479cabcb1433f35abfd1cfca01e84ab4039ae25935a54c74b901` | `2dc53863270ca7f7086676fd7d638ffc236c3a38cbb1d24ac2208679f1571df9` |

Each declaration states the version's:
- input and output JSON Schemas (draft 2020-12);
- units, horizon and day count;
- rounding and missing-value behavior;
- declared error codes;
- permitted use and limitations;
- protocol and reference-study digests.

A registry version of that producer binds the declaration file (sha256 and length) as its `configuration` identity.
The declaration's `inputSchema` and `outputSchema` are written to fill the catalogue definition's fields of the same
names of the catalogue definition that #81/#73 introduced (both closed on 6-7 December 2026; the mapping was not re-checked when this note was corrected). They add no new shared contract.

`services/quant-engine/declaration-tests/test_m19_liquidation_declaration.py` and `test_m20_real_options_declaration.py` hold each
declaration to its producer. They run in pull-request CI as the counted group `python-valuation-model-tests`, which is
required in the `python` lane (`ci/run.py`, `ci/aggregate.py`). They check that:
- the declaration's producer, protocol digest and reference-study digest match the files;
- every computed reference input and output conforms to the declared schemas;
- every reference rejection, and one constructed input per declared error code, raises a declared code. The exception is
  GF-M20's `OPTION_NUMERICAL_RANGE`, a defensive guard that the test proves unreachable within the declared bounds;
- GF-M19's reconciliation holds over the frozen population and its recovery perturbation grid (21 executions): paid
  plus reserved plus retained equals distributable proceeds, no claim exceeds its allowed amount, and an unresolved rank
  blocks allocation;
- GF-M20 holds:
  - a known exercise decision;
  - the flexible value against the same restricted policy, with every-step exercise never below terminal-only;
  - zero-volatility closed forms;
  - agreement with Black-Scholes for the expansion example;
- re-execution is byte-identical, and the published worked examples replay exactly.

These are arithmetic checks, not evidence of predictive or investment utility.

## Registered experiments

Both protocols were registered before execution in #408. The experiments run in the dispatched financial tier
(`ci/financial-conformance.mts`), with compute bounds of 120 s, 1 GiB, no GPU and no network. Proof is `not_run`
(`unsupported_complete_workload`).

| | GF-M19 | GF-M20 |
|---|---|---|
| Protocol sha256 | `208c185b4974936447cd856a9cd004fae8957fe307ea4d2b69c20bf2241a0947` | `5f0359a0671a4164755ff3438c96ca85c4954e1afd82d99b82a6092206648ab8` |
| Status | `passed` | `passed` |
| Criteria | reference checks 47/47; allocation residual max 0 minor units (n=18); overpaid claims 0 (n=18); re-execution mismatches 0 (n=28) | reference checks 37/37; 512-step convergence error 0.00390475 minor units (≤ 0.008); boundary stability 0.149014 (≤ 5.0); negative flexibility 0 (n=6); re-execution mismatches 0 (n=20) |
| Descriptive | recovery dispersion 0.266667; valuation sensitivity 20 minor units; unresolved inputs 6 | policy value 106.089; volatility 0.37552, discount-rate 0.538939, timing 0.520197 minor units |

Report and bundle digests depend on the measuring environment, because the report records the Python runtime. These
are the values observed when the financial tier ran locally on #427's head `ec24221` (CPython 3.13). Every bundle
verified with `ci/gfm-admission-bundle.mts`:

| | GF-M19 | GF-M20 |
|---|---|---|
| Report sha256 | `4537bdc601f852ef822a5df15f30f41ffd91629a4c589de99824530871235545` | `5e89cf94f6b4b3d597656c4d91d6f20aa16517011fdab44a16aeaf3a660aeaec` |
| Bundle `gfm-admissions/<id>.json` sha256 | `8bfb64712a17e362b5e40d406163288105dacbc575ee409e3acf33e8f602bcce` | `a35b2bea4335e7c88d6663c306bd70aaf02767bd73b72bc1d42863adf51147fd` |
| Manifest (tier scope) | `93e3bfc28cf3af0b8a38ea300475964ac47268f3d702cbda6ef63e387708194e` | `90d0d03f4d2394444dcd2e64127d7bb50aecd834a8e9126d69601706fcefa57c` |
| Attempt / receipt / result | `GF-M19-attempt-1` / `GF-M19-receipt-1` / `GF-M19-result-1` | `GF-M20-attempt-1` / `GF-M20-receipt-1` / `GF-M20-result-1` |

A standalone `python3 evaluation/gfm_experiments.py <dir> GF-M19 GF-M20` on `main` at `bffe523` gives the same report
digests.

## Acceptance status

| Criterion (#132, #133) | Status |
|---|---|
| Version declares schemas, units, horizon, rounding, missing values, permitted use and limitations | Supported by the declarations and their PR-CI conformance tests (this page). |
| Distinct GF-M checks exist as collected tests or registered experiments; CI fails on empty suites | Supported: registered experiments in the financial tier (#408), plus the counted PR group `python-valuation-model-tests`. |
| Every attempt emits the shared result envelope; a retry retains previous outcomes | Supported in the financial tier's admission (`ExperimentResult`, receipt, report digest). |
| Numerical invariants in PR CI; broader work in a declared tier | Supported: invariants in `python-valuation-model-tests`; experiments in the financial tier with declared bounds. |
| Authorized runs preserve model, configuration, dataset and environment identities and artifacts | **Waits for integration.** #427 and #425 merged the shared admission-bundle route and verified GF-M38 activation. These valuation producers still need a project-scoped execution route that binds the named registry version, declaration digest, worked input, attempt and receipt. |
| Shared UI exposes genuine availability and failure states; documentation links evidence | **Waits for integration.** This page provides the documentation links. The UI depends on the activation and run routes above. |
