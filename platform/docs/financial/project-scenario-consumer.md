# GF-M42 retained scenario consumer

Refs #154. Continued existing #898, original head
`ac70c9967e27f1c124704570f73ddd5b6d0300d5`, after merging main
`30a57b04b3b7045d7fe30e714bc4148eb21fdf20`. Consumer/build/browser source:
`8909ffa6da645d6c43b0c30dbe93d6524acc6b60`.

## Delivered journey

From Evaluation, choose **Inspect retained project timing and covenant inputs**.
The route is `/evaluation/project-finance-reference`. It selects the existing
public synthetic base scenario, reads its original shared result/manifest/
attempt/receipt using #898's unchanged validator, and exposes the exact
configuration behind the timing and covenant inputs. No financial calculation
or joint-stress implementation is added.

The original record remains `project-finance-1.0.0`, run `schedule-run-base`,
attempt `schedule-attempt-base`, receipt `schedule-receipt-base`. Its manifest
is `6127af8a5c691e7889caad2190bad0f21bf45a96f3d919c82c71ff9f7e03dca1`,
configuration digest
`f51868c32ce99ad9c9c78cd996161d155c84f17f37f4123ff03546b90c308c54`,
artifact digest
`007c22959ab066099114c1e64b70c81e0dcbb6fefe92119556bfcee396e049ae`.
These are retained component-test identities from source `731220a6`, not a
production run or measured worker environment. The original synthetic
environment/policy placeholders remain plainly inspectable; they establish no
deployment or lender approval.

| Selected state | Actual display and result identity |
| --- | --- |
| Original configuration | Construction 2026-01-01→2027-01-01, operation periods 2027-01-01→2028-01-01 and 2028-01-01→2028-12-31. Loan first scheduled draw 2026-01-01 and maturity 2028-12-31. |
| Operation phase one year later | Original result still starts operation 2027-01-01. Separate candidate starts 2028-01-01, with candidate configuration `5b157832…` and observation boundary 2028-12-31. Explicitly unexecuted; no new financial outcome or receipt. |
| Missing DSCR definition | Original definition remains visible. Candidate displays **Not supplied**, the recorded producer rejection `INPUT_FIELDS`, and unavailable covenant review. No candidate financial receipt is invented. |
| Wrong receipt or ambiguous selection | No result table or download link; selection unavailable with a reset destination. |
| Reopen original | Link pins receipt and manifest in the URL. Reload and settled Back/Forward preserve the original version instead of replacing it with the candidate. |

Retained DSCR and LLCR minima are **1200000 ppm** each; the supplied loan
discount is **0 ppm per modeled period**. These are configuration values, not
observed ratios or passing covenant assessments. Definitions, reserve policy,
exact source paths and configuration/source/environment/receipt identities are
inspectable. Missing, zero and unavailable remain distinct.

The **Run unavailable in reference mode** control is disabled with its reason
in persistent text. This public reference route performs no authorized project
execution. Current main still has no GF-M42 declaration or reviewed dispatch
entry. Runtime discovery/activation and actual private retained-result access
remain owner integrations; public fixtures are not fallback private results.

## What the milestone check supports

The existing strict contract contains phase dates, not independently versioned
named milestones or a contractual commercial-operation-date amendment. The
consumer therefore shows the existing authored **modeled phase-grid change**
and explicitly marks contractual milestone/COD revisions unavailable. It does
not rename the joint sampler's cash-driver delay as a milestone amendment or
add unsupported fields to the producer input.

The retained result's original schedule and definitions stay unchanged across
that selection. An actual contractual milestone amendment still requires its
owner's versioned metadata/semantics. #819's grace/default applicability and
distribution-policy approval gate remains open; this consumer does not turn
its unreviewed raw label into compliance.

## Validation

At the tested source:

- Normal web entry: **461 passed, zero failures/skips**, including 11 new
  archive/selection/history-identity/missingness/substitution cases.
- Existing schedule reader: **19 passed, zero skips**, invoking the unchanged
  Python producer/exporter and shared receipt/admission checks.
- Existing project-finance/sensitivity producer tests: **9 passed**.
- Existing registered project-group tests: **5 passed**, including GF-M42
  residual/coverage mutation controls. No original study or outcome was changed.
