# Learning hosted readback and notice reflow correction

Refs #111, #94, #95, #96. Base current main `3f701e32`; tested product correction `a98dc2f5a98d54fe6e5e356a830ae6c039e2e122`. Subsequent evidence commit changes no product code. Only `learning-library.tsx` changed; #462/#542 guides, search, event logic and community drafts are preserved. No shared workbench, Portfolio #460, API or CI edits.

## Exact hosted result and reproduced defect

Cloudflare confirmed successful immutable #542 preview [0bc8baee.gefi-1ns.pages.dev](https://0bc8baee.gefi-1ns.pages.dev), source `4d270ebcd1b66f4da7b3965d358ee9505466efeb`, deployment `0bc8baee-526e-47df-b4c1-8c6b3c7763a8` completed 2026-12-06 13:31:19Z. Its merged Learning files are unchanged on published main `f54473479a6c51cae4aa5d0e483299253de5708b`, whose immutable deployment `e671b982-bb90-4400-a876-6e94152979b2` succeeded at19:10:32Z. Git ancestry and the relevant Learning file diff were checked; this does not claim a browser readback of the main URL.

Connected Chrome followed the preview's normal **Demo workspace** link from landing to `/home`, confirmed its Home/demo scope, then opened Learning from workspace navigation. The actual search `cash pending` returned one reference, Enter focused its heading, empty search identified the still-open article outside the results, Clear restored search focus. UTC/Tokyo choices retained the source instants and correctly rolled the upcoming example into11December in Tokyo; historical/cancelled/recording-unavailable states remained explicit examples.

The empty documentation state failed desktop/tablet reflow: at1440 document scroll width1552; at1024 it was1234; at390 it stayed390. Full-page JPEGs retain that failure. Settled DOM inspection found both prose notices had computed `white-space:nowrap`. Public `site.css` uses `.st` for compact badges and remains loaded after client navigation; workspace notices share that class without resetting white-space. An ordinary direct `/learn` check can therefore miss the failure. It is not the API code block or an inferred viewport label.

The correction gives Learning's prose notices explicit normal wrapping and anywhere wrapping for long identifiers. It covers empty/outside-results, unavailable document, offline and failed-diagram notices locally, without changing the public badge or shared workbench contracts. This fixes a demonstrated residual; no issue closure is claimed merely from the old successful deployment.

## Actual corrected browser checks

Local production candidate, Next15.5.29 on localhost3996, Node24.22.3/pnpm10.33.3:

- Normal public **Open the demo workspace** → Home → Learning, preserving the public stylesheet loading condition.
- At **1440×1000,1024×1000,390×1000**, empty and outside-results prose computes normal white-space, each notice's scroll/client widths agree, and document scroll width equals viewport width. Enter selection focuses `open-reference-heading`; keyboard Clear focuses the search field. `fixed-layouts.json` and `fixed-empty-*.jpg` retain actual measurements.
- Task-guide empty search and keyboard Clear also remain contained at all widths, with the open guide explicitly outside results. `task-guide-empty-layouts.json` records this unchanged shared-workbench behavior.
- Opened RUN-2291 deliberately through the guide; edited A-03 to3 (3% monthly), calculated actual browser-memory **LOCAL-RUN-443f911a-5afa-45a6-9395-926b818323d9**, MDL-0007 v1.3, ASM-0007 session revision1; closing−927,715USD,24periods. From Scenarios with comparison RUN-2292, opened metric help, deliberately opened the separate baseline, and returned to the **same custom run/comparison/value**. A reload then named the expired local run and lost inputs/comparison/drafts without substituting baseline. JSON/text receipts retain exact URLs and identities. The first automation read sampled RUN-2291 before React had applied Calculate; it is not counted as a completed identity assertion. The settled visible run was then used throughout the verified journey.
- Repeated the **exact previously user-authorized isolated offline script**, byte-identical to the prepared script. Three widths pass, Chrome158.0.8127.108, zero page errors and no owner-API attempts. It blocks every `/api/` route and non-loopback destination and uses no personal profile/credentials. Offline search/reading, withheld links, reconnect and keyboard recovery remain valid for this fixed candidate. Output and JSON/JPEGs are under `offline/`.

The complete earlier guide/diagram404/retry/community/moderation-draft/version and timezone evidence remains in the parent README. It is not relabeled as a new live service action. All guide calculations are labelled browser-memory demo graph; documentation's accepted owner API references confer no authorization.

## Commands and results

From `platform` with the pinned toolchain:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 3996
```

**157/157 web tests**, zero skips; typecheck/build pass; lint0errors plus one existing `pages-entry.mjs` warning. No implementation-mirroring style test was added; the actual public-navigation/browser regression establishes the reflow result.

Previously authorized offline command, run from the original `gefi-s03-ui-learning/platform/apps/web` script directory against this candidate:

```sh
CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
WEB_TEST_URL=http://127.0.0.1:3996 WEB_TEST_EVIDENCE=/absolute/path/to/this-record/offline \
node scripts/learning-offline-browser-check.mjs
```

Actual output: `{"cases":3,"widths":[1440,1024,390],"pageErrors":0}`. No other standalone browser automation was used; product interactions were connected Chrome.

## Remaining gate

The new reflow candidate needs its own successful exact-head Pages deployment, normal landing→dashboard→Learning and empty-notice readback before #111 closes. Original eight design criteria have corresponding guide/reference/assets/events/scoped labs/progress/responsive/success-recovery evidence; this candidate fixes the newly reproduced reflow residual. Live events, moderation, membership and progress persistence stay explicitly unconnected, as permitted labelled sample flows. After exact hosted acceptance and verified main containment, change the final qualifying PR to `Closes #111` and read back the issue state.


## Corrected immutable hosted readback after merge

#597 merged8897db998ebc9880681a806720655a4c6f7b9b1a; GitHub #111 is closed/completed (21:39:13Z). Successful immutable preview https://da10d029.gefi-1ns.pages.dev, exact083c93c0f94ee0da9661b0adfb3ac1a2af4e781a, deployed21:23:35Z. Fresh connected Chrome public landing→Demo workspace→Home→Learning passed. At1440/1024/390, cash pending search matched1/6; empty search showed0/6 and preserved the open article with an explicit outside-results notice; Enter on Clear restored results. Notice white-space is normal/overflow-wrap:anywhere; document width equals viewport. Tokyo conversion shows11Dec2026 00:00 for the10Dec15:00UTC event; historical registration-closed/cancelled/recording-unavailable states remain distinct. No captured console errors. The new focus-identifier field is empty because that input has neither id nor aria-label; it is not a new focus-target assertion. Existing separately recorded keyboard-focus and full guide/offline evidence remains accurately attributed. See corrected-hosted-readback.json / final-hosted JPEGs. No new unit/build execution is claimed by these browser-only records.
