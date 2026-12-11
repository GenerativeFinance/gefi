# G02 · Financial model discovery, result, comparison, review, report and export

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G02`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #82 #97 #98 #99 #103 #108 #328 #1138 #1135 #1162

## Journey

1. Find a model — `G02-S01`
2. Read a specification — `G02-S02`
3. Calculate in the browser — `G02-S03`
4. Keep the result — `G02-S05`
5. Open model results — `G02-S08`
6. Selected result — `G02-S09`
7. Compare with baseline — `G02-S10`
8. Checks — `G02-S11`
9. Review — `G02-S12`
10. Report — `G02-S13`
11. Export — `G02-S14`
12. Reopen and verify — `G02-S15`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G02-S01 | `/explore/models` | Reuse + new state | Find a model by the question it answers | 4 |
| G02-S02 | `/explore/models/[slug]` | Reuse + new state | Model page | 4 |
| G02-S03 | `/explore/models/cash-flow-runway#try` | Reuse + new state | Cash-flow & runway | 6 |
| G02-S04 | `/explore/models/cash-flow-runway#try (edge inputs)` | Reuse + new state | How runway is counted | 3 |
| G02-S05 | `/explore/models/cash-flow-runway?result=LOCAL-RUN-88b1fd41 (proposed)` | New screen | Keep this result | 8 |
| G02-S06 | `(shared label) used on every result route in this board (proposed)` | New screen | What kind of result is this? | 3 |
| G02-S07 | `/models` | Reuse + new state | Model registry | 4 |
| G02-S08 | `/models/[slug]/results` | Reuse + new state | Model results | 8 |
| G02-S09 | `/models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291` | Reuse + new state | Atlas cash-flow & runway | 6 |
| G02-S10 | `/scenarios?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291` | Reuse + new state | Scenario Studio | 7 |
| G02-S11 | `/evaluation?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291` | Reuse + new state | Evaluation | 4 |
| G02-S12 | `/reviews?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291` | Reuse + new state | Financial review packet | 9 |
| G02-S13 | `/reports?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291` | Reuse + new state | Reports | 5 |
| G02-S14 | `/reports … “Preview JSON export” dialog (Export selected snapshot)` | Reuse + new state | Export selected snapshot | 9 |
| G02-S15 | `/reports (Reopen a downloaded report)` | Reuse + new state | Reopen a downloaded report | 5 |
| G02-S16 | `/models/startup-runway-tracker/results?source=persisted&run=RUN-2301 (proposed)` | New screen | Authorized run | 9 |
| G02-S17 | `/explore/models/credit-oracle` | Reuse + new state | Credit Oracle | 2 |

### G02-S01 · Find a model by the question it answers

- **Route:** `/explore/models`
- **Kind:** Reuse + new state
- **Issues:** #328 #97
- **Lede:** 92 model records, each with its real availability. One runs in your browser now, one has a sample result you can read, and 90 are research specifications that describe intended behaviour.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S01.all` | All 92 | 92 of 92 models shown — 1 model is available to run, 1 has a sample you can read, and 90 are research specifications with no result. Each card says which. | Try the calculator → `G02-S03` |
| `G02-S01.empty` | No match | No models match “carbon credits”. — Nothing in the catalogue answers that yet. This is an empty search, not an error and not an outage. Try fewer words, another job, or clear the filters. You can also tell us the question you need answered; that opens a separate contact page and nothing is sent from here. | Open the calculator → `G02-S03` |
| `G02-S01.filtered` | Filtered | 1 of 92 models match “forecast cash · available to run” — Showing 1 of 92. Filters applied: job “forecast cash”, availability “available to run”. The other 91 records are still in the catalogue and come back when you clear the filters. | Open the match → `G02-S03` |
| `G02-S01.down` | Temporarily unavailable | The calculator is temporarily unavailable — You cannot run a calculation right now. The worked example and the method are still readable. This model normally runs in your browser; it is not a research specification, which has never had a result. | See result kinds → `G02-S06` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Model record | One entry in the public inventory, built from the 92 repository definitions | count · integer · lib/site/inventory.ts (INVENTORY) |
| Available to run | A calculation the visitor can execute now, in the browser | 1 record · label from AVAILABILITY_LABEL.run |
| Sample available | A published sample result exists; there is no working model | 1 record · AVAILABILITY_LABEL.sample · EVAL-0440, synthetic calibration |
| Research specification | A written description of intended behaviour; no run, no result | 90 records · AVAILABILITY_LABEL.spec |
| Total | Available to run + Sample available + Research specification = 1 + 1 + 90 = 92 | records · integer |
| Count line | “{matches} of 92 models shown” or “{matches} of 92 models match {filters}”; matches and the cards come from the same filtered set | records · integer · filterInventory (lib/site/inventory.ts) |
| Price | Not shown on catalogue cards; a model page states “No confirmed model price.” until a sourced price exists | text |
| Result kind | The label a result would carry if opened: Browser-local for the calculator, Demo fixture (synthetic sample) for EVAL-0440, None for a research specification | text · one of the five labels defined on G02-S06 |
| EVAL-0440 | Identifier of the one published sample evaluation (Credit Oracle, synthetic calibration data). No metric from it is shown in the catalogue | text · demo fixture |

#### Keyboard and focus

- Tab order: skip link, search field, Clear filter, job and availability filters, the three cards in reading order (one button each), then the example-rows table region and its Open buttons, named with the model (“Open Credit Oracle”).
- Typing in search filters the list; the count is announced through a polite status region (“1 of 92 models match”), at most once per pause in typing.
- Enter or Space on a card button opens the model; focus lands on that page’s h1. Back returns focus to the button that was used.
- No match: focus stays in the search field; “Clear filter” is the next tab stop, and clearing announces “92 of 92 models shown”.
- At 390 px the “Filters” disclosure is a button with aria-expanded; Escape closes it and returns focus to the button.

#### Narrow widths (390 / 320)

- 390: summary tiles stack to one column; filters collapse under a “Filters” disclosure so the first card is in the first viewport (the audit found filters filling the first viewport).
- 320: example-rows table scrolls sideways inside its labelled region; card rows wrap label above value.
- 200% zoom: summary tiles and cards become one column, the search field and Clear filter stack, and the table scrolls only inside its own region; no text below 12 px, tap targets 44 px.

#### Reuse

- /explore/models (page.tsx, RunwayCard, EntryCard) — Heading “Find a model by the question it answers”, filters, count line “of 92 models shown”, availability labels, “Don’t see your question?” — A “Result kind” line on every card and the 1 + 1 + 90 summary so a specification is never mistaken for a result
- lib/site/inventory.ts — AVAILABILITY_LABEL: Available to run / Sample available / Research specification / Temporarily unavailable — The Temporarily unavailable card state drawn explicitly (label exists, state was not designed)

#### Notes

■ OBSERVED 10 Dec 2026: /explore/models fits 390 px with no horizontal overflow; filters fill the first viewport. ■ SOURCE eace4cf7: 92 definitions, labels quoted from inventory.ts. ○ PROPOSED: result-kind line, 1 + 1 + 90 summary, collapsed filters at 390. Original 17 Investor/model-categories: its search/sort taxonomy is answered by the existing job and availability filters; the count is derived from the same filtered set as the cards and no price or rating is shown. Implementation child: #328. Each state now scopes the frame: “No match” hides the cards and rows, “Filtered” shows only the one match, and “Temporarily unavailable” marks the calculator card unavailable. The screen-level next-action row stays the same in every state (engine limit, recorded in meta).

### G02-S02 · Model page

- **Route:** `/explore/models/[slug]`
- **Kind:** Reuse + new state
- **Issues:** #328 #97
- **Lede:** Each model page says plainly what exists for that model: a research specification, a sample you can read, or nothing at this address. Nothing runs on this page.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S02.spec` | Research specification | This is a research specification, not a working model. — It describes what the model is designed to do. Any study listed under evidence is labelled “Historical study”: a past study kept for reading, not a result of this model. | Try the runway model instead → `G02-S03` |
| `G02-S02.nosummary` | Summary missing | The summary for this specification hasn’t been written yet. — The status panel and the evidence list are still shown, and the availability label is unchanged. Nothing generic is put in place of the missing summary. | Back to all models → `G02-S01` |
| `G02-S02.notfound` | Unknown address | Model not found — The address does not match any of the 92 records. No near match is opened in its place. | Back to all models → `G02-S01` |
| `G02-S02.sample` | Sample (Credit Oracle) | This model has a sample evaluation, not a working model. — You can inspect a synthetic credit evaluation, EVAL-0440, made on a synthetic calibration set. It is not a score for any borrower and no borrower inputs are requested. There is no confirmed model price. | Open the Credit Oracle page → `G02-S17` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Reference | Experiment ID of the repository definition, for example GF-M44 | text · catalogue-definitions.json (experimentId) |
| Historical study | A dated study preserved for reading. Not a GeFi product requirement and not a result of this model | label · applied per evidence item |
| Sample | A published example output on synthetic data (EVAL-0440 for Credit Oracle) | label “Demo fixture · synthetic sample” |
| Availability | One of the four inventory labels; shown in the Status panel | text · AVAILABILITY_LABEL |
| Result kind label | The label shown per section: Research specification, Historical study, or Next action (a link, not a result) | text · G02-S06 vocabulary |
| Price | “No confirmed model price.” until a sourced price exists; never a zero | text |

#### Keyboard and focus

- Tab order: breadcrumb “All models”, in-page links (Research, Coverage where present), the primary action “Try the runway model instead”, then status panel links.
- In-page links move focus to the target section heading (tabindex −1), so the next Tab continues inside that section.
- On arrival focus is on the h1; the label “Research specification · no result” is part of the heading’s accessible description, so it is read with the model name.
- Not found: focus lands on the h1 “Model not found”, announced as an alert; the first tab stop is “Back to all models”.

#### Narrow widths (390 / 320)

- 390: the status panel moves below the main column; the primary action stays directly under the lede.
- 320: the sections table scrolls sideways inside its region; definition list stacks label above value.
- 200% zoom: the status panel drops below the sections, the sections table scrolls inside its region, and the primary action stays under the lede with no fixed heights.

#### Reuse

- /explore/models/[slug]/page.tsx — Headline sentences quoted above, “What it is designed to do”, “Research and validation evidence”, “What you can do now”, “Status”, privacy line — Result-kind chip beside the h1; “Historical study” label on recorded studies; the four states drawn side by side
- “Model not found” metadata title — The not-found response — A next action back to the catalogue

#### Notes

■ SOURCE eace4cf7: all quoted sentences are from (public)/explore/models/[slug]/page.tsx. ○ PROPOSED: result-kind chip, Historical study label. No rating, certification, price or performance claim is shown. The h1 is fixed per screen in the prototype, so the “Unknown address” and “Sample (Credit Oracle)” tabs are template variants: the not-found page’s real h1 is “Model not found”, and Credit Oracle has its own page (G02-S17). Fund Cash-Flow and LP Treasury catalogue links open this page as the example layout; the context bar names the record that was chosen.

### G02-S03 · Cash-flow & runway

