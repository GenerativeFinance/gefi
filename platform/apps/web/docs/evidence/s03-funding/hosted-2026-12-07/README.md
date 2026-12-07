# Funding review consistency and recovery — #110, partial pending hosted readback

Preserves merged #616, including its four instrument views, original brief, fixtures and simulation classification. Claims on #57:7467894869,7467953078,7468026219,7468121905. Production changes are limited to funding-programme helper/tests and its own component; shared workbench/portfolio, backend, shared schemas, CI and styles are untouched. Integrated maina31bf03a; final tested source `931fb3a238f6f0e11bf39c5079bcecf49ce230be` on `codex/s03/110-hosted-acceptance`.

## Actual defects and corrections

|Reproduction|Correction|
|---|---|
|Exact hosted parenta9518b57 at https://d70d893d.gefi-1ns.pages.dev: BNT-0009 EUR-account mapping requested unrelated days-sales-outstanding work.|Request identifies the selected bounty and its own acceptance criteria.|
|The same hosted journey accepts a second change request despite visible One change request terms.|Existing fixed simulation policy allows one successful request. Further requests return not_now, preserve the submitted work and offer accept/reject/dispute recovery. Role refusals do not consume the allowance.|
|An actual duplicate-PLG-01 mutation reconciled arithmetically and still passed Every pledge is counted once.|That predicate now also requires unique pledge ids. It flags invalid input rather than silently deduplicating or changing totals.|
|After14 local steps, instrument switching reset accepted state/log to Draft/0.|The task pane stays mounted and is hidden/inaccessible in other instrument views; accepted state, claimant, filter and14-step log survive the round trip.|
|Empty-list Show all bounties removed its focused button and left BODY focus.|Explicit recovery returns focus to the permanent Show selector. Normal view entry does not steal focus.|

Before evidence is retained and source-qualified: `before-journey.json`, hosted screenshot, `before-duplicate-pledge-check.json`, and `before-pane-fix-*`. No new financial producer, payment or authorization capability is introduced.

## Final actual checks

