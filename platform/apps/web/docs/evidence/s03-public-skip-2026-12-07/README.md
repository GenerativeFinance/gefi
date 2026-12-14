# Public skip restoration and privacy scope — 7 December 2026

Refs #328, #94, #96 and #101. Base main `353347822e65c34f2ae53a3539e332fa2fc37aa0`; tested source `ddb6823db4da253673d410a9d7585b0d83c5bfa7`.

## Reproduced failure

Normal Chrome on exact deployed #664 revision `97b150e6d295dea223cf10423603d7425d5ea61f`, `https://71faa861.gefi-1ns.pages.dev/privacy`:

- Privacy → Legal open items → browser Back without Skip restored the privacy heading and URL.
- Native keyboard Skip first added `/privacy#main`. The same Legal → Back sequence then returned the privacy URL while **Legal documents** remained rendered. A heading waiter failed; a fresh snapshot confirmed the mismatch. Reload recovered privacy.
- Raw before observations are retained as `664-back-without-skip.json`, `664-back-with-skip.json` and `664-privacy-back-mismatch.json`. This is an actual failed recovery case, not an inferred source defect.

The hydrated skip control now focuses and scrolls to the existing `main` without adding a hash-only router history entry. Its native `href="#main"` remains the no-JavaScript fallback; modified clicks retain normal anchor behavior. No router/history monkey patch or global Back handler.

## Privacy correction

The public page incorrectly applied local-only/no-saved-work language across the site despite the supported owner cash route. Its shared activity source now separates local samples, contact delivery, owner-authorized cash review and public registration/connections. Actual cash persistence/current-read/export behavior is supported by #666's normal-UI real Hono/PostgreSQL evidence; no new owner execution was performed for this public change.

Cash provider/region, recipient/onward sharing, training-use and retention/deletion facts remain **Not confirmed yet**, name their policy owner and link to the legal open items. Read-time project/review/policy checks are described without inferring complete audience or production privacy. The examples keep their local-only scope. Public legal copy no longer promises a two-working-day response or an unimplemented identity/deletion procedure. Proposed history/log examples remain explicitly proposed. No policy, certification, privacy protection or commercial terms are newly asserted. S01/S04 wording/field coordination is #101 comment 7485250051.

## Actual verification

Node24.22.3 / pnpm10.33.3 / Next15.5.29. From repository root:

```
pnpm --filter @gefi/web test
pnpm --filter @gefi/web build:pages
```

**292/292 tests pass, zero failed/cancelled/skipped.** Existing pending-fact checks verify every displayed unknown has a registered owner/date/recovery destination and every registered fact is used. No implementation-mirroring skip unit test was added: the actual browser reproduction and return assertion exercise the defect.

**Final-source actual Pages packaging passed:** Next production compile/lint/TypeScript, OpenNext worker compilation, Wrangler offline minification and `.pages` packaging (`pages-build.txt`; `worker-digest.json`). `production-build.txt` is the earlier standalone successful build before the final two introductory copy lines; the Pages build is the authoritative final-source build. `git diff --check` passes.

Normal Chrome used the final built production frontend at localhost:54877. **No headless/browser driver ran**, no contact submission, upload, report/PDF check or owner permission change. At **1440/1024/390**:

1. Enter on Skip focuses `main`; URL remains `/privacy` with no added hash.
2. Enter on the legal open-items link navigates to `/legal#open-items`.
3. Browser Back restores the actual privacy heading at `/privacy`; Skip again gives an explicit main focus destination.
4. The five-activity comparison is contained; document overflow is **0px**. At390 the readable activity panels show all six cash questions and explicit unknowns.

Full observations: `normal-chrome-back-layouts.json`. JPEGs: `privacy-{1440,1024,390}.jpg`, `owner-cash-privacy-390.jpg`. Narrow cash policy text is retained independently. The comparison region is focusable with a3px outline; ArrowRight moves its scroll position to120px with0px document overflow. End alone did not scroll horizontally; that initial observation is retained rather than called a pass. The cash-retention link resolves the correct legal item/owner and Back returns privacy (`cash-policy-link-return.json`). No browser console errors observed.

The initial #664 privacy layout probe used a card-only locator on the desktop table and failed to match; this was instrumentation, not a successful test. The matched Back URL/content failure above was separately reproduced with and without Skip. The final source checks use actual rendered headings and explicit viewport assertions.

Exact hosted readback follows automatic deployment and is added to the PR conversation without invalidating its tested SHA. This partial change does not close #328/#101 or establish a hosted owner API/session. The separate #100 dataset-version Back acceptance is not replaced by this public-route test. #108 report/PDF browser work remains on the user's hold.
