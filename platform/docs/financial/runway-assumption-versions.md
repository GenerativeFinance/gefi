# GF-M38 dated assumption versions

Refs #113. The [fixture](../../packages/db/tests/fixtures/runway-assumption-versions.json)
uses two snapshots of one synthetic provider, dataset, and source record. Both
versions describe the observation dated 2025-12-28 for a forecast that starts
2026-01-01. The first snapshot was available on 2025-12-29. A correction
available on 2025-12-31 changes the date of a 50,000 USD minor-unit funding
receipt from February 10 to March 10. All other GF-M38 inputs match the
admitted `collection-delay-15-days` case.

## Verified bindings

1. The fixture admits both immutable snapshots through the project dataset
   repository with a provider enrollment and current derived-artifact rights.
   Each snapshot commits the complete canonical JSON worker input. The
   selection check compares the scope, exact snapshot and schema identity, the
   source record's observation day and the input digest. It requires source
   availability at the fixture selection time and an as-of day no later than
   `cash.startDate`. This is a UTC calendar-day rule. A changed release date
   never changes the source observation date on a historical run.
2. The selected binding is written into each test workspace model snapshot.
   The normal [merged GF-M38 execution route](evidence/runway-execution-2026-12-07/README.md)
   accepts the caller input and binds its exact canonical content and the corresponding
   workspace snapshot digest to the run manifest. The original and corrected
   runs have distinct run, manifest, attempt and receipt identities.
3. The test rejects swapping the inputs between snapshots, a later snapshot
   before it was available, a snapshot after the forecast cutoff, and a
   source observation inconsistent with its record. The API rejects reusing
   the original request key with the correction and rejects new execution of
   the superseded workspace revision. Both refusals return 409 and create no
   attempt or receipt.
4. After appending the correction, the fixture reopens both receipts. A
   fresh API process repeats the read after PostgreSQL restarts. Both artifact
   byte sequences match their original downloads, and the persisted
   manifests still refer to their original workspace and source version.

| Observed cash (USD minor units) | Original | Correction |
| --- | ---: | ---: |
| February closing balance | 46,800 | −3,200 |
| March closing balance | −7,000 | −7,000 |

The February change is exactly the moved 50,000 receipt. The March line
reconciles after both timelines include that receipt.

## Reproduce

Set the three environment variables in the
[existing GF-M38 fixture instructions](evidence/runway-execution-2026-12-07/README.md).
Run the same Vitest file in write mode, restart the disposable database, and
run again with `TEST_RUNWAY_PHASE=read`. Keep the evidence directory.
`<TEST_RUNWAY_EVIDENCE>.assumptions.json` records both selection, manifest and
receipt bindings. The two `.assumptions-v*.artifact.json` files retain the
original bytes. The read phase adds `.assumptions-readback.json`.

## Browser renewal and historical readback

Build the web app. After the live GF-M38 write fixture has populated the
disposable database, run the optional GF-M38 case in the
[#61 browser session harness](../canonical-authorization.md#staging-browser-session-handoff)
from `platform/apps/web`. Use the same evidence path and Python interpreter
from the write fixture, the same loopback database (named with the `_test`
suffix), and an installed Playwright Chromium.

```sh
TEST_IDENTITY_BROWSER_DATABASE_URL="$TEST_RUNWAY_DATABASE_URL" \
  pnpm --dir ../api exec tsx ../web/scripts/workspace-session-browser-check.mjs
```

At desktop and mobile widths the browser starts a new run using the
fixture-selected correction, then opens its receipt and leaves the result view.
The original session expires. Re-entering the same receipt URL returns 401
before any receipt fetch. A replacement HttpOnly session reference authorizes
the same user, and the existing workspace retry reopens the selected run
without another POST. The test checks the saved run, attempt, manifest and
receipt IDs, the header and computed SHA-256, byte equality, and the dates and
financial values the workspace shows. It also reopens the independently
selected original receipt and checks the earlier funding date and balance.

The ingress and GitHub responses are fixtures. The web proxy, private
verifier handler, canonical API, PostgreSQL grants and Python worker are
exercised through their ordinary paths. Omit `TEST_RUNWAY_EVIDENCE` to run
the original #61 qualification against an empty local test database.

## Provider-snapshot execution dependency

The test selection check is exercised at the fixture boundary. Direct calls to
the merged GF-M38 endpoint still use caller-supplied inputs with empty manifest
`datasets` and result `dataVersions`. At the inspected main revision the
request schema refuses a supplied `datasetSnapshotId` with HTTP 400
`invalid_valuation_request`.

The [dataset-bound candidate at 995706fd](https://github.com/GenerativeFinance/gefi/commit/995706fd1a474f26ee4df08da6d125de4b057e3c)
expects a top-level `input.valuationDate`. The closed [runway declaration](../../services/quant-engine/declarations/runway-1.0.0.json)
uses `cash.startDate` and `sourceObservedOn`. The runtime owner needs to
compose the dataset binding with #726, resolve the cutoff from the model's
declared fields, validate the observation against the selected source record,
and commit the exact dataset binding with its current-rights checks. Adding
an extra field to the worker payload breaks its declared input. The receipt/UI
owner can consume that bound identity once the service supplies it.