- **Route:** `/explore/models/cash-flow-runway#try`
- **Kind:** Reuse + new state
- **Issues:** #328 #97 #99 #1138
- **Lede:** How many months will our cash last, and which assumption moves that most? Change any input and select Calculate. Your result is compared with the sample baseline. Nothing leaves this browser tab.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S03.current` | Current result | Your result · calculated in this tab — With revenue growth at 3.0% instead of 6.0%, cash falls below zero in Sep 2028 (−179,205 USD). Runway is 20 months. The baseline ends Dec 2028 at +1,196,313 USD. Closing cash reconciles to opening cash plus every month’s net cash flow. | Keep this result → `G02-S05` |
| `G02-S03.stale` | Out of date | Out of date. — You changed an input after calculating. Select Calculate to update. The previous numbers stay visible, marked out of date, and are not rewritten. Download is available after a current calculation. | Recalculate |
| `G02-S03.invalid` | Input error | Nothing was calculated. — The fields that need attention are listed at the top of the form, each with its message, for example “Enter a monthly rate above −100% and at most 100%. For 2% type 2.” Your last result, if any, is marked out of date. Nothing is calculated from a partly valid form. | Correct and calculate |
| `G02-S03.noresult` | No result yet | No result yet. — Select Calculate to run the model on the inputs shown. Until then there is no number, chart or download. Nothing has been calculated; this is not a result of zero. | Calculate |
| `G02-S03.offline` | Offline | You are offline. The calculator still works. — The calculation runs in this tab and needs no connection. Calculate, the chart, the exact-values table and the download all work. Links to other pages need a connection. | Keep this result → `G02-S05` |
| `G02-S03.edge` | Edge: 0 months | Runway can be 0 months even when cash recovers — Opening cash 100,000 with 20% growth goes below zero in the first month and is positive again from Dec 2027. Runway stays 0 months, because it counts full months before the first shortfall; the later recovery is shown beside it. | Open the edge result → `G02-S04` |

#### Fields

| Field | Detail |
|---|---|
| oc | Opening cash (USD) · Enter a USD amount from 0 to 1,000,000,000,000, digits only (for example 5400000). · 5400000 · ^([0-9]{1,12}\|1000000000000)$ |
| gr | Monthly revenue growth (%) · Enter a monthly rate above −100% and at most 100%. For 2% type 2. · 3 · ^-?[0-9]{1,2}(\.[0-9]+)?$\|^100$ |
| gm | Gross margin (%) · Enter a margin from 0 to 100. For 72% type 72. · 72 · ^([0-9]{1,2}(\.[0-9]+)?\|100)$ |

#### Chart → table

Month-end cash · your result and the sample baseline (USD, Month-end). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Revenue (month t) | first-month revenue × (1 + growth)^(t−1) | USD · t = 1..24 · MDL-0007 v1.3 |
| Net cash flow (month t) | revenue × gross margin − first-month opex × (1 + opex growth)^(t−1) | USD per month · Jan 2027 = 180,000 × 0.72 − 400,000 = −270,400 |
| Month-end cash | previous month-end cash + net cash flow; opening cash is the balance on Dec 31, 2026 | USD · whole dollars, rounded for display only |
| Runway | Number of full months before month-end cash first goes below zero; “24+” when it never does inside the horizon | months · integer · code: first negative month index − 1 |
| First month below zero | The earliest month-end with cash < 0, shown with that balance | month + USD · “none” when runway is 24+ |
| Closing cash | Month-end cash for Dec 2028 = opening cash + sum of 24 net cash flows (5,400,000 − 6,327,715 = −927,715) | USD · check C-01 tolerance 0.50 |
| Difference from baseline | your closing cash − RUN-2291 closing cash = −927,715 − 1,196,313 = −2,124,028 | USD · signed |
| Result ID | LOCAL-RUN-88b1fd41: an identifier made in this browser for this calculation; shown on demand under “Advanced details” | text · not a server record |
| Inputs and accepted ranges | Opening cash: whole USD, 0 to 1,000,000,000,000. Monthly revenue growth: above −100% and at most 100%. Gross margin: 0 to 100%. Entered as plain numbers (3 means 3%) | USD or % · validated before any calculation · runway-try.tsx |
| What you changed | Every input whose value differs from the sample baseline, written as baseline → yours. Here: growth 6.0% → 3.0% (1 of 6) | list |
| Sample baseline | RUN-2291: the six sample inputs with 6% growth; closing cash +1,196,313 USD, runway 24+, no month below zero | USD · demo fixture · same for everyone |
| Period and units | 24 month-ends, Jan 2027 – Dec 2028; amounts in USD shown as whole dollars | monthly · USD |
| Out of date | The inputs on the form differ from the inputs of the result on screen | state · no download until recalculated |

#### Keyboard and focus

- Tab order: six inputs in visual order, Calculate, Reset to sample, result region, Chart / Exact values table toggle, Download, Keep this result.
- Enter in any input submits. On success focus moves to the result heading and the status “Calculated in this tab · not saved” is announced politely.
- On error focus moves to the error summary (role alert); each summary link moves focus to its field, which has aria-invalid and its message linked by aria-describedby.
- Editing an input after a result announces “Out of date” once, not on every keystroke.
- Chart toggle buttons use aria-pressed; the table region is focusable and scrolls with arrow keys.
- Offline: a polite status says “You are offline. The calculator still works.” once; no control is disabled.

#### Narrow widths (390 / 320)

- 390: inputs one per row with 44 px controls; result tiles stack; chart keeps 24 bars with first/last labels only, and the Exact values table is the recommended view.
- 320: exact-values table scrolls inside its labelled region (min width 420 px); the outcome sentence wraps and never truncates the month or amount.
- 200% zoom: form and result become a single column; Calculate stays visible after the last input without horizontal scrolling.

#### Reuse

- /explore/models/cash-flow-runway (RunwayTry, components/site/runway-try.tsx) — The working calculation, six inputs, validation messages, “Your result · calculated in this tab”, “Out of date.”, “Download result (JSON)”, the data-use table (Used / Processed / Who sees it / Training / Kept / Download holds) — Human-readable outcome sentence first; changed-inputs line; baseline difference tile; result ID under Advanced details; a next-action row
- Worked example · Atlas Runway Plan (same page) — Baseline 24+ mo, downside 19 mo, “Show the 24 months as a table” — Chart and exact-values table for the visitor’s own result, same component as the worked example
- calculateSessionRun (lib/m8/model-workspace.ts) — The bounded local calculator shared with the workspace — Nothing. The calculation is preserved unchanged

#### Notes

■ OBSERVED 10 Dec 2026: at 3% growth the calculation gives 20-month runway, Sep 2028 shortfall, −927,715 closing cash. ■ SOURCE eace4cf7: quoted copy from runway-try.tsx. ○ PROPOSED: outcome sentence order, changed-inputs line, Keep action, result details under the existing “Advanced details” disclosure (today it lists the worked example’s Model, Assumptions and Runs), and an error summary (today the status reads “{n} inputs need attention. Nothing was calculated.” and focus moves to the first invalid field). The calculation itself is unchanged. On the real page the growth field starts at 2 and Reset to sample sets 6; the default 3 here is the fixture. Real result IDs are LOCAL-RUN- plus a full UUID; the short form is the fixture. ○ PROPOSED: the Offline state wording; offline use of the calculator was not exercised in the audit. Implementation child: #328.

### G02-S04 · How runway is counted

- **Route:** `/explore/models/cash-flow-runway#try (edge inputs)`
- **Kind:** Reuse + new state
- **Issues:** #99 #103 #328
- **Lede:** Runway counts full months before the first month-end below zero. The same rule gives 0 months when cash runs out at once and later recovers, 20 months for your 3% result, and “24+” when cash never goes below zero inside the period.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S04.recovers` | 0 months, recovers | Runway 0 months · cash recovers from Dec 2027 — Cash is below zero at the end of Jan 2027 (−170,400 USD) and stays below through Nov 2027. It is positive again from Dec 2027 (+156,632 USD) and closes Dec 2028 at +40,176,571 USD. Runway is still 0 months, because it counts full months before the first shortfall. | Back to the calculator → `G02-S03` |
| `G02-S04.never` | Contrast: 24+ | For contrast: never below zero reads “24+” — RUN-2291 (6% growth, demo) has no month-end below zero, so runway reads “24+” and first month below zero reads “none”. “24+” is not “24”: it means the horizon ended first. | Compare the demo runs → `G02-S10` |
| `G02-S04.boundary` | Contrast: 20 months | For contrast: below zero late, and it stays there — The 3% result goes below zero in Sep 2028 (month 21) and stays below, so runway is 20. The same rule gives 0 here because the first negative month is month 1. | Open the 3% result → `G02-S03` |

#### Chart → table

Month-end cash · edge inputs (USD, Month-end). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Runway | index of first month with month-end cash < 0, minus 1. Here: month 1 − 1 = 0 | months · integer · lib/m8/fixtures.ts runwayMonths |
| First month below zero | Jan 2027: 100,000 + (180,000 × 0.72 − 400,000) = 100,000 − 270,400 = −170,400 | USD |
| Lowest point | minimum month-end cash over the 24 months = −1,111,513 in Jul 2027 (net cash flow turns positive in Aug 2027: +35,526) | USD · month |
| Back above zero | first month-end ≥ 0 after the first shortfall = Dec 2027, +156,632 | USD · month · informational, does not change runway |
| Months below zero | count of month-ends with cash < 0 = 11 (Jan – Nov 2027) | months · integer |
| Closing cash | Dec 2028 month-end = +40,176,571 | USD |
| What this means | Funding needed to stay at or above zero = the lowest point = 1,111,513 USD, across the 11 month-ends Jan – Nov 2027 | USD · informational |
| 24+ | No month-end below zero inside Jan 2027 – Dec 2028; the horizon ended first. Not the number 24 | text |

#### Keyboard and focus

- Tab order: the three shown inputs, Calculate, the outcome tiles (read in order: result, first month below zero, lowest point, back above zero, closing cash, what this means), Chart / Exact values table toggle, the “Why the two readings differ” table region, next actions.
- The outcome sentence is first in the result region, so “0 full months of runway” is read before any positive number.
- “Exact values table” is a toggle button with aria-pressed; when pressed, focus stays on the button and the next Tab enters the scrollable table region.
- The ringed month (Jan 2027) is named in the chart’s text alternative; the ring is not the only cue, and negative bars are hatched as well as coloured.

#### Narrow widths (390 / 320)

- 390: six tiles stack; the “What this means” tile stays directly under the headline.
- 320: the “Why the two readings differ” table scrolls inside its region.
- 200% zoom: chart height is kept; labels reduce to first and last month, values remain available in the table.

#### Reuse

- RunwayTry result card (runway-try.tsx) — Result layout, runway and first-shortfall wording, reconciliation line — “Back above zero” and “Lowest point” lines, shown only when cash recovers after a shortfall
- Method and inputs table (same page) — All six formula rows — Replace the Runway row text with “full months before month-end cash first goes below zero (“24+” if never)”

#### Notes

△ PROPOSED FIXTURE: edge inputs from the brief; arithmetic verified (−170,400; lowest −1,111,513 Jul 2027; +156,632 Dec 2027; +40,176,571). ■ SOURCE: runwayMonths returns first negative month − 1. ○ PROPOSED: recovery lines and the method-table wording fix. The “last month with cash ≥ 0” wording is on the public method table today; replacing it is the copy fix recorded as a decision for the MDL-0007 owner.

### G02-S05 · Keep this result

- **Route:** `/explore/models/cash-flow-runway?result=LOCAL-RUN-88b1fd41 (proposed)`
- **Kind:** New screen
- **Issues:** #82 #328 #99 #1138
- **Lede:** A result disappears when you reload unless you keep it. You can keep one selected result in this browser, or download it and reopen the file later. Either way it stays on your device and is checked again when it is opened.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S05.notkept` | Not kept | This result is not kept — Nothing is kept after reload. If you reload or close this tab now, the result is gone and the page will say so rather than show another result. | Keep in this browser |
| `G02-S05.lost` | Reloaded · not kept | Run LOCAL-RUN-88b1fd41 is not available in this session — The address still names the result, but nothing was kept. A result that is not kept or downloaded disappears on refresh. The requested result was not replaced with another one. The sample baseline is offered below as a separate, labelled choice. | Recalculate → `G02-S03` |
| `G02-S05.kept` | Kept · restored | Restored after reload: the same result — Result LOCAL-RUN-88b1fd41 was kept in this browser on 10 Dec 2026 and recalculated just now. Runway 20 months, first below zero Sep 2028 (−179,205 USD), closing cash −927,715 USD: all three match the kept summary. | Open in the demo workspace |
| `G02-S05.stale` | Kept · inputs changed | Out of date: the form no longer matches the kept result — You changed growth from 3 to 4 after restoring. The kept result still shows its own inputs and values, marked out of date. It is replaced only when you calculate and choose to keep the new result. | Recalculate → `G02-S03` |
| `G02-S05.mismatch` | Mismatch | Not reproduced: the kept result does not match its own inputs — Recalculating the kept inputs gives closing cash −927,715 USD, but the kept summary says −680,627 USD. No headline result is shown. Both numbers are listed with the field that differs. This can happen if the kept record was edited or damaged. | Reopen a downloaded file → `G02-S15` |
| `G02-S05.version` | Model version changed | This result was calculated with an earlier model version — The kept record says MDL-0007 v1.3. When the page runs a later version, the kept result is shown read-only with its own version and is not silently recalculated under the new one. | Recalculate → `G02-S03` |
| `G02-S05.carry` | Carry to workspace | Open this result in the demo workspace? — This carries the six inputs, MDL-0007 v1.3 and the result ID LOCAL-RUN-88b1fd41 into the demo workspace in this browser. Nothing is sent to a server and nobody else can see it. The workspace recalculates the inputs and shows the result only if runway 20 months, Sep 2028 (−179,205 USD) and closing cash −927,715 USD all match. It stays a browser-local result. | Confirm and open in the demo workspace → `G02-S09` |
| `G02-S05.blocked` | Storage unavailable | This browser will not let the page keep a result — Private windows and some settings block storage. The result on screen is unaffected. Nothing was kept and the page says so; it does not show a “kept” confirmation. | Preview the export → `G02-S14` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Kept record | inputs (6), model ID and version, assumptions version, result ID, calculated-at time, summary (runway, first month below zero, closing cash) | browser storage · one record per model · proposed |
| Restored | kept summary equals the summary recalculated from kept inputs (closing cash within 0.50 USD, runway and first month equal) | boolean · checked on every load |
| Not reproduced | any of the three summary values differs after recalculation | state · both values shown |
| Out of date | current form inputs differ from the inputs of the selected result | state · existing “Out of date.” rule (inputSignature) |
| Result ID | LOCAL-RUN- followed by an identifier generated in the browser; identifies a calculation, not a person | text · shown under Advanced details |
| Carried record | What “Open in the demo workspace” hands over after confirmation: the six inputs, model ID and version, and the result ID. Monthly values are recalculated on arrival and must match | browser only · not sent to a server · proposed |
| Result missing | The address names a result ID that is not in this tab and was not kept. Different from “no result yet” and from a result of zero | state · nothing substituted |
| Selected result summary | Runway 20 months; first month below zero Sep 2028 (−179,205 USD); closing cash −927,715 USD, Dec 2028 | months · USD · same values as G02-S03 |

