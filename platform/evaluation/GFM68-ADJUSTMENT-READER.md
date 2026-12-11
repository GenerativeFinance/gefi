# GF-M68 adjustment and delisting result readback

Refs #180. New model-specific read-only view in the existing workspace: `/evaluation/momentum-reference`, with a visible entry and dedicated return anchor on `/evaluation#momentum-evidence`. It reads retained authored-synthetic records; it does not execute the screener, publication adapter, signal replay or walk-forward scorer. No shared registry, schema, API or CI contract changes.

## Source and unchanged outcomes

Base main `463e944c66b45d5658712e57145f20cc2b7bcd2f` contains #796 merge `6f8fcd361e141c986f410a77eaa9087d854d948d`, exact head `9ed73a1594c3c183196fe627add1766035c16279`. The accepted `momentum-screener-1.0.0`, `momentum-walk-forward-1.0.0`, `momentum-pit-availability-1.0.0`, protocol, input population, original #406 five-case/24-check references and all receipts are unchanged.

| Frozen source | SHA-256 |
|---|---|
| #796 manifest | `3b2e53439d24c42b1cc36c0cf350364a716c9089229134dde2582b2039ca9b94` |
| Protocol | `e3136d701ec423de50c2f1a0c852ec973b26ab8aaf071929aca330fb2cbcb45e` |
| Inputs | `a8cc79388d83588efb1a6b664630e857ea1b8f6ccbe1653b06ba32d8726f915c` |
| Failed attempt1 | `27884862ffd5d5bef085de1025cd88ffcad99abbc71a740e2c9559335f13aa2f` |
| Guarded attempt2 | `79f8475c5f1b27f2cf4640a63030e13990f68ca71b24525005f3a609d48c9386` |
| Accepted screener source | `2851407c66935b3a911cf180a8e07b21c687df992ba501564d344a7cd28db55d` |
| Publication adapter | `46216b3d6d946d709c0aa9cb7c330a2bfc55a1f038c20c1c93122db82d0041c6` |
| Original #406 observed receipt | `ebb7acd735605bc3444b3ffa65e78a36c9687dcbc574dd9dc36bbccd72b8d58a` |

The builder verifies all six manifest file hashes/lengths and five accepted source/reference pins before extracting13 records: six origins in each retained arm plus #406's actual missing-split case. Attempt1 remains **failed**; attempt2 **passed mechanics on the same fixtures**, not independent confirmation. A bound readback never changes either scientific outcome or admission:`not_admitted`. Full empirical GF-M68 remains `not_run`.

## Selected-result identity

Each record retains attempt/arm/outcome, origin/cutoff, model version, native configuration SHA, source revision and whole-report byte digest/length. The consumer also hashes the selected screen payload, extracted projection, exact native corporate-action input snapshot and its retained source-record descriptors. These consumer digests are distinct from the original report-file checksum and the producer's native configuration digest. JSON transport normalizes binary64 −0 to0 only for these consumer digests; original file bytes are not rewritten.

Runtime checks bind the selected projection to its fixed extracted identity and refuse substituted reports, other origins, raw boundary changes, split-ratio/source/effective-date changes and mismatched configurations. Selection changes clear the old display; a generation guard prevents a late response attaching to a different selection.

The native contract has **no separate vendor or semantic adjustment version**. The reader explicitly says unavailable and shows the exact retained producer/configuration/split-snapshot identity instead. The publication adapter version is separate and is never presented as the adjustment version. Currency, authenticated action completeness, dividend/total-return adjustment and full corporate-action coverage are also unavailable.

## Exact adjusted-price trace

Reconcile the archived raw start/end closes using only that screen's retained split inputs:

1. A split is effective for this readback only when its ex-date is at/before the selected as-of date.
2. For each boundary close, multiply effective ratios whose ex-date is strictly after that close date.
3. Adjusted close = raw close / boundary split factor.
4. Simple return = adjusted end / adjusted start −1; compare its reduced rational exactly to the retained native `priceMomentum.exact`.

TypeScript BigInt rational arithmetic audits the existing deterministic output contract; it does not generate signals or ranks. Price/combined positions are the retained array display order, not competition ranks or newly scored selections.

Independent expected values were committed in `fb324467` before running the new readback checks, in `fixtures/gfm68-adjustment-reader-reference.json`. This is a deterministic synthetic audit, not a new holdout or performance study.

