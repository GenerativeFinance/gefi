# GF-M04 interval-reader acceptance — Refs #117

Session 13 / Assignment 01. Isolated `codex/s13/117-interval-reader` started from
main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`. Origin fetch/push were verified
as `https://github.com/GenerativeFinance/gefi.git`.

Inputs reviewed before editing:

- [#729](https://github.com/GenerativeFinance/gefi/pull/729), merged, exact head
  `09d5cb3d13d9a3b3b11c655f287e11a50a9e0646`: registered synthetic joint-curve
  scenario evidence and its retained development/final attempts.
- [#829](https://github.com/GenerativeFinance/gefi/pull/829), open, exact head
  `d4d7ff95b24ff951fdaa8abba95aae1106f0eca4`: publication/source-bridge and
  zero-coupon pricing qualification. Its three changed files were read from
  that exact Git revision, not merged, rewritten or duplicated here.

S05/S06 retain source qualification, ECB retrieval, current rights and vintage
ownership; S02 retains forecast scoring and original #729 study ownership.
No owner producer, generator, source, protocol, attempt, score, shared schema,
production reader/UI component, production API/store or CI file changes in this slice.

## What accepted evidence actually supplies

#729's final status remains **passed / not_admitted**, synthetic evidence only.
Its registered horizon is **one month**. Three scored tenors are 12, 60 and
120 months; 240 months is the extra curve anchor, not a fourth scored tenor.

| Accepted one-month conditional-joint summary | Coverage80 | Existing scored records counted |
| --- | ---: | ---: |
| 12-month tenor | 0.7833333333333333 | 60 |
| 60-month tenor | 0.8 | 60 |
| 120-month tenor | 0.8166666666666667 | 60 |

Coverage is read from `summary.conditionalJoint.tenors[tenor].coverage80`.
The counts above come from retained per-origin score rows, not a new forecast
execution or an explicit summary denominator field. Every retained row has a
coverage observation. The audit does not re-evaluate forecasts or recompute
coverage from target values or generated paths.

The accepted shared `contract.metrics` contains only
`curve-domain-violations` and `joint-energy-difference`. Its paired energy
confidence interval is not a rate prediction band or a coverage confidence
interval. Per-tenor coverage and widths exist in the summary, and full generated
draws are retained, but the following fields are absent:

1. A second evaluated `horizonMonths` and its frozen origin/target population.
   Three-month evidence is unavailable; it is not zero observations from a study
   that evaluated that horizon, nor a copy of the one-month result.
2. Per-tenor/per-horizon shared metric IDs carrying observed coverage, scored
   denominator, sample-size, missing/abstention counts and reasons. The summary
   has no explicit per-tenor `n`/denominator.
3. Explicit per-origin `tenorMonths`, `horizonMonths`, prediction `lower`/`upper`,
   nominal level and rate unit. These may be reconstructible by the owner from
   raw draws, but this slice does not derive quantiles or add owner forecast
   scores. `widthBp` alone does not identify the endpoints.
4. Uncertainty for estimated coverage, where required. It cannot be supplied by
   reusing the forecast band or the aggregate paired-energy interval.
5. An authorized shared result/manifest/attempt/receipt envelope with source
   snapshot/current rights and actual execution timestamps for product readback.

#829 records 132 monthly **source availability cutoffs**, not 132 scored forecast
origins. Its missing April complete curve and out-of-range forward are source/
pricing unavailable states, not zero-yield forecasts. Its claimed qualification
results remain its owner's evidence. No ECB request, qualification rerun or
empirical forecast score was executed here.

## Authored reader fixture and observed round-trip

`evaluation/fixtures/gfm04-interval-reader-v1.json` fixes three tenors and two
horizons (1 and 3 months), supplied nominal 80% predictive bands and independent
expected counts. It was committed at `eeba63bb66d70b36b0c8341ad59149741616452c`
before execution. Tested source:
`01c9f989588243510161082080b3b8bbf8c9c046`.

**All six cells below are invented serialization controls**, not #729 results,
ECB observations, fitted forecasts or empirical coverage evidence.

| Tenor / horizon, months | Supplied band unit | Observed fixture coverage | Scored targets | Missing targets |
| --- | --- | ---: | ---: | ---: |
| 12 / 1 | basis points | 0.75 | 4 | 1 |
| 60 / 1 | percent | 0.6 | 5 | 1 |
| 120 / 1 | basis points | 0.5 | 2 | 1 |
| 12 / 3 | basis points | 1 | 3 | 2 |
| 60 / 3 | percent | 1 | 1 | 2 |
| 120 / 3 | basis points | unavailable (`null`) | 0 | 2 |

Coverage counts include the band endpoints. A real zero target is counted as an
observation. Null targets are excluded and have an explicit missing reason.
The final cell has a supplied forecast band but no observed target, so coverage
is null rather than 0 or 1. Shared `Metric.denominator` permits positive values
or null; it cannot hold zero. Therefore the coverage denominator is null and
the separate `sample-size` metric explicitly carries 0. The audit of a horizon
never evaluated by #729 instead retains an **unknown/null** sample count.

The existing `checkExperimentReceipt` at the `/evidence/experiment` reader
preserves all **37 metrics** through JSON serialization. Each cell uses unique
IDs ending `tenor12m-horizon1m`, etc.; counts and values are never pooled across
tenors, horizons or units. `predictive-band80-*` carries a supplied rate point
and predictive interval in its own `basis points` or `percent` unit;
`observed-coverage80-*` is a `proportion`, with no claimed uncertainty interval.
Nominal level, covered count, sample size and missing count have separate IDs.
The test confirms negative rates, a genuine zero-width `[0,0]` band, all-missing
targets and mixed rate units retain their distinct values. No unit conversion
or new compounding/annualisation convention is inferred.

Actual reader refusals were tested for duplicate metric IDs, reversed intervals,
missing units, invalid zero denominators, missing receipts, wrong model/source
provenance and contradictory result status. The existing comparison reader
refuses a shared metric whose unit differs between records. Input records remain
immutable. The complete reader bundle is **19,009 bytes**, below the existing
1 MiB file limit; `reader-bundle.json` can be inspected by the existing route.
The same production validation function was exercised, and presentation source
was inspected; no browser file-upload/layout acceptance is claimed.

The fixture uses the existing manifest/result/receipt schemas and
`ManifestRepository.recordOutput` byte boundary, in memory only. Its result ID
`GF-M04-INTERVAL-READER` and version names explicitly identify reader controls.
Its recorded pass means the reader fixture passed, not that empirical GF-M04
ran or that #729 was admitted. Timestamps identify this new fixture-control
execution and do not backdate the historical study. No project activation,
dataset authority, durable write or API owner permission is created.

## Actual checks and reproduction

CPython 3.12.16 / Node 26.8.1 / Vitest 4.1.12. The existing frozen workspace
dependencies were installed without source or lockfile changes.

From repository root:

```sh
python platform/evaluation/gfm04_interval_reader_fixture.py > /tmp/gfm04-reader-fixture.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_gfm04_interval_reader_fixture.py' -v
```

**6 collected / 6 passed / 0 failed / 0 skipped** via the canonical
`platform/ci/run.py` `run_python_suite` helper. Its no-scoring control prevents
calls to the original study's `run`, generator and sampler. Three existing
#729 numerical tests also passed with zero skips; no original final invocation
was run.

From `platform/apps/api`:

```sh
npm test -- src/model-results/yield-interval-reader.test.mjs
npm run typecheck
```

**8 collected / 8 passed / 0 failed / 0 skipped** through the API package's
normal Vitest entry point; typecheck passed. This harness loads the actual
TypeScript web reader and shared schemas without changing the web's Node-only
loader. Full fixture export, validated reader bundle, runtime/source digests,
and raw command logs are retained in `evaluation/results/gfm04-interval-reader/`.

The original protocol/development/final SHA-256 values remain
`0b16194e…40b64`, `4c497cb1…ca20e`, `211affd6…0d19`; exact hashes are in the
read-only audit. Their original decisions and per-tenor summary values were
not rewritten. No new statistical protocol or holdout evaluation was needed
for these deterministic, authored reader controls.

## Acceptance disposition — keep #117 open

This slice verifies serialization, tenor/horizon identities, units, sample sizes,
missing observations and existing reader success/refusal behavior. No production
reader defect was reproduced for these cases, so it adds tests/fixtures/evidence
rather than an unrelated UI or schema change.

S02 must provide the reviewed model-specific per-tenor/per-horizon projection and
any missing interval/denominator/provenance fields from an accepted result; this
fixture supplies none of the absent market evidence. S05/S06 retain source
qualification and scoring. S01 must supply current-authorized immutable snapshots,
attempt/holdout binding, artifacts and real result retrieval. Retrospective access
policy or a prospective design must be agreed before historical final scoring.
Permitted point-in-time data, registered empirical thresholds, calibrated coverage
and authorized model/UI availability remain full-issue acceptance gates. Empirical
GF-M04 remains `not_run`; the original synthetic #729 outcome remains passed.
