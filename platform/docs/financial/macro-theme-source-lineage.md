# Macro theme exposure: recorded source lineage — Refs #167

The existing `/evidence/experiment#macro-theme-lineage` page now offers a
model-specific archived reference view. Each visible growth/inflation exposure
opens its recorded release dates, source vintage, consensus snapshot and
constituent calculation, with links into exact saved records. It is separate
from uploaded evidence inspected by the generic reader above it and from any
authorized project run. The incumbent workspace, generic reader and arithmetic
are preserved.

## Reviewed sources and ownership

- #389 is merged at `e547a0e27ca83f3d1f86ca9b6ffd984da60e8347`, reviewed head
  `cff4ff139979ead16ab7f11b28436f0a37d4cb1a`. Unchanged `macro-signal-1.0.0`
  owns the native calculation; its six collected methods pass here.
- #915 is an open result-readback candidate at
  `385495ed7e53afa1d8ab35bc91c53485bf2eeaf8`. It owns independent exposure math,
  the model-specific server validator and its proposed integration. This UI
  copies three **byte-identical** synthetic archived readbacks into web-local
  assets: base, revised and unresolved. It does not copy/replace that validator
  or claim the candidate has merged or its authorized ports are wired.
- #865 owns vintage replay and its retained failed rank-tie outcome. No replay
  runner, protocol, population, score or attempt is changed or rerun. #411's
  reference admission and historical receipts also remain unchanged.

Claims and nonoverlapping handoff were posted to #167, #57 and #915 before
editing. No foreign branch was written and no owner acknowledgment is assumed.
The branch starts from main `8ff9ab76ee1520882232de18c9179b89ba06f41b`.

The read-only builder checks all three archived record hashes, their decoded
artifact digest and selected identities/projection consistency before making a
small display JSON file. It copies existing exposure values; it does not select
first/latest vintages, recalculate exposure, resolve a vendor or admit a result.
The production component imports only the display projection. Normal tests
reject absent, changed, substituted and relabeled archived source bytes.

