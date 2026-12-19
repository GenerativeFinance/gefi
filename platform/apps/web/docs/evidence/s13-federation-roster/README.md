# #102 · 390 px readiness roster: pinned column no longer covers "Recovery · next owner"

Session S13 (14 Dec 2026). Local `GEFI_MODE=demo` production builds (`next build` + `next start`), Node 24.22.3,
Chromium "Google Chrome for Testing 158.0.8127.88", Playwright 1.65.1. Synthetic FR-118 fixture data only; no
federation service, participant or network call is involved.

## Before (main `7ea8ec55`)

`geometry-main-7ea8ec55.jsonl`: for each scrolled column, the region is scrolled so the column starts at the pin's
right edge; `clippedRight` is how much of the column still cannot be shown.

| Viewport | Region / table px | "Recovery · next owner" never visible |
|---|---|---|
| 320 | 237 / 760 | 128 px (also 54/8/68 px of the other columns) |
| 390 | 307 / 760 | 58 px |
| 1024 | 929 / 929 | 0 (no scroll) |

`main-7ea8ec55-390-scrolled-end.png`: fully scrolled right, the start of every recovery line is under the pinned
Participant column. This reproduces the 59 px reported on #102 by Session 10 on `dec9f5b9`.

## After (this branch)

Below 700 px the pin is 104 px and each scrolled column is `min(200px, 100cqi − pin)` wide inside a size container,
with `scroll-padding-inline-start` equal to the pin so focused links are not scrolled under it. A visible hint, linked
by `aria-describedby`, says the table scrolls sideways and how to scroll it from the keyboard.

| Viewport | Region / table px | Any column occluded or clipped |
|---|---|---|
| 320 | 237 / 636 | 0 px |
| 390 | 307 / 904 | 0 px |
| 1024 | 929 / 929 | 0 px (unchanged layout above 700 px) |

`branch-390-scrolled-end.png`: participant names stay visible and the whole recovery text and next owner read.

## Check

```bash
cd platform/apps/web
GEFI_MODE=demo npx next build && GEFI_MODE=demo npx next start -p 3301 &
WEB_TEST_URL=http://127.0.0.1:3301 CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium \
  node scripts/federation-readiness-browser-check.mjs
```

`checkRosterGeometry` asserts, at 320 and 390 and inside the existing 1440/1024/390 walk, that every column can be
scrolled fully clear of the pin, the pin stays at least 90 px wide, the hint is the region's description, and
ArrowRight scrolls the focused region. The whole script exited 0 on this branch.
