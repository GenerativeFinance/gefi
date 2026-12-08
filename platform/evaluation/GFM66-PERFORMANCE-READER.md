# GF-M66 performance receipt profile readback

Refs #178. Extend the existing shared/CI example reader at `/evidence/experiment`, not the load generator, benchmark or shared admission schema. The new controls transport existing #815 measurements through a labeled synthetic shared-manifest fixture. They are not historical admission records or new performance runs. Full empirical GF-M66 remains `not_run`.

## Baseline and exact source

Refreshed main base `66cadc3b4eaaa76b063aa02eb7f324e54f1b7d74` contains #815 merge `cc69b970ba1ba7f7a830468ae2fad5f55965de9c`. The exact #815 head is `f4cc139110e33f23bc9ac4c0c64daf36b5961383`, preregistration `8a89093266b6b9e657b9f306e7a5f3b0d6892fdd`, execution source `d9f4ccc09becab3672339a2b3cbcafe050ef3d1a`.

| Frozen input | SHA-256 |
|---|---|
| `protocols/gfm66-exact-clock-benchmark-v1.json` | `ec83ce34f4b96d808c16a8827cb3fbf78e771ee8b7fa00c6f1b0432fc705c322` |
| `results/gfm66-exact-clock-benchmark-v1.json` (154,037 bytes) | `47495d25019746e872cc798d9166bb65120bd5fa627b664e6f711cbb57d77c9a` |
| Original deterministic artifact | `c4410927644d67b3906cb477d55d27e930ae99b86587bf2c5ff061df9d8f52de` |
| Original exact-clock input | `734c1a6808a50bc8231c34bd9f740ba823d07446560f452e1fcf32ace9ad294a` |
| Accepted `hft_exact_clock.py` | `80dbbfafdcea36074ada344e3d34b07951e535af5794634a918d39b23808786b` |

The fixture builder checks whole protocol/report bytes and the producer's five-file transitive closure before copying any observation. No Python generator, producer, benchmark or measurement process is imported or invoked. Original source, protocol, report, numerical receipts and outcomes stay unchanged. Source changes are model-specific web integration, regression fixtures and documentation only.

Application/reader source for final acceptance: `637da8fe198313b6eba07c05d97e60090a5d677b`. The first source commit was `569dd446423383b0325470b8cdbf83998e9a3621`; a subsequent copy-only fix corrected a concrete JSX apostrophe lint error caught by Pages packaging. That failure is not attributed to the benchmark or an external environment.

## Workload and measurement scope

The supported profile is `gfm66-exact-clock-benchmark-v1`, producer `l2-replay-exact-clock-1.0.0`. It means **432 input events**, **64 sample times × 2 observation delays = 128 sample/delay rows**, depth 1, no Hawkes calculation and **1,757,808 estimated work units** for this base invocation. The separately reported 72-sample work-limit diagnostic is not the measured base workload. Mode is canonical decimal-string nanoseconds: synthetic capture origin `9007199254740993`, sequence origin `9007199254741201`; these remain strings above JavaScript's safe-integer range.

Recorded measurement environment: **CPython 3.12.14 / Linux 6.18.64 / x86-64**. Three fresh subprocess adapter-call wall times are **30,857,759**, **31,688,348**, **29,602,291 ns**, median **30,857,759 ns**. Throughput is exactly `432000000000 / 30857759` input events/second (recorded floating display 13,999.72045928546). This is whole-adapter replay throughput including validation/output construction, not per-event venue latency. A fourth separate process recorded **16,252,928 bytes RSS**, exactly 15.5 MiB, including interpreter and input/output. Memory is not averaged across the three timing processes. CPU time was not measured.

The reported environment is the benchmark parent's runtime. Per-child environment attestations, CPU model, container identity and hardware-equivalence evidence are absent. A matching runtime label is necessary for this profile but not proof that two hosts are statistically comparable. The Node version running the **reader** is recorded separately in reader observations and never replaces the Python measurement environment.

## Existing reader behavior and controls

The existing shared reader still verifies manifest/configuration/environment/criteria/attempt/artifact metadata. The new `hftPerformanceView` reads a model-local context from existing `manifest.body.parameters`; no shared field or schema is added. It checks producer/version/engine, exact profile/workload, input/artifact/report identity, environment descriptor/digest, metric units, denominators, values and report receipt length/digest. Existing ALM and generic CI/example behavior remains intact.