Node24.22.3, pnpm10.33.3; Python3.9.6. From `platform` with the session pinned PATH:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 4186
```

Final219/219 web tests pass,0failures/skips; typecheck/lint/build pass. Lint retains the existing pages-entry anonymous-default-export warning. New regressions cover selected-task copy, successful-versus-refused change counts, immutability, preserved submissions, independent dispute recovery, duplicate pledge identities with equal/different amounts and unchanged valid totals. Earlier196-test/pre-main logs remain distinct and are not added to the final count. Impeccable context was loaded once, retaining the incumbent DESIGN.md; its one mechanical detector run returned[] (`design-detector.json`). That is not full visual or accessibility certification.

Normal connected Chrome, version not exposed by these controls; no headless/browser script execution. Exact parent Pages source/stage was checked through the connected provider. Public landing→Home→Funding was traversed there and locally; final-source checks ran at localhost4186 in demo mode, not against an owner API. The owned server was stopped, owned tabs closed and viewport reset. No grants, admissions, actual contributions, messages, escrow or payments were changed.

At each measured1440×900,1024×900 and390×900:

- Fourteen native-Enter actions: wrong-role posting refused; sponsor posts; ineligible claim refused; eligible claimant claims; unreachable submission fails and preserves claim; reachable submission; self-acceptance refused; task-specific change request; resubmission; second request refused; rejection; claimant dispute; original reviewer refused; different reviewer accepts. All42 expected outcomes match; each result receives focus. Payment stays unavailable and nothing is escrowed or paid.
- Instrument round trip retains Accepted/claimant/all14 log entries. Hidden simulation controls are absent from the accessible investment view. Investment has0 contribution buttons/undefined terms; licence revenue and payouts are planned.
- Disputed filter is empty while platform remains5 bounties/3 live/USD9,000.00 demo pledges. Show all restores the list and focuses fp-filter with a visible2px solid focus ring.
- Sponsorship FND-0003 shows targetUSD30,000.00, committedUSD12,500.00, availableUSD0.00, paidUSD0.00; PLG-04/USD7,500.00 without agreement is excluded. All four fixture checks hold. Phone tables stack with readable per-cell labels; amounts retain USD and sample definitions.
- Invalid budget plus empty rights names both fields, preserves other work and focuses the error summary; its rights link focuses brief-rights. Exact requestedUSD4,000.50/.51/.52 is reviewed and retained respectively as LOCAL-DRAFT-1/2/3 in PRJ-014; editing focuses brief-instrument. Re-retaining the same scope/content identifies the existing draft. Visibility remains only this tab, not sent to members/reviewer/GeFi.
- No page overflow or console errors. Readable source-coordinate JPEGs cover all three widths; final retained-brief screenshots show the last LOCAL-DRAFT-3/USD4,000.52 state resized at each width. Individual per-width amounts and states remain in JSON.

`candidate-actions.json` records42 complete expected/observed actions. `candidate-observations.json` records39 complete states; `candidate-view-checks.json` and `candidate-brief-checks.json` preserve controls/focus, amounts and scoped receipts. The14-step logs are separate text artifacts. Seven initial1719px diagnostic actions are explicitly retained only in before-pane-fix evidence, not counted as requested-width acceptance. A lost temporary tab handle was recovered by creating a fresh owned tab; no stale tab is treated as evidence.

## Independent checks and provenance

From `platform/apps/web`:

```sh
node --import ./scripts/ts-extension-hook.mjs docs/evidence/s03-funding/hosted-2026-12-07/observe-fixtures.mjs > docs/evidence/s03-funding/hosted-2026-12-07/fixture-observations.json
python3 docs/evidence/s03-funding/hosted-2026-12-07/verify_funding.py
```

Python derives expected amounts from documented input records independently of the helper's derived outputs. Exact committed share is5/12, with42% rounded display; target3,000,000cents, committed1,250,000, excluded750,000, collected/available/paid0. It checks every bounty-filter total, duplicate identity refusal, rendered amounts,42 action outcomes/focus, change-request identity/limit, instrument continuity, private brief recovery/idempotence and geometry. **197 assertions,0mismatches**; full expected/observed inputs/outputs and source digest are retained in `fixture-observations.json` and `independent-verification.json`. This rechecks saved browser observations and fixed synthetic fixture arithmetic, not a new live financial model or registered experiment.

## Original acceptance and remaining gate

|Original #110 criterion|Candidate evidence|
|---|---|
|Separate four instruments|Actual keyboard view switches at all widths.|
|Specify sponsor/deliverables/eligibility/milestones/evaluation/rights/deadlines/disputes|BNT-0009 terms, labelled model/run artifact fixture, FND-0003 milestones and original reviewed brief are visible; full actual logs retained.|
|Define/derive target/committed/available/paid|Independent input arithmetic plus exact visible values and invalid-duplicate mutation.|
|Keep undefined investment/escrow/payments/payouts planned|No investment action; planned/unavailable messages and0 fixture cash; no positive payment receipt.|
|Sponsor→contributor→reviewer/change request/simulated outcome|Actual14-step path at every width, including independent dispute decision.|
|1440/1024/390 semantic controls/keyboard/focus/table alternatives|Native controls and visible recovery focus; captioned tables/phone labels; screenshots and geometry.|
|Meaningful success and recovery, accurate execution attribution|42 exact outcomes, private-brief errors/recovery and explicit hosted-parent/local-final split.|
|No fabricated verification/compliance/payments/live receipts|Simulation/draft labels remain; current user authorization is not changed by Act as; accepted is a fixture outcome and never payment approval.|

The original issue expressly permits design/labeled prototype work before production services exist. Missing production funding services are documented boundaries, not invented blockers to those prototype criteria. Real persistence/authorization, verified artifact access/model/data/run evidence binding, business-day enforcement, award/collection/escrow/refund/payment remain unavailable and unclaimed. No source label is a verified execution receipt. Native screen-reader output, zoom, other browsers/locales and offline networking were not executed.

**#110 remains open.** All original prototype criteria are mapped and locally exercised, but the corrected revision still needs its own successful Pages source match and route readback, hosted checks/merge, then integrated main and issue-state verification. This PR uses Refs #110/#94/#96 while those gates remain. Parent previewa9518b57 is a reproduced failing baseline, not final-source acceptance. Report #622 independently remains Draft/browser-pending per explicit user choice; no report fallback runs here.
