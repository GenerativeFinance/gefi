# G09 · Funding and learning decisions

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G09`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #110 #111 #25 #94 #95 #96 #98 #101 #104 #106 #107 #109 #112 #17 #994 #1140

## Journey

1. Choose an instrument — `G09-S01`
2. Write and keep a brief — `G09-S02`
3. See your requests and pledges — `G09-S03`
4. Read a sponsorship and its pledges — `G09-S04`
5. Find a bounty — `G09-S05`
6. Claim it and attach evidence — `G09-S06`
7. Review, change request, dispute — `G09-S07`
8. Held: collecting contributions — `G09-S08`
9. Held: award and payout — `G09-S09`
10. Held: investing in a model or bot — `G09-S10`
11. Learn a supported task — `G09-S11`
12. Follow a path and resume — `G09-S12`
13. Held: assessments and certificates — `G09-S13`
14. Held: groups and moderation — `G09-S14`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G09-S01 | `/funding` | Reuse + new state | Funding & bounties | 5 |
| G09-S02 | `/funding` | Reuse + new state | Prepare a funding brief | 8 |
| G09-S03 | `/funding/requests (proposed)` | New screen | Your requests and pledges | 8 |
| G09-S04 | `/funding` | Reuse + new state | FND-0003 · Open runway templates | 8 |
| G09-S05 | `/funding` | Reuse + new state | Bounties on Atlas Runway Plan | 6 |
| G09-S06 | `/funding` | Reuse + new state | Simulated journey · BNT-0007 Receivables-lag step for the cash-flow template | 10 |
| G09-S07 | `/funding` | Reuse + new state | Review the submission · BNT-0007 | 12 |
| G09-S08 | `/funding/collection (proposed · held)` | Gated decision concept | Collecting contributions | 4 |
| G09-S09 | `/funding/payouts (proposed · held)` | Gated decision concept | Awards and payouts | 4 |
| G09-S10 | `/funding/investment (proposed · held)` | Gated decision concept | Investing in a model or bot | 4 |
| G09-S11 | `/learn` | Reuse + new state | Learn a supported task | 8 |
| G09-S12 | `/learn/paths (proposed)` | New screen | Learning paths | 10 |
| G09-S13 | `/learn/certificates (proposed · held)` | Gated decision concept | Assessments and certificates | 4 |
| G09-S14 | `/learn (section “Discuss the evidence”) · /community/groups (proposed · held)` | Gated decision concept | Discuss the evidence · labelled examples | 6 |

### G09-S01 · Funding & bounties

- **Route:** `/funding`
- **Kind:** Reuse + new state
- **Issues:** #110 #94 #107
- **Lede:** Choose what kind of funding you mean before you ask for it. Sponsorship and bounties pay for work; they are not investments and promise no return. No money moves here.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S01.demo` | Demo data | You are looking at demo records — One sponsorship and five bounties are examples for Atlas Runway Plan. Three of the four demo pledges have a draft agreement. Nothing has been collected, awarded or paid. | Prepare a funding brief → `G09-S02` |
| `G09-S01.nomember` | Not a member | You are not a member of this project — Funding for Atlas Runway Plan is visible to its members. You are signed in, but PRJ-014 is not among your projects, so its sponsorship and bounties are not shown. | Open the guides → `G09-S11` |
| `G09-S01.empty` | Nothing yet | This project has no sponsorship and no bounties — Nobody has posted a bounty or opened a sponsorship for this project. That is different from “unavailable”: the list loaded and it is empty. | Prepare a funding brief → `G09-S02` |
| `G09-S01.offline` | Offline | You are offline — The instrument descriptions and the demo records already on this page stay readable. Nothing here was waiting to be sent, so nothing is lost. | Prepare a funding brief → `G09-S02` |
| `G09-S01.unavailable` | Totals unavailable | Totals could not be read — The sponsorship and bounty records did not load, so no totals are shown. The page does not show 0, because zero would be a statement about the records. | Try again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Committed | Sum of pledges whose agreement is “draft”: 5,000.00 + 5,000.00 + 2,500.00 = 12,500.00. Not collected | USD · 2 decimals · funding-programme.ts sponsorshipAmounts |
| Target | Sum of the 3 milestone budgets: 3 × 10,000.00 = 30,000.00 | USD · 2 decimals · FND-0003 fixture |
| Committed share | round(Committed ÷ Target × 100) = round(41.67) = 42 | % · integer |
| Bounties open, claimed or in review | Count of bounties with status open, claimed, submitted or changes_requested: BNT-0007, BNT-0008, BNT-0009 = 3 | count · bountyTotals liveCount |
| Demo pledges on live bounties | 4,000.00 + 3,000.00 + 2,000.00 = 9,000.00. None is escrowed | USD · 2 decimals · bountyTotals livePledgedCents |
| Available / Paid | Available = collected − paid = 0.00 − 0.00; Paid = 0.00. Collected and paid cents in the fixture are both 0 because collection and payout are not implemented. Shown as USD 0.00 with that reason, as the page does today. “Collected” itself is not a figure on the current page and reads “Not available” on G09-S08 | USD · derived zero with reason · sponsorshipAmounts · see meta decision on “Unavailable” wording |
| Demo date | The simulation’s fixed today, 1 Dec 2026 (DEMO_TODAY). Deadlines are compared with it | date · funding-programme.ts |

#### Keyboard and focus

- Focus lands on the heading “Funding & bounties”. Tab order: outcome tiles (not focusable) → the four instrument cards in order, each ending in its one action → the subject table region (focusable, named “What do you want funded?”) → row actions → the word ledger region → state action.
- Enter or Space activates a card or row action; focus then lands on the heading of the opened screen. Back returns focus to the heading here.
- Licence revenue is the one card with no button: its reason “Planned. Nothing to open yet.” is plain text in reading order, so nothing focusable is disabled. The Investment product card keeps its one action, “Read what is needed first”, which opens the held investment page.
- A failed load is announced once with role alert; “Try again” keeps focus on itself and announces the result with role status.

#### Narrow widths (390 / 320)

- 390: tiles stack 2 × 2 then cards one per row; the subject table becomes one card per row with the action full width (44 px); the word ledger scrolls sideways inside its own named region with the first column kept visible.
- 320: tiles one per row; amounts never break inside a number; “USD 12,500.00 committed” wraps after the amount.
- 200% zoom: one column; no sideways page scroll; ledger region keeps its own scroll.
- Smallest text 12 px; every action at least 44 px high.

#### Reuse

- /funding · funding-programme.tsx “Funding instruments” (INSTRUMENT_VIEWS) — The four instruments with “What it pays for”, “What it is not”, “Not available here”, quoted word for word. The source status labels “Demo fixtures” and “Demo fixtures and a simulated journey” are shown as “Demo data” and “Demo data and a simulated journey” — A subject-first table that routes the three historical pathways (model, bot, bounty) to an instrument and an owner
- /funding static reference · “No money moves here. Payments, escrow, awards, refunds and payouts aren’t implemented.” — The statement and the instrument order — The eight-word ledger that separates draft, pledge, committed, collected, review outcome, award and payment
- B7 marketplace/portfolio/funding board · CommitPointSummary — The pattern of naming the commit point and its authority — Applied to the three held money functions (G09-S08 to G09-S10)
- /funding page heading “Prepare a funding brief” — Stays the page h1 in the product; this artboard shows the section the breadcrumb names “Funding & bounties” — No route change

#### Notes

■ OBSERVED in source eace4cf7: instruments, wording, FND-0003 and bounty totals; the audit read /funding signed out (“funding brief with unavailable award/payment”). ○ PROPOSED: subject table and word ledger. △ PROPOSED FIXTURE: not-a-member, empty project PRJ-021 and totals-unavailable states (signed-in paths were not exercised). Original 12 Investor/funding-hub: the three pathways are grouped by instrument and ownership; its example totals conflicted with the detail screens and are not reused. Original 07 Investor/bot-funding: a bot is only the subject of a development brief. Implementation child, if accepted: #110.

### G09-S02 · Prepare a funding brief