Four immutable source targets (three #915 records plus #389's calculation) were
independently read with `git show revision:path` and matched to displayed hashes.
See [source identities](evidence/macro-theme-source-lineage-2026-12-09/source-links.json).
These hashes establish archived byte identity, not current permissions,
source-selection correctness or producer execution.

## Observed states

| Case | Source/date binding and result |
| --- | --- |
| January v1 | Signal 2026-01-15, trade 2026-01-16; growth 7/20 and inflation 1/2. CPI reference period 2025-12 uses 3.2 published/vintaged 2026-01-14, consensus 3.0 from 2026-01-10. Payrolls 2025-12 uses 250 published/vintaged 2026-01-09, consensus 200 from 2026-01-05. |
| Later supplied revision | December payrolls 100, publication 2026-02-06, stays separately inspectable and after January's recorded signal date. It never replaces the selected 250 or changes the old exposures. This is a saved-source readback check, not a new vintage replay. |
| February v2 | Separate signal 2026-02-14/trade 2026-02-15, definition v2 effective in February, growth −3/8 and inflation −7/20. Payrolls uses the **new January period**, 150 published 2026-02-06; it is not confused with the December revision on the same date. Original January v1 identities/fractions return unchanged after case switching. |
| Unresolved constituent | Full growth/inflation unavailable, known partial 9/40 and 7/16, unresolved active gross capital 1/8. Unknown loading/contribution remains null/Unavailable, not zero. Native asset-map 7/20 and 1/2 remain distinct and cannot fill missing full totals. Archived outcome remains inconclusive. |
| Unsupported provider detail | Exact UTC publication time, provider identity, vendor vintage ID, external source-document URL, economic source units and current-use grant are not established by these date-only synthetic records. The UI provides an inspectable unavailable state and does not manufacture a provider citation or intraday receipt. |

Exposure units are **capital fraction × declared theme loading**, separate from
native theme scores, P&L attribution, cash or probabilities. All used releases
are shown for each exposure because positions combine configured themes; a
growth exposure is not attributed solely to the growth-named release. Existing
fractions and floating surprise observations are displayed without recalculating
or silently rounding them. The displayed formula and contribution rows come
from #915; no issuer/country classification is represented as sourced fact.

## Reproduce and actual checks

Node 24.22.3, repository-pinned pnpm 10.33.3, Python 3.12.14. From repo root:

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web exec eslint 'src/app/(workspace)/evidence/experiment/page.tsx' src/components/m8/macro-theme-lineage.tsx src/lib/m8/macro-theme-lineage.test.mjs scripts/build-macro-theme-lineage.mjs scripts/macro-theme-lineage-browser-check.mjs
node platform/apps/web/scripts/build-macro-theme-lineage.mjs --check
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p test_macro_signal.py -v
GEFI_MODE=demo pnpm --dir platform/apps/web build
```

Production browser check, from `platform/apps/web`, in separate terminals:

```sh
GEFI_MODE=demo pnpm exec next start --hostname 127.0.0.1 --port 31167
WEB_TEST_URL=http://127.0.0.1:31167 WEB_TEST_EVIDENCE=/tmp/macro-theme-browser TEST_SOURCE_REVISION=$(git rev-parse HEAD) node scripts/macro-theme-lineage-browser-check.mjs
```

Final source `cde450d1d5aac897d9aff5e891cb386672779d0d` passes **469/469 web
tests** (seven new), typecheck, focused ESLint and production build; no web
skips. Six unchanged kernel methods pass. No new quantitative study or holdout
is scored. Headless Chromium 159.0.8154.6 passes at **1440/1024/390**: keyboard
entry/disclosures/table focus, source dates/links, later revision excluded from
old readback, separate February period/definition, rapid switching and original
recovery, exact artifact/definition identities, null constituent detail,
unsupported source detail and reload. At390, actual ArrowRight scrolls each
focused calculation table. There is no document overflow, page error or API
execution request. Final desktop/mobile captures were visually confirmed;
mobile screenshots retain the tested horizontal table-scroll position.

See [verification index](evidence/macro-theme-source-lineage-2026-12-09/verification.json)
for commands, versions, source/evidence digests, logs, screenshots and limits.
The initial seven-test run had a path error (6pass/1fail), corrected without
relaxing its assertion. Network-restricted dependency/font-download failures
are retained beside successful authorized runs. The first browser pass passed;
one bounded clarification separated surprise/scale and explained mobile table
scrolling before final confirmation. These are tooling/UI observations, not
new numerical study outcomes.

## Remaining acceptance and owner handoff

This fulfills the bounded reviewer explanation, revised-source readback and
unsupported-detail presentation. It does not complete #167:

- **Model/research owners:** reviewed taxonomy, dated source/constituent mapping
  policy, permitted vintage-correct releases/consensus/market data, the #865
  tie-policy gate, empirical macro-to-return validation and uncertainty remain
  separate. Original primary/admission/replay outcomes are preserved.
- **API/admission owners:** #915's model-specific validator still needs approved
  composition into authorized retrieval. Exact-version declaration/activation,
  current-use source resolution, durable snapshots/runs/artifacts/shared
  admission and every-attempt production history must be established there.
  This public demo/reference reader is not an authentication or permission path.
- **CI/product owners:** seven new reader tests are collected by the unchanged
  normal web command. Local browser acceptance uses a demo-configured production
  Next build; deployed Pages, authenticated-runtime, screen-reader and
  cross-browser acceptance are not established. Existing source/vintage and
  arithmetic CI ownership is unchanged.

Shared API/schema/CI, producer, replay, study and original receipt paths are
byte-unchanged from main. #167 remains open; the PR uses `Refs #167`, not a
closure directive. Full GF-M55 remains not_run and no live execution is added.