#### Keyboard and focus

- Tab order: the four cards in reading order, “Keep in this browser”, Download result (JSON), “Open in the demo workspace”, then next actions.
- “Keep in this browser” is a button with aria-pressed; activating it announces “Kept in this browser. Remove at any time.” and focus stays on the button.
- After reload focus starts at the top of the page; a polite status announces “Restored the result you kept in this browser”. The missing-result and not-reproduced headings are announced as alerts, and the first tab stop inside the panel is Recalculate.
- “Open in the demo workspace” opens a confirmation dialog: focus moves to its heading, Tab cycles between “Confirm and open in the demo workspace” and Cancel, Escape is Cancel and returns focus to the button with nothing carried. Confirm opens the workspace result, focus lands on its h1 and “Opened LOCAL-RUN-88b1fd41 in the demo workspace. Recalculated and matched.” is announced.
- “Remove from this browser” asks for confirmation in a dialog; Escape cancels and returns focus to the button; confirming announces “Removed from this browser.”
- Storage blocked: activating Keep announces an alert “This browser will not let the page keep a result”; aria-pressed stays false.

#### Narrow widths (390 / 320)

- 390: the four cards stack; each card’s action is full width, 44 px high; the selected-result tile stays first.
- 320: summary tiles stack; the long result ID wraps on its hyphen groups and is never truncated; the confirmation dialog is full screen with Confirm above Cancel.
- 200% zoom: state panel text reflows; the kept and recalculated numbers of a mismatch are listed one per line, never side by side.

#### Reuse

- runway-try.tsx data-use table — “Kept: Nothing after reload”, “Who sees it: Only you, unless you share the download”, “Training: Not sent, so not used” — The Kept row becomes a choice with its own readback; the other rows stay
- financial-journey.tsx AvailableRunChooser — “Run … is not available in this session” and its explanation; never substitutes another run — The same panel on the public calculator when the address names a result that was not kept
- report-reopen.tsx “Reopen a downloaded report” — Recompute-and-compare with “Reproduced / Not reproduced” — The same check applied to the kept record on reload
- Nothing (no public-to-workspace hand-over exists at eace4cf7) — — — “Open in the demo workspace” with an explicit confirmation listing what is carried (audit gap: carry local calculations only with explicit confirmation)
- workspace-provider.tsx beforeunload warning — Warning before leaving with unsaved local work (workspace) — Nothing on the public page; recorded so the two behaviours stay distinct

#### Notes

■ OBSERVED / SOURCE: public results are lost on reload (“Kept: Nothing after reload”); workspace runs live in browser memory. ○ PROPOSED: opt-in keep, reload check, missing / stale / mismatch / storage-blocked states. ○ PROPOSED: confirmed carry into the demo workspace. △ PROPOSED FIXTURE: kept record and the earlier-version case. Storage behaviour in a real browser was not exercised. Today the public download is named “{result ID}-runway-result.json” and the reopen reader lives on the workspace /reports page. Implementation children: #328 (keep, carry), #82 (durable run).

### G02-S06 · What kind of result is this?

- **Route:** `(shared label) used on every result route in this board (proposed)`
- **Kind:** New screen
- **Issues:** #82 #97 #103 #108 #328
- **Lede:** Every result in GeFi carries one of five labels, in words, next to its title. The label says where the numbers came from, who can see them and whether they survive a reload.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S06.rule` | Rule | One label per result, never colour alone — The label is text in the context bar and next to the result title. When two results are compared, each keeps its own label; a comparison of a browser-local run with a demo fixture is itself browser-local. | Open a browser-local result → `G02-S09` |
| `G02-S06.unknown` | Unknown source | A result with no known source shows no numbers — When a result’s source is not the demo and saved runs are not connected, the page says the saved workspace is unavailable and that nothing was put in its place. A result is never shown under a guessed label. | Open the registry → `G02-S07` |
| `G02-S06.mixed` | Mixed comparison | A comparison takes the most private label of its two sides — LOCAL-RUN-88b1fd41 (browser-local) against RUN-2291 (demo fixture) is shown and exported as browser-local. An authorized run compared with a browser-local run is browser-local too, and cannot be recorded as an authorized comparison. | Open the comparison → `G02-S10` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Privacy scope | Where the inputs and result are held and who can read them | text · one of: public document, fictional sample, this browser, people with project access |
| Comparison label | the more private of the two sides’ labels, ordered demo fixture < authorized run < browser-local for recording purposes | label · rule |
| Durable run ID | An identifier issued by the workspace service that reopens the same run for an authorized person | text · depends on #82 |
| Classification (export) | The export field “classification”; “local demo; no approval or verification” for demo and browser-local results | text · gefi.local-demo-report.v1 |
| Result kind label | Exactly one of: Historical study, Research specification, Demo fixture, Browser-local, Authorized run. Written as text in the context bar and beside the result title | text · never colour alone |
| Survives reload | Whether the same result is shown after the page is reloaded without any action by the user | yes · no · only if kept or downloaded |

#### Keyboard and focus

- Tab order: the five cards in reading order (one button each), the label-behaviour table region, next actions.
- Cards are articles with a heading; the button name includes the label (“See a specification page, Historical study”).
- The table region is focusable and scrolls with arrow keys; row headers are the labels, so each cell is announced with its label and column.
- Labels in the context bar are plain text, not buttons, and are part of the heading’s accessible description; opening an example moves focus to that page’s h1.

#### Narrow widths (390 / 320)

- 390: five cards stack; the behaviour table scrolls sideways inside its region with the Label column first.
- 320: card rows stack label above value; card buttons are full width, 44 px.
- 200% zoom: reading order is unchanged; label chips wrap under titles and the table keeps its own scroll.

#### Reuse

- Shell context axes (components/m8/shell) and public status pills (“Available to run”, “Runs in your browser”) — Existing places where scope is already stated — One shared vocabulary of five labels across public and workspace
- StatePanel “Persisted workspace unavailable” — No fixture fallback for a non-demo source — Listed as the unknown-source rule
- RunIdentityBar / BoundContextBar (prior boards B3, B4) — Exact IDs in the context bar — The result-kind label as a required part of that bar

#### Notes

○ PROPOSED vocabulary built from existing labels. ■ SOURCE: “Persisted workspace unavailable” and the public pills are quoted from eace4cf7. △ PROPOSED FIXTURE: Authorized run.

### G02-S07 · Model registry

- **Route:** `/models`
- **Kind:** Reuse + new state
- **Issues:** #97 #82
- **Lede:** Choose a model to work with. The registry lists the demo model you can calculate with and the research definitions from the repository, and says which source you are looking at.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S07.demo` | Source: demo | Showing the demo registry — Three sources: Repository catalogue, Demo workspace and Tenant workspace. You are on Demo workspace; the source is named in the context bar and on every row. | Open model results → `G02-S08` |
| `G02-S07.persisted` | Source: tenant workspace | Persisted registry unavailable — Saved models, versions and capabilities from your workspace are not connected. The list is empty because nothing could be read, not because you have no models. No demo model is shown in its place. | Check saved runs → `G02-S16` |
| `G02-S07.nomatch` | No match | No matching specifications — Search by name, slug or experiment ID, or clear the filters. This is an empty filter result, not a service failure. | Clear the catalogue filters |
| `G02-S07.unavailable` | Model unavailable | Runway narrative explainer is unavailable — This model cannot be calculated in the demo workspace. The cash-flow model is not opened in its place. | Choose another model |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Record type | Demo model, repository definition, definition with sample, definition with recorded fixtures | text · lib/m8/model-workspace.ts MODELS and catalogue-definitions.json (92 entries) |
| Source | Repository catalogue (no parameter), Demo workspace (source=demo) or Tenant workspace (source=persisted) | text · the tenant source is not connected at eace4cf7 |
| Results link | The address /models/[slug]/results; what it opens depends on record type (see next screen) | route |
| Result kind | The label the results page will carry: Demo fixture or Browser-local for MDL-0007, Demo fixture (synthetic sample) for EVAL-0440, Recorded public fixtures for the renewable cases, None for a research specification | text · G02-S06 vocabulary |
| Research definitions | 92 repository definitions in total, the same 92 as the public catalogue | count · integer · catalogue-definitions.json |
| Saved models | Models stored by the workspace service. “None shown” here means not connected; it is not a count of zero | status · tenant source not connected |

#### Keyboard and focus

- Tab order: source links (aria-current on the selected one), search field, Clear filter, table region, then one “Open results” button per row, named with the model (“Open results for Credit Oracle”).
- Typing in search announces the count politely (“2 of 5 models match”); with no match the rows and their buttons are removed and “Clear filter” is the next tab stop.
- Opening results moves focus to the destination h1; Back returns focus to the row button that was used.
- Switching source to Tenant workspace announces “Persisted registry unavailable” as a status and keeps focus on the source link.

#### Narrow widths (390 / 320)

- 390: the table scrolls sideways inside its region; the Model column stays first; row actions are 44 px high.
- 320: source links wrap to two lines; the search field and Clear filter are full width and stacked.
- 200% zoom: summary tiles stack above the table; the table keeps its own horizontal scroll and the page does not scroll sideways.

#### Reuse

- /models (page.tsx: Catalogue, Registry, StatePanel) — h1 “Model registry”, source links “Repository catalogue” (/models), “Demo workspace” (/models?source=demo), “Tenant workspace” (/models?source=persisted), “Model specifications” list, filters “Apply catalogue filters / Clear catalogue filters”, panels “Persisted registry unavailable”, “No matching specifications”, “No matching demo models” — A “Results link opens” column and a result-kind column so the destination is known before opening
- FinancialJourney StatePanels (on /models/builder, not on /models) — “Demo model not found”, “{model} is unavailable” with “Choose another model” — Drawn here as the registry’s Model unavailable state so the reason is known before leaving the list

#### Notes

■ SOURCE eace4cf7: h1, tabs and quoted panels. ○ PROPOSED: results-link and result-kind columns, and a single list that shows the demo model beside repository definitions (today they are separate sources). Signed-in registry was not observed. Implementation child: #82 (#97 is closed).

### G02-S08 · Model results