- **Route:** `/funding`
- **Kind:** Reuse + new state
- **Issues:** #110 #96
- **Lede:** Write, review and retain a bounty or sponsorship brief for this project before asking anyone to fund it. A requested amount is a request, not committed or available money.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S02.edit` | Edit | Edit the brief — Describe a task bounty or research sponsorship for this project: what is requested, who reviews the result and which rights it covers. Submitting, awarding and paying are unavailable. | Review the brief |
| `G09-S02.invalid` | Problems | 2 problems to fix before review — Requested amount (USD): Enter an amount in US dollars above 0 and at most 1,000,000,000, for example 4000 or 4,000.50. Ownership and rights: Describe ownership and rights. Everything else you entered is kept. | Back to editing |
| `G09-S02.review` | Review | Review the brief — Type of funding: Task bounty. Requested amount (USD): USD 4,000.00. What will be delivered: Receivables-lag step for the cash-flow template, with unit tests. Who reviews the deliverable: Model owner for MDL-0007. Check each line, then keep the brief or return to editing. | Retain this reviewed brief |
| `G09-S02.retained` | Retained | Retained in this tab — PRJ-014 · Task bounty · USD 4,000.00, reviewed and kept in this tab. Nothing was submitted, awarded or paid. It is not sent to GeFi or shown to PRJ-014 members or the reviewer you named, and disappears when you refresh or close the tab. | Your requests and pledges → `G09-S03` |
| `G09-S02.duplicate` | Already retained | Already retained — PRJ-014 · Task bounty · USD 4,000.00: the same project, amount and content as the brief you kept a moment ago. No duplicate was added. | Edit this brief again |
| `G09-S02.full` | Not retained | Not retained: this tab already holds 100 drafts — Export or finish the drafts you need, then refresh to clear them before retaining another brief. Your reviewed text is still on this page. | Return to editing |
| `G09-S02.lost` | After a refresh | Retained briefs for PRJ-014: none — This tab was refreshed, so the briefs it held are gone. They were never sent anywhere, so there is nothing to recover from GeFi. | Start a new brief |
| `G09-S02.offline` | Offline | You are offline — Editing, review and retaining all work without a connection, because the brief never leaves this tab. | Review the brief |

#### Fields

| Field | Detail |
|---|---|
| instrument | Type of funding · Choose a task bounty or a research sponsorship. · Task bounty · ^.+$ |
| subject | What the work is about · Choose what the work is about. · A model · ^.+$ |
| amount | Requested amount (USD) · Enter an amount in US dollars above 0 and at most 1,000,000,000, for example 4000 or 4,000.50. · 4000 · ^(?=[^.]*[1-9]\|.*\.\d*[1-9])(?:(?:\d{1,3}(?:,\d{3}){0,2}\|\d{1,9})(?:\.\d{1,2})?\|(?:1,000,000,000\|1000000000)(?:\.0{1,2})?)$ |
| deliverable | What will be delivered · Describe what will be delivered. · Receivables-lag step for the cash-flow template, with unit tests · ^(?=.*\S).{1,1000}$ |
| evidence | Evidence of delivery · Describe evidence of delivery. · Re-running RUN-2291 inputs reproduces lag-adjusted closing cash within USD 1 · ^(?=.*\S).{1,1000}$ |
| milestone | Milestone and deadline · Describe milestone and deadline. · Draft module by 15 Dec 2026 · ^(?=.*\S).{1,1000}$ |
| rights | Ownership and rights · Describe ownership and rights. · Contributor licenses the code under Apache-2.0; Northwind keeps its data · ^(?=.*\S).{1,1000}$ |
| reviewer | Who reviews the deliverable · Describe who reviews the deliverable. · Model owner for MDL-0007 · ^(?=.*\S).{1,1000}$ |
| dispute | Changes and disputes · Describe changes and disputes. · One change request, then a second reviewer within 5 business days · ^(?=.*\S).{1,1000}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Step | Position in the three source steps: 1 Edit the brief, 2 Review it, 3 Retain the reviewed brief. Shown as “n of 3 · step name” | integer of 3 · funding-brief.tsx step list |
| Who can see it | Always “Only you, in this browser tab” for a local brief; it changes only when a directory returns a posted request ID (G09-S03, proposed) | text · funding-brief.tsx “Who can see this brief” |
| Submitting, awarding, paying | Fixed text “Unavailable”: no funding service or authorization exists for these actions | status · source statement |
| Requested amount (USD) | Text matching 4000, 4,000 or 4,000.50, stored as integer cents: 4000 → 400,000 cents, shown as USD 4,000.00. Must be above 0 and at most 1,000,000,000 | USD · 2 decimals · funding-brief.ts parseUsdCents, formatUsdCents |
| Text fields | Trimmed; required; at most 1,000 characters each | text · funding-brief.ts TEXT_LIMIT |
| Type of funding | Task bounty or Research sponsorship. Neither is an investment | choice · funding-brief.ts INSTRUMENTS |
| What the work is about | Model, paper bot or strategy code, dataset mapping or test, or something else. A label on the brief; it does not change the instrument | choice · ○ proposed field |
| Retained | Kept in this tab’s memory as a local draft of kind “funding” scoped to PRJ-014. Not submitted, not visible to anyone else, cleared by a refresh | status · LocalDraft |
| Duplicate | Same project, amount and content as an existing retained brief: no second copy is added | rule · draftSignature |
| Draft limit | 100 drafts per tab across all kinds; the 101st is refused with the message quoted | count · source limit |

#### Keyboard and focus

- Focus lands on the heading. Tab order follows form order: Type of funding → What the work is about → Requested amount → the six text fields → “Review the brief”.
- Submitting with errors moves focus to the error summary (role alert, heading “2 problems to fix before review”); each summary link moves focus to its field; each field is described by its hint and its error.
- On Review, focus lands on “Review the brief”; each line has a “Change …” link that returns focus to that field. On Retained, focus lands on the receipt (role status).
- Selects open with Space or Alt+Down, choose with arrows and Enter; Escape closes the list and keeps the old value.
- No dialog is used; nothing is announced as sent.

#### Narrow widths (390 / 320)

- 390: one field per row, labels above fields, hints below; the step list becomes “Step 1 of 3 · Edit the brief”; primary button full width, 44 px.
- 320: long values wrap inside the review list (overflow-wrap anywhere); the amount stays on one line.
- 200% zoom: one column; the error summary stays above the first field and is not sticky.
- Smallest text 12 px.

#### Reuse

- /funding · funding-brief.tsx “PRJ-014 · Atlas Runway Plan · funding brief” — The three steps “Edit the brief”, “Review it”, “Retain the reviewed brief”; all eight fields with their labels, hints and messages; the receipt and duplicate wording; “Who can see this brief” — One optional field, “What the work is about”, so a bot or model can be named as the subject of a development brief
- funding-brief.ts briefErrors, parseUsdCents — Validation and the exact error sentences — Nothing
- B8 · LocalDraftCard — The local draft pattern and its “kept in this tab” label — The after-refresh state written out with the count 0
- Issue #110 comment 7411939976 (4 Dec 2026) — The case “empty rights field and invalid budget” — Shown as the Problems state

#### Notes

■ OBSERVED in source eace4cf7: the whole edit → review → retain flow, messages and limits (hosted evidence in docs/evidence/s03-funding; #110 comment 7468854099 reports 1440, 1024 and 390 checks by the implementer, not by this audit). ○ PROPOSED: the subject field. Original 07 Investor/bot-funding “Create Funding Request” and Original 01 Investor/ai-model-funding “Request Funding”: carried forward as this brief; target, minimum contribution, backers and expected ROI are not carried forward. Implementation child for posting a brief: #110.

### G09-S03 · Your requests and pledges

- **Route:** `/funding/requests (proposed)`
- **Kind:** New screen
- **Issues:** #110 #109 #17
- **Lede:** Everything you have asked for or offered on this project, with the state each one is really in. A brief kept in this tab is not a posted request, and a pledge is not a payment.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S03.local` | In this tab | 3 briefs in this tab. Refreshing clears them. — Your briefs are kept in this browser tab only. Nobody else can see them and they have not been posted. Your one pledge is a demo pledge with a draft agreement; nothing has been collected. | Open FND-0003 → `G09-S04` |
| `G09-S03.nomatch` | No match | No funding requests match — Nothing matches “derivatives”. 3 briefs exist outside this search. This is an empty search, not an empty list. | Show all requests |
| `G09-S03.none` | None yet | No briefs yet — You have no briefs in this tab. A brief appears here once you review and retain it. Your demo pledge PLG-01 is listed under My pledges. | Prepare a funding brief → `G09-S02` |
| `G09-S03.unavailable` | Directory unavailable | Requests from others are unavailable — There is no request directory to read, so requests from other people cannot be listed. This does not mean there are none. Your own briefs above are unaffected. | Back to your briefs |
| `G09-S03.pending` | Posting · not confirmed | Posting requested · not yet confirmed — You asked to post “Receivables-lag step for the cash-flow template” to PRJ-014 at 10 Dec 2026 10:14 UTC. No request ID has come back yet, so it is still only a brief in this tab. | Check again |
| `G09-S03.posted` | Posted · read back | Posted as REQ-0012 — The directory returned REQ-0012 at 10 Dec 2026 10:14 UTC, owner Ana Ribeiro, visible to members of PRJ-014. Read back: Task bounty · USD 4,000.00 · same eight fields as your reviewed brief. Posting collected nothing and committed nobody. | Read the sponsorship example → `G09-S04` |
| `G09-S03.refused` | Posting refused | Not posted · you cannot post for this project — Only the project owner can post a funding request for PRJ-014. Your brief is unchanged and still in this tab. Nothing became visible to anyone. | Back to your briefs |
| `G09-S03.offline` | Offline | You are offline — Your briefs are still here because they live in this tab. Posting is paused; nothing was queued on your behalf. | Back to your briefs |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Requested in drafts | Sum of requested amounts of the briefs in this tab: 4,000.00 + 10,000.00 + 3,000.00 = 17,000.00. A request, never a balance | USD · 2 decimals · △ proposed fixture rows |
| Draft · kept in this tab | Reviewed and retained locally (G09-S02). Not posted; cleared by a refresh | status · LocalDraft |
| Posted | A directory service returned a request ID, owner, time and a readback equal to the reviewed brief | status · needs acknowledgement · △ proposed |
| Your pledges | Pledges whose sponsor is your organization: PLG-01, USD 5,000.00, draft agreement | count and USD · funding-programme.ts SPONSORSHIP.pledges |
| Collected | Money a payment provider has received for this pledge. No provider is connected, so it reads “Not available”, as on G09-S08; it is not shown as 0.00 | status · text · held |
| Unavailable (directory) | No service to read. Different from “None yet” (the list loaded and is empty) and from “No match” (a search hid rows) | status · text |
| REQ-0012 | Example request ID in the form a directory would return | identifier · △ proposed fixture |

#### Keyboard and focus

- Focus lands on the heading. Tab order: search field → result count (role status, announced after typing stops) → My requests region → row actions → My pledges region → Browse region → state action.
- Typing filters rows; the count announces “0 of 3 requests” and focus stays in the field. “Show all requests” clears the search and returns focus to the field.
- Posting (when it exists) announces “Posting requested · not yet confirmed” with role status; the confirmation moves focus to the request ID, which has a “Copy ID” button announced as “Copied REQ-0012”.
- A refusal is announced with role alert and focus moves to its heading; the brief row is unchanged.
- Escape in the search field clears the text, restores “3 of 3 requests” and keeps focus in the field. No dialog is used on this page.

#### Narrow widths (390 / 320)

- 390: tiles 2 × 2; each request becomes a card: title, type · subject, amount, state, then “Open brief” full width; My pledges becomes one card; the search field is the first control and the first request is visible in the first viewport.
- 320: tiles one per row; state text wraps under the amount.
- 200% zoom: cards layout; the three tables keep their headings as visible labels on each card.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · funding-brief.tsx “Retained briefs for PRJ-014” — The list of retained briefs with “None yet. A brief appears here once you review and retain it.” and the count line “… in this tab. Refreshing clears them.” — A page of its own that puts requests and pledges side by side, with search and the three distinct empty states
- /funding · funding-programme.tsx “Demo pledges” — PLG-01 row and “Draft agreement · counted as committed” — Filter to the signed-in sponsor’s pledges
- /funding · BountyList empty filter “This is an empty filter, not an empty platform.” — The empty-filter wording pattern — Applied to request search
- B6 review/governance board · ScrollableLedger; B8 · LocalDraftCard — Ledger region and local draft labels — Posting pending, posted with readback, and refused states (all proposed)

#### Notes

○ PROPOSED screen. ■ OBSERVED in source: the retained-brief list, PLG-01 and the empty-filter wording. △ PROPOSED FIXTURE: the three brief rows (sum 17,000.00), REQ-0012 and every posting state; no directory exists and signed-in paths were not exercised. Original 01 Investor/ai-model-funding (tabs Browse Projects, My Requests, My Funding; browse state with zero matching requests), Original 07 Investor/bot-funding (My Contributions, My Requests) and Original 08 Investor/bounty-funding (My Requests, My Funding): the personal views are carried forward; funder counts, totals and ROI are not. Whether a persistent directory and sponsor history are needed is a meta decision. Implementation child: #110.

### G09-S04 · FND-0003 · Open runway templates