- Normal web typecheck, focused ESLint and production Next build passed.
- Mechanical design detector returned no findings. Independent scoped visual
  reviewer disposition **ship**; documentation comparison preserved the
  incumbent DESIGN.md, shell and shared CSS.

Real local Chrome acceptance used the Next production build with explicit
`GEFI_MODE=demo` and CUA. Layout captures and observed document widths are
1440/1440, 1024/1024 and 390/390: no document horizontal overflow. Mobile tables
stay within 324px focusable regions, with 640px scroll content. A real ArrowRight
key advanced the phase table 40px. Keyboard Tab/Enter submission, result-heading
focus, missing-definition display, receipt reopen/reload, settled history,
wrong-receipt refusal and reset were exercised. The evidence lists functional
subcases per viewport rather than implying every subcase ran at every size.
Native select popup behavior and screen-reader acceptance are unverified.

The actual downloaded public archive at the expected browser download
destination is **69013 bytes**, SHA-256
`89eade3eb2b964ff7ac99070793e152f16472df14a7604b3dd8bb54e66c8f107`.
Both browser download observer APIs timed out; neither is reported as passing.
The completed local file was subsequently inspected and hashed independently,
matching the public build asset. The archive contains the exact original
record bytes plus both candidate manifests, not a new result.

Retained failures include a sandbox-only Google Fonts build failure (normal
build passed with network access), starting without required `GEFI_MODE`
(corrected to explicit demo), exact-label selector and body-key automation
errors, immediate reads before soft navigation settled (replaced by explicit
state waits), and both download-observer timeouts. No product security,
contracts, calculation, thresholds or tests were weakened.

Evidence: [observed browser states](evidence/project-scenario-consumer-2026-12-08/browser-observed.json),
[index](evidence/project-scenario-consumer-2026-12-08/index.json), five screenshots
and command logs in that directory. The earlier #898 evidence is retained
unchanged under `project-schedule-provenance-2026-12-08`.

## Replay

From `platform/`, with Node 24.22.3, pnpm 10.33.3 and Python 3.12.14:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
GEFI_SCHEDULE_PYTHON=/absolute/path/to/python3.12 \
pnpm --filter @gefi/api test src/model-results/project-finance-schedule-readback.test.ts
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm_s03_project.py -v
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 45682
```

Replay the browser path described above through the Evaluation link. The
packager `node apps/web/scripts/build-project-scenario.mjs` only copies the
three existing public records and pins their bytes. It executes no producer
and scores no study. Source, public asset and selected query identities are
checked by the normal collected tests.

## Owner handoff and closure decision

[Coordination on #819](https://github.com/GenerativeFinance/gefi/pull/819#issuecomment-7532989684)
preceded the consumer work. Its exact head remains
`0c46b93ee426d3f6cdab90257cb0e77242de21b3`; retained financial readback SHA-256
`f11768a89a08fd16d7bc886fb97a41077681e90ab52538f139b7f89bd7e0f1ff`
was independently rechecked without modifying that branch. The shared runtime
owner has not supplied an approved GF-M42 execution candidate in response.

| Original acceptance criterion | Current evidence / exact remaining gate |
| --- | --- |
| Schemas/units/horizon/rounding/missingness/use | Existing strict calculation contract retained; approved standalone registry declaration and contractual milestone/lender policy still needed. |
| Authorized versioned runs, snapshots and artifacts | Public synthetic receipt is version-pinned and reopenable. Actual authorized project execution, current source rights and durable private receipts remain unavailable. |
| Meaningful collected GF-M42 checks | Existing #407/#819/#695 evidence preserved; 19 existing reader plus 9 producer and 5 registered tests execute. |
| Shared attempt envelopes and retained retries | Existing envelope reader reused; this UI does not manufacture a service attempt. Production retry/failure/artifact lifecycle remains runtime-owned. |
| Numerical CI and broader validation | Normal collected tests/build pass locally; no shared CI changes or claim of new statistical/empirical validation. Current-head hosted checks are a separate result. |
| Genuine UI availability/failure and evidence | Reference selection, unavailable execution, original receipt reopening, input-change separation and recovery are delivered. Private project activation, review/export workflow and deployed tenant acceptance remain open. |

Keep #154 open. The bounded reference consumer is reviewable in #898; accepted
project execution, contractual milestone revisions and approved grace/default/
covenant/distribution policy are unresolved owner gates. No joint sampler,
financial calculation contract, producer, API activation, migration or ledger
change is included.