- **Route:** `/models/[slug]/results`
- **Kind:** Reuse + new state
- **Issues:** #82 #97 #103
- **Lede:** What you can open here depends on the kind of model record. A calculator opens its selected run, a sample opens its sample evaluation, and a research specification says plainly that no results exist. Each offers one next action.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S08.spec` | Research specification | No results for a research specification — Fund Cash-Flow Modeler (GF-M39) is a research definition. Nothing has been run, so there are no results, no run history and no chart. This is “none exist”, not zero and not an error. | Open the runway result → `G02-S09` |
| `G02-S08.unresolved` | Run not resolved | Authorized renewable result unavailable — This view cannot open or authorize that run. Nothing else is shown in its place. | Check saved runs → `G02-S16` |
| `G02-S08.sample` | Sample | A sample evaluation, not your results — Credit Oracle has one published sample, EVAL-0440, on synthetic calibration data. It is shown read-only with its own period and metric definitions. No borrower data is requested and no run can be started. | Open the sample evaluation → `G02-S11` |
| `G02-S08.recorded` | Recorded fixtures (existing) | Recorded public fixtures · authorized execution unavailable — No authorized renewable run is loaded here. These are accepted synthetic worked cases and retained reference outputs, not your project’s results. Reading a case creates no run, model activation or approval. The version, the selected case and the displayed source travel together in the address. | Back to the registry → `G02-S07` |
| `G02-S08.inconsistent` | Selection inconsistent | Selected evidence unavailable — The case and version selection is unknown, duplicated or inconsistent. No financial values are displayed. Choose a listed case to recover. | Choose a listed case |
| `G02-S08.loading` | Loading | Loading and checking the selected public evidence… — Values appear only after the selection has been checked; nothing from a previous selection stays on screen. | Back to the registry → `G02-S07` |
| `G02-S08.notfound` | Unknown slug | Model not found — The address matches none of the 92 model definitions. No near match is opened in its place. | Return to registry → `G02-S07` |
| `G02-S08.calculator` | Calculator | Cash-flow & runway results open on the selected run — Startup Runway Tracker is the repository name of Cash-flow & runway. Its results are the selected run of MDL-0007 v1.3: outcome, period, units, changed inputs, baseline, chart and table. You choose to open it; the page does not redirect on its own. | Open the selected result → `G02-S09` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Record type | calculator · sample · recorded public fixtures · research specification, resolved from the slug before anything is rendered | text · proposed resolver |
| Definitions covered | 1 + 1 + 1 + 89 = 92. The public catalogue counts 90 research specifications = these 89 + renewable-project-modeler, whose recorded cases exist only in the workspace. At eace4cf7 the route answers 1 (renewable-project-modeler) and returns not found for the other 91; the other three groups are proposed | count · integer |
| Not found | The slug matches no definition. Distinct from “no results”, where the definition exists | state |
| Recorded case | A retained reference output with its model version and display artifact hash, chosen explicitly | identity · renewable-result-view.tsx |
| No results | The definition exists and nothing has ever been run. Different from zero, from “not found” and from “run not resolved” | state · research specification |
| Run not resolved | The address names a run that this page cannot open or is not allowed to open. Nothing is substituted | state |

#### Keyboard and focus

- Tab order: record-type table region, the row button named with its model (“Open results for credit-oracle”), the state panel action, next actions.
- Opening a row keeps the model’s address in the context bar and moves focus to the page h1.
- Loading is announced as a polite status; “Run not resolved”, “Selected evidence unavailable” and “Model not found” are alerts and focus moves to the panel heading.
- From “No results for a research specification” the first tab stop is the panel’s action, then the next actions row.

#### Narrow widths (390 / 320)

- 390: the five-column table scrolls sideways inside its region; slug column stays first and wraps on hyphens.
- 320: summary tiles stack; the table keeps its own horizontal scroll.
- 200% zoom: the table keeps its own horizontal scroll, tiles stack, and panel text reflows to one column.

#### Reuse

- /models/[slug]/results/page.tsx + RenewableResultView — h1 “Renewable project results”, all quoted panels, “Selected evidence identity and limits” — A resolver by record type in place of notFound() for the other 91 slugs
- /models/[slug]/page.tsx — “Repository definition” section and its link “Recorded renewable results” — A results link on every definition page, labelled with what it will show
- FinancialJourney selected-run views — Run result for MDL-0007 — Reached from /models/startup-runway-tracker/results by an explicit link, not a silent redirect

#### Notes

■ OBSERVED 10 Dec 2026 and ■ SOURCE eace4cf7: the handler returns notFound() unless slug is renewable-project-modeler; quoted panels are from renewable-result-view.tsx. ○ PROPOSED: typed answers for the other 91 definitions. The count check (1 + 1 + 1 + 89 = 92) is in the definitions: 1 of 92 is answered today, 91 are proposed. Each state now carries its own tiles, row and context bar, so a research-specification answer never sits under the overview. The page’s loading line is “Loading and checking the selected public evidence…”. Decision recorded: explanatory page versus 404 for specifications. Implementation child: #82 (resolver), #103 for the sample-evaluation link.

### G02-S09 · Atlas cash-flow & runway

- **Route:** `/models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291`
- **Kind:** Reuse + new state
- **Issues:** #82 #97 #99 #1138 #1162
- **Lede:** The selected run of Atlas Runway Plan: its outcome, period and units, what changed from the baseline, and what you can do next. The run ID stays in the address, so every later page shows the same result.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S09.selected` | Selected | Showing LOCAL-RUN-88b1fd41 — The address names the run and the baseline. Sidebar links carry both, so Scenario Studio, Evaluation, Reviews and Reports open on the same result. | Compare with baseline → `G02-S10` |
| `G02-S09.stale` | Draft differs | Draft differs from this run — The selected result and its explanation and review packet keep their original inputs. Calculate the draft to create a new snapshot; old evidence is not rewritten. Example: A-03 edited from 3% to 4%; this run still reads −927,715 USD. | Back to the selected result |
| `G02-S09.reloadprompt` | Reload with unsaved edit | Leave with an unsaved edit? — With an edited input, reload raises the browser’s leave-page warning. Declining keeps the draft value. Accepting reloads the address: a demo run such as RUN-2291 returns with its own values; a local run that was not kept does not. | Reload anyway |
| `G02-S09.missing` | After reload | Run LOCAL-RUN-88b1fd41 is not available in this session — Local runs that were not kept or downloaded disappear on refresh. The requested run was not replaced with another result. Choose a run that is still available to continue on this page. Available runs: RUN-2291 Baseline, RUN-2292 Downside (user-defined). | Reopen a downloaded report → `G02-S15` |
| `G02-S09.warning` | With a warning | Result returned with a calculation warning — Cash is below zero for the last 4 month-ends of the period (Sep – Dec 2028) and the shortfall grows each month. No financing is modelled. The warning is shown above the outcome and travels with the result into comparison, review, report and export. It does not block any of them. | Back to the selected result |
| `G02-S09.notmodel` | Wrong model | The model in the address is not in the demo registry — This page opens demo models only, and the model ID in the address is not one of them. It does not mean you were refused access. | Return to registry → `G02-S07` |

#### Chart → table

Month-end cash · this run and the baseline (USD, Month-end). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Result sentence | “Cash lasts {runway} full months. It first goes below zero in {first negative month} ({balance} USD).” or “Cash stays above zero through Dec 2028.” for 24+ | text · built from the run summary |
| Closing cash | month-end cash for Dec 2028 = A-01 + sum of 24 net cash flows | USD · integer display · C-01 within 0.50 |
| Runway | full months before the first month-end below zero; 24+ if none | months · integer |
| Changed input | any assumption whose value differs from the baseline run; shown as baseline → this run | list · here A-03 only (1 of 6) |
| Against baseline | this run closing cash − baseline closing cash = −927,715 − 1,196,313 = −2,124,028 | USD · signed |
| Stored value basis | rates are stored as fractions (0.03) and displayed as percent (3.0%) | export field valueBasis “fraction (0.03 = 3%)” |
| Run ID | LOCAL-RUN- prefix for browser-local runs; RUN- for demo fixtures; fixed once issued. Real browser-local IDs are LOCAL-RUN- plus a full UUID; LOCAL-RUN-88b1fd41 is the fixture’s short form, and the exact ID is copyable | text · shown in the context bar and under “Show run details” · short form is a recorded decision |
| Assumptions version | Baseline: ASM-0007 v4. A browser-local run records “ASM-0007 session revision {n}”, shown here as ASM-0007 v4 with A-03 overridden | text · assumptionVersion in the run snapshot |
| Scenario baseline | RUN-2291 Baseline: ASM-0007 v4 unchanged, 6% growth; closing cash +1,196,313 USD, runway 24+, no month below zero | USD · demo fixture |
| Period and units | 24 month-ends, Jan 2027 – Dec 2028; amounts in USD shown as whole dollars; rates in % per month | monthly · USD |
| Privacy scope | Where inputs and result are held: this browser tab only, not sent, lost on refresh unless exported | text · browser-local |
| Check C-01 | opening cash + Σ 24 monthly net cash flows = closing cash, within 0.50 USD: 5,400,000 + (−6,327,715) = −927,715 | USD · passes or fails |
| Warnings | Calculation messages returned with the result. “None returned” means the calculator returned an empty list, not that warnings are unavailable | list · #1162 |
| Review | “Not recorded” until a decision with a receipt exists; a draft in this session does not change it | status · #98 |
| Source · owner | The document each sourced value cites and the fictional person who owns it; “typed in this session” for a value the user entered | text · assumptions of ASM-0007 v4 |

#### Keyboard and focus

- Tab order: run selector, baseline selector, outcome region, “Show run details” (button, aria-expanded), assumptions table region, chart toggle, next actions.
- Changing the run selector updates the address and moves focus to the outcome heading; the new run ID is announced.
- “Show run details” opens in place; Escape closes it and returns focus to the button.
- Stale and warning panels are announced as status; the missing-run panel is an alert and takes focus.

#### Narrow widths (390 / 320)

- 390: tiles stack with the result sentence first; assumptions table scrolls sideways inside its region with the Input column first.
- 320: run and baseline selectors stack, each full width; run ID wraps.
- 200% zoom: details table becomes label-above-value; chart labels reduce to first and last month.

#### Reuse

- /models/builder + FinancialJourney view “builder” — h1 “Atlas cash-flow & runway”, “Edit sourced assumptions”, tiles “Closing cash · Dec 2028 · USD” and “Runway · full non-negative months”, run selector, journeyQuery address (model, source, run, compare) — Result sentence above the tiles; Changed and Source columns; “Show run details” disclosure for the identifier; a next-action row
- StatePanel “Draft differs from this run” — Stale rule and wording — Shown next to the outcome, not only above the form
- AvailableRunChooser — Missing-run panel with available runs — A “Reopen a downloaded report” action in the same panel
- Draft PR #1162 (open, not merged, API test only) — Warnings in the result envelope and the readback, on the in-memory demo store — A visible warning slot on the result (proposed)

#### Notes

■ OBSERVED 10 Dec 2026: the 3% local run carried 20 months, Sep 2028 and −927,715 into review and report. ■ SOURCE eace4cf7: address format, tile labels and quoted panels. ○ OPEN DRAFT PR #1138 (not merged, test only): stale and reload checks. ○ PROPOSED: result sentence, details disclosure, warning slot. △ PROPOSED FIXTURE: warning state. Draft PR #1162 (in-memory demo store only) carries warnings in the result envelope; its test message “runway_months is unbounded under flat net burn” applies to a flat-burn run that is not in this board’s fixtures, so the warning drawn here is a plain sentence that is true of LOCAL-RUN-88b1fd41 (4 month-ends below zero, Sep – Dec 2028). The service code stays under “Show run details”. The run details formerly in a separate table are now rows of the assumptions table so that missing and not-found states can hide them. Implementation children: #82 (retained run), #99 (stale).

### G02-S10 · Scenario Studio

