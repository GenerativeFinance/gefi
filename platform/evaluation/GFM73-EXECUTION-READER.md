# GF-M73 retained execution readback

Refs #185. Base main `3ce79cc8330aeb5c4dd954d3d1f8653c2fcf797a` contains
#755 (`87958dd7d8326da6dafc786bcc7587faa7e4e529`) and #810
(`28b46b39bd7a98b88e134168ce97634790652815`). No overlapping open #185
consumer PR was found. Component claims: #57 comment7529789364 and
#185 comment7529791970.

The canonical web evidence reader previously had no model-specific mapping
from the retained paper comparison to its parent order and policy export.
`/evidence/experiment` now links visibly to `/evidence/execution`. The reader
binds the whole report, protocol and policy export before displaying any row.
It does not fit, score, simulate, admit evidence or send API requests.

## Quantities and identities

Each of twelve retained learned-policy rows carries the parent quantity,
executed shares, unfilled shares, planned horizon, policy version/source/export
and same-scenario/simulator TWAP record together. Full original ratios remain
strings; no monetary or bps conversion to floating point occurs.

All parents request ten shares. Executed quantities for linear/displayed-book:
deep-flat 10/10; shallow-rally 10/7; latency-selloff 10/10; no-liquidity 0/0;
participation-squeeze 7/7; outage-recovery 5/5. Every row reconciles
`parent = executed + unfilled` and its bucket fills. A delayed row proposes
15 child shares against one ten-share parent; repeated intent is not paid-in
inventory or a second order. Its original expired intent remains in #810.

The protocol's information cutoff specifies two 250 ms buckets. The reader
attributes its 500 ms planned horizon to that exact pinned prose and structured
bucket count. Absolute start/end timestamps and exchange calendars are absent.
The learned policy is `execution-completion-policy-1.0.0`, seed17, source
`87958dd7d8326da6dafc786bcc7587faa7e4e529`, worked-byte SHA-256
`8bcecac0800a656e6229e32bd2d485f7d92830ac89228e16d06672c918c4c43a`.

An independent interrupted **reader fixture** has ten requested, two executed
and eight open shares after one of two planned buckets. It has no benchmark,
shortfall, outcome or admitted attempt. It is not attributed to an actual
producer run. Missing/mismatched sources withhold the entire projection;
a missing selected row clears the previous quantities and benchmark. Source
validation responses are discarded after a source switch. Restore returns
focus to the selected-result heading.

## Frozen expectations and actual verification

Reference commit `615865bd` preceded implementation. Its explicit expected
quantities and interrupted-case arithmetic are in
`fixtures/gfm73-execution-reader-v1.json`. This is deterministic synthetic
reader validation, not a new statistical evaluation or final holdout.
Original #720 failed attempts, #755 objective and #810 comparisons are untouched.

