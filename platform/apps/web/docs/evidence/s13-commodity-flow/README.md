# GF-M05 observed and estimated volume consumer

Refs #118. Route: `/evidence/experiment#commodity-flow`, inside the existing
shared evidence reader. The model remains unavailable for authorized product
execution. Local inspection neither admits an attempt nor grants source rights.

## Exact inputs and interpretation

- Main base: `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.
- Merged #731 head: `6fa0c47724ce9fd8c89939b7d92f4a115f08b992`.
  Both original reports are unchanged. The final artifact SHA-256 is
  `b11da262d7a363285aead0c6e20c562d4d9047987bfb999ec58dcfe0b611bcfc`.
  Its recorded executing source is `bb9498753b8f9ada226dd467158493ebbb7ea130`.
  The web app ships a byte-identical display copy in its own fixtures directory;
  its Docker context deliberately excludes the evaluation archive. A digest
  assertion verifies the shipped copy before display tests.
- Open #826 exact head: `afece1c7b997d0d60df6f30970e215c17c90454f`.
  Its complete synthetic `attempt-1.json` is copied byte-for-byte only as a
  consumer fixture (`src/lib/m8/fixtures/gfm05-source-vintage.json`), SHA-256
  `16aece87e7740a00f23f0afe688b7f0b87a02e147c357c14454654e2316307ee`.
  None of that branch's source qualification/lineage implementation is copied.
  It pins `commodity-flow-interface-1.0.0`; the consumer rejects other versions.

The two report formats are read-only adapters, not a parallel registry or
shared result contract. Supplied identities are inspectable metadata, not
authentication. The built-in examples remain labeled synthetic and #826 is
identified as unmerged. No new holdout, model fit, threshold, score or attempt
is produced. Existing synthetic outcomes stay intact; empirical flow MAE,
calibrated coverage and price impact remain unmeasured.

For #731, conditional draws are **total** barrels. Display uses that study's
nearest-rank lower median, then exact subtraction of observed cargo to obtain
estimated missing volume. For the first origin, independent report summation
is `642+179+370+340+554 = 2085` observed barrels. Its 32nd sorted draw of 64 is
`3636`; missing volume is `3636-2085 = 1551`. The measured manifest coverage
stays `5/8 = 62.5%`, regardless of estimate size. The consumer does not call
the producer's observed-only `estimate` field a missing-volume prediction.

For #826, observed cargo is `700 / 940 / 1040 / 1040 / 1240 / 1240 / withheld`
over the seven probes. Each port/week/cutoff and probe identity stays visible.
Coverage changes from `2/4` to `3/4` receiver segments only when recorded by
that report. No missing-volume forecast exists; source-error bounds are not
calibrated forecast intervals. Missing roster keeps observed cargo visible
and coverage unavailable. Denied source use has no producer quantity.

No quantities are summed across units or revision cutoffs. A unit mismatch
with #731's barrel draws keeps the observed amount/unit and withholds the
estimate. An absent period is not manufactured as zero. A recorded zero stays
zero. Contradictory coverage, unsafe numeric draws, duplicate identities,
impossible weeks, disagreement with the recorded origin Monday and
partition/version mismatches refuse inspection. Decimal
observations above JavaScript's safe integer range retain all twelve decimal
places through BigInt handling. Nonterminating roster fractions use the
producer's twelve-place half-even convention.

## Executed checks

Node `v26.8.1`, Python `3.12.16`; locked workspace dependencies, no dependency
or workflow edits. From `platform/apps/web`:

```sh
npm test
npm run typecheck
npx --no-install eslint src/lib/m8/commodity-flow.ts src/components/m8/commodity-flow-reader.tsx 'src/app/(workspace)/evidence/experiment/page.tsx'
npm run build
node --import ./scripts/ts-extension-hook.mjs docs/evidence/s13-commodity-flow/observe.mjs
python docs/evidence/s13-commodity-flow/verify.py
```

- Web: **325 passed, 0 failed/skipped**, including ten new consumer tests.
- Typecheck, targeted ESLint and normal production Next build passed. Fonts
  were fetched normally; no source or build substitution.
- Independent Decimal verification: **48/48** observed sums, median totals,
  residuals, port/week identities and manifest fractions; **7/7** lineage
  probes; zero, units, absent period and invalid coverage match. These are
  observations, not additional collected test counts or predictive metrics.

From repository root, with quant-engine/evaluation in PYTHONPATH:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_gfm05*.py'
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_commodity_flow*.py'
```

**4 evaluation + 16 producer tests passed**, zero failures/skips. No new
synthetic attempt or scenario score was registered. The unchanged #731
deterministic study checks are included in those four evaluation tests.

## Actual browser evidence and unfinished checks

Normal connected Chrome on source `79c54a93` (before the subsequent additional
origin/period consistency guard), production Next server with `GEFI_MODE=demo` at
`http://127.0.0.1:4318/evidence/experiment#commodity-flow`:

- At **1440×1000**, keyboard Enter opened #731; focus moved to its result
  heading. Selecting `final-small / 2025-W02` showed `2085`, `1551`, `3636`
  barrels and unchanged `5/8 · 62.5%` coverage. Document scroll width and
  client width both measured 1440, without page overflow.
- Filtering `2025-W01` showed no observation, explicitly not zero. Enter on
  Reset restored 48 rows and focus remained on Reset.
- Keyboard Enter switched to #826. All seven distinct cutoffs, observed
  quantities, receiver counts, unsupported estimates, missing roster and
  denied/no-output case were visible. No model execution was initiated.
- The final build was reloaded and the initial controls were verified.
  The subsequent normal-browser file chooser lost its connection with
  `unknown or expired node_repl continuation` before the zero fixture was
  loaded. **Browser zero/unit-error upload recovery, 1024/390 layouts and
  hosted Pages interaction remain unverified**, despite passing logic tests.
  No alternate browser automation was run.

Hosted source `9710a42a` exposed a real packaging failure in the
[container clean-build job](https://github.com/GenerativeFinance/gefi/actions/runs/48037269620/job/147377135437):
the web image excluded `platform/evaluation`, so its page import of the
archived study could not resolve. The correction ships a byte-identical
web-owned display fixture and imports it locally. Both fixture digests are
checked in the collected consumer tests. Local tests/typecheck/lint/build
passed again. Docker itself is not installed locally; the actual container
correction requires the subsequent hosted run. No Docker or workflow files
were changed, and the original failure remains in GitHub.

`zero.json`, `mismatched-units.json`, `invalid-coverage.json` are minimal
synthetic **consumer mutations**, explicitly labeled not scored study
attempts. They contain no retained criterion outcomes or recomputed scores.
`observed.json` is the reproducible adapter readback; raw command logs are
retained alongside it. Screenshot inspection at 1440 confirmed the table
and controls; no local screenshot file was produced by the browser tool.

## Original issue gates kept open

S01/S02: declaration-validated authorized activation/run, current source and
project rights, durable attempt/artifact admission/readback. Source owner:
approved point-in-time linked voyage/cargo/discharge manifests, receipt and
revision history, independent receiver roster and permitted uses. Research
owner: preregistered empirical port/time population, independent actuals and
separate price-impact model. These consumer checks satisfy none of those
external gates; #118 stays open.
