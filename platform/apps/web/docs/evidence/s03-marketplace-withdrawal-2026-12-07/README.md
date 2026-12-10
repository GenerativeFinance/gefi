# Marketplace withdrawal consistency — 7 December 2026

Refs #106, #94, #96. Tested frontend `b4222cd351864894ca31a2465083525d7bc49beb`, based on main `b4155069d2df945ec09c9f659c7954f45ebd0c9f`. This preserves merged #641's publisher flow and #651's demo licence lifecycle.

## Reproduced gap and corrected behavior

The original publisher said that withdrawing LST-0031 / MDL-0012 v0.5 blocked new licence-use drafts, while discovery still created one. S03 reproduced it on exact merged-source Pages `9359dfc5` and reported it in #106 comment7480783139. Publisher runtime copy also described an available local connector while discovery accurately said training/deployment was not connected.

One local `MarketplaceJourney` now owns the publication state shared by both existing components. The state machine records withdrawn exact versions separately from its current draft. A new draft, another version or a refused approval cannot erase withdrawal. Independent demo-publication of the exact version can reopen new uses. Discovery disables the new draft action with an adjacent explanation, and the demo licence refuses new trial creation for that version. Previously kept drafts, expired entitlement and evidence stay visible. Withdrawal does not grant, renew or erase rights. The publisher's runtime check/preview now explicitly describes its publication simulation; training/deployment remain not connected.

This is browser-memory simulation, not a durable withdrawal or service authorization. The existing Restart simulation and full refresh reset the simulated scenario. No backend, checkout, payment, actual entitlement or model-execution request was added. Shared workspace provider, module-workbench, shell and portfolio code are untouched.

## Actual normal-browser acceptance

Production Next build served at `http://127.0.0.1:4356/marketplace`. Connected Chrome via the browser extension; no headless browser/script was executed. `three-width-checks.json` records the complete expected behavior and actual DOM values at **1440, 1024 and 390 × 1000**:

1. Select MDL-0012 v0.5 and keep its unsubmitted draft. Submit the uncorrected publisher form: refused for unsupported claim and missing condition disclosure, with focus on `publication-result`.
2. Remove the unsupported scorecard claim and disclose DS-0115's training exclusion. Submit, select the independent demo reviewer and demo-publish v0.5.
3. Select the publisher and withdraw. The new-draft button becomes disabled. The adjacent reason names the exact withdrawn version; the existing `MDL-0012@0.5` draft and expired `ENT-DEMO-0012` remain readable. The withdrawn preview retains EVAL-0440, REV-0058 and the training exclusion. No new trial is offered.
4. Start a new publisher draft: discovery remains blocked. Select v0.6 and try submission: stale evidence, missing review and unsupported runtime refuse it. Return to v0.5, submit and try publisher self-approval: refused. Independent reviewer approval restores only new-use availability for v0.5; the old entitlement stays expired. This is not entitlement renewal or execution availability.

Every width observed `disabled=true` after withdrawal/redraft and `false` after independent re-publication. Result focus remained `publication-result`; page overflow was **0 px**. Buttons were exercised using Enter. Checkboxes/radios used semantic controls; demo-person selection used `selectOption` (not a claim that the native macOS popup menu was fully keyboard-tested). A separate Tab/Shift+Tab pass measured the existing **2 px solid #B3AAFF** focus outline at all three widths (`keyboard-focus.json`).

Additional 390 px isolation/recovery: after withdrawing MDL-0012, MDL-0007 v1.3 still starts its own demo trial, pauses and resumes. Its sample research link is allowed, paper/live execution stay unavailable, and capital remains USD 0. Returning to MDL-0012 preserves its expired entitlement, prior draft and disabled new-use action. Complete text: `cross-model-recovery.json`.

`withdrawn-*.jpg` are complete page captures. `withdrawal-readable-*.jpg` are readable viewport captures taken after resetting the viewport; `current-readable-390.jpg` shows independent demo-publication and the explicit simulated runtime. Three preliminary viewport screenshots immediately after full-page captures were incorrectly rescaled by the browser capture operation and are excluded from this packet; the DOM viewport measurements and fresh replacement captures are retained. Screenshots do not establish a service receipt.

## Commands and actual results

Node 24.22.3 / pnpm 10.33.3, from `platform`:

```sh
CI=true pnpm install --frozen-lockfile
pnpm --filter @gefi/web test
pnpm --filter @gefi/web build
```

**282/282 web tests passed**, no failures/skips. Four new tests cover version/model isolation, retained evidence/input immutability, redraft/refused approval, repeated cycles, and publication of a different version without reopening the withdrawn one. Existing publication and demo-licence tests remain passing. Production build passed compilation, lint and TypeScript. The first build caught a missing `startPublication` import used by the retained Restart control; that import was restored and the build rerun successfully. Both the actual initial failure and final logs are retained. `git diff --check` passed.

Runtime command from `platform/apps/web`:

```sh
GEFI_MODE=demo pnpm start --hostname 127.0.0.1 --port 4356
```

## Remaining #106 gates

This fixes a specific connected-demo inconsistency. It does not complete discovery comparison across model versions, an eligible signal model's paper-workspace journey, approved commercial price/terms, payment evidence or durable entitlements. Those remain explicit requirements/dependencies under the original issue scope. No full issue closure is claimed. Exact Pages revision/readback is recorded separately after deployment. `SHA256SUMS` covers this packet except itself.
