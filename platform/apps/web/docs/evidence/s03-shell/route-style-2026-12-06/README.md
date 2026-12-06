# Shell #95 route-style and current-main integration

Current main3f701e327109a1f58df3fc97352fd3fbb492a320 merged cleanly into the existing author's/S03/S01 shell branch as6756f315fe2b154966ba02c90e1ce717cefc0fbe. S01's latest82d789bc mobile/public-exit changes are preserved. Product sourcef228d0c321c55edc21baef06281d294447ced355 was tested with connected Chrome/CUA against the production Next15.5.29 build on localhost:4026,6December2026.

## Root defect and bounded correction

Earlier actual hosted Learning and portfolio readbacks retained in #597/#460 show public site.css status .st white-space:nowrap surviving normal public→workspace navigation, overflowing workspace prose. Prefix only the public status selector family (base/variants/dark/mobile) with :where(.site). This preserves specificity and public badge appearance while keeping the rules out of the workspace. No shared workbench, financial kernel or portfolio component changed. S01 reviewed the intended scope and left #492 for this update.

## Actual browser observations

- Normal public landing→Demo workspace→Home→Learning. Public statuses retain nowrap at1440/1024 and normal wrapping at390; computed styles and document widths are in public-status-styles.json.
- Learning's old unmodified empty-search/outside-search notices now have computed white-space:normal at1440/1024/390, with document scroll width exactly the viewport width. This branch does not contain #597's separate component wrapping patch; the source-level isolation itself fixes the reproduced inheritance. Keyboard Clear search returns to the search field. See workspace-status-isolation.json and JPEGs.
- Home's primary sample heading appears at321/423/448/464px at1440/1024/390/320; project and Demo/Paper scope remain visible, scope details closed. Mobile navigation opens with Enter; Escape from Home returns focus to its toggle. See home-layouts.json. The attempted lookup of a guessed heading after navigation timed out; fresh DOM inspection showed the page loaded correctly. It is not counted as an app failure.
- Actual ordinary input edit A-03=3 and Calculate created LOCAL-RUN-56cb2194-d94f-4bca-9bb2-36fe7383c5ed, MDL-0007v1.3/ASM-0007 session revision1. At all three required widths contextual Review packet and sidebar Reviews carry exactly that run and comparatorRUN-2292. Outcome remains -927715USD, runway20 full non-negative months, first shortfallSep2028. These are deterministic fictional calculations, not a forecast or recorded approval. See exact-result-navigation.json.
- Full reload correctly expires that local run and never silently substitutes RUN-2291. The explicit missing-run alert stays contained at all three widths. Keyboard selection of the offered RUN-2292 opens that separately identified review: -1446713USD,19months, Aug2028. See reload-recovery.json.
- No captured page errors. Local first-use success and meaningful reload recovery were exercised; no new real service authorization is claimed by this slice.

## Actual commands

From platform with Node24.22.3/pnpm10.33.3, locked cached install completed; pnpm --filter @gefi/web test passed160/160 with zero skipped/failed, typecheck passed, lint passed with zero errors/one existing pages-entry.mjs warning, production build passed. Actual outputs are adjacent TXT files. Historical API/grant-revoke evidence remains unchanged in the parent README and is not re-labelled as fresh execution.

## Remaining gates

This new head's exact Pages preview/public→dashboard readback and main integration remain pending. Earlier #492 head82d789bc deployment was still queued before initialization when checked. Actual expired-grant/generic-denied cause checks remain unexecuted; no new organization/profile/invitation-expiry contract was invented. #95 stays open, Refs #95/#94/#96. Keep #597/#460's independently validated changes and evidence; this source correction does not delete them.
