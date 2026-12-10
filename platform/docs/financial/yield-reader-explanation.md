# Yield-curve evidence reader explanation

Refs #117. Base main `8ff9ab76ee1520882232de18c9179b89ba06f41b`.
Tested application/build/browser source `1a4366e3b3eb8dc9664074b0080e710437bd0135`.
Route: `/evaluation/evidence#yield-curve-explanation`.
[Evidence index](evidence/yield-reader-explanation-2026-12-09/index.json) ·
[Final browser record](evidence/yield-reader-explanation-2026-12-09/browser.json).

## Reader behavior

The existing shared Evaluation evidence page now explains GF-M04 using its own
recorded public synthetic population. The selected project/demo run remains a
separate section. A missing selected run stays unavailable; it is never replaced
with the published study. Selecting another local demo run and reloading leaves
the published scores unchanged.

The reader distinguishes:

- **Maturity tenor** 12/60/120 months (1/5/10 years) from the **1-month forecast
  horizon**. A future 10-year zero yield is not a 10-year-ahead forecast or the
  rolled-down yield of an existing bond. The 240-month point is an extra curve
  anchor, not a fourth scored tenor; the forward comparison needs unsupported
  longer-tenor data at that endpoint.
- **Annualized zero yield**, percent/percentage-point/basis-point units and
  continuous compounding. 100 bp is 1 percentage point; 25 bp is 0.25 percentage points.
  Rates may be negative. A discount factor is dimensionless; a zero-coupon
  price equals face amount times discount factor in the same currency. Negative
  yields can imply a discount factor above 1.
- **Repricing conformance** under a fixed quote and convention from #829 versus
  **forecast evaluation** against later synthetic targets in #729. A round trip
  to the same quote is not predictive skill or uncertainty calibration. Public
  source-availability cutoffs are not scored forecast origins.
- **Forward-implied comparison**, calculated from origin discounts, versus the
  unchanged-curve baseline and the regime-conditioned synthetic distribution.
  The forward curve is not asserted to be an unbiased future-yield expectation.
  Regime labels in this synthetic study are supplied in advance.

The exact raw evidence is projected read-only from four SHA256-pinned files.
The builder does not execute a model, source bridge, interval check or scorer.
Missing/changed bytes refuse projection; the normal web suite also rejects a
stale generated JSON projection. This is a build-time gate, not a runtime service
outage handler or source authorization check.

## What the displayed numbers actually say

The retained #729 report is `GF-M04-JS`, `final-attempt-1.json`, recorded passed
on 60 synthetic one-month origins. The table copies existing summary values and
rounds presentation to 2 decimals; exact original numbers remain in the projection
and linked report. No new score, quantile, interval or study result is produced.

| Method | Joint energy score, bp |12-month tenor RMSE, bp|60-month tenor RMSE, bp|120-month tenor RMSE, bp|
| --- | ---: | ---: | ---: | ---: |
| Regime-conditioned joint |28.75|35.14|31.04|30.80|
| Unchanged curve |37.86|31.22|26.70|27.03|
| Forward-implied comparison |38.27|31.63|26.77|27.11|

Lower is better for each metric. The joint distribution has lower energy score
but **higher point RMSE than unchanged at all three scored tenors**. The UI
states that distinction explicitly; passing the registered joint-distribution
criterion is not promoted to better point forecasts or market forecasting quality.
Energy score is a distribution score expressed in bp, not a quoted yield,
return or profit. RMSE is root mean squared error of point forecasts.

The source disclosure provides descriptive links, full SHA256s and exact commit
revisions for the protocol/population, retained forecast inputs/draws/results,
source/repricing qualification, and invented timing/pricing fixtures. All 4 links
were independently checked against actual bytes from their pinned Git objects.
The public source availability audit remains distinct from invented conformance
cases. Neither is an empirical forecasting experiment.

## Verification and reproduction

Node 24.22.3, pnpm 10.33.3, Next 15.5.29, Python 3.12.14; headless
Chromium 159.0.8154.6. From `platform/`:

