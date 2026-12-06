# Learning and documentation: browser evidence

Latest continuation: [exact Pages readback and public-navigation notice reflow](hosted-2026-12-06/README.md). The earlier full journey and authorized offline observations below remain historical evidence. Hosted readback exposed a residual desktop/tablet notice overflow, so #111 is still open pending the finishing candidate's exact Pages verification.

Refs #111, #94, #96, #328. Existing #462 is merged at `2303ba61299ec9da9696298bb00f9054ee3446b7`; its task guides, context/return rules and read markers are preserved. This branch starts from main `8962b56b` and does not change Portfolio or Collaboration.

## Implementation and actual checks

- `/learn`: six searchable, readable references with input conventions, contract/version scope, examples, errors, limitations and related product routes. The open article is explicitly distinguished from filtered results. Unknown document IDs identify the missing reference and state which default is shown.
- `/resources`: searches the same published references. In-preparation articles stay outside the results and have no fabricated completion or reading-time claim.
- Events: browser timezone by default, a timezone selector and original UTC instants. Upcoming, historical/registration closed, cancelled and recording-unavailable states are explicitly **schedule examples**, not an announced event programme, speaker list or booking service.
- Diagram: an actual local SVG, meaningful alt text and a persistent text equivalent. A failed request yields a fallback and Retry; retry focuses the caption and preserves analysis context.
- Community: labelled discussion prompts with exact model/version/evidence links and authorship/conflict disclosures. A report can be retained as an explicitly unsubmitted page-memory draft. No moderator, message, membership, payment or external service action is fabricated.
- Removed the collapsed historical Learning reference that contained disabled docs search, fixed Zurich times and outdated walkthrough text; the supported guide implementation from #462 remains intact.

Runtime: Node 24.22.3, pnpm 10.33.3, Next 15.5.29, production `next build` / `next start` on 3237. All product browser actions used connected Chrome. The diagram failure was arranged by a loopback-only HTTP proxy on 3238 returning a real **404**, then restoring the same static asset; no browser route interception or page-state injection was used. Learning model runs are accurately classified as the existing **browser-memory demo graph**, not real owner-API model execution. Documentation references to owner API v1 do not assert a configured deployment or authorization in this Learning demo.

The complete journey below ran on **`765f3dbcd6abe90b95af3f72e33869a2b28f3366`**. Final wording commit **`81b88a9f`** only corrects singular “reference found” and replaces a temporary PR number with stable API wording; its production build and final text check are recorded separately. No other behavior changed between those two sources.

Actual commands from `platform`:

```sh
pnpm install --frozen-lockfile
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web exec eslint src/components/m8/learning-library.tsx src/components/m8/learning-events.tsx src/components/m8/learning-community.tsx src/lib/m8/learning-content.ts 'src/app/(workspace)/learn/page.tsx' 'src/app/(public)/resources/page.tsx'
GEFI_MODE=demo pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --port 3237
```

**69/69 web tests**, TypeScript and scoped ESLint passed. Production build passed, including its type/lint checks. Unit tests exercise search across actual reading content, empty recovery and immutability; UTC event-state boundaries and historical/cancelled/recording states; timezone day rollover and Zurich's spring DST jump. Impeccable's scoped detector returned `[]`. The existing shell Playwright browser harnesses were not run; browser evidence here comes from the connected Chrome tool.

## Tested routes and observations

### Search, reading, versions and keyboard

At `/learn`, `cash pending` returned only the authorized-cash reference. Enter opened the article and focused its heading. A nonmatching query returned 0/6 while identifying the open article outside the results; Clear restored 6/6 and focused search. [Success](docs-search-success.txt), [recovery](docs-search-recovery.txt), [missing reference/empty search](unavailable-reference-empty-search.txt).

The public `/resources` query `retention` returned only the DS-0102 v3 rights reference. Enter opened `/learn?doc=data#learning-reference-heading`, verified after navigation. A nonmatching public query had a useful empty state and keyboard reset. [Actual destination](public-reference-destination.json), [public empty state](resources-empty-search.txt).

`/learn?guide=runway-v1` refused the unavailable guide and offered **Open the runway guide explicitly**; that recovered to the actual MDL-0007 v1.3 guide. The metadata guide names DS-0102 v3 / MDL-0012 v0.5 explicitly. This check does **not** claim execution of an older model version or invent an older guide record. [Unavailable-guide recovery](unsupported-guide-recovery.txt), [compatibility labels](guide-compatibility-labels.txt).

### User-local time and honest event states

The browser default was **Europe/Istanbul**: the scheduled example displayed 10 December 2026, 18:00–19:00 GMT+3. Choosing UTC showed 15:00–16:00; New York showed 10:00–11:00; Tokyo showed **11 December, 00:00–01:00**, preserving the same source instants. The November example was Registration closed, the clinic Cancelled, and the 2025 tour Recording unavailable. No fake Play or Register action was offered. [Times/layouts](layout-timezones.json), [all event states](event-states.txt).

### Real asset failure and custom-run preservation

