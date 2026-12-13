# Permitted project continuity — #95 / #94

Tested source: `b436fda0291c0d58fa87ac33c50a3cea671e74e0`, based on main `bb5bae36eaf28d8d635098534d046baaa7d6ea24`. Next 15.5.29 production build ID `aHrdJwENs1X4zmUpL0M4q`; Node 24.22.3, pnpm 10.33.3. Browser: desktop Chrome through Codex CUA, 2026-12-07.

## Observed journey

- `/workspace/access`: choose a returned project; address becomes `?project=alpha`.
- Both next-action links retain exactly that project. Model reader checks access again and shows its genuine empty-registry state. Cash reader re-reads cash project discovery, registry, contexts and history and selects the same project. The fixture supplies **no financial runs or versions**; no calculation, approval or artifact export is asserted by this slice.
- Back from the reader and reload restore alpha after a fresh access check. Switching beta → alpha → Back restores beta. Keyboard Tab from recheck reaches the model link; Enter opens that exact project's reader and focuses its versions heading.
- Shared panel on `/admin` still builds and selects in place: `/admin?project=alpha`.
- At 1440×1000, 1024×900 and 390×844, measured document horizontal overflow is 0px. A 128-character project ID also has 0px overflow on phone. Screenshots are retained. Third-party browser extension buttons visible in captures are outside the application.

## Failure and recovery observations

`access-cases.json` records actual browser outcomes. Revoked alpha leaves beta available and removes both action links. 401, 403, 503 and malformed discovery remove the links; the picker is disabled while unavailable. Empty grants cannot continue. Returning to the first valid identity recovers the project. Switching to a second organization/user sharing alpha removes selection and actions until the user explicitly chooses a returned project again.

A delayed first-identity reply was superseded by a second-identity check. Pending state had 0 action links and a disabled picker. The second user's result remained after the delayed response. Ambiguous duplicate project parameters and a path-shaped identifier display invalid-link recovery and no action links. Choosing a returned project repairs the address.

## Evidence boundary and reproduction

This is **controlled contract evidence**, not deployed authenticated acceptance. `scripts/workspace-project-navigation-fixture.mjs` runs an owner-response fixture on loopback 31396 and a test-only reverse proxy on 31397. The reverse proxy injects synthetic bearer identities into local Next requests only. The real, unchanged Next `/api/workspace/access` handler validates identity and project discovery; its ordinary control proxy serves the model/cash readers. No production auth logic, grants, database or shared contract changed.

Start Next on 31395 with `GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:31396`, then run the fixture with Node. Open `http://127.0.0.1:31397/__fixture` to change response modes through the form; use a second tab for the reader. There is no browser automation embedded in the harness. The actual deployed `https://gefi.io/workspace/access` returned its session-required state; the production screenshot retains that limitation. A browser session/credential transport approved by S01 is still needed for deployed authorized acceptance. This patch treats the URL only as a navigation hint.

## Checks and retained failure

- Web unit suite: **310 passed, 0 failed/skipped**, including 4 project-hint/identity/link cases.
- TypeScript: pass. Focused ESLint: pass. `git diff --check`: pass.
- Production build: pass (log retained). Initial build failed because Administration also consumes the panel and needed a Suspense boundary. The correction puts that boundary inside the reusable panel, then rebuilds and checks Administration in the browser.
- No full #94 or #95 closure: current authenticated access, richer owner-supplied project summaries, and the complete financial create/run/review/export journey remain separate acceptance work. No proof-related interfaces or dependencies were added or changed.