- **Route:** `/funding`
- **Kind:** Reuse + new state
- **Issues:** #110 #96
- **Lede:** A research sponsorship for three template families. Read what has been pledged, what counts as committed and why nothing is available or paid. You can draft a pledge; it stays in this tab.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S04.demo` | Demo pledges | USD 12,500.00 committed. Nothing collected. — Three demo pledges with a draft agreement make up the committed amount. Not counted: PLG-04 Atlas Ventures (demo), USD 7,500.00, because it has no agreement. Collection and payouts are not implemented, so Available and Paid are USD 0.00. | Why nothing is collected → `G09-S08` |
| `G09-S04.refused` | Pledge refused | Not kept · this would exceed the target — A pledge of USD 20,000.00 would bring committed to USD 32,500.00, above the USD 30,000.00 target. The most that can still be committed is USD 17,500.00. Your other entries are kept and no total changed. | Back to the pledge |
| `G09-S04.draftpledge` | Draft pledge | Draft pledge kept in this tab — USD 2,500.00 from Northwind Analytics (demo) with a draft agreement. If it were recorded, committed would be USD 15,000.00 (50% of target). It has not been recorded: only you can see it and the totals above are unchanged. | See your pledges → `G09-S03` |
| `G09-S04.recorded` | Recorded · read back | Pledge recorded as PLG-05 — The pledge service returned PLG-05 at 10 Dec 2026 10:22 UTC: Northwind Analytics (demo), USD 2,500.00, draft agreement. Committed now reads USD 15,000.00 (50% of target) from 4 counted pledges. Recording a pledge collected nothing: Available is still USD 0.00. | Why nothing is collected → `G09-S08` |
| `G09-S04.withdrawn` | Pledge withdrawn | PLG-05 withdrawn — You withdrew PLG-05 at 10 Dec 2026 11:05 UTC (confirmation WDR-0005). Committed is back to USD 12,500.00 (42% of target). No money had been collected, so there is nothing to refund. | Back to the sponsorship |
| `G09-S04.delivered` | Milestone delivered | M1 delivered · payout unavailable — M1 DCF template was delivered on 18 Nov 2026. A delivered milestone is not a paid milestone: no payout exists, so its USD 10,000.00 budget stays a budget. | What a payout would need → `G09-S09` |
| `G09-S04.denied` | No access | You cannot open this sponsorship — FND-0003 belongs to PRJ-014 and you are not a member of that project. Its amounts and pledges are not shown. | Back to funding → `G09-S01` |
| `G09-S04.offline` | Offline | You are offline — The amounts on this page are the demo records already loaded. A draft pledge can still be kept in this tab. | Back to the sponsorship |

#### Fields

| Field | Detail |
|---|---|
| sponsor | Pledging as · Choose who is pledging. · Northwind Analytics (demo) · ^.+$ |
| pamount | Pledge amount (USD) · Enter an amount above 0 and at most USD 17,500.00, the amount still uncommitted, for example 2500 or 2,500.00. · 2500 · ^(?=[^.]*[1-9]\|.*\.\d*[1-9])(?:(?:\d{1,4}\|[1-9],\d{3}\|1[0-6],?\d{3}\|17,?[0-4]\d{2})(?:\.\d{1,2})?\|17,?500(?:\.0{1,2})?)$ |
| agreement | Agreement · Choose the agreement state. · Draft agreement · ^.+$ |

#### Chart → table

FND-0003 amounts by stage (USD, As at 1 Dec 2026 (demo date)). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Target | Sum of the 3 milestone budgets: 10,000.00 × 3 = 30,000.00 | USD · 2 decimals · sponsorshipAmounts “Sum of the 3 milestone budgets.” |
| All pledges | 5,000.00 + 5,000.00 + 2,500.00 + 7,500.00 = 20,000.00 (4 pledges) | USD · 2 decimals · fixture rows |
| Committed | Pledges with a draft agreement: 5,000.00 + 5,000.00 + 2,500.00 = 12,500.00. “3 demo pledges with a draft agreement. Not collected.” | USD · 2 decimals · source definition |
| Not counted | Pledges with no agreement: PLG-04 = 7,500.00. Check: 12,500.00 + 7,500.00 = 20,000.00 | USD · 2 decimals · source identity “Every pledge is counted once” |
| Committed share | round(12,500 ÷ 30,000 × 100) = round(41.67) = 42 | % · integer |
| Available | Collected − Paid = 0.00 − 0.00 = 0.00. “Collected and not yet paid out. Collection is not implemented.” | USD · derived zero with reason |
| Paid | 0.00. “Paid out against delivered milestones. Payouts are not implemented.” | USD · derived zero with reason |
| Still uncommitted | Target − Committed = 30,000.00 − 12,500.00 = 17,500.00; the largest pledge that keeps “Committed does not exceed target” | USD · 2 decimals |
| Preview with a 2,500.00 draft pledge | 12,500.00 + 2,500.00 = 15,000.00; 15,000 ÷ 30,000 = 50% | USD and % · △ proposed fixture PLG-05 |
| Refusal example | 12,500.00 + 20,000.00 = 32,500.00 > 30,000.00 | USD · rule from source check |
| Delivered · payout unavailable | Milestone state “delivered” with no payout service; never shown as paid | status · source label |

#### Keyboard and focus

- Focus lands on the heading. Tab order: milestone cards (read only) → Demo pledges region → Terms region → chart region → “Exact values table” toggle (Enter or Space; announces expanded or collapsed) → pledge form (Pledging as → amount → agreement → “Keep a draft pledge”) → state action.
- The chart is described by its note; bars are not focusable; the exact table carries the same five values.
- A refused pledge moves focus to the error summary (role alert); the amount field is described by “at most USD 17,500.00”; other entries are kept.
- Keeping a draft announces “Draft pledge kept in this tab. The totals above did not change.” with role status; focus stays on the button.
- No dialog is used: the draft pledge is kept without confirmation because nothing is recorded. Escape does nothing on this page; Back returns focus to the heading of the screen that opened it.

#### Narrow widths (390 / 320)

- 390: tiles 2 × 2; the chart keeps five bars with labels under them and values above; “Exact values table” toggle sits directly under the chart; pledge, milestone and terms tables become cards; the form is one field per row.
- 320: chart labels wrap to two lines (“All / pledges”); amounts never break inside a number.
- 200% zoom: chart region scrolls inside itself if needed; the exact table is the recommended reading.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · funding-programme.tsx SponsorshipView “FND-0003 · Open runway templates” — Owner, use of funds, reporting, refunds, “Expected return · None. Sponsorship is not an investment.”, the amounts table with definitions, the “Milestones” and “Demo pledges” tables, the four identity checks — A stage chart with its exact-values table, and a draft pledge form with preview and refusal
- funding-programme.ts sponsorshipAmounts — All four amounts, the 42% share and the excluded pledge — The “still uncommitted” limit derived from the existing check “Committed does not exceed target”
- B7 · CommitPointSummary; B8 · LocalDraftCard — Commit-point wording and local draft label — Recorded and withdrawn pledge states with acknowledgement IDs (proposed)
- #110 comment 7468355326 “duplicate-pledge check false pass” (corrected) — The rule that every pledge is counted once — No change

#### Notes

■ OBSERVED in source eace4cf7: every amount, pledge, milestone, term and definition. ○ PROPOSED: stage chart, draft pledge form, the 17,500.00 limit. △ PROPOSED FIXTURE: PLG-05, WDR-0005, recorded, withdrawn and no-access states (no pledge service exists; signed-in paths not exercised). Original 01 Investor/ai-model-funding: R&D sponsorship and milestones are reused; “earn returns” is not carried forward. Original 12 Investor/funding-hub: a draft and a collected contribution keep separate statuses. Implementation child for durable pledges: #110. Milestones are shown as cards so the No access state can hide them with the tiles, chart and pledge table. Prototype limit: the terms ledger and the draft pledge form cannot be hidden per state; in the product neither loads for a non-member.

### G09-S05 · Bounties on Atlas Runway Plan

- **Route:** `/funding`
- **Kind:** Reuse + new state
- **Issues:** #110 #96
- **Lede:** Each bounty is a fixed reward for one defined deliverable that passes review. Filter the list, read the terms, and follow the simulated journey for BNT-0007 from claim to review. Rewards are demo pledges; none is escrowed.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S05.all` | All bounties | Showing 5 of 5 — Platform: 5 bounties. 3 are open, claimed or in review, with USD 9,000.00 in demo pledges. None is escrowed. One is open for claims: BNT-0009. | Try the simulated journey · BNT-0007 → `G09-S06` |
| `G09-S05.nomatch` | Empty filter | No bounty matches “Disputed” — 5 bounties exist outside this filter. This is an empty filter, not an empty platform. The platform line still reads 5 bounties, 3 open, claimed or in review. | Show all bounties |
| `G09-S05.ineligible` | Not eligible | You are not eligible to claim these bounties — Every bounty here is for members of Northwind Analytics only. You can read the terms, but “Claim it” will be refused for you. | See the refusal in the simulated journey → `G09-S06` |
| `G09-S05.closed` | Closed only | Showing 2 of 5 · Closed — BNT-0004 closed unclaimed on 1 Nov 2026. BNT-0005: the sponsor withdrew it before any claim; reason recorded. No money was involved in either. | Show all bounties |
| `G09-S05.claimedother` | Claimed by another | BNT-0008 is claimed — Exclusively claimed by another contributor, Priya Nair (demo). It reopens if the claim lapses on 15 Dec. | Show all bounties |
| `G09-S05.offline` | Offline | You are offline — The five demo bounties already on this page stay readable and filterable. The simulated journey also works offline because it runs in this tab. | Show all bounties |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Showing | Rows left after the status filter and the text search ÷ platform count, as “Showing n of 5 · filter name” | count · BountyList |
| Escrowed | Number of bounties whose reward is held by a provider: always “None”, because escrow is not implemented. Not a zero amount | status · text · held (see G09-S08) |
| Platform count | All bounties regardless of filter: 5. “Platform totals are always over every bounty; the filter only narrows the list.” | count · bountyTotals platformCount |
| Open, claimed or in review | Statuses open, claimed, submitted, changes_requested: BNT-0007, BNT-0008, BNT-0009 = 3 | count · liveCount |
| Demo pledges (live) | 4,000.00 + 3,000.00 + 2,000.00 = 9,000.00 | USD · 2 decimals · livePledgedCents |
| All rewards | 2,500.00 + 1,500.00 + 4,000.00 + 3,000.00 + 2,000.00 = 13,000.00 = live 9,000.00 + closed 4,000.00 | USD · 2 decimals · check |
| Filter counts | All 5 · Open for claims 1 · Claimed or in review 2 · Closed 2 · Disputed 0. Open + active + closed + disputed = 1 + 2 + 2 + 0 = 5 | count · BOUNTY_FILTERS |
| Reward (demo pledge) | The bounty budget in integer cents, pledged by the sponsor in the demo. Not escrowed, not awarded, not paid | USD · 2 decimals |
| Deadline | Calendar date; a claim after it is refused. Compared with the demo date 1 Dec 2026 | date · d Mon yyyy |
| Status | One of: Draft · not posted, Open for claims, Claimed, Submission in review, Changes requested, Accepted, Rejected, Disputed, Withdrawn, Deadline passed | status · STATUS_LABEL |

#### Keyboard and focus

- Focus lands on the heading. Tab order: status filter (native select) → search field → “Showing n of 5” (role status) → table region (focusable, named “Bounties”) → row actions → shared terms region.
- Changing the filter announces “Showing 0 of 5”; in the empty state “Show all bounties” resets the filter and returns focus to the filter control (source behaviour).
- Row actions are buttons named with the bounty ID, for example “Open review, BNT-0007”; opening it moves focus to the heading “Review the submission · BNT-0007”.
- Escape in the search field clears the text and announces “Showing 5 of 5”; it does not reset the status filter. No dialog is used.

#### Narrow widths (390 / 320)

- 390: the filter and search are one row each and the first bounty card is visible in the first viewport; each bounty is a card: ID and title, reward, deadline, status, evaluation, then its action full width.
- 320: status and claimant wrap onto two lines; reward stays on one line.
- 200% zoom: cards; the platform line stays above the list.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · funding-programme.tsx BountyList “Bounties on Atlas Runway Plan” — The platform line, the “Show” status filter (All bounties, Open for claims, Claimed or in review, Closed, Disputed), “Showing n of 5”, the empty-filter panel with “Show all bounties”, the five rows — A text search beside the status filter, and row actions that open the review and the simulated journey for BNT-0007. In source the list has no row actions and the journey below it is fixed to BNT-0009
- funding-programme.ts BOUNTIES, bountyTotals, SHARED terms — All rows, totals and shared terms — No change
- /funding static reference “Funding states” (No opportunities, Ineligible, Deadline passed, Claimed, Withdrawn) — The state names — Each is tied to a real fixture row here

#### Notes

■ OBSERVED in source eace4cf7: rows, totals, filters, empty-filter recovery and shared terms. ○ PROPOSED: text search, the row action on BNT-0007 and the link into the simulated journey (source has neither; its journey is fixed to BNT-0009, so BNT-0009 carries no action here until the journey can be opened per bounty, a meta decision). Original 36 Developer/bounties (search by category, level, status; rewards, deadlines, submissions; View Details, Claim) and Original 08 Investor/bounty-funding (status and skill): status filter, reward, deadline and claim are reused; skill and level filters are a meta decision; submission counts, backers and success rates are not carried forward. Implementation child for the search and the per-bounty journey link: #110. Prototype: the status filter is not an interactive control (the engine renders only text search); its outcomes are the states Empty filter (Disputed, 0 of 5), Closed only (2 of 5) and Claimed by another, each with its own rows, tiles and context bar.

### G09-S06 · Simulated journey · BNT-0007 Receivables-lag step for the cash-flow template