```sh
node apps/web/scripts/build-yield-curve-evidence.mjs --check
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web exec eslint \
  src/components/m8/yield-curve-evidence.tsx \
  scripts/build-yield-curve-evidence.mjs scripts/yield-curve-evidence-browser-check.mjs \
  src/lib/m8/yield-curve-evidence.test.mjs 'src/app/(workspace)/evaluation/evidence/page.tsx'
GEFI_MODE=demo pnpm --filter @gefi/web build
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover \
  -s evaluation/tests -p test_gfm04_joint_scenarios.py -v

# In apps/web, serve that production build in one shell:
GEFI_MODE=demo pnpm exec next start --hostname 127.0.0.1 --port 31117
# In apps/web, run the focused browser check:
WEB_TEST_URL=http://127.0.0.1:31117 \
WEB_TEST_EVIDENCE=/absolute/writable/path \
TEST_SOURCE_REVISION=1a4366e3b3eb8dc9664074b0080e710437bd0135 \
node scripts/yield-curve-evidence-browser-check.mjs
```

Actual normal web result **466/466**, including 4 new source/identity/scope
regressions; unchanged forecast numerical tests **3/3**. Zero failures/skips in
these runs. Typecheck, focused ESLint, source-projection check and production
Next build pass. Final build includes its normal typecheck. No shared CI wiring
or dependency/lock changes. The projection's source hashes and all original
#729/#829/#902 source/protocol/attempt/interval-fixture bytes remain unchanged.

Production-browser confirmation at **1440/1024/390** verifies units/horizon,
all 12 displayed scores against source and independently pinned rounded values,
source-disclosure Enter and Tab focus, keyboard horizontal table scroll where
needed, source hrefs and full hashes, unavailable empirical/project state,
missing selected run, and stable published values after local run change/reload.
No document overflow or captured page errors. A 512px CSS viewport additionally
checks 200% viewport-equivalent reflow; this is not a real browser zoom setting.
No deployed preview, authenticated tenant, touch or screen-reader acceptance is
claimed. Local test server was stopped afterward.

Two bounded visual batches were inspected. The initial table capture retained
its keyboard scroll position; the final capture resets horizontal position before
capture. Final copy expands RMSE and distinguishes invented timing/repricing
fixtures from the actual public-source availability audit. Existing workspace
navy/purple tokens, card, table, disclosure and focus patterns are preserved;
paragraphs have a 74ch maximum. The mechanical scan returned no findings before
the final text clarification; final screenshots were visually confirmed.

[Desktop screenshot](evidence/yield-reader-explanation-2026-12-09/yield-evidence-1440.png) ·
[Tablet screenshot](evidence/yield-reader-explanation-2026-12-09/yield-evidence-1024.png) ·
[Mobile screenshot](evidence/yield-reader-explanation-2026-12-09/yield-evidence-390.png).

## Original criteria and owner gates

| #117 criterion | Evidence and remaining scope |
| --- | --- |
| Schemas/units/horizon/rounding/missing behavior | Reader now explains the accepted synthetic conventions; full versioned product contract remains an owner gate |
| Authorized model/config/data/environment/artifact identity | Four exact public records linked and checked; no authorized project result or source-rights adoption is inferred |
| Distinct GF-M04 collected tests/experiment | Existing synthetic evidence preserved; 4 new normal web checks and 3 unchanged numerical checks pass |
| Shared per-attempt result/retry | Original attempts unchanged; this public read-only component does not emit or approve an attempt |
| Numerical CI/tier and honest forecasting claims | Local normal checks pass; no new source qualification, holdout, interval validation, market score or hosted CI claim |
| Shared UI availability/failure/evidence | Existing Evaluation route gains truthful explanation and links; empirical quality and authorized execution stay explicitly unavailable |

#829 merged at `61db8bda082bfa08f241fbdb22dd89679c50fd6d`, exact head
`d4d7ff95b24ff951fdaa8abba95aae1106f0eca4`. #729 merged at
`3499f6b07ba049433cca9d63b0a882607f31df64`, exact head
`09d5cb3d13d9a3b3b11c655f287e11a50a9e0646`. #902 is also merged; its authored
interval fixture is unchanged and never displayed here as measured model output.
Ownership coordination was posted on all three PRs and #57 before implementation.
No other owner's branch was edited; no overlapping open explanation PR was found.

Keep #117 **open**. S05/S06 retain source qualification, permitted immutable
snapshots and vintage rights; S02 retains forecast scoring and an approved
empirical evaluation design; S13 retains interval validation/projection; S01
retains durable current-authorized model/run/artifact binding and activation.
Empirical GF-M04 remains `not_run`. Full market tenor errors, factor errors,
calibrated uncertainty, additional evaluated horizons and genuine workspace
execution/acceptance remain prerequisites. A public source audit, a synthetic
study pass and a reader explanation cannot satisfy those gates.
