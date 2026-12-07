# Dataset version history and keyboard recovery · 7 December 2026

Refs #100, #94, #96. Bounded follow-up to merged #456/#611; no dataset authority or full issue closure.

## Source and changes

Base main `504581ca888278dbcb9ccec43b8e0ee1256f54ff`. Branch `codex/s03/100-version-selector-history`. Selector guard implementation76f59a32, final keyboard recovery implementation `fed80cdff700287b7f9e39d2bd4f3f4a2e48c8d5`. Final accepted source/harness revision `b2a3005baa18c9eb86a92ca30a567481b7874695`; its two UI components are byte-identical to `fed80cdf`.

The reported integration failure (#100 comment7439603793) observed the Back URL naming DS-0102@2 while the native select still showed@3 in2of3 headless runs. Prior S03 six-cycle browser observations did not reproduce it, and remain preserved on main. Inspection found an uncontrolled `defaultValue={selected}` select without a committed-version key: a reused DOM control can retain its old selection. It is now keyed to committed selected, while an unsubmitted choice within the same version remains an ordinary native pending value. No effect tries to reset it after paint.

The existing dataset version heading is focusable and receives focus, without changing scroll, after a committed selectedKey change. This gives Back and inaccessible→readable navigation a local keyboard destination. Validation continues to focus the invalid metadata name; pending selector choices survive that unrelated rerender. No global shell focus policy is changed.

The existing browser harness now waits for the restored version heading and its focus before asserting the native selected value. A changed URL alone does not establish a committed React destination. The selected-value assertion remains mandatory; it is not replaced by a URL or heading assertion.

## Actual verification

Node24.22.3/pnpm10.33.3/Next15.5.29:

- `CI=true pnpm install --frozen-lockfile`: pass.
- `pnpm --filter @gefi/web test`: final250/250 pass, zero failed/skipped. Earlier250 execution is separate, not accumulated.
- `pnpm --filter @gefi/web build`: final pass, including TypeScript and framework lint.
- Scoped ESLint for both changed components: pass; `node --check scripts/dataset-versions-browser-check.mjs`: pass. Syntax checking does not execute its browser workflow.
- `git diff --check`: pass.

Production builds served in explicit demo mode: initial selector guard4266, final committed candidate4276. No owner API, real grant, raw dataset or personal profile data is used. The user explicitly authorized three isolated executions of this dataset harness on localhost4276; that authorization does not extend to other scripts.

Normal connected Chrome at measured1440/1024/390:

- Final9v2→current-v3→Back cycles,3perwidth: URL, heading and native selected value all identifyDS-0102@2. Every settled recovery focuses h-selected-version with a visible outline, and no document overflow. Immediate observations are retained separately from the committed-heading observations; the final comparison waits for both identity and focus.
- At each width, choosev2 without submitting while viewingv3, then trigger empty metadata-draft validation. Selector staysv2, displayed committed data staysv3, and focus remains on the name error. Only Open dataset version commits the pending choice.
- At each width, the synthetic inaccessible DS-0120v1 withholds task/terms and selects that exact foreign version. Open its readablev2 recovery; heading, native selector and focus agree, while current authorization remains Not evaluated. No grant is changed and no raw download is fabricated.
- At390, native Tab reaches the submit action with a visible2px outline and native Enter commits the selection; recovery focuses the version heading. Selection itself uses the browser connector's supported selectOption operation. Connector ArrowUp/Space probes did not change the select value, so a complete ArrowUp keyboard-only pass is NOT claimed. The saved keyboard observation states this limit.

Initial guard-only observations remain separate from final-history.json/final-permission-recovery.json/final-keyboard.json and final screenshots. The initial guard-only keyboard probe and later DOM selector mistake are not reported as product failures or acceptance successes.

## Remaining acceptance gates

The three explicitly authorized full harness runs completed successfully: **3/3 process exits 0, 15 observations each**, on isolated Chromium159.0.8154.6 / Playwright1.65.1 / macOS. Each executes the real Back selected-value assertion. These are three successful current-candidate runs, not a reproduction of the original Chromium158 failure or a guarantee against future flakiness. `headless-summary.json` records timestamps, versions and result digests; `headless/run-{1,2,3}/browser-results-127.0.0.1.json` retains the complete observations.

Initial execution found the matching headless browser absent. An already installed Chromium151 and then the matching Chromium159 both left macOS native select ArrowUp unchanged before reaching Back. Diagnostics showed focus still on SELECT; this did not establish application focus theft. The provisional hydration guard was removed. The final harness uses Playwright selectOption on macOS and records that method; other platforms retain ArrowUp. Native Tab, Enter submission, link activation, Back and final selected-value/focus assertions still execute. This accurately limits coverage of the native macOS option menu, as described in [Playwright maintainer issue28860](https://github.com/microsoft/playwright/issues/28860). Failed attempts and installation logs remain separate from the three qualifying runs.

Actual command, for N=1,2,3, from platform/apps/web:

```sh
PLAYWRIGHT_BROWSERS_PATH=/private/tmp/s03-playwright-1.65.1 WEB_TEST_URL=http://127.0.0.1:4276 WEB_TEST_EVIDENCE=docs/evidence/s03-dataset-history-2026-12-07/headless/run-N node scripts/dataset-versions-browser-check.mjs
```

The isolated official browser was installed with `pnpm exec playwright install chromium --only-shell` using that same browser-path variable. Final accepted production build passed. Final run1 screenshots are committed; repeated and failed-attempt screenshots are preserved outside the branch with exact paths/digests in retained-local-screenshots.json. All attempt JSON and command logs remain committed.

Merged #648 head `d1e67d202a9dff11e2279523d484cbe24980f41a` is verified at https://88a0d085.gefi-1ns.pages.dev. Normal connected Chrome1440/1024/390 passes actual Back URL/heading/select/focus agreement, pending-choice validation and inaccessible→readable recovery (12 recorded observations), without overflow. `hosted-merged-ui/` retains raw observations and screenshots. The residual follow-up changes only the harness and evidence; production UI is already merged. The integrated candidate `82b2f874600eb17b05aa5ca38f49bccf3c2f1dd3` includes main `4ee119d1bbc37951039f0024574829ce22c69842`: **268/268** web tests pass, production TypeScript/lint/build passes. These current integrated counts are separate from the earlier250-test candidate; they are not accumulated. Full#100 also still needs an accepted downloadable/raw-record fixture or endpoint and S01's HTTP current-use authorization contract. Compute-only metadata/aggregate terms and recorded permission cannot satisfy those gates. This patch preserves their unavailable/Not evaluated states and uses Refs, not Closes. #108 browser verification remains pending per the user's earlier instruction.