1. Opened the shared labelled RUN-2291 baseline through the guide. Changed A-03 to **3** (3% monthly) and used **Calculate local snapshot**.
2. Actual local run: **`LOCAL-RUN-c76e204d-b592-4e2d-90eb-fb4d16101653`**, MDL-0007 v1.3, ASM-0007 session revision 1. Closing cash: **−927,715 USD**, 24 periods. Opened Scenarios with comparison RUN-2292, then the metric's **How is this calculated?** help.
3. Help named that exact run, comparison and source page. With the fixture returning HTTP 404 for the diagram, the real image failed and its text equivalent/Retry appeared. The original return link remained intact.
4. Restored the asset through fixture setup and pressed **Retry diagram**. The real SVG loaded at `?retry=1`, focus moved to FIGCAPTION, and the return URL was unchanged. No page reload or model recalculation occurred. [Failure with origin](diagram-failure-with-origin.txt), [retry](diagram-retry-preserves-origin.txt).
5. Deliberately opened the RUN-2291 worked example. Its banner stated that it was a labelled fixture, not the user's analysis. Enter on Return restored **the same custom run, comparison RUN-2292 and closing −927,715 USD** on Scenarios. [Identity receipt](guide-identity.json), [worked-example banner](worked-example-return.txt), [returned result](return-to-custom-analysis.txt).
6. The guide's read marker survived navigation and explicitly said browser memory only. Reloaded the help URL: the marker disappeared; the lost local run, 24 periods, inputs, comparison/source page and unsent drafts were named. No return link to the missing run remained, and no baseline was silently substituted. [Expired-run recovery](expired-local-run.txt).

### Community drafts

Enter on report draft opened the named sample discussion. Empty concern submission focused an explanatory alert. A public model/run concern was then retained only in page memory with **No moderator was contacted**. Discard removed it and returned focus to the original discussion button. [Draft evidence](community-draft.txt). This tests the allowed labelled draft flow, not a live moderation or messaging service.

### Layout and navigation

Learning and public reference search were checked at **1440×900, 1024×900, 390×900**, with document scroll width equal to client width at each. Reading controls, long IDs, API examples and event times wrap. Desktop and phone reading screenshots are retained, as are all three full-page layouts and the phone draft/recovery views. Enter exercised reference selection, resets, report validation/discard, guide/sample/return navigation and diagram retry.

The local production landing page's actual **Demo workspace** link reached `/home` and its Home heading. [Local landing-to-dashboard DOM](local-landing-to-dashboard.txt). This is not hosted Pages verification.

## Actual remaining acceptance gates

- **Offline reading: passed in a fresh user-authorized isolated test on 6 December.** `scripts/learning-offline-browser-check.mjs` ran against the existing local production source `003a343b03d580f3f4d388be76131ecd98da71da` at localhost3237 in a headless Chrome158.0.8127.108 instance with no personal profile, credentials or owner API. At 1440/1024/390, loaded documentation/search worked offline, related links were withheld, the same article and links returned on reconnect without an authorization claim, and keyboard/empty-search recovery passed. All three cases had zero page errors and zero owner-API attempts. [Actual browser/observations](offline-authorized/offline-browser-evidence.json), screenshots alongside. The earlier connected-tab offline limitation was resolved by the user’s explicit authorization for this exact isolated script; no global network setting was changed.
- **Exact-head Pages preview / hosted landing-to-dashboard:** pending after publication. Local production evidence does not substitute for it. Existing #444's exact-head deployment was still queued in Cloudflare when checked; no workflow changes were made by S03.
- Live event registration, media, community membership/posting/moderation and server-backed course progress remain **not connected**, as the UI explicitly states. The design brief permits labelled sample flows; no live service receipt is claimed.
- No #111 closure is claimed while its remaining browser/hosted gates are open. Use Refs #111 until they pass, then put Closes #111 on the final main-targeting PR.


## Authorized offline execution command

```sh
CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
WEB_TEST_URL=http://127.0.0.1:3237 \
WEB_TEST_EVIDENCE='/Users/guillaumelauzier/Documents/ChatGPT/GenerativeFinance/gefi-s03-ui-learning/platform/apps/web/docs/evidence/s03-learning/offline-authorized' \
node scripts/learning-offline-browser-check.mjs
```

The command ran from `platform/apps/web` using Node24.22.3 and the absolute evidence output path shown above. Actual output: `{"cases":3,"widths":[1440,1024,390],"pageErrors":0}`. Browser contexts route only loopback requests, block owner-API paths and have no personal profile or credentials. This is a documentation UI test, not an owner-API or identity test.


## Current-main integration and repeated offline result

Current main `f33630fa06456e24970c66b054db2fc88f0b2188` integrated cleanly as **`092dac73a61c75b7a48e731df72fddef9ed99099`**; no Learning library/event/community/content file changed in that merge. The integrated candidate passed **73/73 web tests** and the production lint/type/build checks. The user-authorized isolated offline script then repeated all three widths successfully on that exact source. The script now blocks **all `/api/` paths**, a stronger safeguard than its original owner-control-path guard; no API request was attempted. The refreshed screenshots/JSON and command output are in `offline-authorized/`; full integration command logs are adjacent. No browser profile, credential, global network setting or owner API was used.