- **Route:** `/scenarios?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291`
- **Kind:** Reuse + new state
- **Issues:** #99 #103 #1135 #1138
- **Lede:** Compare your selected run with a baseline. The page says which run is the base and which is the comparison, checks they can be compared, and shows the difference in closing cash, runway and first month below zero.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S10.comparable` | Comparable | These runs can be compared — Model, model version, currency, horizon and period basis match. Two things differ and are recorded: the assumption snapshot (A-03 is 3.0% against 6.0%) and the origin (your run is browser-local, RUN-2291 is a demo fixture). Your run is the base; RUN-2291 is the comparison. The same two labels, in the same order, appear in the report preview, in print and in the JSON export. | Open the checks → `G02-S11` |
| `G02-S10.incompatible` | Cannot compare | These runs cannot be compared — A required check differs, for example the model version or the horizon. Each check is listed as “matches”, “differs, recorded” or “differs, blocks comparison”. No difference is calculated. | Compare with RUN-2291 |
| `G02-S10.nobaseline` | Baseline missing | The comparison run is not available — The address names a comparison run that is not in this session. Your selected run is still shown on its own, labelled “No comparison run is included.” Nothing is substituted for the missing side. | Compare with RUN-2291 |
| `G02-S10.samerun` | Same run twice | Same run selected twice — Base and comparison are both LOCAL-RUN-88b1fd41. A comparison needs two different runs, so no difference is calculated and no zero is shown as a result. | Compare with RUN-2291 |
| `G02-S10.stale` | Draft differs | Draft differs from this run — An edited input is waiting in the builder. The comparison still uses the two recorded runs and says so; closing cash for RUN-2291 is still +1,196,313 USD after you leave this page and come back. | Back to the selected result → `G02-S09` |
| `G02-S10.baseonly` | Demo against demo | Comparing two demo fixtures — RUN-2292 against RUN-2291 is the published worked example: closing cash −1,446,713 USD against +1,196,313 USD, a difference of −2,643,026 USD as published. Both sides are demo fixtures; nothing of yours is involved. | Calculate your own run → `G02-S03` |
| `G02-S10.vs2292` | Against RUN-2292 | These runs can be compared — Comparison is now RUN-2292 Downside (2% growth). Model, model version, currency, horizon and period basis match; the assumption snapshot (A-03 is 3.0% against 2.0%) and the origin differ and are recorded. Your run ends Dec 2028 518,997 USD higher and goes below zero one month later. | Open the checks → `G02-S11` |

#### Chart → table

Month-end cash · three runs (USD, Month-end). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Base | The selected run (run parameter). Differences are always base minus comparison | role · label “Base” |
| Comparison | The run it is compared with (compare parameter) | role · label “Comparison” |
| Closing-cash difference | base closing cash − comparison closing cash, computed from unrounded values then rounded: −2,124,028 (against RUN-2291), +518,997 (against RUN-2292) | USD · signed · subtracting the two rounded figures for RUN-2292 gives +518,998; the footnote says so |
| Runway difference | stated in words (“20 months against 24+”); never subtracted when either side is 24+ | text |
| Compatibility | required, block the comparison when different: model, model version, currency, horizon, period basis. Recorded only: assumption snapshot, origin | check list · compatibilityChecks (lib/m8/report-comparison.ts) |
| Demo worked example | RUN-2292 − RUN-2291 = −2,643,026 from the two rounded closing figures, as published on the public model page (“Difference, Dec 2028 −$2,643,026 · downside minus baseline”). From unrounded values the same difference rounds to −2,643,025 | USD · the rounding decision recorded in meta covers this pair too |
| First month below zero | Earliest month-end with cash < 0 and that balance: Sep 2028 (−179,205) for the 3% run, Aug 2028 (−258,662) for RUN-2292, none for RUN-2291 | month + USD |
| Kind | The result kind of each run: Browser-local or Demo fixture. The comparison as a whole takes the more private label (Browser-local) | label · G02-S06 |
| Inputs that differ | Assumptions whose values differ between base and comparison, counted out of the 6 inputs: A-03 only (1 of 6) | list |
| Same run | Base ID equals comparison ID. No difference is calculated; this is not a difference of zero | state |

#### Keyboard and focus

- Tab order: base selector, comparison selector, outcome region, runs table (row action “Use RUN-2292 as comparison” on the run that is not the current comparison), chart toggle, next actions.
- Changing the comparison updates the address, announces “Comparison is now RUN-2292. Your run is 518,997 USD higher at Dec 2028.” and keeps focus on the selector.
- Blocking panels (cannot compare, baseline missing) are alerts; focus moves to the panel heading.
- “Exact values table” is a toggle button with aria-pressed; the table lists the three runs as columns with the month as row header, and its region is focusable and scrolls with arrow keys.
- “Use as comparison” on a row changes the comparison, updates the address and the context bar, and moves focus to the h1; Back restores the previous comparison.

#### Narrow widths (390 / 320)

- 390: the runs table scrolls sideways inside its region; Run column first; outcome tiles stack above it.
- 320: three-series chart is replaced by default with the exact-values table (the Chart button remains).
- 200% zoom: selectors stack; table min width 980 px scrolls inside its region only.

#### Reuse

- /scenarios (ScenarioStudioReference + FinancialJourney view “scenarios”) — h1 “Scenario Studio”, “Calculated scenarios · same model v1.3”, link “Compare recorded cash scenarios” — Outcome sentence first; a “Your run minus this run” column; explicit Base / Comparison labels in the context bar
- ComparisonOutcome (comparison-outcome.tsx) — “Outcome of each run · USD · Jan 2027–Dec 2028”, columns Closing cash, runway, First month below zero, “Same run selected twice” — Result-kind column per run
- ComparisonReportPreview — “Checked before any difference is calculated”, “Inputs that differ between the runs”, “These runs cannot be compared” — The same checks shown here before the user reaches the report
- Draft PR #1135 (open, not merged) — Base / Comparison labels in preview and print; the JSON export already carries comparison.base and comparison.comparison — Nothing; the labels are adopted as specified there. Recheck if the draft changes before merge

#### Notes

■ SOURCE eace4cf7: component headings and panels quoted. ○ OPEN DRAFT PRs, not merged: #1135 adds Base / Comparison labels to preview and print (the JSON already has comparison.base and comparison.comparison); #1138 (test only) checks that the comparison keeps recorded values while a draft differs. ○ PROPOSED: outcome sentence, difference column, rounding footnote (decision recorded). Implementation child: #99.

### G02-S11 · Evaluation

- **Route:** `/evaluation?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291`
- **Kind:** Reuse + new state
- **Issues:** #103 #99
- **Lede:** What was checked for this result and what was not. A calculation is checked for internal consistency; there is no accuracy score because there is no history to test it against.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S11.calc` | Calculation checks | Financial validation · MDL-0007 v1.3 · LOCAL-RUN-88b1fd41 — “Passes” is an arithmetic statement about this run: opening cash plus 24 months of net cash flow equals closing cash. It is not approval, verification or a quality score. | Prepare a review draft → `G02-S12` |
| `G02-S11.failed` | Check fails | C-01 does not reconcile — If opening cash plus net cash flows differs from closing cash by more than 0.50 USD, the result headline is withheld on every page and the check row shows both numbers. Review and export are blocked for this run until it is recalculated. | Back to the selected result → `G02-S09` |
| `G02-S11.missing` | Run missing | Run LOCAL-RUN-88b1fd41 is not available in this session — Checks belong to a run. With no run there is no check list, not a list of zeros or “not run” rows. | Back to the selected result → `G02-S09` |
| `G02-S11.sample` | Sample evaluation | EVAL-0440 · sample evaluation on synthetic data — The Credit Oracle sample is an evaluation of a different model type, shown under its own heading with its own test period and metric definitions. It is a demo fixture on a synthetic split, not a validated result, and it is never mixed into the runway checks. | Back to model results → `G02-S08` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| C-01 | A-01 + Σ net cash flow (24 months) = closing cash, tolerance 0.50 USD | USD · lib/m8/fixtures.ts reconciles · “an arithmetic check of this run, not a forecast-quality or proof claim” |
| Passes / Fails | Outcome of an executed check | status · text plus icon |
| Not checked | The check exists but is a human judgement, so the system did not run it | status · distinct from Not applicable |
| Not applicable | The check has no meaning for this model type | status |
| Sum of net cash flows | Σ over 24 months = −6,327,715 for this run | USD |
| Period coverage | count of monthly periods present ÷ expected = 24 of 24, Jan 2027 – Dec 2028 | periods · integer |
| Same inputs, same result | Recalculating the recorded inputs returns the same runway (20), first month below zero (Sep 2028) and closing cash (−927,715, within 0.50 USD) | boolean · deterministic calculation |
| Accuracy | Not applicable: no observed history exists to compare a plan with. Never shown as 0% or as “unavailable” | status |
| EVAL-0440 | The one sample evaluation, for Credit Oracle (MDL-0012 v0.5), on synthetic data. Kept under its own heading; no figure from it is repeated in the runway checks | text · demo fixture · /evaluation |

#### Keyboard and focus

- Tab order: checks table region, the sample-evaluation table region, next actions (“Prepare a review draft” first).
- The table region is focusable; each row header is the check name, so results are read as “C-01 reconciliation, result for this run, Passes”.
- Status is text plus an icon; the icon is decorative (aria-hidden), so “Not checked” and “Not applicable” are told apart by words.
- A failing check is announced as an alert that names both numbers, and focus moves to the alert heading; the first tab stop after it is “Back to the selected result”.

#### Narrow widths (390 / 320)

- 390: the checks table scrolls sideways inside its region with the Check column first; tiles stack with “Checked” first.
- 320: the Evidence cell wraps the arithmetic over two lines and is never truncated; the sample table fits without scrolling.
- 200% zoom: single column; next actions stack full width; both tables keep their own scroll.

#### Reuse

- /evaluation (page.tsx) + FinancialJourney view “evaluation” — h1 “Evaluation”, section “Financial validation · MDL-0007 v1.3 · RUN-2291 / RUN-2292”, “Evaluation states” — The selected run in the heading; Not checked and Not applicable as separate statuses
- Public “Evaluation” section (cash-flow-runway page) — “A calculation is checked for internal consistency. There is no accuracy score because there is no history to test against.” and “Not checked: whether your assumptions are realistic. That is your judgement” — The same two sentences in the workspace
- /evaluation section “EVAL-0440 · MDL-0012 v0.5” — Sample evaluation layout — A “Demo fixture · synthetic sample” chip and separation from the runway checks

#### Notes

■ SOURCE eace4cf7: headings and the two quoted sentences; C-01 wording from learning-context.ts. ○ PROPOSED: per-run binding, four distinct statuses. △ PROPOSED FIXTURE: failing C-01. The sample table names EVAL-0440 and its source heading (“EVAL-0440 · MDL-0012 v0.5 · binary default within 12 months”) and repeats none of its metrics. No accuracy or performance claim is made. Implementation child: #103.

### G02-S12 · Financial review packet

