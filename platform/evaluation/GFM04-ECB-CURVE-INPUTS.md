# GF-M04 point-in-time source-to-model inputs

Refs #117. Adapter `ecb-curve-inputs-1.0.0`, tested source0ea3ad95, isolated `codex/s06/117-ecb-curve-inputs`, base mainccc31199. Reuses the accepted ECB vintage qualifier and unchanged `yield-curve-1.0.0` curve parser. It does not invoke rolling forecasts, choose regimes, fit a model, consume a holdout, admit a dataset or execute GF-M04.

The prior source-qualification packet contains availability metadata, not rate inputs. This bridge emits the exact existing producer input shape while keeping the raw-byte identity and upstream vintage separate from the scheduled decision cutoff. It never rounds rates into a different token, fills a missing month or borrows an unavailable tenor from a later release.

## Interface and timing

From `platform/`, Python3.11 or newer:

```sh
PYTHONPATH=evaluation:services/quant-engine python evaluation/gfm04_ecb_curve_inputs.py \
  source.csv 2015-01 2025-12 /tmp/new-ecb-curve-inputs.json
```

The output file must be new; an existing record is not overwritten. Input is bounded to32MiB and1..600 requested months. No download is performed. Use the raw source and attributed statistical scope qualified in [GFM04-GFM05-SOURCE-QUALIFICATION.md](GFM04-GFM05-SOURCE-QUALIFICATION.md); confirm its content digest against the source snapshot admitted by S01. A newer query with different bytes needs its own source identity and vintage validation. Underlying MTS bond-price rights are not inferred from the ECB statistical-estimate packet.

For every requested month, the existing policy chooses the last complete same-observation-date six-tenor curve visible by00:00UTC on day6 of the next month. A source row is active when `VALID_FROM <= cutoff < VALID_TO`, or has no end. A replacement effective exactly at the cutoff is used; one effective a second later is not. All six tenors must be available for that same observation date. Deletions and expired versions cannot fill missing points.

Each selected curve has the accepted `curveId/geography/asOf/period/constructionVersion/compounding/unit/regime/points` fields. Tenors are12,24,60,120,240,360months; rates remain the original strings, percent per annum with continuous compounding. `asOf` is the declared scheduled decision cutoff. The separate provenance records `completeCurveVisibleAt`, observation date, exact rate token and validity interval for every point. Regime stays `unlabelled`; selecting calm/stress groups is part of the future registered study.

The existing `parse_curve` validates units, range, tenor ordering and yield/discount round-trip against the actual objects. Negative and zero yields remain valid. Unsupported scientific tokens, NaN or out-of-range quotes are refused rather than rounded/coerced into usable data. Validation of an input object does not establish a forecast result or the truth of an upstream source.

`unavailableMonths` retains each missing requested month and cutoff. Do not pass a gapped panel into a consecutive rolling study by silently reindexing it. The metadata identifies the expected ECB-format source, while `sourceIdentityStatus:caller_declared_not_registry_verified` and `datasetAdmission:not_executed` explicitly preserve the trust boundary. A derived curve ID is local to its raw source/snapshot, not an authorization or global dataset ID.

## Actual evidence

From `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m unittest \
  evaluation/tests/test_gfm04_ecb_vintages.py evaluation/tests/test_gfm04_ecb_curve_inputs.py
```

**9/9 tests passed** on Python3.11.14:3original source tests and6new adapter tests, no repeat totals. Cases cover exact negative/zero/rate tokens, existing parser acceptance, omitted months, late-tenor fallback, half-open validity at the cutoff, dataset hash changes when a value changes, invalid/unrounded tokens, invalid windows, overlap and input immutability. The existing evaluation discovery collects the new test module without a CI change.

`results/s06-ecb-curve-inputs/` retains the actual log, a **synthetic CSV** and complete observed output. The worked fixture has an incomplete later March31 curve because its final tenor arrives a second after cutoff; it emits March27's complete curve with six unchanged−0.25000tokens, plus explicit February/April unavailability. These rows are invented conformance inputs, not an ECB download or observed market evaluation. The raw source hash and all selected vintages are in the output. Original qualifier, yield model and132-cutoff real-source metadata audit are unchanged and pinned in `source.json`.

## Remaining acceptance and next executable task

GF-M04 remains `not_run`, and #117 remains open. S01 must supply the authorized, rights-bound raw snapshot and retain the exact typed inputs with its source/schema/policy identities. S06 still must register the population/origins, horizons, baselines, lambda/history rule, calm/stress assignment, interval calibration and acceptance criteria before scoring. S02's #496 declared-attempt/population rules and S01 atomic consumption apply to final access. No registration time may be backdated to historical curve dates; the current model-local pre-outcome registration guard needs an explicitly supported retrospective-access policy or a prospective design before historical empirical evaluation. This adapter bypasses no registration check and performs no forecast.

Next ready work is that explicit study/authorized-snapshot integration, using these existing-shape inputs. Do not treat input conformance or the earlier132/132 availability audit as forecast accuracy, interval coverage, financial utility, product availability or proof. Missing source/policy/registration/reviewer gates remain visible while other model work continues.
