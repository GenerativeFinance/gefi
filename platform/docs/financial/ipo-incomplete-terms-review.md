# IPO incomplete-terms reviewer return

Refs #143. This is the bounded Session 8 Assignment 5 reader improvement, not completion of the model issue.

## Source and scope

Refreshed main: `8ff9ab76ee1520882232de18c9179b89ba06f41b`.
Both #813 (`aed224694ee24cf739b28369f335daac94388579`) and #887 (`7dba8767ae2eeae7c6705bffff0b77f27c2868df`) are merged and contained in this base. No overlapping open #143 PR was returned at inspection. The component claim is recorded on #57, comment 7537129942. Work is isolated on `codex/s08/143-incomplete-terms`; no foreign branch is modified.

Application/browser-tested commit: `04f3c13b78ef29336766ba8076d2fe8882c194e0`. The later delivery commit contains documentation and observed evidence only.

The unresolved source case is **fractional-conversion**, not an invented missing-ratio example. The supplied preferred conversion is 20 units × 1/3, split 1/1. Its exact entitlement is 6 plus 2/3 common shares. The accepted kernel requires integral common shares and rejects it with `UNRESOLVED_OR_FRACTIONAL_CONVERSION`, field `security`. The reader identifies the unresolved treatment rather than asserting that the supplied numerator or denominator is absent. It requests reviewed source terms from the offering-terms owner; it cannot round shares, amend terms or approve them.

The exact source is [the frozen record at line 542](https://github.com/GenerativeFinance/gefi/blob/6625746095e8f4ce96f0085d9c2d002ed41f4d4f/platform/services/quant-engine/tests/reference_studies/ipo-2026-12-04-observed.json#L542), pointer `/cases/4/input/securities/1`. Receipt SHA-256: `6bc3266c0dccd1c7adb9067acd8f1cdaf18697133d4597b9f98cdba1a476958b`. The app-local projection contains this case's exact input and error, and tests bind it to those receipt bytes. The case has no offering output. The historical reference's `experimentStatus:not_run` and the separately retained registered GF-M30 arithmetic outcome are not changed or conflated.

## Reviewer journey

From `/models/ipo-model`, choose **Review recorded IPO scenarios**, then **Unresolved conversion terms**. The current proceeds-unavailable state now identifies the preferred conversion and offers **Review the unresolved conversion input**.

The read-only subview preserves `ipoScenario=fractional-conversion`, adding `ipoTerms=security`. It shows the preferred security, supplied ratio, split, offering date, precise source pointer and pinned receipt. `supplied_approved_conversion` is explicitly a supplied assertion, not verified approval.

The supported amounts are **inputs**: USD 0.10 / USD 0.20 per common share, issuer fixed fees USD 0.05 and seller fixed fees USD 0.02 (USD, minorDigits 2). They are not calculated proceeds or payments. Gross/net proceeds, fees payable, funding gaps, ownership and dilution remain unavailable; absence does not mean zero. No corrected scenario or new result is created.

**Return to the provisional scenario** removes the context query while retaining the same scenario and receipt, with heading focus at `ipo-scenario-result`. The context entry focuses `ipo-conversion-input`. Reload and browser Back retain identity. An unknown/repeated context request refuses rather than showing another scenario's input; recovery returns to the selected scenario. A mismatched source cannot receive this explanation.

The original proceeds table and all frozen records are unchanged. Mixed issuer net remains 209/423 and seller net 110/221 USD minor units; secondary-only issuer net remains −5/−5. The original primary dilution remains 23/123. No offering mechanics, registered study, API, authorization, shared schema or workflow files were edited.

## Actual verification

Normal entry points, from `platform/apps/web` with Node 24.22.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/ipo-incomplete-terms.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
```

Results: **5/5** focused checks and **467/467** normal web tests, no failures/skips. Types and production Next 15.5.29 build pass. Lint has zero errors and the existing unused `dashes` warning at `scripts/state-contrast-browser-check.mjs:109`. Frozen install succeeds with pnpm 10.33.3; no dependency/lock changes or build-script permission changes.

Unchanged model tests, from the repository root using Python 3.12.16:

```sh
PYTHONPATH=platform/services/quant-engine python -B -m unittest discover -s platform/services/quant-engine/tests -p 'test_ipo*.py' -q
```

**22/22 passed**, zero skips/failures. These are regression tests of existing numerical components, not new experiment execution.

The built production app ran with `GEFI_MODE=demo` on localhost:4417. Supported in-app browser / `cua_repl` checks: **28/28 passed**, no captured console errors. At 1440/1024/390, tested exact inputs, unavailable output, Enter navigation and heading focus, return identity, responsive overflow, context history and reload. Invalid-context recovery and a return to unchanged computed proceeds were also checked. No external browser automation was run. Local server and temporary tab were stopped/closed.

Evidence is in [ipo-incomplete-terms-2026-12-09](evidence/ipo-incomplete-terms-2026-12-09/): expected/observed browser records, source/digest preservation inventory, six command logs and three screenshots. Log worktree prefixes are normalized to `<worktree>`. Initial offline-install, test-path and log-redirection failures are disclosed in `verification.json`; the corrected normal checks passed. No source access, dataset admission or deployment acceptance is inferred from local synthetic checks. Hosted checks are reported in the PR after publication.

## Acceptance and remaining owner gates

| Original criterion | This delivery / remaining requirement |
| --- | --- |
| Versioned units, rounding, missing behavior and limitations | Existing offering kernel unchanged. Guidance names its integral-share limit; approved version/dependency declaration and policy remain owner gates. |
| Authorized runs and provenance | No new run. Exact public reference input/receipt identity is preserved. Project activation, current rights, durable authorized run/environment/artifact binding remain with S01. |
| GF-M30 checks | Existing collected checks and outcomes preserved; 22 existing IPO regression methods actually passed. No final holdout rescoring. |
| Shared result/attempt envelope | No new envelope or attempt. Eventual authorized ingestion/readback and retained retry history remain integration gates. |
| Numerical CI / truthful scope | New reader checks use the normal web glob. Monetary amounts are exact supplied minor-unit values. Synthetic arithmetic is not pricing or investment utility. |
| UI availability and failure states | Bounded incomplete-terms path is browser-verified locally, with exact source, responsible actor, unavailable outputs and same-scenario recovery. Authorized edit/review/export and integrated deployment are not established by this reader. |

#143 must remain open for the full accepted model scope, including any remaining original multi-holder rights/lockups, borrowed greenshoe, pro-forma statements and actual access logging. Confirm those against their owners before closure. An authorized project path must never fall back to this public reference as if it were an admitted project result. No new empirical or predictive claims are made; those require permitted data and a separate preregistered evaluation.