| Control | Expected qualified view | Important behavior |
|---|---|---|
| Retained Linux diagnostic transport | `bound` | Shows the actual fixed workload, exact-clock mode, recorded Python/environment, timing and RSS scope. |
| Missing RSS | `incomplete` | RSS unavailable, not zero. Available timing remains qualified separately; comparison blocked. Source's recorded pass is not complete performance coverage. |
| Floating-clock profile substitution | `unavailable` | Qualified performance table suppressed even though the outer synthetic manifest was consistently rebuilt. Raw supplied observations remain in the source bundle. |
| Other runtime/environment control | `unavailable` | Has `not_run`, empty measurements, no receipt and no attempt. No Linux metric is copied into this environment. Comparison explicitly rejects different runtime/environment classes. |

Additional tests cover missing wall/throughput separately, explicit null vs zero RSS, bytes vs KiB, trial/population denominators, missing runtime fields, unsafe numeric clocks, mismatched source/artifact/version, changed profile and duplicate wrapper IDs around the same original measurement. Two wrappers around one source report are not independent runs. All failure states retain the archived source receipt; they neither rescore nor replace its outcome.

Controls use the normal reader and comparison path. Choose **HFT receipt control**, then **Inspect HFT control**. Changing control clears the prior view. The loaded status receives keyboard focus. The other-environment control loads the original baseline beside the unmeasured control so the existing comparison refusal can be exercised without copying measured values into another class. The original **Open the shared synthetic example** button remains available.

## Identity and authority limits

The native #815 report is not a shared `RunManifest`/`ExperimentPlan`/`ExperimentResult`/attempt/receipt bundle; the existing reader correctly rejects it directly. The transport fixture provides synthetic wrapper IDs, scope, dates and plan metadata only to test the consumer. Its source revision points to the frozen report checkout, not a recovered original admission. It does not fabricate an actual durable attempt, historical artifact admission or absolute measurement timestamp. The local fixture's event-count predicate is not a performance-acceptance threshold.

Fixture preparation verifies frozen repository bytes; the live reader inspects **receipt metadata**, not remote artifact bytes. It therefore does not authenticate a self-reported environment, prove operator or tenant authority, validate current source rights or authorize execution. A real durable producer interface must supply its reviewed profile binding and artifact/attempt/service evidence. No alternate registry, issuer, mutable result store, CI workflow/aggregate change or load/measurement implementation was added.

## Actual tests and reproduction

Node 24.22.3 with frozen workspace dependencies; from `platform/apps/web`:

```sh
node --import ./scripts/ts-extension-hook.mjs scripts/hft-performance-fixture.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/hft-performance-receipt.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
npm run build:pages
node --import ./scripts/ts-extension-hook.mjs scripts/record-hft-performance-reader.mjs
```

**19/19** focused regressions, **382/382** normal web tests and typecheck passed. Lint initially passed before the explanatory-copy edit; Pages then caught its JSX apostrophe and it was corrected. Final Pages packaging passed: OpenNext 1.20.19 / locked Wrangler 4.171.0, 221 assets, 7,374.31 KiB worker / 1,626.95 KiB gzip, offline dry-run success; no deployment by that command. One existing unrelated unused `dashes` warning remains. Recorder retains four complete expected/observed controls, **zero load calls and zero measurement calls**. Original clocks, workload, trials, RSS, outcomes and digests are preserved; exact throughput and byte/MiB arithmetic are independently reconciled without rerunning the measurement.

Connected Chrome against the final local **production build** at 1440/1024/390 passed **135/135 assertions in 27 observations**, with no horizontal overflow or console errors. Controls covered baseline identity, exact large clocks, missing RSS, mismatched clock profile, unmeasured different environment, comparison refusal, recovery, stale-view clearing, Tab/Enter and loaded-status focus. The original shared CI example and return to evidence also passed. Raw observations and desktop/tablet/phone screenshots are retained under `results/gfm66-performance-reader/`; this is separate from hosted Pages browser acceptance, whose actual state is read back on the PR.

`results/gfm66-performance-reader/reader-observations.json` records the exact reader source/runtime separately from the original benchmark environment. The normal declaration-discovery check also reproduces the existing #773 `declaration_invalid:trade-document-review-1.0.0-input.json:kind` (3 passed / 1 failed). Shared collector and raw document fixture are unchanged; actual hosted status is reported against the pushed candidate, not inferred from this baseline failure.

## Remaining #178 gates

This slice addresses model-specific performance receipt identification and truthful existing-reader failure/comparison behavior. It does not complete #178. Still needed: permitted venue L2 feeds and clock/coverage provenance; an out-of-time predictive/calibration/latency-decay study with defensible queue/fill assumptions; measured hardware/runtime qualification where performance comparability is required; authorized execution and durable shared attempt/artifact admission; broader experiment/product acceptance. Retain the original synthetic mechanics outcome and empirical GF-M66 `not_run`; do not claim live routing latency, exchange queue equivalence or investment performance.