- **Route:** `/funding`
- **Kind:** Reuse + new state
- **Issues:** #110 #101 #98
- **Lede:** Claim the bounty, attach the evidence the reviewer will check, then ask for review. This is a simulation in this tab: nothing is sent, escrowed or paid, and refreshing starts again.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S06.attached` | Evidence attached | Evidence attached · not yet submitted — PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296 is selected and readable. The reviewer has not been asked yet. Your claim is exclusive until 15 Dec 2026. | Submit the deliverable |
| `G09-S06.failed` | Submission failed | Refused · Mateo Silva (demo): submission failed — Submission failed: GeFi cannot read PR #214, which is in a private fork. Link a readable pull request and submit again; your claim is kept. The status is still Claimed and no review was requested. | Attach PR #212 instead |
| `G09-S06.requested` | Review requested | Done · Mateo Silva (demo): waiting for review — Submission 1 linked to PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296. Waiting for review. In this simulation no message was sent to the reviewer; the status is “Submission in review”. | Continue as the reviewer → `G09-S07` |
| `G09-S06.open` | Open | Open for claims — Posted. Members of Northwind Analytics can claim it until 15 Dec 2026. The claim is exclusive: one contributor at a time. | Claim it |
| `G09-S06.claimed` | Claimed | Done · claimed exclusively by Mateo Silva (demo) — The bounty is yours to deliver until 15 Dec 2026. Nothing has been attached yet, and nobody has been notified in this simulation. | Attach PR #212 |
| `G09-S06.ineligible` | Not eligible | Refused · Lena Park (demo): not eligible — Lena Park (demo) is not eligible: this bounty is for members of Northwind Analytics only. The bounty stays Open for claims and nothing was recorded against her. | Act as Mateo Silva |
| `G09-S06.taken` | Already claimed | Refused · already claimed — Already claimed exclusively by Mateo Silva (demo). A second claim is not possible while the first stands. | Back to bounties → `G09-S05` |
| `G09-S06.late` | Deadline passed | Refused · the deadline has passed — The deadline, 1 Nov 2026, has passed. Nothing can be claimed. This is BNT-0004, FX revaluation step for DS-0102, which closed unclaimed. | Back to bounties → `G09-S05` |
| `G09-S06.withdrawn` | Withdrawn | Withdrawn before any claim — The sponsor withdrew the bounty while it was open. No money was involved. A bounty that has been claimed cannot be withdrawn in these terms. | Back to bounties → `G09-S05` |
| `G09-S06.recorded` | Recorded claim | Claim recorded as CLM-0019 — The bounty service returned CLM-0019 at 10 Dec 2026 09:40 UTC: BNT-0007, claimant Mateo Silva (demo), exclusive until 15 Dec 2026. The sponsor was notified (notification NTF-0044 acknowledged 09:40 UTC). Your claim no longer depends on this browser tab. | Attach PR #212 |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Reward | BNT-0007 budget, 400,000 cents = USD 4,000.00, a demo pledge by the sponsor. Not escrowed, not awarded, not paid | USD · 2 decimals · BOUNTIES fixture |
| Deadline (BNT-0007) | 15 Dec 2026; claims and submissions after it are refused. Compared with the demo date 1 Dec 2026 | date · d Mon yyyy · BOUNTIES fixture |
| Claim | Exclusive: one claimant at a time. Allowed for an eligible contributor while the status is Open for claims and the demo date is on or before the deadline | rule · funding-programme.ts act “claim” |
| Evidence attached | An artifact is selected and its reachability check passed, but “Submit the deliverable” has not been taken. Status stays Claimed | status · ○ proposed explicit state over the source select “Artifact to submit” |
| Readable | The artifact’s “reachable” flag: true for PR #212, false for PR #214 | boolean · ARTIFACTS fixture |
| Review requested | Status “Submission in review” after a successful submit; submission round = previous rounds + 1 | status · STATUS_LABEL submitted |
| Acceptance | “Re-running RUN-2291 inputs reproduces lag-adjusted closing cash within USD 1; C-01 passes” | criterion · BNT-0007 fixture |
| C-01 | Opening cash plus the sum of the 24 monthly net cash flows equals closing cash, within USD 0.50. An arithmetic check of one run | check · learning-context.ts METRIC_HELP |
| Evidence binding | Pull request number and commit (PR #212 @ 5be0d14), model version (MDL-0007 v1.4-draft) and run (RUN-2296) travel together as one artifact label | identifier · exact |
| CLM-0019, NTF-0044 | Example claim and notification IDs in the form a durable service would return | identifier · △ proposed fixture |

#### Keyboard and focus

- Focus lands on the heading. Tab order: “Act as (demo participant)” select → evidence cards (each a radio in one group named “Artifact to submit”; arrows move, Space selects) → action buttons → result line → “Simulation log” disclosure → terms region.
- After every action focus moves to the result line (role status, tabindex −1), which reads “Done · actor: message” or “Refused · actor: message” (source behaviour).
- A non-readable artifact can be selected but its card says why it cannot be submitted; submitting it is refused and focus lands on the refusal.
- “Restart the simulation” returns the status to “Draft · not posted”, sets the actor to the sponsor and moves focus to the result line.

#### Narrow widths (390 / 320)

- 390: the step list becomes “Step 2 of 5 · Contributor claims” (source steps: Sponsor posts, Contributor claims, Contributor submits, Reviewer decides, Outcome); evidence cards stack; action buttons are full width and wrap one per row; the terms table becomes a definition list.
- 320: the long heading wraps to three lines and the bounty ID stays first; artifact labels wrap at “·”.
- 200% zoom: one column; the result line stays directly under the buttons.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · funding-programme.tsx BountyJourney, heading “Simulated journey · BNT-0009 EUR account mapping for DS-0111” in source — The simulation notice (“Simulation in this tab.” … “Nothing is sent, escrowed or paid, and refreshing starts again.”), the terms list, “Act as (demo participant)”, “Artifact to submit”, the action buttons “Claim it” and “Submit the deliverable”, the result line “Done · …” / “Refused · …”, the simulation log — The journey opened for the bounty chosen in the list (BNT-0007 here; source runs BNT-0009 only, from “Draft · not posted”), an explicit “Evidence attached” step between claim and submit, and the two artifacts shown as cards with their binding to model version and run
- funding-programme.ts act(), RULES, PARTICIPANTS, ARTIFACTS — Every refusal: ineligible, already claimed, deadline passed, submission failed, no permission — No rule change
- /evidence and the run evidence readers (#101) — The idea that evidence is bound to an exact run and version — Link target for RUN-2296 once a scoped evidence read exists
- B5 data/evidence board · BoundContextBar — Bound context line — Acting participant shown in the context

#### Notes

■ OBSERVED in source eace4cf7: the simulation, terms, artifacts, participants and every quoted Done/Refused message (#110 comment 7468854099 reports the refusals exercised on the hosted build by the implementer; this audit did not run them). ○ PROPOSED: the explicit evidence-attached state, and running the journey for BNT-0007: at eace4cf7 the simulation is fixed to BNT-0009 (reward USD 2,000.00, deadline 2027-01-31) and starts at “Draft · not posted”, so the heading, reward, deadline and terms shown here are the BNT-0007 fixture values put through the same act() rules, not a capture of the running page; source messages print the deadline as an ISO date (2026-12-15). △ PROPOSED FIXTURE: CLM-0019 and NTF-0044 (no durable claim or notification service exists), and the deadline-passed example on BNT-0004 (in source a claim on BNT-0004 is refused by its status before the deadline message is reached). Original 36 Developer/bounties (View Details, Claim) and Original 08 Investor/bounty-funding: claim and submission are reused; “Fund” on a bounty card is not carried forward. Implementation children: durable claim and submission → #110; scoped evidence read for the linked run → #101. Prototype: “Act as” is not an interactive select; each actor is a state whose context bar and tiles name the actor and status. The page heading is fixed, so the deadline-passed example names BNT-0004 in its context bar and tiles under the BNT-0007 heading.

### G09-S07 · Review the submission · BNT-0007

- **Route:** `/funding`
- **Kind:** Reuse + new state
- **Issues:** #110 #98 #109
- **Lede:** Decide on the submitted deliverable: accept it, reject it, or ask once for changes. A rejection can be disputed and is then decided by a different reviewer. An accepted submission records a review outcome only; no reward is paid here.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S07.inreview` | In review | Submission 1 is waiting for your decision — Mateo Silva (demo) submitted PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296. C-01 passes on RUN-2296; 3 of 4 private tests pass. You can request changes once under these terms. | Request changes |
| `G09-S07.samereviewer` | Refused | Refused · Tomás Weber (demo): no permission — Tomás Weber (demo) made the original decision; a different reviewer must decide the dispute. The status is still Disputed and nothing changed. | Act as the second reviewer |
| `G09-S07.changes` | Changes requested | Done · changes requested — Changes requested for BNT-0007: address the acceptance criteria — Re-running RUN-2291 inputs reproduces lag-adjusted closing cash within USD 1; C-01 passes. Then resubmit. The one change request allowed by these terms is now used. | Resubmitted: review submission 2 |
| `G09-S07.round2` | Round 2 | Submission 2 is waiting for your decision — Submission 2 linked to PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296. Waiting for review. No further change request is possible. | Reject the submission |
| `G09-S07.limit` | Limit used | Refused · the change request has been used — The one change request allowed by these demo terms has been used. Accept or reject this submission; a rejection can be disputed before a different reviewer. | Back to submission 2 |
| `G09-S07.rejected` | Rejected | Done · rejected — Rejected. The contributor may dispute within 5 business days. No reward state exists for a rejected submission. | Dispute the rejection |
| `G09-S07.disputed` | Disputed | Done · disputed — Disputed. A second reviewer is assigned. The reviewer who rejected the submission cannot decide the dispute. | Try as the first reviewer |
| `G09-S07.second` | Accepted on second review | Done · accepted on second review — Accepted on second review by Second reviewer (demo). Reward USD 4,000.00: payment integration unavailable. Nothing was escrowed or paid. This is a review outcome in a simulation, not an award. | What a payout would need → `G09-S09` |
| `G09-S07.accepted` | Accepted | Done · accepted in review round 1 — Accepted in review round 1 by Tomás Weber (demo). Reward USD 4,000.00: payment integration unavailable. Nothing was escrowed or paid. | What a payout would need → `G09-S09` |
| `G09-S07.noperm` | Not the reviewer | Refused · only the reviewer can — Mateo Silva (demo) cannot accept the submission: only the reviewer can. The status is still Submission in review. | Act as Tomás Weber |
| `G09-S07.stale` | Submission changed | The submission changed while you were reading — You were deciding on submission 1. Mateo Silva (demo) has since resubmitted after the change request, so submission 2 (PR #212 @ 5be0d14) is now the one in review. Your decision was not recorded against submission 1. | Load submission 2 |
| `G09-S07.recorded` | Recorded outcome | Review outcome recorded as REV-0031 — The review service returned REV-0031 at 10 Dec 2026 14:02 UTC: BNT-0007, submission 2, accepted on second review, reviewer of record Second reviewer. The outcome is now a durable record. It is still not an award and nothing was paid. | What a payout would need → `G09-S09` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Reviewer | The person named in the brief as reviewer (model owner for MDL-0007), shown as Tomás Weber (demo). A dispute is decided by a different person, Second reviewer (demo) | text · PARTICIPANTS fixture |
| Log steps | 10 steps = 8 done + 2 refused (steps 3 and 9) | count · simulation log |
| Change requests | At most 1 per bounty under these demo terms (MAX_CHANGE_REQUESTS = 1); a second is refused with the message quoted | count · funding-programme.ts |
| Submission round | Number of successful submissions so far; step 4 is round 1, step 6 is round 2 | integer |
| Accepted | A review outcome. The reward line always reads “Reward USD 4,000.00: payment integration unavailable. Nothing was escrowed or paid.” | status · rewardState() |
| Disputed | A rejection challenged by the claimant; only a reviewer other than the one who rejected may decide it | status · act “uphold” rule |
| Private test result | 3 of 4 passed; the failing case accepts a negative days-sales-outstanding value without validation | count · /funding static reference “Submission S-1” |
| Review outcome vs award vs payment | Outcome = reviewer’s decision (exists, simulated). Award = sponsor’s grant decision (held). Payment = provider payout (held) | definitions · see G09-S01 ledger |
| REV-0031 | Example review ID in the form a durable review service would return | identifier · △ proposed fixture |
| Submission changed | The submission round you were reading is lower than the current round; a decision on the older round is not recorded | rule · △ proposed fixture |

#### Keyboard and focus

- Focus lands on the heading. Tab order: “Act as (demo participant)” → checks region → decision buttons in the order Request changes, Accept the submission, Reject the submission → result line → log region.
- After each decision focus moves to the result line (role status) which reads the Done or Refused sentence; the log gains one row and its caption announces “Simulation log · n steps”.
- A refusal keeps the status and the buttons unchanged; focus is on the refusal text, and the next Tab reaches “Act as”.
- No confirmation dialog is used in the simulation. A durable decision (proposed) would use a dialog: focus trapped, Escape cancels and returns focus to the button that opened it.

#### Narrow widths (390 / 320)

- 390: decision buttons stack full width in the same order; the log becomes a numbered list (“7 · Tomás Weber (demo) · Reject the submission · done · Rejected”) as the source does; checks become cards.
- 320: long actor names wrap; the step number stays with the first line.
- 200% zoom: log scrolls inside its named region; the result line stays visible above it.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · funding-programme.tsx simulated journey (reviewer actions; fixed to BNT-0009 in source) — “Request changes”, “Accept the submission”, “Reject the submission”, “Dispute the rejection”, “Overturn: accept on second review”; every Done/Refused sentence; the reward wording; “Simulation log · n steps” — The same actions for BNT-0007 (proposed, see G09-S06), the full ten-step log laid out as a table, and the checks on the submission shown beside the decision
- /funding static reference “Submission S-1” (C-01 passes on RUN-2296; private test 3 of 4 passed) — The two check lines and “Acceptance records a review outcome. The reward would then show “Payment integration unavailable” — never “Paid”.” — Bound-to column for each check
- /reviews and /reviews/record (#98) — Review record pattern: exact version, reviewer of record, outcome — A durable outcome ID (REV-0031) shown as a proposed fixture
- B6 review/governance board · RecoveryPanel — Refusal with retained context and next step — Stale-submission state

#### Notes

■ OBSERVED in source eace4cf7: all actions, rules, messages, the one-change-request limit and the independent second review. ○ PROPOSED: log as a table, checks beside the decision, and the journey run for BNT-0007 instead of the BNT-0009-only simulation in source (reward USD 4,000.00 is the BNT-0007 budget put through rewardState()). The two check lines come from the static reference “Submission S-1”, where the review buttons are disabled; the third row is a reading of them, not a source line. △ PROPOSED FIXTURE: stale submission (decision on submission 1 after submission 2 arrived) and REV-0031; no durable review service for bounties exists and signed-in paths were not exercised. Original 08 Investor/bounty-funding statuses SUBMITTED / APPROVED / ACTIVE and Original 36 Developer/bounties: review and dispute lifecycle reused; success rates and backer counts not carried forward. Audit journey “Funding, bounties and payouts”: evidence submission, review, change request, withdrawal and dispute are designed around an actual source artifact. Implementation children: durable review outcome → #98 with #110; discussion on a change request → #109.

### G09-S08 · Collecting contributions

- **Route:** `/funding/collection (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #110 #17 #994
- **Lede:** GeFi does not collect, hold or refund money. This page shows where collection would sit between a pledge and a payment, what has to be decided first, and what you can do in the meantime.
- **Gated decision:** Collecting, holding and refunding contributions — Not available: collecting money needs an owner decision on whether GeFi handles contributions at all, and a payment provider under contract. Briefs, pledges and the bounty journey work without it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S08.held` | Held | Nothing can be collected here — Collecting money is not available. No sponsor has been asked for money and no payment detail is stored. | Back to the sponsorship → `G09-S04` |
| `G09-S08.notzero` | Why not 0.00? | “Not available” is not “nothing collected yet” — On the sponsorship page Available reads USD 0.00 because it is calculated from the demo record, where collected and paid are both zero. Here Collected reads “Not available” because there is no provider that could report an amount at all. | Open FND-0003 → `G09-S04` |
| `G09-S08.external` | Paid elsewhere? | A sponsor says they have already paid the project directly — GeFi has no record of money moving and cannot confirm it. The pledge stays “Committed · not collected”. Nothing on this page turns into Collected because someone says so. | Back to the sponsorship → `G09-S04` |
| `G09-S08.refund` | Refund asked | A sponsor asks for a refund — Nothing was collected, so there is nothing to refund. Refund and withdrawal rules for sponsorships are not defined yet. A pledge can simply be withdrawn once a pledge record exists. | Open FND-0003 → `G09-S04` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Held in escrow | Money a provider holds for this sponsorship until a release condition is met. No provider exists, so it reads “Not available”; not 0.00 | status · text · held |
| Refund rules | The FND-0003 term “Refunds and withdrawal”, which reads “Not defined yet” | text · FND-0003 fixture |
| Pledged | Sum of all pledge rows: 20,000.00 (4) | USD · 2 decimals · FND-0003 fixture |
| Committed | Pledges with a draft agreement: 12,500.00 (3). 20,000.00 − 7,500.00 not counted = 12,500.00 | USD · 2 decimals · source definition |
| Collected | Money received by a payment provider for this sponsorship. No provider exists: “Not available”. Not the same as 0.00 | status · text · held |
| Settled | Collected funds the provider confirms as cleared and no longer reversible. Held | status · held |
| Available | Collected − Paid. In the demo record 0.00 − 0.00 = 0.00, shown on G09-S04 with its reason | USD · derived |
| Refunded | Money returned to a sponsor with a provider refund receipt. Rules “Not defined yet” in the fixture | status · held |
| — | No amount can exist at this stage today; the dash is not zero | format |

#### Keyboard and focus

- Focus lands on the heading. Tab order: stage table region → the held panel (a group named “Held decision”) → the switched-off action → state action → page actions.
- The held action is a button with aria-disabled true, described by “unavailable until decided”; it stays in reading order and does nothing on Enter, Space, click or touch.
- No dialog; Escape does nothing. Back returns focus to the heading of the screen that linked here.

#### Narrow widths (390 / 320)

- 390: tiles 2 × 2; the stage table becomes one card per stage in order; the held panel is one column: decision, owner, needs, until, options, then the switched-off action full width.
- 320: option letters stay with the first words of their text.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · “Submitting, awarding and paying are unavailable. This demo has no funding service or authorization for them, so a requested amount is never committed, available or paid money.” — The statement, as the current position — The decision, its owner, prerequisites and three options
- funding-programme.ts INSTRUMENT_VIEWS rd_sponsorship.unavailable: “Collecting pledges”, “Escrow”, “Milestone payouts”, “Refunds” — The list of unavailable functions — Each mapped to the record that would prove it
- B7 marketplace/portfolio/funding board · CommitPointSummary — Commit point naming and the held-action pattern — Applied to collection
- Historical payment and billing stubs (#17) and payment quote recovery (open #994) — Nothing is reused as a working control — Named as the place where a provider contract would land

#### Notes

■ OBSERVED in source eace4cf7: every quoted sentence and amount; the audit read /funding as “funding brief with unavailable award/payment” and submitted no financial transaction. ▲ HELD: collection, escrow, settlement, refunds. ○ PROPOSED: the stage table. Original 12 Investor/funding-hub: separate statuses for a draft and a collected contribution are preserved. Original 07 Investor/bot-funding “Contribute $…” buttons and Original 08 “Fund”: not carried forward as working controls. If option B or C is accepted the implementation child belongs to #110 with the provider contract tracked from #17 / #994.

### G09-S09 · Awards and payouts

- **Route:** `/funding/payouts (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #110 #17 #994 #98
- **Lede:** An accepted submission is a review outcome. It is not an award, and nobody is paid here. This page shows what would have to exist before a reward could be awarded or paid.
- **Gated decision:** Awarding and paying rewards — Not available: paying a contributor needs an owner decision on awards and payouts, and a payout provider under contract. Claiming, submitting, review and dispute work without it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S09.held` | Held | No reward can be awarded or paid here — Awarding and paying rewards are not available. The contributor has not been told that payment is coming, because it is not. | Back to the review → `G09-S07` |
| `G09-S09.askpaid` | “When am I paid?” | A contributor asks when the reward will be paid — The honest answer today: not through GeFi. The submission was accepted in a simulation; the USD 4,000.00 is a demo pledge that was never collected, so there is nothing to pay from. | Back to the review → `G09-S07` |
| `G09-S09.notaward` | Accepted ≠ awarded | Accepted is a review outcome, not an award — A reviewer decides whether the deliverable meets the acceptance terms. Granting the reward would be a separate decision by the sponsor, and paying it a third step by a provider. Only the first exists, and only as a simulation. | Open the word list → `G09-S01` |
| `G09-S09.rejectedcase` | Rejected work | A rejected submission has no reward state at all — If the outcome is Rejected, or Disputed and not yet decided, no award or payment stage applies. Nothing is owed and nothing is shown as pending. | Back to the review → `G09-S07` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Review outcome | The reviewer’s decision (Accepted or Rejected) on a submission round. Exists as a simulation in this tab | status · funding-programme.ts |
| Award | The sponsor’s decision to grant the reward for accepted work: decision-maker, amount, time. Held | record · held |
| Reward accrued | An amount owed to the contributor after an award and before payment. Whether GeFi ever carries this is part of the decision | USD · held |
| Paid to the contributor | A payout provider confirms money sent to the contributor, with receipt ID, amount, currency and time. No provider exists, so it reads “Not available”. This is a different figure from “Paid” on G09-S04, which is the sponsorship’s derived USD 0.00 | status · held |
| Reward (demo pledge) | BNT-0007 budget 400,000 cents = USD 4,000.00. Not escrowed | USD · 2 decimals · fixture |
| Delivered · payout unavailable | A milestone whose work is delivered while no payout service exists | status · source label |
| Milestone budgets | 10,000.00 + 10,000.00 + 10,000.00 = 30,000.00 = Target | USD · check |

#### Keyboard and focus

- Focus lands on the heading. Tab order: stage table region → milestones region → held panel (group named “Held decision”) → the switched-off action → state action → page actions.
- The held action has aria-disabled true and the description “unavailable until decided”; it cannot be activated by key, pointer or touch.
- No dialog; Back returns focus to the heading of the previous screen.

#### Narrow widths (390 / 320)

- 390: tiles 2 × 2; stages become cards in order with “Status here” as the last line; held panel in one column; switched-off action full width.
- 320: “Delivered · payout unavailable” wraps after “Delivered ·”.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- funding-programme.ts rewardState(): “Reward USD 4,000.00: payment integration unavailable. Nothing was escrowed or paid.” — The reward sentence, unchanged — The stages after it (award, accrued, payee check, payment, failure) as held rows
- /funding static reference: “Acceptance records a review outcome. The reward would then show “Payment integration unavailable” — never “Paid”.” — The rule — The decision, owner, prerequisites and options
- funding-programme.tsx milestone label “Delivered · payout unavailable” — The label and the three milestones — No change
- B7 · CommitPointSummary — Commit point pattern — Applied to award and payout

#### Notes

■ OBSERVED in source eace4cf7: the reward sentence, the “never Paid” rule and the milestone label. ▲ HELD: award, accrued reward, payee check, payout, failed payout. Audit journey “Funding, bounties and payouts”: pledge, collection, accrued reward and paid are distinguished across G09-S04, G09-S08 and this screen. Original 36 Developer/bounties: “Durable ownership, notifications and payouts each need verified services” — payouts are held here; ownership and notifications are meta decisions. Original 08 Investor/bounty-funding “Estimated Reward”: not carried forward as an earning claim. Implementation child if B or C is accepted: #110 (award record) with the provider tracked from #17 / #994.

### G09-S10 · Investing in a model or bot

- **Route:** `/funding/investment (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #110 #107
- **Lede:** GeFi offers no investment and no return of any kind. You cannot put money into a model or a bot here. You can fund development work on one through a bounty or a sponsorship, which promises no return.
- **Gated decision:** An investment product for models or bots — Not available: offering an investment needs an owner decision on whether GeFi does this at all. Planned and undefined: no contribution is possible. No return, yield or performance figure is shown, and none is implied.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S10.held` | Held | No contribution is possible — Investing is not available. Nothing here accepts money, records an investor or shows what an investment might return. | Prepare a funding brief → `G09-S02` |
| `G09-S10.roi` | “What is the return?” | Someone asks what a bot or model returns — There is no return figure to show. A sponsorship or bounty pays for work and expects nothing back. Where a bot has no completed simulation, its performance reads “Unavailable — no completed simulations”, never a percentage. | Open FND-0003 → `G09-S04` |
| `G09-S10.botbrief` | Bot as a subject | A bot can be the subject of a brief — You can ask for a paper bot’s code or test harness to be built, for example “Simulated-order test harness for a paper rebalancing bot”, USD 3,000.00 requested. That funds the work. It is not a stake in what the bot does. | Open the brief → `G09-S02` |
| `G09-S10.licence` | Not a licence either | Funding work is not licensing a model — Licence revenue is a separate, planned instrument: it is earned when others license a published model or dataset. Nobody funds work in advance through it, and it is not available here. | Funding instruments → `G09-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Contributions | Fixed text “Not possible”: no instrument exists to receive one | status · text · source “no contribution is possible” |
| What you can fund instead | The two instruments that fund work: task bounty and R&D sponsorship (G09-S01) | text · INSTRUMENT_VIEWS |
| Return, yield or performance | Fixed text “None shown, none implied”; no figure of any kind is rendered | text · source sentence |
| Investment product | “Undefined. No instrument, legal framework, payment flow or backend exists.” Status “Planned · undefined” | status · funding-programme.ts INSTRUMENT_VIEWS investment |
| Prerequisites | The five items listed, quoted verbatim from source, in source order | list · INVESTMENT_PREREQUISITES |
| Expected return (sponsorship) | “None. Sponsorship is not an investment.” | text · source |
| Bot performance with no completed simulation | Empty denominator: shown as “Unavailable — no completed simulations”. Never NaN, never 0% | status · owner rule for Original 31 |
| Brief subject | A label on a funding brief (G09-S02). It does not create an instrument | choice · ○ proposed |
| USD 3,000.00 bot brief | One of the three local briefs on G09-S03; 4,000.00 + 10,000.00 + 3,000.00 = 17,000.00 | USD · △ proposed fixture |

#### Keyboard and focus

- Focus lands on the heading. Tab order: the three cards (two with one action each; the third has plain text only) → prerequisites region → held panel (group named “Held decision”) → the switched-off action → state action.
- The held action has aria-disabled true, described by “unavailable until decided”; it does nothing on any input.
- Card actions open the brief with the subject pre-chosen; focus lands on the brief heading and the context line names the subject.

#### Narrow widths (390 / 320)

- 390: tiles 2 × 2; cards one per row with the not-offered card last; the prerequisites table becomes a numbered list with status under each item; held panel one column.
- 320: “Unavailable — no completed simulations” wraps at the dash.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /funding · funding-programme.tsx investment view: “Planned and undefined: no contribution is possible”, “Before anything here can be designed further, GeFi needs:”, “No return, yield or performance figure is shown, and none is implied.” — All three sentences and the five prerequisites, word for word — The decision owner, the three options and the “what you can do instead” cards
- /funding static reference: “Investment product — Planned — undefined. Needs instrument type, legal framework, payment flow and backend before any design of contributions.” — The position — No change
- /portfolio (#107): zero executing bots and unavailable ROI — The rule that an empty denominator is “Unavailable” — Cross-reference only; paper bots are decided on G04

#### Notes

■ OBSERVED in source eace4cf7: the investment view, its prerequisites and wording. ▲ HELD: any investment, contribution or return. Original 07 Investor/bot-funding (target, minimum contribution, contributors, expected ROI, days left, Contribute buttons) and Original 01 Investor/ai-model-funding (“earn returns”, Avg ROI): none of these is carried forward; a bot or model can be the subject of a development brief only. Original 31 Investor/trading-bots: NaN is never rendered; paper bot management is decided on G04 (#107). Original 12 Investor/funding-hub “Success Rate”, “Contributors”: not carried forward. No implementation child until the owner chooses option C.

### G09-S11 · Learn a supported task

- **Route:** `/learn`
- **Kind:** Reuse + new state
- **Issues:** #111 #96 #1140
- **Lede:** Understand a result, try a labelled example and return to your analysis. Read markers and local drafts are session-only; they are not assessments or certificates.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S11.ready` | Ready | 3 task guides and 6 references — Open a guide to see what you need before you start, its steps and the demo step it supports. You can mark a guide read in this session. Reading progress is not saved to an account or server. | Follow a path → `G09-S12` |
| `G09-S11.runlost` | Run no longer available | Your session-only run LOCAL-RUN-88b1fd41 is no longer available — It existed only in this browser’s memory and was cleared when the page was reloaded or opened in a new tab. What was lost: the run and its 24 calculated periods, the assumption inputs you entered for it, and any unsent review text or decision draft attached to it. None of it can be restored, and no other run was put in its place. Nothing was saved to a server. | Back to the guides |
| `G09-S11.fromrun` | Opened from a result | Help for Runway · full non-negative months · opened from LOCAL-RUN-88b1fd41 · Assumptions & graph — Runway counts the full months, from Jan 2027, in which end-of-month cash stays at or above zero. Your run at 3% growth shows 20 months, first shortfall Sep 2028 (USD −179,205), Dec 2028 closing cash USD −927,715. Reading this guide or the example does not change it. | Follow the runway path → `G09-S12` |
| `G09-S11.marked` | Marked read | Marked read in this session — “Calculate and inspect a runway demo” is marked read. It is kept in this browser’s memory only and is cleared by a refresh. It records only that you marked it; it is not an assessment, course completion or certificate. | See it in a path → `G09-S12` |
| `G09-S11.nomatch` | No match | No matching guides — Nothing matches “zzz”. Clear search or try runway, metadata or evidence. The guide you had open is still open and has not changed. | Clear guide search |
| `G09-S11.notfound` | Guide not found | Guide not found — This guide identifier is not available. Nothing else was opened in its place. | Back to the guides |
| `G09-S11.mismatch` | Different version | This guide is written for MDL-0007 v1.3 — Your run uses MDL-0007 v1.4-draft. Steps may not match. The guide was not changed to fit your run, and your run was not changed to fit the guide. | Back to the guides |
| `G09-S11.offline` | Offline | Your browser reports offline — Loaded reference text and search still work; related-page actions are withheld until you reconnect. Being online later does not itself establish current service access. | Back to the guides |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Certificates | Fixed text “None · not offered”: no issuer or assessment exists (G09-S13) | status · text |
| Task guides | 3: runway, metadata, evidence. Count line “n of 3 task guides” | count · module-workflows.ts GUIDES |
| References | 6: runway, cash-review, data, scenarios, evidence, release. Count line “n of 6 references” | count · learning-content.ts LEARNING_DOCS |
| Read in this session | Number of guides with a local draft of kind “learning”. Browser memory only; cleared by a refresh; “not an assessment, course completion or certificate” | count · source wording |
| Applies to | The model, dataset or interface version the guide or reference was written for | text · guide.version / doc.contract |
| Runway | Full months, from Jan 2027, in which end-of-month cash stays at or above zero; 24+ when there is no shortfall inside the 24-month horizon | months · integer · METRIC_HELP.runway, MDL-0007 v1.3 |
| LOCAL-RUN-88b1fd41 | Browser-local run at 3% growth: 20 months (Jan 2027 to Aug 2028 inclusive), first shortfall Sep 2028 (USD −179,205), Dec 2028 closing cash USD −927,715. Short name shown; the full ID is copyable on demand | USD · integer · shared fixture |
| Event state | Cancelled and Recording unavailable are fixed. Otherwise: now ≥ end → Registration closed; now ≥ start → In progress · example; else Upcoming · example | status · learningEventState() |
| Event times | Stored as UTC instants; shown in the reader’s browser timezone with the original UTC under “Original schedule (UTC)” | datetime · learningEventTime() |

#### Keyboard and focus

- Focus lands on the heading. Tab order: (if opened from a result) the help panel and its return link → “Search task guides” → count (role status) → guide list links → open guide → “Mark read in this session” → reference search → reference list → open reference → events → discussion.
- Choosing a guide or reference moves focus to its heading (tabindex −1), as the source does. “Clear guide search” returns focus to the search field.
- The lost-run notice is role alert and is read once on arrival; its recovery link is the next Tab stop.
- Marking read announces “Marked read in this session” through the paragraph that appears under the button; focus stays on the button.
- The timezone select for events is a native select; changing it announces “Times in <zone>” with role status.
- Escape in either search field clears it and restores the count (“3 of 3 task guides” or “6 of 6 references”); focus stays in the field. No dialog is used.

#### Narrow widths (390 / 320)

- 390: search is the first control and the first guide is visible in the first viewport; rows become cards: title, kind, applies to, session mark; the events table becomes four cards with the state first.
- 320: long “Applies to” values wrap (overflow-wrap anywhere); nothing is cut off.
- 200% zoom: single column; the open guide follows the list instead of sitting beside it.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /learn · page heading “Learn a supported task” and its lede — Heading and lede, word for word — Nothing
- /learn · module-workbench.tsx “Task guides”: “Search task guides”, “n of 3 task guides”, “No matching guides”, “Clear guide search”, “Guide not found”, “Mark read in this session” — Search, counts, empty and not-found states, the read marker and its disclaimer — A link from a guide into a path (G09-S12)
- /learn · learning-library.tsx “Documentation and reference” (“n of 6 references”, offline notice) — The six references, search and the offline wording — Guides and references shown in one searchable table on this artboard only; the product keeps two sections (“Search task guides” and “Search documentation”). One reference, titled “Read dataset rights and federation readiness” at eace4cf7, is listed as “Read dataset rights” (proposed retitle, meta decision)
- /learn · learning-context.tsx “Help for … · opened from …”, “Your session-only run … is no longer available”, “Choose what to work with”, version mismatch notice — Origin, return, lost-run recovery and mismatch, word for word — Nothing
- /learn · learning-events.tsx “Event times and availability” — The four labelled examples and their states — No registration action is added
- Public /resources guides (#1140) — Links only to published guides — The two homepage links to an in-preparation section are not used here

#### Notes

■ OBSERVED in source eace4cf7: all headings, counts, guides, references, events, origin and lost-run wording; the audit read /learn signed out (“task-based guides with session-only markers”). Hosted evidence by the implementer is in docs/evidence/s03-learning; this audit did not run a screen reader or 200% zoom. ○ PROPOSED: the link from a guide into a path. Original 15 Investor/learning (search, filter by status, format and level; Start Learning, Continue, Completed): search and start are reused through existing guides; ratings, view counts, authors, hours and progress percentages are not carried forward. ○ PROPOSED retitle: the reference titled “Read dataset rights and federation readiness” in source is listed as “Read dataset rights”, so that the learning list does not advertise a data-sharing method (owner boundary; sharing methods are explained only in the sharing decision on G03); no path uses it and the retitle is a meta decision. △ PROPOSED FIXTURE: the version-mismatch example (RUN-2296 on v1.4-draft as the reader’s run). Implementation child for the retitle and the path link: #111.

### G09-S12 · Learning paths

- **Route:** `/learn/paths (proposed)`
- **Kind:** New screen
- **Issues:** #111 #95 #96
- **Lede:** A path puts existing guides and references in a useful order for one job. Open a step, mark it read, and resume where you stopped. In this session your marks stay in this browser and are cleared by a refresh.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S12.session` | This session | Resume LP-01 at step 3 — You have marked 2 of 3 steps in “From inputs to a runway result”. Your marks are kept in this browser’s memory only. They are not saved to an account, and a mark is not an assessment or a certificate. | Resume at step 3 → `G09-S11` |
| `G09-S12.lost` | Not saved | Progress was not saved — This page was reloaded, so the marks from your last visit are gone: 0 of 5 steps are marked. Nothing was stored on a server, so there is no history to bring back and none has been made up. | Start LP-01 at step 1 → `G09-S11` |
| `G09-S12.saved` | Saved · read back | Progress saved to your account — Saved 10 Dec 2026 09:12 UTC and read back: LP-01 v1, steps 1 and 2 marked, last on “Read a cash-flow calculation” (written for MDL-0007 v1.3), from this device. Record PRG-0207. It will be here when you sign in elsewhere. | Resume at step 3 → `G09-S11` |
| `G09-S12.pending` | Saving | Saving your progress · not yet confirmed — Your mark on step 2 was sent at 10 Dec 2026 09:12 UTC. Nothing has come back yet, so it counts only in this browser for now. | Check again |
| `G09-S12.savefailed` | Save failed | Not saved · the progress service did not confirm — Your mark on step 2 is kept in this browser, but your account still shows step 1 (saved 10 Dec 2026 08:40 UTC). Nothing was lost on this device. | Try again |
| `G09-S12.conflict` | Two devices | Your devices disagree — This browser: step 2 marked at 10 Dec 2026 09:12 UTC. Your phone: step 1 marked at 10 Dec 2026 08:40 UTC. The furthest step, step 2, is kept, and both times stay on the record. Nothing was removed. | Resume at step 3 → `G09-S11` |
| `G09-S12.changed` | Content changed | Step 1 was updated after you read it — You marked “Calculate and inspect a runway demo” when it was written for MDL-0007 v1.3. It is now written for v1.4-draft. Your mark is kept and labelled “read on an earlier version”; it is not counted as read on the current one. | Open step 1 again → `G09-S11` |
| `G09-S12.signedout` | Signed out | Sign in to keep progress across devices — You can read every path without signing in, and your marks stay in this browser. Saved progress needs an account, and none is active in this browser. | Open the guides → `G09-S11` |
| `G09-S12.nopath` | No path for this job | No path covers this job yet — There are 2 paths, for a model builder or analyst and for a reviewer or operator. Nothing is published for other jobs. The guides and references themselves are all still available. | Open the guides → `G09-S11` |
| `G09-S12.offline` | Offline | You are offline — Steps that are already loaded stay readable and you can still mark them here. Other steps open when you reconnect. | Open the guides → `G09-S11` |

#### Chart → table

Steps marked read, by path (steps, This session). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Saved to your account | “No · not available” until a progress service exists; “Yes · saved <time UTC>” only after a readback (proposed saved state) | status · text · △ proposed |
| Path | An ordered list of existing guides and references for one job, with an ID and a version (LP-01 v1). It adds no new content | record · △ proposed |
| Steps in path | LP-01: 3. LP-02: 2. Total 3 + 2 = 5 | count |
| Marked read | Steps you marked. LP-01: 2. LP-02: 0. Total 2 + 0 = 2 of 5 | count |
| Share marked | round(marked ÷ steps × 100): LP-01 round(2 ÷ 3 × 100) = 67; LP-02 0; overall round(2 ÷ 5 × 100) = 40 | % · integer |
| Paths started | Paths with at least one step marked: 1 of 2 | count |
| Resume | The lowest-numbered step not marked read in the path you marked most recently: LP-01 step 3 | rule |
| Path read | Every step of the path marked read on its current version. A statement that you marked them; not completion, not an assessment, not a certificate | status · criterion |
| This session only | Marks kept in browser memory as local drafts of kind “learning”; cleared by a refresh | status · source behaviour |
| Saved progress (PRG-0207) | A record with member, path ID and version, steps marked, content version, time (UTC) and device, returned by a progress service and read back | record · △ proposed fixture |
| Conflict rule | Keep the furthest step per path; keep both entries with their times | rule · ○ proposed, see meta decision |
| Read on an earlier version | A mark whose content version is older than the step’s current version; kept, not counted. After the change LP-01 has 1 current mark (step 2) and 1 earlier-version mark (step 1) | status · ○ proposed |

#### Keyboard and focus

- Focus lands on the heading. Tab order: path cards (each ends in one action named with the path and step, for example “Resume at step 3, LP-01”) → chart region → “Exact values table” toggle → steps table region → row actions → state action.
- Opening a step moves focus to the step’s heading on the learn page; Back returns focus to the heading here and the step keeps its mark.
- Saving (proposed) announces “Saving your progress · not yet confirmed” then “Progress saved to your account” with role status; a failure is role alert and focus moves to “Try again”.
- The two-device notice is role status, not a dialog; nothing needs to be dismissed.

#### Narrow widths (390 / 320)

- 390: the “Resume” tile and the LP-01 card come first so the resume action is in the first viewport; cards stack; the chart shows two groups of two bars with values above; the steps table becomes cards grouped under each path heading.
- 320: step titles wrap; “Yes · this session” stays on one line.
- 200% zoom: one column; the exact values table is the recommended reading of the chart.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /learn · module-workbench.tsx “Mark read in this session” and “Next: <guide>” link — The session read marker, its disclaimer and the existing guide-to-next-guide link (runway → evidence) — An ordered path across guides and references, with resume
- module-workflows.ts GUIDES (prerequisites, steps, compatibleWith) and learning-content.ts LEARNING_DOCS — Titles, “Before you start”, version each item was written for — Path ID and version; no new content
- /learn · learning-context.tsx version mismatch notice — The pattern “written for … ; steps may not match” — Applied to a mark made on an earlier content version
- B8 collaboration/learn board · LocalDraftCard, RecoveryPanel — Local-only label and recovery wording — Saved, pending, failed and two-device states (all proposed)
- /workspace/access (#95) — Sign-in is where an account session comes from — Signed-out state points to reading without an account; no sign-in control is invented here

#### Notes

○ PROPOSED screen built only from existing content. ■ OBSERVED in source: the read marker, its disclaimer, guide prerequisites and versions. △ PROPOSED FIXTURE: LP-01, LP-02, the 2-of-5 marks, PRG-0207 and every saved, pending, failed, two-device and content-changed state; no progress service exists and signed-in paths were not exercised. Original 15 Investor/learning (“recommended learning paths with start and resume”, In Progress, Completed, Progress %): start and resume are carried forward; “Hours Learned”, ratings and completion percentages as achievements are not. Enrolment and cross-device progress are meta decisions. Implementation child: #111 (progress record), account session from #95.

### G09-S13 · Assessments and certificates

- **Route:** `/learn/certificates (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #111 #104
- **Lede:** GeFi does not assess what you have learned and does not issue certificates. Marking a guide read records only that you marked it. This page shows what would have to be agreed before a certificate could mean anything.
- **Gated decision:** Assessments and certificates — Not available: issuing a certificate needs an owner decision on what it certifies and who stands behind it. Guides, references, paths and read marks work without it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S13.held` | Held | No certificate can be issued here — Certificates are not offered. Nothing on this page records an assessment result or creates anything you could present to someone else. | Back to paths → `G09-S12` |
| `G09-S13.askcert` | “Where is my certificate?” | You marked every step of a path — The path reads “Path read”. That means you marked each step in this session. It is not a completion record, a grade or a certificate, and GeFi does not confirm it to anyone. | Back to paths → `G09-S12` |
| `G09-S13.thirdparty` | Someone asks for proof | An employer or client asks you to prove GeFi training — There is nothing to send. GeFi holds no assessment result for you and issues no document. Please do not describe read marks as a certification. | Open the guides → `G09-S11` |
| `G09-S13.notcompliance` | Not a compliance status | A read mark says nothing about a model, a dataset or a firm — Learning marks belong to a reader. They are never shown as a certified, approved or compliant status on a model, a dataset, a review or an organization. | Open the guides → `G09-S11` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Certificates issued | Fixed text “None · not offered”; never 0, because no issuer exists that could issue one | status · text |
| Assessments | Fixed text “None exist” | status · text |
| Badges and scores | Fixed text “Not shown anywhere”: no badge, score or ranking is rendered on any learning or model screen | status · text |
| Read mark | A step you marked read. “It is not an assessment, course completion or certificate.” | status · /learn source wording |
| Path read | All steps of a path marked on their current version (G09-S12). Not a completion claim | status · ○ proposed |
| Your read marks | 2 of 5 steps: LP-01 2 of 3, LP-02 0 of 2 | count · △ proposed fixture |
| Assessment | A check with a stated pass rule. None exists | record · held |
| Certificate | A statement by a named issuer that a named person met stated criteria on a stated date, with expiry and a way to verify it. None exists | record · held |
| Hours learned, ratings, completion percentage | Not measured and not shown | not used |

#### Keyboard and focus

- Focus lands on the heading. Tab order: criteria table region → held panel (group named “Held decision”) → the switched-off action → state action → page actions.
- The held action has aria-disabled true, described by “unavailable until decided”; it cannot be activated.
- No dialog; Back returns focus to the heading of the previous screen.

#### Narrow widths (390 / 320)

- 390: tiles 2 × 2; criteria become seven cards, each ending in its status; held panel in one column; switched-off action full width.
- 320: criteria titles wrap; status stays on its own line.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /learn lede: “Read markers and local drafts are session-only; they are not assessments or certificates.” — The statement, as the current position — The decision, owner, seven criteria and three options
- /learn · module-workbench.tsx: “Reading progress is not saved to an account or server. “Read in this session” records only that you marked it; it is not an assessment, course completion or certificate.” — The disclaimer — No change
- learning-content.ts limitations: “Local snapshots and read markers live in browser memory only. They are not approvals, saved projects or certificates.” — The limitation — No change
- /governance (#104): no certified status or connected guidance — The rule that no certified status is implied — Cross-reference: a learning mark is never a compliance status

#### Notes

■ OBSERVED in source eace4cf7: the three quoted disclaimers. ▲ HELD: assessments and certificates. △ PROPOSED FIXTURE: the 3-of-3 “Path read” example. Original 15 Investor/learning (“Build expertise and earn certifications”, tiles Completed, In Progress, Certificates, Hours Learned): none of these counts is carried forward; assessments and certificates are separate meta decisions. Audit: “No sent invitation, moderation receipt or certification is implied.” No implementation child until the owner chooses B or C; it would belong to #111.

### G09-S14 · Discuss the evidence · labelled examples

- **Route:** `/learn (section “Discuss the evidence”) · /community/groups (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #111 #25 #109
- **Lede:** These are sample discussion prompts, not live posts or endorsements. You can prepare a report about one; it stays in this page and is sent to nobody. Joining a group grants no data access and commits no capital.
- **Gated decision:** Durable groups, live posting and moderation — Not available: live discussion needs an owner decision on whether GeFi hosts a community, and someone to moderate it. Live posting, membership and moderation are not connected. The sample prompts and the report draft work without it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G09-S14.examples` | Sample prompts | Two sample prompts, nothing live — Each prompt names a model version and the evidence to inspect, with a disclosure of who an author would be. Popularity is not technical validation. Nobody has posted, joined or replied. | Open the guides → `G09-S11` |
| `G09-S14.invalid` | Report not kept | Describe the concern — Describe the concern in up to 2000 characters. Do not include private data or credentials. Your chosen prompt is kept; nothing was drafted or sent. | Back to the prompts |
| `G09-S14.draft` | Draft kept | Unsubmitted report draft — Kept in page memory only. No moderator was contacted; reloading clears this draft. It concerns “Why did this changed-assumption case cross zero?”. | Discard draft and return to discussion |
| `G09-S14.held` | Held | No group can be joined here — Groups are not available. There are no groups, no members and no pending requests. Joining a group would grant no data access and commit no capital. | Open the guides → `G09-S11` |
| `G09-S14.askjoin` | “Can I join?” | You asked to join a group — There are no groups to join, public or private, so no request was made and nothing is pending for you. If groups are offered later, a request to a private group will read “Request pending · not a member” until someone decides it. | Back to the prompts |
| `G09-S14.offline` | Offline | You are offline — The sample prompts stay readable and a report draft can still be kept in page memory. Links to the evidence open when you reconnect. | Back to the prompts |

#### Fields

| Field | Detail |
|---|---|
| prompt | Report about · Choose the prompt this report is about. · Why did this changed-assumption case cross zero? · ^.+$ |
| concern | Report concern · Describe the concern in up to 2000 characters. Do not include private data or credentials. · The prompt does not say which growth rates were compared: 6% a month for RUN-2291 and 2% a month for RUN-2292. · ^(?=[\s\S]*\S)[\s\S]{1,2000}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Sample prompts | 2: the two labelled examples in learning-community.tsx | count · source |
| Groups you belong to | Fixed text “None · groups are not available”: no membership record exists. Not “0 groups” | status · text · held |
| Report drafts | Unsubmitted report drafts in this page’s memory: 0 on arrival, 1 after “Keep an unsubmitted report draft”; cleared by a reload | count · page memory |
| Sample prompt | A labelled example with a title, model/version link, evidence to inspect and an authorship disclosure. Not a post | record · learning-community.tsx discussions |
| Report draft | Chosen prompt plus a concern of 1 to 2,000 characters, kept in page memory; cleared by a reload; sent to nobody | text · source rule |
| Moderator contacted | Always “No”: no moderation queue exists | status · source wording |
| Public group | Historical (#25): joining admits a member at once. Not present in the current product | definition · historical |
| Private group | Historical (#25): a request stays pending until a leader approves; leaders could remove members and set a member limit. Not present in the current product | definition · historical |
| Request pending | A membership request with no decision yet; not membership | status · held |

#### Keyboard and focus

- Focus lands on the heading. Tab order: prompts table region → groups table region → report form (Report about → Report concern → “Keep an unsubmitted report draft”) → held panel (group named “Held decision”) → the switched-off action → state action.
- An empty concern moves focus to the error (role alert), as the source does; the chosen prompt is kept.
- Keeping a draft moves focus to the draft panel (tabindex −1) and announces “Kept in page memory only. No moderator was contacted; reloading clears this draft.” with role status. “Discard draft and return to discussion” returns focus to the button that opened the report.
- The held action has aria-disabled true and cannot be activated.

#### Narrow widths (390 / 320)

- 390: prompts become two cards with the evidence line before the disclosure; the functions table becomes seven cards; the report form is one field per row with a 96 px minimum text area; held panel in one column.
- 320: prompt titles wrap to three lines; nothing is cut off.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /learn · learning-community.tsx “Discuss the evidence · labelled examples” — The lede (“These are sample discussion prompts, not live posts or endorsements. Popularity is not technical validation. Joining a group grants no data access and commits no capital. Live posting, membership and moderation are not connected.”), both prompts, “Prepare a report · nothing is sent”, “Report concern”, “Keep an unsubmitted report draft”, “Unsubmitted report draft”, “Discard draft and return to discussion”, the error sentence — The held decision with owner, prerequisites and options
- Historical Groups module, merged PR #25 (groups and group_members tables, public/private, member/pending, leader/member, join and approve endpoints) — Vocabulary only: public, private, pending, leader, member limit — Mapped to held rows; no endpoint or table is assumed to exist at eace4cf7
- /collaboration (#109): project-scoped drafts and remediation discussion — Named as option B’s home — No change here; designed on G08
- B8 collaboration/learn board · LocalDraftCard — Local draft label — No change

#### Notes

■ OBSERVED in source eace4cf7: the section, both prompts and every quoted sentence; the audit read /learn as “community/report-draft controls” and states “No sent invitation, moderation receipt or certification is implied.” ▲ HELD: membership, posting, moderation. ○ PROPOSED: the “Can I join?” answer. Historical #25 (Groups, merged earlier; not in the canonical tree) is mapped to the current route and service boundary before any missing-feature ticket, as the coordination note asks. Original 15 Investor/learning nav item “Community”: intent only. Audit journey “Teams, invitations, assignments and learning”: which community features merit registration or moderation is a meta decision. Implementation child if B: #109; if C: #111 with a new moderation contract. The report error keeps the source wording “up to 2000 characters” word for word (defs write 2,000); align both when the source string changes.

## Dependencies

- The existing /funding page at source eace4cf7 (#110, closed as accepted design): page heading “Prepare a funding brief”, the brief flow “Edit the brief → Review it → Retain the reviewed brief” (funding-brief.tsx, funding-brief.ts), “Funding instruments” with its four instruments, sponsorship FND-0003 “Open runway templates”, “Bounties on Atlas Runway Plan” (five fixtures) and the simulated journey (funding-programme.tsx, funding-programme.ts). At eace4cf7 the simulation is fixed to one bounty, BNT-0009, starts at “Draft · not posted” and its heading reads “Simulated journey · BNT-0009 EUR account mapping for DS-0111”; G09-S06 and G09-S07 propose running the same rules and messages for the bounty chosen in the list and show BNT-0007. Every funding screen on this board starts from those components and keeps their wording, amounts and refusals.
- The existing /learn page at source eace4cf7 (#111, closed as accepted design): heading “Learn a supported task”, “Task guides” (3), “Documentation and reference” (6 references), “Event times and availability” (4 labelled examples) and “Discuss the evidence · labelled examples” (2 prompts). Read markers are kept in browser memory only (“Mark read in this session”).
- A funding request directory service (would be an implementation child of #110): post a reviewed brief, return a request ID, owner, time and a readback of the exact brief; list by project and by owner; withdraw. Until it exists a brief is a local draft visible only in the tab that made it, and G09-S03 shows the posted state only as a proposed fixture.
- A pledge record service (implementation child of #110): sponsor identity, amount in USD cents, agreement state (none, draft, signed), time, withdrawal, with an acknowledgement ID. Until it exists pledges are the four demo fixtures PLG-01 to PLG-04 and a browser-only draft.
- A durable bounty record service (implementation child of #110; review records per #98; evidence reads per #101): claim ownership, linked artifact with reachability check, submission rounds, review outcome, dispute and withdrawal, each with actor, time and acknowledgement. Until it exists the lifecycle is the in-tab simulation (“Simulation in this tab”) and nothing is sent to anyone.
- A payment provider contract covering collection, escrow, refund and payout, with provider receipts (historical stubs in #17; payment quote recovery in open #994). None is connected: the page states “Payments, escrow, awards, refunds and payouts aren’t implemented”. “Collected”, “Awarded” and “Paid” may be shown only with the record that proves them.
- A defined investment instrument. The five prerequisites listed in source are quoted verbatim on G09-S10; none exists, so no contribution to a model or bot and no return figure can be designed.
- A learning progress record (implementation child of #111): member, path ID and version, step, content version, marked time, device, with readback and conflict rule. Until it exists progress is the session-only read marker and G09-S12 shows the saved state only as a proposed fixture.
- Assessment and certificate criteria, an issuer, an identity check, expiry and revocation rules, and a public verification read. None exists; /learn states that read markers “are not assessments or certificates”.
- A membership, posting and moderation service for community groups (historical Groups module, merged PR #25, not present in the canonical page tree at eace4cf7). /learn states “Live posting, membership and moderation are not connected.”
- Funding and learning screens do not depend on any data-sharing method. Nothing on this board requires, advertises or routes through FZKML or federation.
- Signed-in tenant paths and screen-reader speech were not exercised in the 10 Dec 2026 audit; a 200% zoom sweep and physical devices were not checked either. Every authenticated or service-acknowledged state here is a proposed fixture and needs that validation before it is called done.

## Unresolved decisions

- Instruments (acceptance clause 1; Original 12 Investor/funding-hub): confirm that GeFi offers exactly two fundable instruments, task bounty and R&D sponsorship or grant, that licence revenue stays a separate planned instrument owned by the marketplace work (G07, #106), and that investment is not offered. Owner: GeFi product owner with the commercial owner. Blocks any new funding screen beyond the reuse recorded on G09-S01.
- Request directory and sponsor history (Original 01 Investor/ai-model-funding): decide whether a persistent directory of funding requests and a per-sponsor history are needed before any money flow is commissioned, who may post, and who may browse (project, workspace or public). Owner: GeFi product owner with the workspace owner role. Blocks the posted, refused and withdrawn states on G09-S03; the local-draft states do not depend on it.
- Durable pledge and bounty records (Originals 08 Investor/bounty-funding and 36 Developer/bounties): decide whether pledges, claims, submissions and review outcomes become durable records, and commission each service separately: ownership of a claim, notifications, and payouts each need their own verified service and acceptance evidence. Owner: GeFi product owner with the engineering owner for #110. Blocks every state marked proposed fixture on G09-S04, G09-S06 and G09-S07.
- Settlement (acceptance clause 2; held, G09-S08): decide whether GeFi ever collects or holds contributions, through which provider, in which currency, with what escrow, refund and withdrawal rules, and who is the legal counterparty. Owner: GeFi commercial owner with legal and finance. Blocks “Collected”, “Available” above zero and “Refunded”. The current page records “Refunds: Not defined yet”.
- Award and payout (held, G09-S09): decide who makes an award after an accepted review, whether an accrued reward is a liability, payee identity and tax checks, the payout provider and schedule, and what happens on a failed payout. Owner: GeFi commercial owner with legal and finance. Blocks “Awarded”, “Reward accrued” and “Paid”. Until decided an accepted submission reads “payment integration unavailable. Nothing was escrowed or paid.”
- Investment in models or bots (held, G09-S10; Originals 01 and 07 Investor/bot-funding): decide whether GeFi ever offers an investment product at all. Owner: GeFi board-level owner with legal and compliance. Needs the five prerequisites quoted on G09-S10. Until decided there is no pooled capital, no contribution, no backer count and no projected return; a bot or model can only be the subject of a development brief.
- Paper bot creation and management (Original 31 Investor/trading-bots) is decided on the portfolio board (G04, #107), not here. This board only fixes that a bot brief funds development work and that an empty denominator reads “Unavailable — no completed simulations”, never NaN.
- Amount wording where no service exists: the current page shows “Available USD 0.00” and “Paid USD 0.00” with the reason beside each. Decide whether to keep a derived zero with its reason (current, kept on this board) or to show “Unavailable” until a provider can report. Owner: GeFi product owner with finance. Blocks nothing; affects G09-S04 and G09-S08.
- Which bounty the simulated journey runs for: at eace4cf7 it is fixed to BNT-0009 and is not linked from the bounty list. This board proposes opening the journey for the bounty chosen in the list (shown for BNT-0007, whose acceptance terms name RUN-2291 and whose artifact labels name MDL-0007 v1.4-draft and RUN-2296). Owner: module owner for #110. Blocks the row actions on G09-S05 and the headings on G09-S06 and G09-S07; the rules, refusals and messages do not change. Until decided the BNT-0009 row on G09-S05 deliberately carries no action, although it is the only bounty open for claims: the journey screens show BNT-0007, so a Claim action on that row would open the wrong record.
- Skill, level and category filters for bounties (Originals 08 and 36): decide whether bounties carry a skill and level taxonomy and who owns it. Owner: module owner for #110. Until decided the list filters by status only, as it does today.
- Learning paths (Original 15 Investor/learning; acceptance of #111): decide whether curated paths are published, who curates and versions them, and whether enrolment is a record or simply opening a path. Owner: GeFi product owner with the documentation owner. Blocks publishing G09-S12 beyond the two proposed paths.
- Cross-device progress (Original 15): decide whether progress is stored per account, what is stored (path, step, content version, time, device), retention and deletion, and the conflict rule when two devices disagree. This board proposes: keep the furthest step per path and show both times. Owner: GeFi product owner with the privacy owner. Blocks the saved, conflict and failed states on G09-S12.
- Certification criteria (acceptance clause 3; held, G09-S13): decide whether GeFi issues any certificate, what it certifies, the assessment and pass rule, the issuer, the identity check, expiry, revocation and public verification. Decide assessments separately from certificates. Owner: GeFi product owner with legal. Until decided no certificate, badge, score, hours-learned or completion claim is shown anywhere.
- Events (Original 15 tabs “Webinars”): decide whether GeFi runs events with registration, reminders and recordings. Owner: GeFi product owner. Until decided the four event cards stay labelled schedule examples with no registration action.
- Community groups, posting and moderation (held, G09-S14; historical #25): decide whether durable groups return, public versus private membership, who approves, capacity, who moderates, and what a report receipt is. Owner: GeFi product owner with trust and safety. Until decided discussion stays two labelled prompts and a report is an unsubmitted draft in page memory.
- Service-acknowledged states without a service (prototype boundary): posting pending → posted REQ-0012 (G09-S03), recorded claim CLM-0019 (G09-S06), recorded outcome REV-0031 (G09-S07), recorded pledge PLG-05 (G09-S04) and saving → saved PRG-0207 (G09-S12) are reached only through the state tabs or a “Check again” action on the pending state. No product control posts, records or saves, by design, because no directory, bounty, review, pledge or progress service exists. Owner: engineering owner for #110 (funding records) and #111 (progress). Each becomes a real transition only when its service returns an ID that can be read back.
- Prototype engine limits recorded, not designed around: (1) only the text search is interactive; the status filter on G09-S05 and “Act as (demo participant)” on G09-S06 and G09-S07 are described in kbd and realised as states, each of which now carries its own rows, tiles and context bar (Closed 2 of 5, Disputed 0 of 5, BNT-0008 claimed; Lena Park refused; each reviewer step with its own log); (2) extra ledgers (tables) and forms cannot be scoped per state, so on G09-S04 “No access” the milestones, terms and pledge form stay drawn although the product would load none of them (tiles, chart and pledge table are hidden); (3) the page heading cannot change per state, so G09-S06 “Deadline passed” (BNT-0004) sits under the BNT-0007 heading, with its own context bar and tiles naming BNT-0004. Owner: design system (G10). Blocks nothing in the product.
- Two guide links on the public homepage still point to an in-preparation section (#1140). Owner: public site owner. Not designed here; G09-S11 links only to published guides and references.
- The existing reference is titled “Read dataset rights and federation readiness” at eace4cf7. Under the owner boundary (a sharing method is explained only inside the data-sharing decision, G03) G09-S11 lists it as “Read dataset rights”. Confirm the retitle and whether its federation-readiness part moves to the sharing-method help on G03 or is kept as a labelled historical study. Owner: documentation owner with the GeFi product owner. Until confirmed the reference keeps its current title in the product; no learning path on this board includes it.

## Acceptance evidence

- G09 acceptance test (audit, 10 Dec 2026): “Agree instruments, settlement and certification criteria before implementation. A prototype clearly distinguishes a draft, pledge, award and payment.” Instruments are put for agreement on G09-S01 and G09-S10, settlement on G09-S08 and G09-S09, certification criteria on G09-S13; each is listed in the decisions with its owner and is rendered as a held panel with a disabled action.
- Draft, pledge, award and payment are distinct: open G09-S01 → the “What each word means here” ledger has eight rows (Draft brief, Posted request, Pledge, Committed, Collected, Review outcome, Award, Payment), each with the record that proves it; only Draft brief, Pledge, Committed and Review outcome exist today, and all four are demo or in-tab records.
- Retain the example brief on G09-S02 → receipt reads “PRJ-014 · Task bounty · USD 4,000.00, reviewed and kept in this tab. Nothing was submitted, awarded or paid.”; retaining the same content again reads “No duplicate was added.”
- Submit a brief with an empty “Ownership and rights” and amount “-5” → two errors: “Describe ownership and rights.” and “Enter an amount in US dollars above 0 and at most 1,000,000,000, for example 4000 or 4,000.50.”; every other field is kept.
- G09-S03 with three local briefs → “Requested in drafts USD 17,000.00” (4,000.00 + 10,000.00 + 3,000.00) labelled as a request, not money; a filter with no match reads “No funding requests match” and names the 3 briefs outside the filter; directory not connected reads “Unavailable”, never “0 requests”.
- G09-S04 for FND-0003 → Target USD 30,000.00 (3 × 10,000.00); all pledges USD 20,000.00 (4); Committed USD 12,500.00 (3 with a draft agreement, 42% of target); not counted USD 7,500.00 (PLG-04, no agreement); Available USD 0.00 and Paid USD 0.00 each with its reason; 12,500.00 + 7,500.00 = 20,000.00.
- Draft pledge of USD 2,500.00 with a draft agreement on G09-S04 → preview “Committed would be USD 15,000.00 (50% of target)”; a pledge of USD 20,000.00 is refused because 12,500.00 + 20,000.00 = 32,500.00 exceeds the 30,000.00 target; neither changes any total until a service acknowledges it.
- G09-S05 → “Platform: 5 bounties. 3 are open, claimed or in review, with USD 9,000.00 in demo pledges. None is escrowed.”; filter “Disputed” shows 0 of 5 with “5 bounties exist outside this filter” and “Show all bounties”.
- G09-S06 as Mateo Silva on BNT-0007 (the journey opened for the chosen bounty, a proposed change from the BNT-0009-only simulation in source) → attaching PR #214 is refused (“GeFi cannot read” it; the claim is kept); attaching PR #212 @ 5be0d14 and requesting review reads “Submission 1 linked to PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296. Waiting for review.”; Lena Park cannot claim (not a Northwind member).
- G09-S07 full journey → 10 log steps = 8 done + 2 refused; the original reviewer cannot decide the dispute; the final state reads “Accepted on second review” and “Reward USD 4,000.00: payment integration unavailable. Nothing was escrowed or paid.” The word “Paid” never appears as a status.
- G09-S08, G09-S09, G09-S10, G09-S13 and G09-S14 each show a HELD panel with owner, prerequisite, options and a disabled action; no control on them collects, awards, pays, invests, certifies or admits a member.
- G09-S11 → “3 of 3 task guides”, “6 of 6 references”; marking a guide read shows “Marked read in this session” and the statement that it is not an assessment, course completion or certificate; searching “zzz” shows “No matching guides” with “Clear guide search”; no row, path or state on G09-S11 to G09-S14 names a data-sharing method.
- G09-S12 → path LP-01 shows 2 of 3 steps marked (67%), LP-02 0 of 2 (not started), 2 of 5 overall; “Resume” opens step 3 of LP-01; after a reload the session state reads “Progress was not saved” with 0 of 5 and no invented history.
- Keyboard: on every screen focus lands on the page heading after navigation; errors move focus to the error summary; held actions stay in reading order and cannot be activated. To be validated, not claimed: screen-reader speech, 200% zoom and signed-in tenant paths.
