# Marketplace navigation retention — 7 December 2026

Refs #106, #94 and #96. Base main `353347822e65c34f2ae53a3539e332fa2fc37aa0`; source `4b12451f7d83b9db1a6b3ae590f2327f44820af8`.

## Concrete failure and bounded change

Normal Chrome on exact hosted `49f292ee53c95600023946ce40a45b1e7b154e7f`, `https://9474918e.gefi-1ns.pages.dev/marketplace?model=MDL-0007`: start the demo trial, pause/resume, open research, press browser Back. The marketplace returned with **None** and **Start 14-day demo trial**, losing ENT-DEMO-0007-T1 despite remaining in the same workspace session. `before-research-entry.json` and `before-research-return-licence.json` retain the actual selected model, fixture runs and failed return state. Existing six-facet/no-match/trial recovery observations are retained in `before-filter-trial-readback.json`.

The licence map lived in MarketplaceDiscovery; the publication record, including withdrawal history, lived in MarketplaceJourney. Both disappeared when those components unmounted. The licence loss was reproduced in the browser; the matching publication lifetime was identified in source, not called a separately executed failed-before test.

Move only those two typed demo records to the existing WorkspaceProvider. Existing run, input, decision, dataset and module-draft state and the beforeunload behavior are untouched. Author components and #661's exact-version withdrawal rules are reused. The functional React publication setter is preserved, so immutable publication actions still compose correctly. No module-workbench/portfolio behavior, API, permissions, payment, producer or shared schema changes. Coordination: #57 comment7485726123; merged portfolio #460 comment7485728794.

## Actual verification

Node24.22.3 / pnpm10.33.3 / Next15.5.29:

```
pnpm --filter @gefi/web test
pnpm --filter @gefi/web build
```

**292/292 existing tests pass**, zero failed/cancelled/skipped; full log `tests.txt`. No setter-mirroring test was added: this state-lifetime defect is verified by actual route unmount/remount in the browser. The initial build caught a publication setter type narrowed too far; it is preserved as `build-before-setter-type-fix.txt`. The corrected final build compiles, lints and typechecks successfully (`build.txt`). `git diff --check` passes.

Normal Chrome used the built frontend at localhost:54878. No headless driver, owner API write or real licence/payment exists. At **1440/1024/390**:

- Start the existing demo trial, follow **Open in research workspace**, verify MDL-0007's actual sample builder, then browser Back. The same ENT-DEMO-0007-T1 / Dec7–21 remains. There is no second Start trial button. Pause removes research entry; Resume recovers it and focuses licence-result with a2px outline. All document overflow measurements are0px. Full text and identities: `trial-roundtrips.json`.
- Prepare MDL-0012v0.5 by removing the unsupported claim and disclosing its condition; submit as Priya, approve/demo-publish as Tomás, withdraw as Priya. The simulation is explicitly not real authorization. Follow the registry reader and browser Back. The selected withdrawn version, EVAL-0440/REV-0058, expired ENT-DEMO-0012 and three-step audit remain. A new licence-use draft stays disabled; the unrelated MDL-0007 trial remains. Repeat at all3widths: `withdrawal-roundtrips.json` and `retained-publication-audit.txt`.
- Full refresh deliberately resets trial state toNone and publication to its initial draft, as disclosed. This is workspace memory, not durable entitlement or access: `full-refresh-reset.json`. No localStorage/sessionStorage/server persistence is added. No browser console errors observed.

Six JPEGs retain trial and withdrawal return views. Initial baseline instrumentation used a guessed Pause label and an immediate pre-hydration select batch; neither is reported as a passed check. Settled baseline observations use actual Pause/Resume labels. One final reset DOM query targeted a section rather than the rendered region; it was corrected with the semantic region reader, and the complete final reset output is retained.

## Remaining acceptance

Exact hosted Pages revision/readback follows automatic deployment and will be added to the PR conversation. This focused correction does not close #106: connected model-version comparison, the complete capability/review/permitted-use filter scope and an eligible paper-model path remain. The cash-flow model correctly remains ineligible for paper orders and all live execution. Commercial terms, real entitlement/persistence/checkout and payment services remain unavailable. No fabricated eligibility, charge or production capability is introduced. #108 report/PDF browser verification remains on the user's hold.
