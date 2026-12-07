# Marketplace hosted discovery and filter evidence — partial #106

Existing PR #604 is merged. Its tested source `2bca5f87ba6e62c903c39afe7996325b93658101` deployed successfully at `https://d53111c0.gefi-1ns.pages.dev` on2026-12-06T23:53:32Z; connected provider response verifies the exact source. Claim #57 comment7467554785. Evidence-only branch `codex/s03/106-hosted-acceptance` is based on inspected main `1f895b52cd2a0ec779fe5c4547f18c743100ecd0`; source workbench, catalogue helper and model fixture are byte-identical (`main-source-parity.json`). This is not a browser execution of a later production main deployment.

## Actual normal-browser routes

Chrome connected extension, browser1; engine version is not exposed by these controls and is not inferred from headless installations. One owned tab, measured viewport widths1440/1024/390 and height900. The tab was resized between journeys, not three independent profiles. The public landing→Open the demo workspace→Home→Marketplace path was exercised at1440. No file upload, personal credential, owner admission or payment/entitlement mutation was used. The report browser script remains unexecuted per the user's explicit choice; these are normal UI discovery checks.

| Width | Success | Recovery / keyboard |
| --- | --- | --- |
|1440|Atlas MDL-0007v1.3 expected output/evidence/usable-version facts; priceUnavailable and entitlementNone; Enter on Keep retains only MDL-0007@1.3. Repeat reports LOCAL-DRAFT-1 already retained, no duplicate. Expired MDL-0012v0.5 keeps its Nov30 expiry after a proposal draft.|Lending excludes Atlas and gives2/6; add Local fixture runtime→0/6, no licence action. Enter on Return explicitly restores Atlas and focuses its H2. Clearing filters focuses catalogue search. Reload preserves Lending/Expired/MDL-0012 in the URL and drops local drafts.|
|1024|Atlas text+Cash forecasting task→1/6; exact-version draft retained. Try sample opens `/models/builder?model=MDL-0007`, headed Atlas cash-flow & runway; native Back restores text/Task/model.|Lending+local runtime→0/6, no licence action; Clear returns6/6 and input focus. No horizontal page overflow.|
|390|Exact Atlas version/draft plus expected result/evidence; priceUnavailable remains distinct from expired classifier entitlement. Sample link→builder→native Back preserves original text/Task/model. All six facet dimensions are used, including predictive(0) exclusion with other facets.|Zero results never leave a Keep action on the excluded descriptor. Explicit Return focuses Atlas H2. Clear all/search+filters returns6/6 and search focus. No page overflow; selected facts wrap and remain readable.|

Six *demo descriptors* are not the available-model catalogue or real project rights. Expired entitlement is a dated synthetic record; a retained local licence-use proposal does not renew it, create an entitlement, charge, order or message. No approved price/term is invented. MDL-0012 evaluationAUC0.781 remains labelled fixture/not validated; five runtimes remain not connected. Current supported activation availability is a separate owner service.

`observations.json` retains31 states (29 with DOM geometry,2 builder targets), exact URLs, controls, visible text and focus. `python3 platform/apps/web/docs/evidence/s03-marketplace/hosted-2026-12-07/verify_observations.py` asserts69 retained observations,0mismatches: bounds, zero-result action refusal, clearing/return focus, exact drafts/idempotence, expiration/price, reload, Back route identity, source parity and no console errors. It rechecks saved observations; it does not execute a browser or recompute a model.

Locator/navigation setup errors were resolved from fresh snapshots, not counted as product defects: Marketplace correctly carried `?model=MDL-0007`, so an exact bare-URL wait was wrong; after Task=Cash forecasting, Lending's correct option was0, not1; the empty recovery label with text+filters is Clear catalogue search and filters, not Clear filters. An ArrowDown focus alone did not select a class; the five-facet snapshot is labelled accordingly and predictive selection supplies the sixth facet. No false all-six selection is claimed for that earlier row. Native Back restores values while focus is BODY; explicit recovery controls, not ordinary Back entry, supply the measured search/H2 focus.

## Screenshots

Readable source-coordinate crops are `selected-model-1440.jpg`, `selected-model-1024.jpg`, `selected-model-390.jpg` and `clipped-phone-390.jpg`. The phone selected card is390×735pixels and includes identity, expected output/evidence, fixture capability, unavailable price, no entitlement, proposed-use limits and the focused draft action. These are browser captures, not image edits. Initial full captures (`marketplace-*`, `zero-results-390`, `expired-390`, `final-clear-390`, `version-draft-390`) are diagnostic only: the runtime scaled a wider physical surface into a narrow image; do not judge responsive typography from those. Explicit clips using DOM source coordinates corrected capture without changing CSS.

## Actual local checks on tested source2bca5f87

Node24.22.3 / pnpm10.33.3. From `platform` with the pinned PATH:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
```

190/190 web tests pass,0failures/skips; typecheck passes; lint0errors with the existing pages-entry anonymous-default-export warning. Tests include exact filter-option counts, URL/state round trips, unknown values and Lending/runtime combinations. This is one successful execution, not summed with earlier or author counts. No new local build was needed for evidence-only changes; the tested hosted deployment's successful build/deploy is the actual preview source. Existing author Playwright/reflow results keep their original attribution and are not reported as this session's execution.

Offline install initially lacked the locked Playwright tarball and produced an incomplete node_modules; initial missing-zod test output is retained in `initial-partial-install-tests.txt`. Frozen installation with scripts disabled and normal registry access completed, then the actual checks above passed. Installing packages did not run a browser script.

## Remaining acceptance

#106 remains open (state read back after #604 merge). This record verifies only the discovery/filter/exact-version proposal slice. Publisher review/publication states (withdrawn, stale evidence, unsupported runtime, expired permission), approved commercial facts, supported checkout/entitlement authorization and original full-issue acceptance remain. No backend contract is invented. Preserve author code; no shared workbench, portfolio, stylesheet, API/schema or CI source is changed by this evidence PR. Next ready UI work is the existing funding #616 preview once its exact source is deployed; report #622 remains draft/browser-pending, stacked on #620.
