# Federation #102 · keyboard readback on main 513a50c5 · 9 December 2026

Local production build of main `513a50c5` (`GEFI_MODE=demo next build && next start`), headless Chromium. This is not a hosted deployment; no Pages URL is claimed. No federation source changed.

## 1. Landing → Home → Federations, keyboard only

Script: `scripts/federation-path-readback-browser-check.mjs`. Readback: `path-readback.json`. Screenshots: `path-federations-{1440,1024,390}.jpg`.

Path at each width:
1. On `/`, Tab to "Open the demo workspace", then Enter.
2. On `/home`, at 390 px Tab to the "Workspace navigation" toggle and press Enter.
3. Tab to the collapsed "Advanced operations" group, Enter, Tab to "Federations", Enter.

Every focused control had a visible outline (`auto`).

| Width | Landing (doc / viewport, tabs) | Home (doc / viewport, tabs) | /federations (doc / viewport) | Blocker `white-space` |
|---|---|---|---|---|
| 1440 | 1425 / 1425 · 29 | 1425 / 1425 · 27 | 1425 / 1425 | normal ×4 |
| 1024 | 1009 / 1009 · 29 | 1009 / 1009 · 28 | 1009 / 1009 | normal ×4 |
| 390 | 375 / 375 · 23 | 375 / 375 · 28 | 375 / 375 | normal ×4 |

Viewport here means the client width, which excludes the 15 px scrollbar. The 6 December hosted readback measured `/federations` at 1779 px (1440) and 1550 px (1024) on this path. On this build the document is no wider than the viewport at any width. No `nowrap` paragraph or list item escapes the viewport. No page or console errors.

## 2. Selected participant (#876) and restore-then-retry (#861)

Script: the existing `scripts/federation-readiness-browser-check.mjs`, unchanged, on the same build. Output: `federation-readiness-check.txt` (exit 0).

At 1440, 1024 and 390 px:
- The blockers come first.
- The Harbor dropout gives 0/4. Restore gives 1/4, without claiming live connectivity.
- The proof blocker is separate.
- The keyboard walkthrough keeps the original attempt at 7/10, restores 4/4 and retries as `SIM-FED-03-RETRY-2` at 4/10. Retained history is inspected and returned from.
- The selected participant shows the exact version, authorization and incompatible metadata.
- Start is blocked by keyboard with the reason read out. The selection survives a reload, and an unknown version is refused.

The participant table region is focusable, and the narrow stage table scrolls with ArrowRight. The page makes no write requests.

## Not covered

- A hosted readback of this revision.
- Screen-reader output.
- Any participant service, round endpoint, roster, policy or proof. Every story remains a labelled fixture or SIM example, as before.
