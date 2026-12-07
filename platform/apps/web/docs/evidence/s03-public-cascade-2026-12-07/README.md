# Public/workspace cascade and contrast · 7 December 2026

Refs #328, #94, #96. Residual follow-up to merged #636, not a new theme or full issue closure.

## Revision and observed defect

Current-main base `589a99f51d25e9c8e5468984a704eea72dd87e52`; tested implementation `75af1000cbe79faaffcad868ef0f2e92b7fd051e`, branch `codex/s03/328-cascade-scope`. This preserves the identical style repair first committed at586df2da on #636's earlier branch. #636 merged at24806116 while verification was waiting, so this residual is a new main-targeting PR. The integrated percentage parser fix and section-label scope are preserved.

Actual [24806116 Pages preview](https://e1536529.gefi-1ns.pages.dev) still applied global workspace card/button/type rules and shared root semantic tokens to the public page. At390px, the intended light runway input card became rgb(18,22,40), with labels rgb(11,14,26) and help rgb(74,81,112). The enabled Download control had nearly white text on the light public page. This also occurred on a direct model navigation in the observed loaded-style state; it is not claimed to occur only after Back. The earlier .sec-only change was incomplete. `before.json`, `before-390.png`, direct-public/workspace observations and independent contrast output retain the failure.

Both existing stylesheets now bind their rules and tokens to their own existing root: .site for public, .app for workspace. Zero-specificity :where prefixes retain selector specificity; existing scoped selectors and DOM are preserved. All1371 declarations (525public,846workspace) retain their ordered property/value/important tuples, checked with the existing pinned PostCSS parser. Only selectors/token scope changes. No new design system, component framework, workbench/portfolio component, producer, API, schema, authority or CI change. Existing financial outputs and runtime states stay separate.

## Actual verification

Node24.22.3, pnpm10.33.3, Next15.5.29. From platform:

- `CI=true pnpm install --frozen-lockfile`: pass.
- `pnpm --filter @gefi/web test`:245/245 pass, zero failed/skipped; web tests, not model evaluations.
- `pnpm --filter @gefi/web build`: pass including framework lint and TypeScript checking.
- `git diff --check`: pass.
- Production build served with explicit GEFI_MODE=demo on localhost4256.

Current command logs are current-*.txt. Earlier236-test execution and browser measurements at586df2da remain under local-* and tests/build.txt, separate from the current-main candidate. Repeated runs are not added to the245 count. No headless browser test or report/PDF harness ran.

Normal connected Chrome, measured1440/1024/390/320:

1. Public landing→Demo workspace Home→public→runway form. Workspace cards retain rgb(18,22,40) and workspace --bad#F87171 after public styles load. The public form returns to white, labels#0B0E1A, help#4A5170 and primary button#4F3FE0; public error token#B91C1C remains local. Both navigation orders are covered.
2. Enter3%→Calculate yields20months, closing−927715.4013676387USD, first negativeSep2028. Invalid−100% refuses, focuses try-A-03 and disables stale download; restore3% and Calculate recovers. Enabled controls are at least44px tall. No document overflow. The saved raw current-cascade.json records success, invalid and recovered colors/opacity/backgrounds.
3. `python3 .../verify-contrast.py` evaluates WCAG relative luminance from observed opaque computed colors:176 label/help/error/enabled-action pairs pass4.5:1, minimum6.470:1. Disabled controls are excluded. This is a targeted contrast check, not whole-site WCAG certification or a screen-reader/zoom audit.
4. `current-public-templates.json`: all12 existing public template families ×4 widths=48 observations, visible heading/public root/correct text color and no document overflow. No host/query matrix, owner API or external form submission is used.
5. A native keyboard Download action saved LOCAL-RUN-5fb6fb49-7ef6-4e43-ae77-f46ed5b29f88-runway-result.json,8946bytes, SHA-256 a88b0ccc69842f824d5c0a3af9d4cb52f7e06ad22ef6664a838c3600ad0585b1. `verify-download.py` reads the retained bytes, binds run/explanation/3%/72%/1% identities, and independently checks24rows/120 financial values with50-digit Decimal arithmetic and USD0.005 tolerance. Complete expected/observed/differences retained. No empirical forecast or distribution is claimed.

An earlier attempt to use the browser download-event waiter ended without a verified event; its continuation expired. It is not acceptance evidence. Final qualification uses the normal UI action, rendered Prepared filename and independently read native saved file. No alternate browser automation was introduced.

## Publication and remaining scope

Localhost4256 is not Pages qualification. Exact published-head Pages readback remains required after this residual branch deploys. Contact-policy and canonical metadata work remains in the existing #637 parent (which incorporated #638), preserving each implementation once. The broader policy/commercial/trust/template criteria and whole-design closure remain separate. #108 browser verification stays pending per the user instruction.