Run from `platform/apps/web` with Node24.22.3 and locked pnpm10.33.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/execution-receipt.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/execution-receipt-readback.mjs > /tmp/gfm73-readback.json
npm test
npm run typecheck
npm run lint
npm run build:pages
```

Actual: 16/16 focused, 406/406 whole-web, zero failures/skips; typecheck and
production Pages package/dry run passed. ESLint has zero errors and one existing
unrelated unused `dashes` warning in `state-contrast-browser-check.mjs`.
`results/gfm73-execution-reader/readback.json` retains all thirteen projections
and 99 complete expected/observed checks, all passing, including original-file
byte hashes. Whole-object canonical JSON hashes are checked before projection;
original byte checksums are separate and explicitly labeled.

Run from `platform` with CPython3.12.16:

```sh
python evaluation/execution_paper_transfer.py --verify evaluation/results/gfm73-paper-transfer-v1.json
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_execution_paper_transfer.py'
```

Actual: 36 rows, zero reconciliation mismatches, zero executed constraint
violations, six all-missing-liquidity rows. Five focused evaluation tests passed.
The verification path imports no producer and does not retrain/rescore #720.

## Remaining acceptance

Synthetic #810 comparison remains `passed`; uncertainty remains
`unmeasured_synthetic_design`; empirical GF-M73 remains `not_run`. Arithmetic
or successful readback is not evidence of profitability or market performance.

Shared `ExperimentResult`, `Attempt`, manifest and output-receipt contracts were
inspected, not modified. These native artifacts have no admitted authorized
project manifest, dataset/version rights, worker environment binding or shared
attempt/output receipt. Readback is explicitly `not_admitted`. Existing owners
must supply that current-authorized integration; no parallel registry or ledger
was created. Permitted timestamped order-book/execution data, reviewed costs,
independent regimes and the registered empirical study remain external gates.
#185 stays open. No live trading or excluded-system changes.

The follow-up [paper comparison parity audit](GFM73-COMPARISON-PARITY.md)
independently reconciles the incomplete learned/arrival/TWAP example and
protects rejection of incomparable configuration. It adds focused tests and
separate evidence without changing runtime reader, producer or old results.

## Production-built browser evidence

Tested application `fff32fa75f6fac3fea4de16728844fec474e2a3b` at
`http://127.0.0.1:4385/evidence/execution`, using connected Chrome, not a
headless replacement. Browser version was not collected. All three widths
1440/1024/390 at height1000 retain twenty detailed observations and 145
expected/observed checks each: **60 observations / 435 passing checks**.
Each layout covers all twelve native rows, the interrupted fixture without
benchmark, absent selection, absent source, mismatched policy, Enter-key
restore with focus on the result heading, rapid source switching, and
Enter-key identity disclosure. No document overflow or captured console errors.
The app was built with the actual Pages package command above, not a dev server.

Full DOM-derived observations, expectations and screenshots are under
`results/gfm73-execution-reader/`. Initial harness reports are preserved:
the first recorder compared equivalent focus objects by JSON key order;
its previously defined recovery helper retained that old comparison. The
corrected recorder uses stable comparison and an explicitly supplied observer.
The final three reports contain no failed checks. No application change was
needed to correct that instrumentation.

The initial outbound evidence link and final returned experiment page were
observed in AX, and the link remained visible on the returned page. Immediate
navigation readback was stale; a destination wait later timed out despite its
diagnostic reporting the heading visible. `browser-navigation-initial.json`
and the final explicit limitation are retained. No further navigation retries
were made. The created tab was closed and viewport override reset.

Hosted CI and exact-head Pages deployment are distinct from this local browser
evidence; their actual status is recorded on the PR. No hosted-preview acceptance
is inferred from a local build or an assigned preview URL.

## Web build-context correction

The first hosted container run exposed a real packaging failure:
[job147788048233](https://github.com/GenerativeFinance/gefi/actions/runs/48153920803/job/147788048233)
failed at Next compilation. Dockerfile.web copies web, packages, contracts and
domain examples, excluding evaluation and producer directories. The original
reader imports escaped that build context.

Four exact public artifact copies now live in web's `execution-receipt-assets`.
Original files are untouched. The additional focused regression compares every
copied byte against its original, checks recorded SHA-256 values and prevents
reader imports from escaping the app. No Dockerfile, shared workflow, source
score, simulation, UI rendering or numerical mapping changed. Final local
**17/17 focused and 407/407 whole-web tests** pass. Final `build:pages` and
type/lint checks pass; the 99-check readback output is byte-identical to the
previously retained file. `packaging.json` records the failure and correction.
Browser evidence above describes the earlier UI/mapping revision; no browser
rerun of this asset-only transport correction is claimed.

No local Docker executable is available. A clean host build with only the
Dockerfile's copied directories is a separate diagnostic, not container smoke;
its actual result and the new hosted container run are reported on the PR.
The separate financial lane fails declaration discovery on main's raw #773
input (`declaration_invalid:trade-document-review-1.0.0-input.json:kind`), with
4 declaration tests / 3 passed / 1 failed, then financial numerical Python/TS
blocked / 0 collected. Its missing summary is downstream; the owner handoff was
updated without weakening discovery or changing the unrelated fixture.