- **Route:** `/reviews?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291`
- **Kind:** Reuse + new state
- **Issues:** #98 #82
- **Lede:** Prepare a decision draft for the selected result. The packet shows exactly which run, model version and assumptions you are reviewing. In the demo a decision is a draft kept in this session; nothing is submitted and nobody is notified.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S12.empty` | No draft | No decision draft yet — The packet is complete enough to review. Nothing has been saved yet. An export made now will say there is no review draft in this session and nothing to include. | Save decision draft |
| `G02-S12.stale` | Run changed | Draft differs from this run — An input was edited after this packet was assembled. The packet and your draft keep the original run; a new calculation gets a new run ID and an empty draft. Old evidence is not rewritten. | Back to the selected result → `G02-S09` |
| `G02-S12.draft` | Draft saved | Decision draft saved in this session — “Changes requested” with your reason, bound to LOCAL-RUN-88b1fd41. It is a local draft: it has no reviewer identity, no service timestamp and no receipt. The text is kept in this session only. | Build the report → `G02-S13` |
| `G02-S12.reason` | Reason missing | Enter a reason before saving — Enter a reason of at least 10 characters. No draft is saved from an incomplete form. | Write a reason and save |
| `G02-S12.missing` | Run missing | Run LOCAL-RUN-88b1fd41 is not available in this session — The page was reloaded, so the local run and the draft that belonged to it are gone. No other run is put under review in its place, and no empty packet is shown as if it were this run. | Reopen a downloaded report → `G02-S15` |
| `G02-S12.noai` | AI review unavailable | AI review provider not connected — No AI suggestions are shown and none are implied. The arithmetic check (C-01) and your own decision are unaffected and stay clearly separate. | Continue with your own review |
| `G02-S12.pending` | Waiting for receipt | Submitting… waiting for the receipt — Your decision for RUN-2301 is being submitted to the review service and is not recorded yet. It is shown as recorded only when the receipt is read back. If no receipt arrives, the page says the decision was not recorded and keeps your text as a draft. | See the recorded decision |
| `G02-S12.recorded` | Recorded decision | Decision recorded for an authorized run — Receipt DEC-0031: “Changes requested” · reviewer Tomás Verde (risk reviewer) · recorded 10 Dec 2026 14:20 UTC · applies to RUN-2301, MDL-0007 v1.3, ASM-0007 v4. The decision is shown as recorded because this receipt was read back from the review service; without a receipt the page shows “draft”, never “approved”. | Open the authorized run → `G02-S16` |
| `G02-S12.denied` | No permission | You can read this packet but cannot record a decision — Your role allows viewing. Ana Ribeiro, the workspace owner, can give you the reviewer role. Your private notes can still be kept as a draft in this session. | Build the report → `G02-S13` |

#### Fields

| Field | Detail |
|---|---|
| dc | Decision · Choose a decision · Changes requested · ^.+$ |
| rs | Reason (required) · Enter a reason of at least 10 characters. It is kept in this session only. · Growth of 3% is not sourced; ask Ana Ribeiro for the board plan basis. · ^.{10,}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Decision draft | choice + reason, stored per run ID in this session (reviewDrafts[runId]) | local · not submitted · cleared on reload |
| Reviewer note | The reason text of the draft | text · excluded from export unless “Include my unsubmitted review draft” is ticked |
| Packet item status | Included · Cited by name only · Unavailable | status · packet-contents.ts |
| Recorded decision | A decision stored by the review service and read back with a receipt: decision ID, choice, reviewer and role, recorded time, exact run, model and assumptions versions | needs #98 services · proposed · DEC-0031 and its reviewer are a proposed fixture |
| Rights | SNP-0031: recorded, internal analysis. SNP-0029: unknown | dataset rights · shown as recorded; unknown is not treated as allowed |
| Decision | One of: Changes requested · Accept for planning · Reject. Required | choice · draft until a receipt exists |
| Reason | Free text, at least 10 characters, required for every decision | text · this session only |
| Under review | The run summary the decision applies to: runway 20 months; Sep 2028 (−179,205 USD); closing cash −927,715 USD; against RUN-2291 −2,124,028 USD | months · USD · same values as G02-S09 |
| Waiting for receipt | A decision was sent and no receipt has been read back yet. Not a recorded decision | status · proposed · #98 |

#### Keyboard and focus

- Tab order: packet table region, Decision select, Reason field, “Save decision draft”, next actions.
- Save with a reason shorter than 10 characters moves focus to the error summary (role alert); its link moves focus to the Reason field, which has aria-invalid and its message linked by aria-describedby.
- On save the status “Draft saved in this session for LOCAL-RUN-88b1fd41. Not submitted. No one was notified.” is announced politely and focus stays on the button.
- Waiting for receipt is a polite status; the recorded receipt is announced once when it arrives; “Run missing” and “No permission” are alerts with the recovery action as first tab stop.
- No dialog is used; saving a draft can be repeated and nothing here is sent.

#### Narrow widths (390 / 320)

- 390: packet table scrolls sideways inside its region; decision and reason fields full width with 44 px controls.
- 320: long run ID wraps; reason field grows in height, never scrolls horizontally.
- 200% zoom: form stacks under the packet; error summary stays at the top of the form.

#### Reuse

- /reviews (page.tsx) + FinancialJourney view “reviews” — h1 “Financial review packet”, “Packet contents”, “Findings”, “Prepare a decision draft”, “Decision · risk reviewer”, “Review states”, links to /reviews/record and /reports/cash-receipt — Outcome of the run at the top of the packet; dataset rights line; explicit “not submitted” wording on save
- /reviews/record “Read a submitted review” — Reading a submitted record by ID under current authorization — Named as the destination for the recorded state
- StatePanel “AI review provider not connected” — The unavailable panel — Shown as a packet row as well

#### Notes

■ OBSERVED 10 Dec 2026: the 3% run carried into review with the same ID and values. ■ SOURCE eace4cf7: headings and quoted panels. ○ PROPOSED: outcome header, rights row. △ PROPOSED FIXTURE: waiting-for-receipt state, recorded decision (receipt DEC-0031, reviewer Tomás Verde, both invented) and view-only states (signed-in paths were not exercised). Withdrawn or restarted reviews belong to open PR #993 and are not drawn. Implementation child: #98.

### G02-S13 · Reports

- **Route:** `/reports?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291`
- **Kind:** Reuse + new state
- **Issues:** #108 #1135 #82
- **Lede:** A report of the selected result, pinned to its exact run. It reads the same numbers as the result page and says what is and is not included. You can preview it, print it or download it; nothing is sent.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S13.pinned` | Pinned to the run | Local evidence report · LOCAL-RUN-88b1fd41 — This report reads LOCAL-RUN-88b1fd41 (base) and RUN-2291 (comparison) and nothing else. Closing cash −927,715 USD. Sources are cited in order: base, then comparison. | Preview the export → `G02-S14` |
| `G02-S13.baseline` | Bare /reports | This report shows the demo baseline RUN-2291, not your latest run — Your latest run in this browser tab is LOCAL-RUN-88b1fd41: closing cash −927,715 USD, 20 months of runway. It is lost on refresh unless you keep or download it. | Open the report for LOCAL-RUN-88b1fd41 |
| `G02-S13.sourcechanged` | Source changed | A cited run changed: restart this draft — You changed the selected runs after this draft was started. The preview is withheld until the draft is restarted from the current selection. The earlier preview is not silently refreshed. | Restart the draft |
| `G02-S13.gone` | Run gone | A cited run no longer exists — Browser-local runs that were not kept are cleared on reload, and this ID is not a demo fixture. Choose runs that exist, then start the comparison again. No report is produced from a missing source. | Reopen a downloaded report → `G02-S15` |
| `G02-S13.authorized` | Authorized version | Authorized report version: unavailable here — A saved, shareable report version needs the connected report service. Here you get a local preview or a JSON download only. A hand-over to named recipients is a preview of source versions; nothing is delivered. | About saved runs → `G02-S16` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Pinned source | The run ID (and comparison run ID) in the address; the report reads only those | identity · journeyQuery |
| Base / Comparison | Roles of the two cited runs, in that order, in builder, preview, print and JSON | labels · #1135 |
| Closing-cash difference | base − comparison = −2,124,028 USD | USD · signed |
| Review status | “Not recorded” unless a recorded decision with receipt exists | text |
| Local preview | A report rendered in this tab; not stored, not shared | scope |
| Result | Runway 20 months; first month below zero Sep 2028 (−179,205 USD); closing cash Dec 2028 −927,715 USD | months · USD · read from LOCAL-RUN-88b1fd41, same values as G02-S09 |
| Limitations | What MDL-0007 does not model: tax, financing, working-capital timing, seasonality | text · method section |
| Authorized report version | A report stored and versioned by the report service. “Unavailable” means the service is not connected; it is not “none yet” | status · #108 |
| Checks | C-01: opening cash + Σ net cash flows = closing cash within 0.50 USD (passes). Assumption realism: a human judgement (not checked) | status · G02-S11 |

#### Keyboard and focus

- Tab order: the “Open the report for LOCAL-RUN-88b1fd41” button (only when the report is not on your run), report sections table region, Preview the export, Print, next actions.
- The notice “This report shows the demo baseline RUN-2291, not your latest run” is a labelled region read before the report; its button opens the pinned report and focus lands on the h1.
- “A cited run changed” and “A cited run no longer exists” are alerts; focus moves to the panel heading and the first tab stop is its action.
- “Preview the export” opens the export dialog (focus on its heading); Escape closes it and returns focus to this button. Print uses the browser dialog and focus returns to Print afterwards.

#### Narrow widths (390 / 320)

- 390: the report sections table scrolls sideways inside its region with the section name first; tiles stack; the notice button is full width, 44 px.
- 320: section content wraps; run IDs wrap on their hyphen groups and are never truncated.
- 200% zoom: single column; the preview keeps a readable line length and the table keeps its own scroll.

#### Reuse

- /reports (page.tsx: ReportContinuity, FinancialJourney view “reports”, ReportReopen, ReportBuilder) — h1 “Reports”, “Local evidence report”, the continuity notice quoted above, “Build a report”, “Local preview in this tab”, “Preview source versions”, “Download preview (JSON)” — Result sentence at the top of the report; changed-inputs and limitations rows as fixed sections
- Draft PR #1135 (open, not merged) — Check that the sidebar Reports link carries the run; Base / Comparison labels in preview and print — Adopted as specified. Recheck if the draft changes before merge
- “Report states” section of the page — No permission · Access expired · Filter mismatch examples — Not redrawn here; they belong to saved reports (G08)

#### Notes

■ OBSERVED 10 Dec 2026: 20 months, Sep 2028 and −927,715 reached the report for the same local run. ■ SOURCE eace4cf7: notice and builder copy quoted. ○ OPEN DRAFT PR #1135 (not merged): continuity check and Base / Comparison labels. ○ PROPOSED: fixed changed-inputs and limitations sections. The notice text on the real page reads “closing cash −$927,715, 20 months of runway”. Implementation child: #108.

### G02-S14 · Export selected snapshot

