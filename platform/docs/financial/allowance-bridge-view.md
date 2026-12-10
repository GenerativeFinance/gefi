# Versioned allowance bridge presentation — #193

The canonical Evaluation workspace links to `/evaluation/allowance-bridge`. It presents eight **unchanged current-format #797 readbacks** under the separate framework declarations in merged #696. This is a partial `Refs #193` delivery; no API activation, exact admission/serialization, producer, declaration, original reference outcome or shared schema is changed.

## Source and version boundaries

`evaluation/allowance_bridge_view.py` only copies the original record bytes into a presentation archive, with SHA-256, original result/run/attempt/manifest/receipt/artifact/configuration identities, and owner source/declaration pins. It does not execute the financial model, admit another result, or create an accounting-policy version. The fixed plan was committed at `ab5613684b86e0984b4898da71dac014b1442b4a` before presentation conformance execution.

The reader is a narrow display projection of these pinned outputs. **#797's existing `readEclResult` remains the authority for exact retained numerical admission/readback**, including framework/horizon/BigInt reconciliation, byte/wrapper identity, and access rechecks. Its existing focused tests run through actual Python output and the existing in-memory ManifestRepository/EvidenceRepository; new presentation tests do not impersonate those gates. Fresh owner-test records, when retained, are distinguished from the old records the view displays. Neither path establishes authorized HTTP/PostgreSQL ECL activation.

Unknown/ambiguous case/comparison or a substituted presentation archive withholds amounts and download. The public archive contains all eight named records; the selected case and original inner record/artifact hashes identify what the user sees. Public fixtures never replace an unavailable private result.

## Allowance bridge and missing comparative evidence

All amounts retain exact integer minor-unit strings and currency scale; no `Number` conversion or FX aggregation occurs. Reporting date, framework, `ecl-1.0.0` and configuration hash remain bound to the selected record.

The IFRS reference on2026-12-31 has, in EUR minor units:

`30000 − 5000 + 440000 + 1455 + 8388 = 474843`.

The UI reads each existing category without re-attributing it:

- `new_exposures`440000: loan-c is absent from the supplied prior-allowance set. This does **not** establish loan origination or a complete prior population.
- `transfer_stage_1_to_2`8388: loan-b's supplied prior stage1/allowance13000 becomes stage2/allowance21388. The category contains the entire net allowance change for a stage-changing exposure, including any remeasurement; it is not an isolated causal stage effect.
- Remeasurement1455 and removal−5000 remain separate recorded categories. Row order is an additive bridge, not a dated event sequence. No legal derecognition finding is inferred.

None of the retained inputs supplies an independently dated, complete comparable-period report total. The opening sum of supplied prior entries remains visible **as a model bridge basis**, with the comparable report total/date/percentage change unavailable. In the monthly fixture, an empty prior list produces opening0 and new52 as model arithmetic. It does not demonstrate an observed zero earlier report, or a measured52 increase against one. The frozen result is not rewritten to add missing metadata.

## Per-framework horizons

CECL remains lifetime with no IFRS stages. The retained straight-line and immediate cases each have four annual periods of exposure, with one forecast period and respectively two/zero reversion periods. Forecast/reversion settings are not total life. Supplied discounting and policy settings are shown with no approved policy revision inferred.

IFRS stage1's declared twelve-month measure is a **default window**, not a cutoff at twelve months of cash shortfalls. The reader separately shows exposure path length. The numerical version uses supplied per-default losses and has no separately dated lifetime shortfall cash-flow schedule. It is not promoted into established accounting compliance.

Monthly stages1/2/3 retain window periods12/24/0, exposure life24months, and posted allowances1/1/50minor (total52). Stage3's encoded0 belongs to its special supplied credit-impaired calculation; it does not mean zero allowance, a zero-risk horizon or no lifetime loss. No calendar end date is invented from period counts. The result's unvalidated calibration and unestablished policy labels stay explicit.

## Comparison compatibility

Same model version/reporting date alone never establishes compatibility. Different framework, currency/scale, period frequency or non-policy inputs withhold numeric comparison and ranking. CECL and IFRS9 wide controls have equal numeric allowances but remain incompatible as framework estimates.

One explicit contrast is supported: CECL straight-line41667 vs immediate35000 USD minor units have byte-equivalent non-policy inputs. The UI labels this a **supplied-policy sensitivity**, displaying **other minus selected** as−6667 when immediate is compared with selected straight-line. It is not approval of either accounting policy. Different scenario weights, exposure histories, prior entries or period frequencies do not silently become like-for-like financial results.

## Reproduction

```sh
python platform/evaluation/allowance_bridge_view.py --output /tmp/allowance-bridge-replay.json
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_allowance_bridge_view.py -v
TEST_ECL_PYTHON=/absolute/path/to/python pnpm --dir platform/apps/api exec vitest run src/model-results/ecl-readback.test.ts
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests python -m unittest test_ecl_declaration test_ecl test_gfm_s03_banking -v
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
# Separate local server; first confirm the port is unoccupied:
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web exec next dev --hostname 127.0.0.1 --port 45691
WEB_TEST_URL=http://127.0.0.1:45691 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/allowance-bridge-browser-check.mjs
```

The standard web/evaluation patterns collect the new presentation checks. Optional existing `TEST_ECL_EVIDENCE_DIR` must point to a new directory and preserves fresh owner readbacks without overwriting history. Exact commands, counts, tested revisions, retained failures, digests and1440/1024/390 screenshots are indexed in `evidence/allowance-bridge-view-2026-12-08/verification.json`. Native select popup/screen-reader and deployed authenticated acceptance remain distinct from automated option selection, keyboard submission, disclosure, scrolling and history.

## Original criterion / owner handoff

| #193 criterion | Observed scope and remaining gate |
| --- | --- |
| Versioned schema/units/horizon/missing values | #696 declaration and #797 exact reader unchanged; presentation preserves framework/default-window/life/stage/monetary identities and unavailable comparative evidence. Reviewed effective policy and full shortfall semantics remain expert-owner work. |
| Authorized runs/provenance | Source/configuration/result/receipt hashes visible for public retained records. S01 approved dispatch/source/current activation, permitted dataset and durable project attempt/receipt integration remain absent; main execution allowlist excludes ECL. |
| Meaningful GF-M81 checks | Original frozen8cases/25executions/25reference checks remain intact. New presentation cases do not become calibration, realized-loss backtests or a new scored holdout. |
| Shared result/attempt/retained retry | #797 uses existing wrappers and readback; no new admission or historical outcome edit. Actual durable authorized per-attempt/retry/failure integration and independently dated comparable report completeness remain owner gates. |
| Numerical CI / broader validation | Existing owner tests and standard new tests executed locally; hosted required-check result must be read separately. Reviewed jurisdiction/accounting policy, calibrated PD/LGD and permitted point-in-time realized-loss panels remain needed. |
| Shared UI/availability | Canonical versioned bridge and horizon view, explicit incompatible comparison, unavailable current run/comparative states and selection recovery. Authorized tenant adapter plus deployed/assistive-technology acceptance remain open. |

S01/#797: supply approved current ECL execution and existing authorized read ports with exact selected framework/input/declaration/artifact bindings. Supply a separately bound prior report date/total/completeness before enabling comparative-period percentages; do not infer one from prior-entry sum. S03: preserve source membership/combined transfer semantics, framework compatibility and special stage3 horizon. Numerical/declaration/admission owners retain their contracts. Issue #193 remains open.