| Retained case | Independent reconciliation |
|---|---|
| Guarded p3, SPLIT | Raw200/116; 2:1 split effective2026-08-15; factors2/1 and1/1; adjusted100/116; exact return4/25. |
| Guarded p4, SPLIT | Raw200/118; factors2/1 and1/1; adjusted100/118; exact return9/50. |
| Guarded p5, SPLIT | Both boundaries after ex-date: raw/adjusted100/120, factors1/1 and1/1, exact return1/5. |
| Guarded p4, DELIST | Still ranked as of2026-10-01; notice effective2026-10-05. Later adjusted entry100/exit20 gives−4/5, explicitly a later study label, not a signal input. |
| Guarded p5, DELIST | Excluded as `delisted_by_as_of`; return/position unavailable, never0. |
| #406 missing split, C | Original raw200/110 and recorded−9/20 remain visible; adjustment qualification unavailable, not silently repaired. |

The on-ex-date close is already in post-split units: the independent200-before/100-on-ex-date control gives adjusted100/100 and0/1. The date-only p2 input contains the later split notice, but it is not yet effective at that as-of date; the original failed outcome remains prominent.

Publication/source record IDs and timestamps are joined from **retained audit includedRecordIds**, not reselected by a new publication-availability rule. Price source matches use the retained input value/date/security. No call to the existing `prepare` adapter or replay runner occurs.

## Missing data and delistings

An empty supplied split list does not certify that no split occurred or that adjustment coverage is complete. The actual #406 missing-split case is marked incomplete. A reader-only missing-adjustment control keeps the archived numeric return and position clearly historical/unqualified, while derived adjusted prices/factors are null. A changed effective date or other snapshot substitution is unavailable, with no previous result left visible.

Delisting notice publication/availability and effective date remain separate. DELIST's later terminal label is displayed in a separate “not a signal input” section, with entry/exit/availability dates and exact−4/5. No settlement, recovery proceeds, executable short, borrow feasibility or portfolio-P&L claim is inferred.

## Actual validation and reproduction

Node24.22.3; pinned pnpm10.33.3; from `platform/apps/web`:

```sh
node --import ./scripts/ts-extension-hook.mjs scripts/build-momentum-adjustments.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/momentum-adjustments.test.mjs
npm test
npm run typecheck
npm run lint
npm run build:pages
node --import ./scripts/ts-extension-hook.mjs scripts/record-momentum-adjustments.mjs
```

**18 focused /385 normal web tests** passed. Typecheck/lint and final production/Pages package passed; one existing unrelated unused `dashes` warning remains. Final OpenNext1.20.19 /Wrangler4.171.0 offline dry-run:223 assets,7451.05KiB worker/1629.69KiB gzip. No deployment by that command.

Readback recorder source `0e4db79a456c2135c736b7f7627f5703c6d44c34`: **16/16 expected states**, **36/36 independent rational/categorical checks**, **0 publication-check /0 signal-replay calls**. Full expected/observed values and projected rows are retained in `results/gfm68-adjustment-reader/reader-observations.json`. Neither local Python producer nor original experiment replay was executed for this slice.

The first production browser pass on0e4db79a retained **172/173** assertions: the new link was inside collapsed static M8 details, and Back targeted that hidden section. That concrete integration defect was corrected in `048f0842cb04ca2ba860300e45c52c4d3c0fed0b`: entry is outside the collapsed example with a dedicated visible Back anchor. Original failed browser observations remain in `initial-browser-observations.json`.

Final connected-Chrome acceptance on048f0842 passed at1440/1024/390: split boundaries and exact source identity, future-effective action disclosure, failed/passed arm separation, missing metadata, mismatched source/effective date, delisting/terminal distinction, missing-split reference, selection clearing, Tab/Enter/status focus and normal entry/Back navigation. No page overflow or captured page-console errors. Final JPEGs are retained.

Final browser records comprise **9 detailed observations /11 assertions** in `browser-observations.json` plus **45 summarized functional observations /160 assertions** transcribed from successful CUA responses in `final-browser-check-summary.json`: **171/171 final assertions** total. The helper retained an earlier REPL array after its reset, so those45 records are explicitly summarized rather than reconstructed as full DOM captures. The initial failure and final pass are separate executions, not pooled population evidence. Browser version was not collected.

Hosted exact-head CI/Pages status is read back on the PR, separately from local production acceptance.

## Remaining #180 gates

This completes bounded disclosure/readback, not the whole issue. Still needed: reviewed versioned price/currency/corporate-action coverage and adjustment provenance declarations; permitted authenticated point-in-time source ingestion; independent post-fix, universe and crash-regime validation; full corporate-action/dividend behavior; financing/borrow/execution feasibility; authorized exact-version execution and durable shared result/artifact admission; product/release acceptance. Publication-availability checks and signal replay remain with their owners. Keep #180 open. No live trading or excluded-system work.