- **Route:** `/reports … “Preview JSON export” dialog (Export selected snapshot)`
- **Kind:** Reuse + new state
- **Issues:** #108 #98 #1135
- **Lede:** Choose exactly what the file contains before it is made: this run only, or this run compared with the baseline. Your reviewer note is left out unless you tick the box. The preview below is the file, field for field.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S14.choose` | Choose scope | Choose what to export — Nothing is preselected. If you select Download JSON without a scope, the dialog names the missing choice and makes no file. | This run compared with RUN-2291 |
| `G02-S14.stale` | Out of date | Export is unavailable: the result is out of date — An input changed after the run was calculated. Download is available after a current calculation. The dialog shows which input differs and does not offer the old numbers under the new inputs. | Back to the selected result → `G02-S09` |
| `G02-S14.single` | Single run | This run only — The file holds LOCAL-RUN-88b1fd41 alone. It says “No comparison run is included.” and the comparison field is null. The baseline’s numbers do not appear anywhere in the file. | Switch to comparison |
| `G02-S14.comparison` | Comparison | This run compared with RUN-2291 — The file says: “LOCAL-RUN-88b1fd41 minus RUN-2291 closing cash = USD −2,124,028”, names each run with its role, lists the input that differs and each compatibility check as matches or differs. Reviewer note: not included. | Include the reviewer note |
| `G02-S14.withnote` | Note included | Your unsubmitted review draft will be in the file — You chose “Include my unsubmitted review draft for LOCAL-RUN-88b1fd41”. The preview now shows the choice (“Changes requested”) and your reason text in full, labelled as an unsubmitted draft, not a decision. | Leave the note out |
| `G02-S14.nodraft` | No note exists | Unsubmitted review draft: none — There is no review draft in this session, so there is nothing to include. The note choice is not shown at all, so nothing can be included by mistake. | Back to the review → `G02-S12` |
| `G02-S14.prepared` | File prepared | File prepared: LOCAL-RUN-88b1fd41-demo-report.json — Your browser was handed the file with the scope and reviewer-note choice you made. It is on your device only. “Prepared” is not a receipt: nothing was sent and nobody else has it. | Reopen and verify → `G02-S15` |
| `G02-S14.failed` | Download failed | The file could not be prepared — The browser refused or failed to create the file. Nothing was saved and no “prepared” message is shown. Your choices in this dialog are kept. | Try again |
| `G02-S14.receipt` | Authorized export | Authorized export with a receipt: not available here — A local file proves only what it contains. An export receipt from the service (who exported which report version, when) needs the connected report service. Until then the file’s classification stays “local demo; no approval or verification”. | Reopen and verify → `G02-S15` |

#### Fields

| Field | Detail |
|---|---|
| sc | What to export (required) · Choose one scope: this run only, or this run compared with RUN-2291. · Choose a scope · ^This run |
| nt | Reviewer note · Choose whether the unsubmitted review draft text is written to the file · Leave out (default) · ^.+$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Scope | single run → comparison: null; comparison → comparison object with base, comparison, difference, changed inputs, checks | choice · required · no default |
| Reviewer note | unsubmittedDecisionDraft: choice + reason text, written only when explicitly included | off each time the dialog opens (setIncludeDraft(false)) |
| File name | run ID + “-demo-report.json” (the public calculator’s download is run ID + “-runway-result.json”, same format) | text · LOCAL-RUN-88b1fd41-demo-report.json |
| runId in the file | The exact run ID. Real browser-local IDs are LOCAL-RUN- plus a full UUID; the fixture shows a short form | text |
| assumptionVersion | Demo runs: “ASM-0007 v4”. Browser-local runs: “ASM-0007 session revision {n}”, n counting calculations in this session | text · snapshot() in lib/m8/model-workspace.ts |
| Closing-cash difference in the file | base closing − comparison closing = −927,715 − 1,196,313 = −2,124,028 | USD · signed · comparisonSummary |
| Changed inputs direction | written as base → comparison (3.0% → 6.0%), the reverse of the result page’s baseline → this run (6.0% → 3.0%); each is labelled with its roles | text · both orders are stated explicitly |
| engine | “M8 bounded local fixture calculator” today; proposed plain wording “browser calculator (bounded, local)” needs a format version decision | text · decision recorded |
| Prepared | The browser was handed a file. It is not a receipt and does not mean anyone received it | status |
| format | Name and version of the file layout: gefi.local-demo-report.v1 | text · fixed |
| classification · source | “local demo; no approval or verification” and “browser-memory-only” for every demo or browser-local run | text · fixed for this format |
| verification · review | “not_integrated” (no verification service) and “not_recorded” (no recorded decision). Neither means failed | status codes |
| periods | 24 monthly rows, Jan 2027 – Dec 2028: revenue, gross profit, opex, net cash flow, month-end cash | USD · unrounded in the file, whole dollars on screen |
| summary | closing cash −927,715 USD · runway 20 months · first month below zero Sep 2028 (−179,205 USD) | USD · months |

#### Keyboard and focus

- The dialog opens with focus on its heading; Tab order: scope choice, reviewer-note choice (only when a draft exists), preview table region, Download JSON, Cancel. Focus is trapped inside the dialog.
- Scope is a radio group in the product (arrow keys move, Space selects); the prototype shows it as a select. Changing it updates the preview and announces “Preview updated: comparison included” politely.
- Download JSON without a scope makes no file: focus moves to the error summary (role alert) “Choose one scope: this run only, or this run compared with RUN-2291.” and its link moves focus to the scope choice.
- Choosing to include the note announces “Your unsubmitted review draft will be included in the file.”
- Escape or Cancel closes the dialog with no file made; focus returns to “Preview the export”. After a download, “Prepared LOCAL-RUN-88b1fd41-demo-report.json … Nothing was sent.” is announced and focus returns to the same button.

#### Narrow widths (390 / 320)

- 390: the dialog is full screen; preview table scrolls sideways inside its region with Field first; Download and Cancel are full width, 44 px.
- 320: field names wrap on the dot separators; values wrap, never truncated.
- 200% zoom: scope options stack; the preview region keeps its own scroll, the dialog does not scroll sideways.

#### Reuse

- ReportDownload (report-download.tsx) — Dialog “Export selected snapshot”, file-contents list, “Include my unsubmitted review draft for {run}” off by default, prepared message, file name — An explicit required scope choice (single run or comparison) in place of the implicit one
- reportBundle / reportExport (lib/m8/model-workspace.ts) — Every field in the preview table, unchanged — A field-for-field preview table before download
- ScopeChoiceExport (prior board B4) — Pattern: choose scope, then see exactly what leaves — Applied to run exports with the reviewer-note rule
- runway-try.tsx “Download result (JSON)” — Public download of the same bundle (reportBundle), named “{result ID}-runway-result.json”, with no dialog and no comparison — Same dialog on the public page, without the reviewer-note row (no review exists there)

#### Notes

■ SOURCE eace4cf7: dialog, field names and quoted messages from report-download.tsx and model-workspace.ts. ○ PROPOSED: required scope choice and field-for-field preview. The scope select starts on “Choose a scope”, which is deliberately invalid, so Download JSON reports the missing choice; this replaces today’s behaviour where a comparison is included whenever one is in the address. Today’s prepared message ends “… includes your unsubmitted review draft.” or “no review draft text included”. Nothing is sent, published or shared; “Prepared” is not a delivery receipt. Implementation child: #108 (scope choice, authorized export receipt).

### G02-S15 · Reopen a downloaded report

- **Route:** `/reports (Reopen a downloaded report)`
- **Kind:** Reuse + new state
- **Issues:** #108 #82 #99
- **Lede:** Bring a result back after a reload by opening the file you downloaded. The file is read in this browser and recalculated from its own inputs; you see whether it still matches before any number is shown as a result.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S15.reproduced` | Reproduced | Reproduced: LOCAL-RUN-88b1fd41-demo-report.json matches its own inputs — The result is shown read-only with its original run ID. It is a reopened file, not a run in this session: to compare or review it again, recalculate from its inputs, which makes a new local run. | Recalculate from these inputs → `G02-S09` |
| `G02-S15.mismatch` | Not reproduced | Not reproduced: the file does not match its own inputs — Recomputing the file’s inputs gives closing cash −927,715 USD; the file records −680,627 USD. No result headline is shown. Each differing value is listed with both numbers. For the comparison: the file records −1,876,940 USD beside the recomputed −2,124,028 USD. | Recalculate → `G02-S03` |
| `G02-S15.format` | Wrong file | This is not a GeFi local demo report — This page reads local demo reports only (format gefi.local-demo-report.v1, MDL-0007 v1.3). The file name is shown with the reason. Nothing from the file is displayed. | Choose another file |
| `G02-S15.version` | Other model version | This file was made with a model version this page cannot recalculate — The file names MDL-0007 v1.2, a version other than MDL-0007 v1.3. Its recorded values are shown as “recorded, not rechecked”, and the Match column says “Not rechecked”. It is never recalculated under a different version and presented as the same result. | Recalculate → `G02-S03` |
| `G02-S15.none` | No file chosen | Choose a downloaded report — Nothing has been read. The file stays on your device; it is not uploaded. | Choose a file |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Reproduced | every recomputed summary value equals the recorded one (closing cash within 0.50 USD; runway and first month equal; comparison difference holds) | boolean · report-reopen.ts |
| Recomputed | calculated now, in this browser, from the inputs stored in the file | USD / months |
| Recorded difference | the comparison difference written in the file; shown beside the recomputed one when they differ | USD |
| Direction | base lower · base higher · equal | text · here “base lower” |
| Review text | whether the file carries an unsubmitted draft (draftInclusion) | text |
| First month below zero | Earliest month-end with cash < 0 and that balance, recorded and recomputed: Sep 2028 (−179,205 USD) | month + USD |
| Match | Yes when the recorded and recomputed values are equal (USD amounts within 0.50); No lists both numbers | Yes · No |
| Revenue growth | A-03 as stored in the file (0.03) and as displayed (3% per month) | fraction and % |
| Recorded, not rechecked | Values read from a file this page cannot recalculate. Not the same as reproduced and not the same as not reproduced | status · other model version |

#### Keyboard and focus

- Tab order: “Choose a downloaded report” file control (visible label), outcome tiles, recorded-and-recomputed table region, next actions.
- After a file is chosen focus moves to the outcome heading; “Reproduced” is announced as a status, “Not reproduced” and “This is not a GeFi local demo report” as alerts.
- An unreadable or wrong file sets aria-invalid on the file control and links the reason with aria-describedby; focus returns to the control so another file can be chosen.
- The table region is focusable; the row header is the value name, so a row reads “Closing cash, Dec 2028, recorded −927,715, recomputed −927,715, match Yes”.
- “Recalculate from these inputs” opens the selected-result page and focus lands on its h1; the new run ID is announced.

#### Narrow widths (390 / 320)

- 390: outcome tiles stack with the outcome first; the recorded-and-recomputed table scrolls sideways inside its region with the Value column first.
- 320: the file name wraps on its hyphen groups; the choose-file control is 44 px high and full width.
- 200% zoom: single column; in “Not reproduced” the recorded and recomputed numbers are listed one per line.

#### Reuse

- ReportReopen (report-reopen.tsx) on /reports — “Reopen a downloaded report”, “Checked in this browser”, Reproduced / Not reproduced, the recomputed rows and comparison sentence — A recorded-against-recomputed table; “Recalculate from these inputs” as the way back into the journey
- /reports/cash-receipt “Cash receipt inspection” — Pattern: a local byte match establishes consistency with the supplied file; an authorized server receipt needs the connected service — Same honesty line: reopening proves the file is self-consistent, not that it was authorized
- G02-S05 keep — Reload check — Shares this check

#### Notes

■ SOURCE eace4cf7: quoted copy from report-reopen.tsx. ○ PROPOSED: comparison table and re-entry action. △ PROPOSED FIXTURE: mismatch figures (−680,627; −1,876,940 = −680,627 − 1,196,313, so the altered file is internally consistent) and the other-version file (LOCAL-RUN-3c07e2a1, MDL-0007 v1.2) and other-version file are invented to show the state. Reopening proves the file is self-consistent; it is not a review, verification or authorization. Implementation child: #108.

### G02-S16 · Authorized run

- **Route:** `/models/startup-runway-tracker/results?source=persisted&run=RUN-2301 (proposed)`
- **Kind:** New screen
- **Issues:** #82 #1162 #97
- **Lede:** A saved run opens with the same result after reload or on another device, for people who have access to the project.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S16.restored` | Restored | RUN-2301 opened from the workspace — The same run that was saved: the same model, scenario and calculation IDs, with identical runway and figures. Cash stays above zero through Dec 2028 (24+ months); closing cash +1,196,313 USD. | Compare runs → `G02-S10` |
| `G02-S16.unavailable` | Not connected (today) | Saved runs are not connected — Saved models, assumptions and runs are not connected, and nothing was put in their place. No values are shown for RUN-2301 under an authorized label until the run can be read back. | Open the demo result → `G02-S09` |
| `G02-S16.denied` | No access | You do not have access to this run — The page confirms nothing about the run beyond the ID you supplied: no values and no model name. This is different from “not found”. | Open the registry → `G02-S07` |
| `G02-S16.expired` | Access ended | Your access to this project has ended — A result open in the tab is cleared at the next access check. Files you downloaded earlier remain yours and can still be reopened and verified in this browser. | Reopen a downloaded report → `G02-S15` |
| `G02-S16.offline` | Offline | You are offline: showing the last result loaded in this tab — The values are marked “loaded 10 Dec 2026 14:05 UTC, not rechecked”. Saving, review decisions and authorized export are unavailable until the connection returns; nothing is queued silently. | Retry |
| `G02-S16.loading` | Loading | Opening RUN-2301… — No values from a previous run stay on screen while it opens. | Back to the registry → `G02-S07` |
| `G02-S16.warning` | With warning | Opened with a stored warning — Runway is longer than the period: cash stays above zero through Dec 2028 but is still falling (−7,826 USD in Dec 2028). “24+” does not mean cash lasts indefinitely. The same warning is shown when the run is saved and every time it is reopened. | Continue to the result |
| `G02-S16.conflict` | Conflict | This run was already saved with different inputs — The service refused a repeated save that reused the same request with changed inputs. Your edited inputs are kept in the form; the saved run is unchanged. | Reopen the saved run |
| `G02-S16.notfound` | Not found | No run with this ID in this project — RUN-2299 is a well-formed ID and you have access to the project, but no such run exists. No other run is opened in its place. | Open the registry → `G02-S07` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Authorized run | A run stored by the workspace service and returned to a person whose current access allows it | needs #82 · not observed |
| Readback | Reopening by ID returns the same model, scenario and calculation IDs, warnings, runway and metrics as the create response | contract · #1162 tests it on the in-memory demo store |
| Warning | A calculation message stored with the run; shown in plain words with the service code available under “Show run details” | text |
| Conflict | Same request key, different input → refused (409 idempotency_conflict in the API tests) | status · the saved run is unchanged |
| Denied vs not found | Denied: you lack access, nothing is confirmed. Not found: you have access, the run does not exist | two distinct states |
| Result | “Cash stays above zero through Dec 2028 (24+ months).” for RUN-2301: no month-end below zero in Jan 2027 – Dec 2028 | text · built from the run summary |
| Closing cash, Dec 2028 | Month-end cash for Dec 2028 of RUN-2301 = +1,196,313 USD | USD · whole dollars |
| Saved by · Who can open it | The person who saved the run and the group allowed to read it (people with access to PRJ-014), both read back from the workspace service | text · proposed · #82 |
| Loaded, not rechecked | When offline: the time the values on screen were last read from the service (10 Dec 2026 14:05 UTC, fixture) | UTC date and time |
| Not connected | The saved-run service is unavailable to this page. Different from denied (no access), not found (no such run) and zero | state · today’s only observed state |
| Warning (fixture) | RUN-2301 net cash flow in Dec 2028 = 1,196,313 − 1,204,139 = −7,826 USD: cash still falling when the period ends | USD · △ proposed fixture |

#### Keyboard and focus

- Tab order: outcome tiles, “Show run details” (button, aria-expanded; Escape closes it and returns focus to the button), the behaviour table region, the state panel action, next actions.
- Loading is a polite status; when the run opens, “RUN-2301 opened” is announced and focus lands on the h1.
- Not connected, no access, access ended, conflict and not found are alerts; focus moves to the panel heading and the first tab stop is the recovery action.
- Offline is a persistent status region; Retry is a button and announces “Back online. RUN-2301 rechecked.” or “Still offline.”
- After a conflict focus returns to the first edited input, which keeps its value.

#### Narrow widths (390 / 320)

- 390: the behaviour table scrolls sideways inside its region with the Behaviour column first; tiles stack with the result first.
- 320: panel actions are full width, 44 px; the run ID and dataset IDs wrap and are never truncated.
- 200% zoom: single column; the offline status stays at the top of the page and does not cover content.

#### Reuse

- FinancialJourney StatePanel “Persisted workspace unavailable” — Today’s truthful state and its action “Inspect persisted-mode integration gap” — The states that follow once the service is connected
- /models/[slug]/versions/[versionId] “Model version unavailable” — Unavailable panel for versions — Same layout for run-level denied / not found
- RenewableResultView “Authorized renewable result unavailable” — “No fixture is substituted for it.” — Applied to every model’s authorized run
- RunIdentityBar / RecoveryPanel (prior boards B3) — Exact IDs in the bar; recovery with retained context — Dataset versions added to the identity bar for authorized runs

#### Notes

△ PROPOSED FIXTURE throughout: no signed-in tenant path was exercised in the 10 Dec 2026 audit, and tenant write paths were not tested. ■ SOURCE eace4cf7: “Persisted workspace unavailable” is the only observed state. ○ OPEN DRAFT PR #1162 (not merged, test only): warnings and IDs in result and readback on the demo store. The existing panel reads “Persisted workspace unavailable … No fixture fallback was applied. Authenticated durable models, assumptions and run artifacts are not connected.” with the action “Inspect persisted-mode integration gap”; the conflict is 409 idempotency_conflict in the API tests. △ The stored warning is a plain sentence true of RUN-2301 (net cash flow Dec 2028 = 1,196,313 − 1,204,139 = −7,826); the #1162 test message applies to a flat-burn run not in these fixtures. Each failure state carries its own tiles and context bar, so no saved-run figures sit under “not connected”, “no access”, “access ended”, “loading” or “not found”. Screen reader behaviour needs validation. Implementation child: #82.

### G02-S17 · Credit Oracle

- **Route:** `/explore/models/credit-oracle`
- **Kind:** Reuse + new state
- **Issues:** #328 #97 #103
- **Lede:** This model has a sample evaluation, not a working model. You can read how the sample was made on synthetic data; no borrower inputs are requested and nothing can be run.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G02-S17.sample` | Sample available | A sample evaluation, not a working model — EVAL-0440 was made on a synthetic calibration set. It is not a score for any borrower and no borrower inputs are requested. There is no confirmed model price. | Open the sample evaluation → `G02-S11` |
| `G02-S17.down` | Sample unavailable | The sample evaluation is temporarily unavailable — The page and its status are still readable. No figures from the sample are shown until it can be loaded again, and nothing else is shown in its place. | Try the runway model instead → `G02-S03` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| EVAL-0440 | The one published sample evaluation, for Credit Oracle (MDL-0012 v0.5), on synthetic calibration data. No metric from it is repeated on this page | text · demo fixture |
| Sample available | A published sample result exists; there is no working model | label · AVAILABILITY_LABEL.sample |
| Reference | Experiment ID of the repository definition: GF-M06 | text · catalogue-definitions.json |
| Price | “No confirmed model price.” until a sourced price exists; never a zero | text |
| Sample unavailable | The sample cannot be loaded right now. Different from “no sample exists” (a research specification) and from zero | state |

#### Keyboard and focus

- Tab order: breadcrumb “All models”, the sections table region, its “Open” button (named “Open the sample evaluation”), the state panel action, next actions.
- On arrival focus is on the h1; “Demo fixture · synthetic sample” is part of the heading’s accessible description.
- Sample unavailable is an alert; focus moves to the panel heading and the first tab stop is “Try the runway model instead”.

#### Narrow widths (390 / 320)

- 390: tiles stack with “What exists” first; the sections table scrolls sideways inside its region.
- 320: run and sample IDs wrap on hyphens; actions are full width, 44 px.
- 200% zoom: single column; the table keeps its own scroll.

#### Reuse

- /explore/models/[slug]/page.tsx — Headline sentences, “What it is designed to do”, “Status”, “What you can do now”, privacy line, “No confirmed model price.” — A dedicated sample variant so Credit Oracle links no longer land on the Renewable Project Modeler example
- /evaluation section “EVAL-0440 · MDL-0012 v0.5” — The sample evaluation itself, read-only — Link from the public page to that section (G02-S11 sample state)

#### Notes

■ SOURCE eace4cf7: page sections and sentences from (public)/explore/models/[slug]/page.tsx; EVAL-0440 heading from /evaluation. ○ PROPOSED: a dedicated sample variant of the model page; the engine fixes the h1 per screen, so Credit Oracle links now open this screen instead of the Renewable Project Modeler example. No metric, rating, price or performance claim from EVAL-0440 is shown (brief section 1). Implementation child: #328.

## Dependencies

- Durable model, scenario and run API with reload/reopen of the same authorized run (#82). Until it exists every workspace result is a demo fixture or a browser-local run and G02-S16 stays a proposed fixture.
- A results resolver for /models/[slug]/results that answers by record type (calculator, sample, research specification, recorded public fixture). At eace4cf7 the handler calls notFound() for every slug except renewable-project-modeler.
- An explicit, user-chosen browser storage record for one selected public result (G02-S05). Today the public calculator states “Kept: Nothing after reload” and the workspace keeps runs in browser memory only.
- The existing local export format gefi.local-demo-report.v1 and its reader (“Reopen a downloaded report”). An authorized report version and server receipt need the connected report service (#108).
- Calculation warnings carried in the result envelope and readback (#1162, test-only on the in-memory demo store). Durable cash and valuation run results have no warnings field yet.
- Review submission, reviewer identity and decision receipt services (#98). Until then a decision is an unsubmitted draft kept in this session.
- Screen reader behaviour and signed-in tenant paths were not validated in the 10 Dec 2026 audit and need separate validation before any of these states is called verified.
- #1138, #1135 and #1162 are open draft PRs, not merged. G02-S09, G02-S10 and G02-S13 adopt the behaviour they assert (stale draft, report continuity, Base / Comparison labels, warnings in readback); if a draft changes before merge those states must be rechecked.
- A confirmed hand-over of one public browser-local result into the demo workspace (G02-S05.carry). Nothing carries a public result into the workspace at eace4cf7; the design needs a same-browser hand-over that asks first, owned by #328 for the public side and #82 for the run record.
- Withdrawn or restarted reviews (open PR #993) are outside this board; G02-S12 shows only draft, recorded, view-only and stale decisions.
- Implementation children by owner issue: public keep-in-browser and carry #328; results resolver and authorized run #82; stale rules #99; checks binding #103; review decision and receipt #98; report version, export scope and export receipt #108.

## Unresolved decisions

- Results route for the 90 research specifications: A) explanatory “No results for a research specification” page with next actions, or B) keep 404. Decided by the product owner with #97 / #82; blocks G02-S08 implementation. Recommended: A.
- Keeping a public result across reload: A) opt-in “Keep in this browser” storage, B) download-and-reopen only, C) both. Decided by the product owner with the privacy owner (#328); blocks G02-S05. Recommended: C, because B already works.
- Canonical wording of runway. The public method table says “last month with cash ≥ 0”; the code returns the number of full months before the first negative month-end. The edge fixture (0 months, positive by Dec 2027) shows they differ. Decided by the model owner of MDL-0007; blocks the public copy fix on G02-S04.
- Whether the comparison difference is shown from unrounded values (+518,997) or from the two rounded figures (+518,998). Decided by the model owner with #99 / #108; blocks the exact-values table footnote on G02-S10 and the export on G02-S14. The same choice decides the demo pair: the public model page publishes RUN-2292 − RUN-2291 as −2,643,026 (rounded figures) while comparisonSummary gives −2,643,025 from unrounded values.
- Carrying a public browser-local result into the demo workspace: A) only after an explicit confirmation that lists what is carried (G02-S05.carry), or B) not at all (recalculate in the workspace). Decided by the product owner with the privacy owner (#328, #82); blocks G02-S05.carry. Recommended: A.
- Short display form of a run ID. Real browser-local IDs are LOCAL-RUN- followed by a full UUID; the fixture LOCAL-RUN-88b1fd41 shows a short form with the exact ID copyable on demand. Decided by the run-record owner (#82); blocks the final wording of “Show run details” on G02-S09.
- The export field engine currently reads “M8 bounded local fixture calculator”. Rename to plain wording requires a format version decision by the report owner (#108); blocks nothing, recorded on G02-S14.
- Who may record a review decision on an authorized run and what receipt proves it (#98). Decided by the workspace owner role policy; blocks the authoritative state of G02-S12.
- Engine limit, recorded: the h1 and the extra ledgers are fixed per screen. Fund Cash-Flow and LP Treasury catalogue links still open the Renewable Project Modeler specification as the example page (the context bar names the record), and the spec states “Unknown address” and “Sample (Credit Oracle)” are template variants visible only in the state tabs (held frames show “Research specification” and “Summary missing”). Credit Oracle now has its own page, G02-S17. Owner: design (no product decision needed).
- Forms are fixed per screen: on G02-S12 the decision form stays visible under “Run missing” and “No permission”, and on G02-S14 the scope choice stays visible under “Out of date”. The product hides or disables the form in those states (stated in each state’s text and kbd). The export scope default “Choose a scope” deliberately fails validation because the acceptance test requires an explicit choice with nothing preselected. Screen actions (next-action row) are also fixed per screen.
- Not validated, as in the 10 Dec 2026 audit: screen-reader behaviour, 200% zoom, physical devices, offline use of the public calculator and signed-in tenant paths. The kbd, narrow and Offline states are specifications, not test results. Owner: #96 / #112 validation.

## Acceptance evidence

- Audit acceptance test for G02: reproduce the 3% sample. The date (Sep 2028), shortfall (−179,205), currency (USD), model version (MDL-0007 v1.3) and run (LOCAL-RUN-88b1fd41) match across comparison (G02-S10), review (G02-S12) and report (G02-S13). Changing the current run leaves a previously selected result identifiable.
- Previously selected result: after editing A-03 from 3 to 4 on G02-S09 the page shows “Draft differs from this run” and still reads LOCAL-RUN-88b1fd41, −927,715; calculating creates a new run ID and the earlier run stays selectable by its own ID with its own values.
- Carry to workspace: “Open in the demo workspace” on the public calculator shows what is carried and requires a confirmation; declining leaves the workspace unchanged and the public result on screen.
- Catalogue: /explore/models shows 92 model records and the three counts 1 available to run + 1 sample available + 90 research specifications = 92; filtering to zero shows an empty state with a clear action, never a zero count styled as an error.
- Preserved calculation: on /explore/models/cash-flow-runway set monthly revenue growth to 3 and select Calculate → runway “20 months”, first month below zero “Sep 2028 (−179,205)”, closing cash Dec 2028 “−927,715”, labelled “Calculated in this tab · not saved”.
- Stale: change any input after calculating → “Out of date.” appears, the previous result values are not rewritten, download is unavailable until Calculate is selected again (draft PR #1138 asserts the workspace equivalent: “Draft differs from this run”).
- Edge: opening cash 100,000 and growth 20 → runway “0 months”, first month below zero “Jan 2027 (−170,400)”, closing cash Dec 2028 “+40,176,571”, with the sentence that cash recovers from Dec 2027 and runway stays 0.
- Reload: with “Keep in this browser” on, reload restores the same result ID LOCAL-RUN-88b1fd41, inputs and values; with it off, reload shows “Run LOCAL-RUN-88b1fd41 is not available in this session” and never substitutes another run.
- Mismatch: a kept or reopened result whose recomputed closing cash differs from the stored value shows “Not reproduced”, both numbers, and no financial headline.
- Results gap: /models/startup-runway-tracker/results, /models/credit-oracle/results and any research-specification slug each return a page with the record type, what exists, and one next action; an unknown slug returns not found.
- Comparison: LOCAL-RUN-88b1fd41 minus RUN-2291 = −2,124,028; minus RUN-2292 = +518,997; base and comparison are labelled in the builder, preview and print (draft PR #1135) and are the fields comparison.base and comparison.comparison in the JSON.
- Carry-through: the same run ID, MDL-0007 v1.3, ASM-0007 v4, source and privacy scope appear on result, comparison, checks, review, report and export; Back to a bare /reports shows “This report shows the demo baseline RUN-2291, not your latest run”.
- Export: the dialog requires a choice of single run or comparison, shows the exact file name and field list, and “Include my unsubmitted review draft” is off each time it opens; the prepared message states whether review text is included.
- Scope labels: every result carries exactly one of Historical study, Research specification, Demo fixture, Browser-local, Authorized run, in text (not colour alone).
