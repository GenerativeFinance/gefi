# G10 · Shared components and accessible states

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G10`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #96 #112 #94 #95 #61 #82 #99 #100 #101 #102 #328 #85 #1095 #1105 #1111 #1138 #1143 #1074 #994

## Journey

1. Component list — `G10-S01`
2. Outcome summary — `G10-S02`
3. Exact values and chart — `G10-S03`
4. Scope and provenance — `G10-S04`
5. Row actions — `G10-S05`
6. Navigation — `G10-S06`
7. Error summary — `G10-S07`
8. Retry, context kept — `G10-S08`
9. Sharing method card — `G10-S09`
10. Held decision — `G10-S10`
11. Touch and keyboard — `G10-S11`
12. Reduced motion — `G10-S12`
13. State matrix — `G10-S13`
14. What was checked — `G10-S14`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G10-S01 | `/design-system` | Reuse + new state | Components and states | 3 |
| G10-S02 | `/models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291 (specimen of OutcomeSummary)` | Reuse + new state | Cash-flow runway result | 7 |
| G10-S03 | `/scenarios?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291 (specimen of ExactValuesTable + chart)` | Reuse + new state | Month-end cash, 2028 | 5 |
| G10-S04 | `/models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41 (specimen of ScopeAndProvenance)` | Reuse + new state | Where this result came from | 6 |
| G10-S05 | `/models?project=PRJ-014 and /scenarios (specimen of accessible row actions)` | Reuse + new state | Runs for Cash-flow runway | 6 |
| G10-S06 | `/home (shell on every workspace and service page)` | Reuse + new state | Workspace navigation | 6 |
| G10-S07 | `/models/builder?model=MDL-0007&source=demo (specimen of ErrorSummary + status announcement)` | Reuse + new state | Change the inputs | 6 |
| G10-S08 | `/programme/recovery-check?service=503 (check route; panel used inline on any workspace page)` | Reuse + new state | Review note for Custom 3% growth | 13 |
| G10-S09 | `/data/sharing?dataset=DS-0131@1 (proposed; specimen of SharingMethodCard from G03-S07)` | New screen | Choose how this dataset may be shared | 8 |
| G10-S10 | `/marketplace/billing (proposed · held; specimen of HeldDecisionPanel from G07-S14)` | Gated decision concept | Payouts to data providers | 3 |
| G10-S11 | `/learn (proposed section “Keyboard and touch”; applies to every page)` | Reuse + new state | Keyboard and touch | 5 |
| G10-S12 | `/design-system (proposed section “Motion”; rule in m8.css and site.css)` | Reuse + new state | Motion | 4 |
| G10-S13 | `/design-system (section “State gallery”, extended)` | Reuse + new state | What each status means | 12 |
| G10-S14 | `/design-system (proposed section “What was checked”)` | New screen | What was checked | 6 |

### G10-S01 · Components and states

- **Route:** `/design-system`
- **Kind:** Reuse + new state
- **Issues:** #96 #112
- **Lede:** Every page in the workspace is built from these parts. Open one to see it with real numbers and in each of its states.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S01.list` | All parts | 13 entries: 11 parts, 1 state list, 1 checklist — Each entry opens a working example that uses the Atlas Runway Plan sample. Numbers are the same on every page that shows the same run. | Start with the outcome summary → `G10-S02` |
| `G10-S01.nomatch` | No match | No components match your search — Nothing in this list matches those words. The list itself is unchanged and nothing was filtered out permanently. | See the state list → `G10-S13` |
| `G10-S01.unchecked` | Not fully checked | Only 1 of 15 checks is complete — Screen-reader use and signed-in project paths have not been checked. The parts are designed for them, but that is not the same as tested. | See what was checked → `G10-S14` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Parts | Count of reusable components on this board: OutcomeSummary, ExactValuesTable + chart, ScopeAndProvenance, row actions, owned navigation, ErrorSummary + status, Retry with retained context, SharingMethodCard, HeldDecisionPanel, touch / keyboard paths, reduced motion = 11 | count · integer · this board |
| Checks listed / checked in full | Rows on G10-S14 = 15; rows with status "Checked" = 1; "Partly checked" = 6; "Not validated" = 8 (two of them written "NOT validated — needs additional validation"); 1 + 6 + 8 = 15 | count · integer · G10-S14 |
| Component ID | Artboard / state ID owned by Design: G10-Snn and G10-Snn.<state key>; issue mapping owned by the Coordinator on #94 | text · tracker convention |

#### Keyboard and focus

- Tab order: skip link → header → “Find a component” → table rows in order (one Open button per row) → actions.
- Typing in the search filters rows live; a polite status announces “N components” or the no-match sentence. Escape clears the field and keeps focus in it.
- Enter or Space on Open moves to the part; focus lands on its page heading; Back returns focus to the heading of this list.
- Each Open button is named with its row: “Open Outcome summary”.

#### Narrow widths (390 / 320)

- 390: the table scrolls sideways inside its own labelled region; the first column stays readable at 160 px; the search field is full width and the first row is inside the first viewport.
- 320: summary tiles stack two per row; Open buttons are 44 px tall and full cell width.
- 200% zoom: the same stacking as 390; no sideways scrolling of the page, only of the table region.

#### Reuse

- /design-system · page heading "Tokens, components, states & fixture graph" (DESIGN-02) · src/app/(workspace)/design-system/page.tsx — Route, Shell, colour tokens, "Status dimensions are separate badges", "Scoped metric card", "Core components", "State gallery" (14 tiles), "Shared fixture graph" table — A searchable list of the 11 shared parts with a live specimen each, and a checks list; the existing chip "Declared token pairs checked; full accessibility review outstanding" becomes the exact G10-S14 ledger
- src/components/m8/state-gallery.tsx · heading "Shared state and metric vocabulary", select "Preview state", caption "Distinct metric states; no NaN, bare units or fabricated zero" — The twelve preview states and the four metric states (Known zero, Unknown, Unavailable, Not measured) — G10-S13 adds local / disconnected / pending / denied / authoritative side by side with what is kept and the next step
- src/components/m8/shell.tsx (Shell) — Skip link "Skip to workspace content", header search "Find a workspace page", breadcrumbs, axes — Nothing changed here; parts defined on G10-S06

#### Notes

■ OBSERVED /design-system exists at eace4cf7 with the DESIGN-02 heading and a 14-tile state gallery. ◆ MERGED #1095 added the shared recovery parts. ○ PROPOSED the component list, per-part specimens and checks ledger. Answers #96 criteria 1 and 5 and the #112 integration review. Each part screen names its source file under src/components and the G boards that use it.

### G10-S02 · Cash-flow runway result

- **Route:** `/models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291 (specimen of OutcomeSummary)`
- **Kind:** Reuse + new state
- **Issues:** #96 #99 #82 #328
- **Lede:** How many full months cash lasts, the first month below zero and the closing cash, for January 2027 to December 2028. Figures are monthly, in US dollars.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S02.result` | Result | Custom 3% growth: runway is 20 months — Cash stays at or above zero for 20 full months, January 2027 to August 2028. September 2028 ends at −179,205. This result was calculated in this tab and is not saved. | Open the monthly values → `G10-S03` |
| `G10-S02.stale` | Out of date | These figures are from before your last change — This result uses revenue growth 3%. Your draft now says 4%. The figures shown are kept as they were so you can compare; they are not updated until you recalculate. | Fix inputs and recalculate → `G10-S07` |
| `G10-S02.never` | 24+ months | Baseline 6% growth: cash never goes below zero in this period — Baseline 6% growth, RUN-2291: the lowest month-end is +1,196,313 in December 2028. Runway is shown as “24+ months” because the period ends before cash does; it is not a forecast beyond December 2028. | Open the monthly values → `G10-S03` |
| `G10-S02.downside` | 19 months | Runway is 19 months at 2% growth — Downside 2% growth, RUN-2292: cash stays at or above zero for 19 full months, January 2027 to July 2028. August 2028 ends at −258,662 and December 2028 at −1,446,713, which is −2,643,026 against the baseline. | Open the monthly values → `G10-S03` |
| `G10-S02.zero` | 0 months | Edge case: runway is 0 months, even though cash recovers — With opening cash of 100,000 and 20% growth, January 2027 already ends at −170,400. Cash later recovers to +40,176,571 by December 2028, but runway counts full months before the first shortfall, so it stays 0. | Fix inputs and recalculate → `G10-S07` |
| `G10-S02.notrun` | Not calculated | No result yet — This run has not been calculated. Each figure shows a dash and the reason; a dash is not zero. | See how dashes and zeros differ → `G10-S13` |
| `G10-S02.gone` | Result gone | This result is no longer in this browser — LOCAL-RUN-88b1fd41 was held in this tab only and the page was reloaded. The baseline is not shown in its place. | See what each label keeps → `G10-S04` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Runway | Number of full months before month-end cash first goes below zero; “24+ months” when it never does inside Jan 2027–Dec 2028. 3% run: months 1–20 (Jan 2027–Aug 2028) ≥ 0, month 21 (Sep 2028) < 0 → 20 | months · integer · MDL-0007 v1.3 |
| Month-end cash | cash(m) = cash(m−1) + revenue(m) × gross margin − opex(m); revenue(m) = 180,000 × (1+g)^(m−1); opex(m) = 400,000 × 1.01^(m−1); opening cash 5,400,000; gross margin 72% | USD · whole dollars, rounded for display · ASM-0007 v4 |
| First month below zero | First month whose month-end cash < 0, with that month’s value; “None through Dec 2028” when there is none | month + USD · signed with a true minus sign |
| Closing cash, Dec 2028 | Month-end cash of month 24. 3%: −927,715; 6%: +1,196,313; 2%: −1,446,713; edge: +40,176,571 | USD · signed · whole dollars |
| Against baseline | Closing cash of this run − closing cash of RUN-2291 = −927,715 − 1,196,313 = −2,124,028; downside: −1,446,713 − 1,196,313 = −2,643,026; edge case: +40,176,571 − 1,196,313 = +38,980,258 | USD · signed · same period and units on both sides |
| Period and units | Jan 2027 – Dec 2028, 24 monthly steps, US dollars, whole dollars; the same on every tile, row and chart of this run | text · ASM-0007 v4 horizon |
| Changed input | Inputs whose value differs from ASM-0007 v4; here revenue growth 3% vs 6% per month; all others equal | list · label, value, baseline value |
| Short name + exact ID | Short human name first (“Custom 3% growth”) at the start of the result title; the exact ID is shown once in the context bar and table with a “Copy ID” button, never as the heading. The page heading names the model, so the same heading serves every run | text · ID copied verbatim |
| Dash | “—” plus a reason (not calculated / unavailable / unknown); never 0, NaN or a bare unit | text · DESIGN.md “Keep unknown, unavailable and zero distinct” |

#### Keyboard and focus

- Tab order: context bar “Copy ID” → summary tiles (read as a description list, not focusable) → “Outcome of each run” scroll region (focusable, arrow keys scroll) → state actions → actions.
- Arriving from a run list row (“Open Baseline 6% growth”, “Open Downside 2% growth”) opens the matching state with that run’s context; focus lands on the page heading and the state title is read next.
- “Copy ID” is a button; Enter or Space copies LOCAL-RUN-88b1fd41 and a polite status says “Run ID copied”. Focus stays on the button.
- After Recalculate, focus moves to the summary heading and a polite status announces “Runway 20 months, first month below zero September 2028”.
- Stale and gone states are announced once when they appear (role="status" for stale, role="alert" for gone); they do not steal focus on page load.

#### Narrow widths (390 / 320)

- 390: tiles stack in one column in the fixed order, so the runway answer is the first thing under the heading; the exact ID wraps (overflow-wrap: anywhere) instead of pushing the page wide.
- 320: the outcome table scrolls inside its labelled region; the Run column stays first; values keep tabular figures at 13 px.
- 200% zoom: one column; the context bar wraps to several lines and keeps every ID; no value is truncated with an ellipsis.

#### Reuse

- src/components/m8/comparison-outcome.tsx (ComparisonOutcome) · heading "Outcome of each run · USD · Jan 2027–Dec 2028", caption "Closing cash, runway and first month below zero for the compared runs" — Table columns Role, Run, Closing cash, Runway (months), First month below zero; text "None through Dec 2028"; warning panel "Same run selected twice" — Tile order fixed as answer → shortfall → closing cash → delta → changed input → period/units; short name before exact ID
- src/components/m8/connected-metrics.tsx · "Connected example · baseline cash result" and /design-system "Scoped metric card" (kpi tiles with unit · period · run · simulated) — Scoped tile: label, value, unit · period · run line; unknown shown as em dash + reason — States stale, 24+, 0 months, not calculated and gone as one component contract
- src/components/m8/financial-journey.tsx · section role="alert" "run-unavailable" — Gone local run shows an error instead of substituting the baseline (UX-CONTRACT “deep links to gone local runs show an error”) — Named recovery actions and the retained inputs

#### Notes

■ OBSERVED on the live sample: at 3% growth the workspace carried 20 months, Sep 2028 and −$927,715 into review and report; long run IDs compete with the outcome. ○ PROPOSED the fixed tile order and short name + copyable ID. △ PROPOSED FIXTURE the “out of date” draft value of 4%. Source file: src/components/m8/comparison-outcome.tsx (with connected-metrics.tsx tiles). Used on G01-S02, G01-S08, G02-S03, G02-S04, G02-S05, G02-S09, G02-S12, G02-S13, G04-S01, G08-S04. Staleness belongs to #99 / draft #1138; retained run to #82. Each state scopes its own frame: 24+, 19-month and 0-month states replace the tiles and context with that run (edge-case delta +40,176,571 − 1,196,313 = +38,980,258), not calculated shows dashes with reasons, and gone hides tiles and table. The page heading names the model so it holds for every run; the run name leads the state title.

### G10-S03 · Month-end cash, 2028

- **Route:** `/scenarios?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41&compare=RUN-2291 (specimen of ExactValuesTable + chart)`
- **Kind:** Reuse + new state
- **Issues:** #96 #99 #112
- **Lede:** Month-end cash for the selected runs, on one scale. Switch to the exact values table to read every number; both views show the same data.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S03.chart` | Chart | Three runs on one scale — Bars above the line are cash on hand; bars below are a shortfall. Each run is named in the legend and in the table, not by colour alone. September 2028 is ringed because it is the first shortfall of the selected run. | Back to the summary → `G10-S02` |
| `G10-S03.missing` | A value is missing | One month has no value — When a month has no value the chart leaves a gap and the table shows a dash with the reason. A gap is never drawn as zero, and totals that need the missing month are shown as unavailable. | See how dashes and zeros differ → `G10-S13` |
| `G10-S03.onerun` | One run only | Nothing to compare yet — Only Custom 3% growth is selected. The chart shows one series and the table one value column; no comparison or difference is shown. | Choose runs → `G10-S05` |
| `G10-S03.same` | Same run twice | Same run selected twice — Both sides of the comparison are LOCAL-RUN-88b1fd41, so every difference would be zero. The comparison is not shown. | Choose runs → `G10-S05` |
| `G10-S03.nodata` | No data | There is nothing to chart yet — No run is selected, so there is no chart and no table. Nothing is drawn as an empty axis or a row of zeros. | Choose runs → `G10-S05` |

#### Chart → table

Month-end cash, Jan–Dec 2028, USD (USD, Month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Month-end cash | As G10-S02: cash(m) = cash(m−1) + revenue(m) × 72% − opex(m). Values shown are whole dollars | USD · signed · monthly · MDL-0007 v1.3 / ASM-0007 v4 |
| Shared scale | One linear axis from the minimum (−1,446,713) to the maximum (+2,323,394) of all displayed values, with the zero line drawn; never one scale per series | USD · axis |
| Ringed month | Index 8 = Sep 2028 = first month below zero of the selected run (−179,205); the ring is repeated in words in the note and marked in the table | label · position |
| Exact values table | Same labels × series as the chart; caption = chart title + unit + period; first column is a row header (month), each series a column header; missing = “—” + reason | table · tabular figures · right-aligned numbers |
| First month below zero / lowest month-end | First month of Jan 2027–Dec 2028 whose month-end cash < 0, with its value (3%: Sep 2028 −179,205; 2%: Aug 2028 −258,662); for a run that never goes below zero, the lowest month-end in the period (6%: Dec 2028 +1,196,313). Same values as the G10-S02 tiles and the chart bars | month + USD · signed |
| Aug → Sep 2028 change, 3% run | −179,205 − 74,799 = −254,004 | USD · signed · one month |
| Chart reading | One sentence that states the direction, the crossing month and the end values; always present, also when the chart is hidden | text |

#### Keyboard and focus

- Tab order: view switch “Chart” / “Exact values table” (two buttons, aria-pressed) → chart (one stop, described by the reading sentence) or table region → state actions → actions.
- Enter or Space on “Exact values table” swaps the view in place; focus stays on the pressed button; a polite status says “Showing exact values table, 12 months, 3 runs”.
- The table region is focusable (tabindex 0, labelled); arrow keys scroll it; column headers have scope="col", month cells scope="row".
- No information is available only on hover: there are no hover-only tooltips; every value is in the table.

#### Narrow widths (390 / 320)

- 390: the chart keeps all 12 months by narrowing bars; month labels shorten to “Jan” … “Dec” with the year in the title; the view switch is full width, two 44 px buttons.
- 320: the exact values table is the default view; it scrolls sideways inside its region with the Month column first.
- 200% zoom: the legend wraps above the chart; the reading sentence stays directly under the title.

#### Reuse

- src/components/m8/connected-metrics.tsx · chart role="img" and details "Table of the same values (24 months)" with region aria-label "Month-end cash table, scrolls if needed" and caption "Net cash flow and month-end cash, USD whole dollars, at … monthly revenue growth" — Chart with a text alternative and a 24-month table behind a disclosure; keyboard-focusable scroll region — A two-button view switch (Chart / Exact values table, aria-pressed) so the table is one press away and equal in rank; missing, one-run, same-run and no-data states
- src/components/m8/runway-run-panel.tsx · caption "Monthly balances", region aria-label "Monthly runway balances", details "Dated cash postings" — Captioned tables inside focusable overflow regions — Same table contract on every chart in G02, G04, G06, G07
- src/components/m8/comparison-outcome.tsx · StatePanel "Same run selected twice" — The warning and the withheld comparison — Shown as a named state of the chart

#### Notes

■ OBSERVED on the live homepage: keyboard activation exposed the underlying 24-month table. ○ PROPOSED the equal-rank view switch and the five states. Source file: src/components/m8/connected-metrics.tsx (chart + table) and src/components/m8/runway-run-panel.tsx (captioned balance tables). Used on G01-S02, G01-S08, G02-S03, G02-S04, G02-S09, G02-S10, G04-S05, G06-S13, G07-S10 (each has a chart with its exact values table). Answers #96 “charts with data tables” and “accessible chart alternatives”. Per state: missing draws the 3% series with Jun 2028 withheld (△ example gap; the real value is 588,612); one run and same run draw one series; no data hides chart and tiles.

### G10-S04 · Where this result came from

- **Route:** `/models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41 (specimen of ScopeAndProvenance)`
- **Kind:** Reuse + new state
- **Issues:** #96 #101 #328 #1074 #1105
- **Lede:** Every result carries one label in words: where the numbers came from, who can see them and whether they are saved. The exact run, model and assumptions travel with it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S04.local` | This tab | Calculated in this tab · not saved — These numbers were typed and calculated in this browser. Nothing was sent. If you reload the page the result is gone unless you downloaded it. | Open this result → `G10-S02` |
| `G10-S04.nosource` | Unknown source | No numbers are shown because the source is unknown — This link asks for a saved run, and the saved workspace is not connected. Sample data was not shown in its place. | See what to do when the service does not answer → `G10-S08` |
| `G10-S04.demo` | Demo data | Demo data · the same for everyone — RUN-2291 is a recorded example on fictional data. It is not your organisation’s data and not a forecast for any real company. | Open the baseline → `G10-S02` |
| `G10-S04.authorized` | Authorized run | Saved run, read back from the project — RUN-2301 is a saved run, separate from the demo run RUN-2291. It was recorded for PRJ-014 and read back with its model, assumptions and dataset versions. People with access to the project see the same numbers. | See the confirmed state → `G10-S13` |
| `G10-S04.mixed` | Mixed comparison | A comparison takes the more private label — Custom 3% growth (this tab) compared with Baseline 6% (demo data) is labelled and downloaded as “calculated in this tab”. It cannot be recorded as a saved comparison. | Open the comparison chart → `G10-S03` |
| `G10-S04.study` | Study or specification | Read only · no result to run — A historical study or a research specification is a document. It shows no run, no closing cash and no runway; it is not presented as something GeFi calculated. | Open a calculated result → `G10-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Label | Exactly one of: Historical study · Research specification · Demo data · Calculated in this tab · Authorized run. Text beside the title and in the context bar; never colour alone | label · the same five kinds as G02-S06, which words the third and fourth as "Demo fixture" and "Browser-local"; one wording to be chosen (meta.decisions) |
| Status axes | Four independent values from Shell DEFAULT_AXES: Data "Demo fixture", Compute "Simulated", Verification "Not integrated", Environment "Paper"; the tiles on this screen show the proposed plain wording for a browser calculation (Data "Demo data", Compute "Calculated in this browser"); a green badge on one axis says nothing about another | 4 labels · src/components/m8/shell.tsx |
| Exact reference | Run ID + model version + assumptions version + dataset version (or “no dataset”) + privacy scope; all five travel into review, report and export | text · IDs verbatim |
| Privacy scope | Who can read inputs and result: anyone / everyone sees the same sample / only this browser / people with project access | text |
| Comparison label | The more private of the two sides; a local side makes the whole comparison local | rule · G02-S06 |
| Verification | “Verified” appears only with a supported result and a statement / artifact reference; none exists for cash-flow runway, so the axis reads “Not integrated”. No result on this board requires a proof | label · DESIGN.md |

#### Keyboard and focus

- Tab order: context bar “Copy ID” → label cards in reading order (each card’s button, or no stop when the card has no action; the reason on Historical study and Research specification is read as text) → state actions → actions.
- “Open the baseline” opens the summary in its 24+ months state with RUN-2291 in the context bar; “See a confirmed example” stays on this page, selects the Authorized run state and moves focus to the page heading.
- The label is plain text read before the result heading’s summary; it is not a tooltip and needs no hover.
- When the label changes (for example after download and reopen) a polite status announces the new label once.
- Unknown source is role="alert" only when it follows a user action; on page load it is a normal heading reached by the skip link.

#### Narrow widths (390 / 320)

- 390: the five cards stack in one column in the order above; the four axes collapse into one disclosure whose summary names Data and Environment (existing shell behaviour).
- 320: the exact reference wraps onto several lines; each ID keeps its “Copy” button at 44 px.
- 200% zoom: cards one per row; tags wrap under titles rather than truncating.

#### Reuse

- src/components/m8/shell.tsx · region aria-label "Session scope" (axes Data / Compute / Verification / Environment), line "Session-only demo · changes are not saved", service line "Authorized service page · project, model, run and review identities below come from the owner API…" — The four axes, the session line, the mobile details summary "… · scope details" — One result label per result beside the title, plus the exact reference line; the axes stay as page scope
- src/components/m8/evaluation-selected-run.tsx and report-continuity.tsx (selected run carried into evaluation and report) — Selected-run identity carried between pages — The same five-part reference on every result surface (#1074 owns selected-run evidence labels)
- src/components/site/pending-fact.tsx · chip "Not confirmed yet" — Unconfirmed public fact names its owner and date — Same pattern for “Unknown source”: says what is missing and who can supply it

#### Notes

■ OBSERVED the shell shows four axes and “Session-only demo · changes are not saved”; source modes use different words in public and workspace pages. ○ PROPOSED one label per result plus the five-part reference. △ PROPOSED FIXTURE the authorized-run state (no tenant session was observed). Source file: src/components/m8/shell.tsx (axes) with evaluation-selected-run.tsx and report-continuity.tsx. Used on G02-S06 (label definition), G01-S08, G02-S16, G03-S14, G08-S04 and every result screen of G02, G04 and G05. Scoped evidence is #101; selected-run evidence labels are open PR #1074; scoped privacy wording is draft #1105; public vocabulary #328.

### G10-S05 · Runs for Cash-flow runway

- **Route:** `/models?project=PRJ-014 and /scenarios (specimen of accessible row actions)`
- **Kind:** Reuse + new state
- **Issues:** #96 #112 #95
- **Lede:** Each row is one run. Open a run to see its result; the button on each row says which run it opens.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S05.ready` | Ready | 3 runs — One is yours and held in this tab; two are sample runs. Each row has one main action. Other actions for a run are on its own page. | Open Custom 3% growth → `G10-S02` |
| `G10-S05.refused` | Action refused | You cannot delete Baseline 6% growth — Sample runs cannot be deleted, and your current role can view runs but not remove them. The run is unchanged. | See your current role → `G10-S06` |
| `G10-S05.nomatch` | No match | No runs match your search — 3 runs exist outside this search. Nothing was removed. | See empty and no-match side by side → `G10-S13` |
| `G10-S05.empty` | No runs yet | No runs yet — This model has not been calculated in this project. The list is empty because nothing exists, not because something failed to load. | Enter numbers → `G10-S07` |
| `G10-S05.working` | Working | Opening Custom 3% growth… — Custom 3% growth is opening. Pressing its button again does nothing until it opens; the other rows stay usable. | Open the result → `G10-S02` |
| `G10-S05.failed` | Could not load | The list of runs did not load — The runs could not be read just now. This is not an empty list: runs may exist. Your search text is kept. | See retry → `G10-S08` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Row action name | Visible label + the row’s short name, for example “Open Custom 3% growth”; set with aria-label or visually hidden text so three “Open” buttons are distinguishable in a list of controls | text · accessible name |
| One main action per row | At most one filled or outlined button in the row; secondary actions (Compare, Copy ID, Download) live on the opened page or in a named “More actions for <name>” menu button | rule |
| Unavailable action | Rendered with the reason beside it (“Sample runs cannot be deleted”); uses aria-disabled so it stays in the tab order and the reason is read; never a silent greyed button | rule · DESIGN.md “Disabled actions explain their unavailable integration” |
| Runway / Closing cash | As defined on G10-S02; the same run shows the same values on every list | months · USD |
| Empty vs no match vs could not load | Empty = service answered with 0 records; no match = records exist but the filter excludes them (count stated); could not load = no answer, count unknown | three distinct states |

#### Keyboard and focus

- Tab order: “Find a run” → table scroll region → Open button of row 1, row 2, row 3 → state actions. Rows themselves are not focusable; only their controls are.
- Enter or Space on Open goes to the run; focus lands on the run page heading; Back returns focus to the same row’s Open button.
- While an action is working its button reads “Working…”, has aria-disabled and ignores further presses; a polite status announces completion or failure.
- A refused action moves focus to the refusal heading (role="alert" after a user action) and names the run and the reason.
- Search announces “3 runs”, “1 run” or the no-match sentence in a polite status region.

#### Narrow widths (390 / 320)

- 390: the table scrolls sideways inside its labelled region; Run stays the first column and the Open button the last, each at least 44 px tall.
- 320: rows become stacked cards (name, label, runway, closing cash, then a full-width Open button); the exact ID wraps and keeps a Copy button.
- 200% zoom: stacked cards as at 320; no action is hidden behind a hover or a swipe.

#### Reuse

- src/components/m8/project-model-registry.tsx · list aria-label "Stored model versions" with one button per version, headings "Model versions · {projectId}" and "Version {versionId}" that take focus, button "Back to this project’s versions", nav aria-label "Model registry recovery" — Button-per-row selection, focus moved to the destination heading, explicit back button — Row name in the accessible name; refused / working / failed row states; 44 px targets
- src/app/(workspace)/design-system/page.tsx · State gallery tiles "Empty — No models yet", "Filtered empty — No runs match “failed · last 7 days” · 14 runs exist outside these filters", "No access — Restricted to SME Credit Pilot members" — Wording pattern for empty, filtered empty (with the outside count) and no access — Applied to a live list with search
- src/components/m8/audit-activity-reader.tsx · status region data-testid "audit-activity-status", problem section role="alert" — Status + problem pattern for a list read — Same pattern named for every list

#### Notes

■ OBSERVED the registry reader uses one button per stored version and moves focus to the version heading. ○ PROPOSED named row actions, the single-main-action rule and six row states. Source file: src/components/m8/project-model-registry.tsx (list and focus pattern) with audit-activity-reader.tsx. Used on G02-S07, G03-S15, G04-S03, G04-S04, G05-S02, G05-S07, G06-S02, G06-S07, G08-S03, G08-S08. Filtered actions were closed under #400; this adds naming and states under #96.

### G10-S06 · Workspace navigation

- **Route:** `/home (shell on every workspace and service page)`
- **Kind:** Reuse + new state
- **Issues:** #96 #95 #61 #1143 #112
- **Lede:** The header, the menu, the breadcrumb trail and your current role are the same on every page, so you always know where you are and how to get back.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S06.wide` | Wide screen | Sidebar open, Home is the current page — The sidebar lists 21 pages in 8 groups. The current page is marked with a bar and the words “current page” for screen readers. The first key press on any page offers “Skip to workspace content”. | See keys and gestures → `G10-S11` |
| `G10-S06.drawer` | Phone menu open | Menu open under the “Workspace navigation” button — On a narrow screen the same list opens in place under its button. The page behind is not hidden or locked. Choosing a page closes the menu; Escape closes it and puts you back on the button. | See keys and gestures → `G10-S11` |
| `G10-S06.signedout` | Signed out | You are signed out — the header and menu stay — Projects needs you to sign in through your organisation. The header, the menu and the way back to the sample are still here; only pages that need your project are unavailable. | See what a refused page says → `G10-S08` |
| `G10-S06.nomatch` | Search: no match | No matching pages — No page name or task word matches. Search looks through page names, not through your models, runs or data. | See the full state list → `G10-S13` |
| `G10-S06.role` | Role explained | “Viewing as” is a view, not a permission — Changing the perspective changes which examples you see. It does not sign you in, grant a role or unlock an action. What you may do is decided by your project access and is checked when you act. | See a refused action → `G10-S05` |
| `G10-S06.loading` | Page loading | Loading this page… — Nothing has been calculated or changed yet. The page appears here when it is ready. The header and menu already work. | See the loading state in the list → `G10-S13` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Destinations / groups | Items in NAV (src/lib/m8/navigation.ts): Workspace 2 + Data 2 + Models 3 + Experiments 1 + Discover 1 + Governance 3 + More 6 + Advanced operations 3 = 21 in 8 groups | count · integer · navigation.ts |
| Current page | The nav item whose key equals the page’s active key: aria-current="page" plus a visible marker and weight change; exactly one per page | state |
| Breadcrumb | Ordered list in nav aria-label "Breadcrumb"; an ancestor is a link only if it is in the known-ancestor map (Northwind Analytics → /home, Atlas Runway Plan → /collaboration, Models → /models, Projects → /workspace/access, Programme map → /programme, MDL-0007 → /models/builder); the last item has aria-current="page" and is plain text; “#” is never used | rule · shell.tsx + navigation.ts |
| Viewing as | Shell prop role (default "Model builder"); today rendered "Demo perspective: Model builder" with title "Demo page perspective; it does not sign you in or grant access" | label · not authorization |
| Search scope | Matches every typed word against page label + address + task synonyms; never private model, run or dataset records | local · no network request |
| Connections address | Shown as /data/connections, a proposed route that does not exist at eace4cf7 (designed in G01-S12); at eace4cf7 the item points to /data#reg | address · proposed |
| Federation readiness · historical study | The NAV item "Federations" (/federations) relabelled as a historical study inside the collapsed "Advanced operations" group, as on G01-S10; no access, project, model, run, review or report page links to it or needs it | label · owner direction of 10 Dec · decision on G01 |

#### Keyboard and focus

- First Tab on every page: “Skip to workspace content”; Enter moves focus to the main region (tabindex −1), after which Tab reaches the first control in the page.
- Then: GeFi home link → project context link → “Find a workspace page” → (results list when typing) → menu items in order (the “Advanced operations” summary is one stop) → breadcrumb links → page.
- “See it when signed out” keeps you on this page, selects the Signed out state and moves focus to the page heading; the state title “You are signed out — the header and menu stay” is read next.
- Search: typing shows results and a polite count; Tab reaches results; Escape clears the text and keeps focus in the field; the clear button returns focus to the field.
- Narrow: Enter or Space on “Workspace navigation” toggles aria-expanded; the list is in normal Tab order (no trap); Escape closes and returns focus to the button; choosing a page closes it and focus lands on the new page heading.
- The “Advanced operations” group is a native disclosure; it is open when the current page is inside it.

#### Narrow widths (390 / 320)

- 390: the sidebar becomes the “Workspace navigation” button directly under the header; search stays visible; the project name wraps instead of being cut; the role line sits under the project name.
- 320: header wraps to two rows (logo + menu button, then search); every menu item is 44 px tall; breadcrumb wraps and never scrolls sideways.
- 200% zoom at 1280 px lays out as 640 px: the menu is the button form; nothing in the header overlaps focused content.

#### Reuse

- src/components/m8/shell.tsx (Shell) · link "Skip to workspace content", logo aria-label "Demo workspace home", search aria-label "Find a workspace page" with status "N pages found" / "No matching pages. Try models, data or reviews.", button "Workspace navigation" (aria-expanded, aria-controls), nav aria-label "Workspace navigation", nav aria-label "Breadcrumb", text "Demo perspective: {role}" — All of it: in-flow disclosure below 1100 px (not a modal, no focus trap), Escape closes and refocuses the button, aria-current on the active item, Escape clears search — Task synonyms in search (the live search found nothing for “provider”); the role copy placed next to the avatar at every width (today it is hidden on small screens by class hide-sm)
- src/components/nav.tsx (legacy header used by the service pages) · links "Home", "M8 workspace", "Models", "Calculation lookup", "Federation readiness", "Privacy" — Nothing — Replaced by Shell on /workspace, /workspace/access and /workspace/models so the header no longer changes, the internal name "M8 workspace" disappears and "Federation readiness" leaves the header (designed in G01-S13)
- src/components/site/site-header.tsx and skip-to-content.tsx · nav aria-label "Main", button "Menu" / "Close", link "Skip to content" — Public header disclosure with the same Escape and focus-return behaviour — Named as the same pattern so public and workspace menus behave alike
- src/components/m8/workspace-loading.tsx · "Loading this page…" / "Nothing has been calculated or changed yet. The page appears here when it is ready." — The loading panel inside the shell (role="status", aria-busy) — Listed as a navigation state

#### Notes

■ OBSERVED 21 destinations in eight groups; home search returned nothing for “provider”; /workspace/access drops the workspace navigation and shows “M8 workspace”; the 390 px menu opened correctly. ○ PROPOSED search synonyms, role copy at every width, one shell for service pages, the /data/connections address (does not exist at eace4cf7) and the sidebar label "Federation readiness · historical study" in place of "Federations" (owner direction; the count stays 21 in 8 groups). Source file: src/components/m8/shell.tsx (replacing src/components/nav.tsx on service pages) with src/lib/m8/navigation.ts. Used on G01-S09, G01-S10, G01-S13, G01-S14, G01-S15 and as the frame of every workspace screen in G02–G09. Role wording is with draft #1143; identity with #61 / #95.

### G10-S07 · Change the inputs

- **Route:** `/models/builder?model=MDL-0007&source=demo (specimen of ErrorSummary + status announcement)`
- **Kind:** Reuse + new state
- **Issues:** #96 #99 #112
- **Lede:** Enter your numbers and calculate. If something needs fixing, a summary at the top says what and links to the field; what you typed is kept.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S07.idle` | Not calculated yet | Nothing has been calculated — The form shows the sample values with revenue growth changed from 6% to 3%. No result exists until you press Calculate. | See the sample result → `G10-S02` |
| `G10-S07.invalid` | Needs fixing | 1 field needs attention — Gross margin was entered as 110. Enter a percentage from 0 to 100, for example 72. Your other entries are unchanged and nothing was calculated. | Reset to the sample values |
| `G10-S07.done` | Calculated | Calculated in this tab — Runway is 20 months; the first month below zero is September 2028 at −179,205. The result is held in this tab only. | Open the result → `G10-S02` |
| `G10-S07.several` | Several errors | 3 fields need attention — Opening cash, revenue growth and gross margin each need a correction. The summary lists them in the order of the form; each line jumps to its field. | See keys for forms → `G10-S11` |
| `G10-S07.working` | Calculating | Calculating… — The button shows “Calculating…” and cannot be pressed twice. Your entries stay visible; editing is paused until the result arrives. | See what happens if it fails → `G10-S08` |
| `G10-S07.unsaved` | Leaving with changes | You have changes that are only in this tab — If you leave or reload now, the values you typed and the result are lost. Download the result to keep a copy. | See what each label keeps → `G10-S04` |

#### Fields

| Field | Detail |
|---|---|
| open | Opening cash (USD) · Enter a whole number of dollars, 0 or more, with or without commas, for example 5,400,000 · 5,400,000 · ^(\d{1,3}(,\d{3}){0,3}\|\d{1,12})$ |
| growth | Revenue growth per month (%) · Enter a percentage from −50 to 50, for example 3 · 3 · ^[-\u2212]?(50(\.0{1,2})?\|[0-4]?\d(\.\d{1,2})?)$ |
| margin | Gross margin (%) · Enter a percentage from 0 to 100, for example 72 · 72 · ^(100(\.0{1,2})?\|\d{1,2}(\.\d{1,2})?)$ |
| opex | First-month operating costs (USD) · Enter a whole number of dollars, 0 or more, with or without commas, for example 400,000 · 400,000 · ^(\d{1,3}(,\d{3}){0,3}\|\d{1,12})$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Error summary | A block at the top of the form, role="alert", focusable (tabindex −1), headed “N field(s) need attention”, listing one link per invalid field in form order; link text = field label + correction | component · appears only after submit |
| Field error | Text under the field, tied to it with aria-describedby; the field has aria-invalid="true"; wording says the valid range and an example, never only “invalid” | text |
| Gross margin | Share of revenue kept after direct costs; valid 0–100 (pattern 0–99 with up to 2 decimals, or 100); sample 72; 110 is rejected because a margin above 100% is not possible. Error: “Enter a percentage from 0 to 100, for example 72” | % · up to 2 decimals |
| Opening cash / first-month operating costs | Whole US dollars, 0 or more, up to 12 digits, typed with or without thousands commas (5,400,000 or 5400000); decimals, negative values and letters are rejected. Error: “Enter a whole number of dollars, 0 or more, with or without commas, for example 5,400,000” (400,000 for costs). Samples 5,400,000 and 400,000 | USD · integer · ASM-0007 v4 |
| Revenue growth per month | Month-over-month growth applied from month 2; valid −50 to 50 inclusive, up to 2 decimals; a leading hyphen or true minus sign is accepted; sample 6, custom 3. Error: “Enter a percentage from −50 to 50, for example 3” | % per month · up to 2 decimals |
| Status message | A role="status" region that announces results politely (“Calculated: runway 20 months…”); errors that block use role="alert"; critical errors are inline text, never a toast | announcement · DESIGN.md |
| Kept entries | On any failure every field keeps the typed value; nothing is cleared unless a result is confirmed | rule · UX-CONTRACT “preserve drafts on failures” |
| Duplicate submit | While working, the submit button is aria-disabled and ignores presses; equal inputs reuse the same local run rather than creating a second one | rule · UX-CONTRACT |

#### Keyboard and focus

- Tab order: fields in visual order → Calculate → state actions. Labels are real labels; hints are tied with aria-describedby.
- Enter in any field or on Calculate submits. Invalid: focus moves to the error summary heading; it is announced as an alert with the count; Tab then reaches the first summary link.
- Enter on a summary link moves focus into that field; the field’s error text is read with its label.
- Valid: focus stays on Calculate; the result sentence is announced through the polite status region; no focus jump.
- Leaving with unsaved changes uses the browser’s own confirmation; Escape or “Stay” returns focus to where it was.

#### Narrow widths (390 / 320)

- 390: one field per row, labels above fields, hints below; the summary is full width above the first field; Calculate is full width and 44 px tall.
- 320: the same; long hints wrap; nothing is placed in placeholder text.
- 200% zoom: the summary stays on screen when focused (it is not under a sticky bar); the focused field is not covered.

#### Reuse

- src/components/m8/funding-brief.tsx · summary div role="alert" tabindex −1 aria-labelledby "brief-problems" that receives focus, fields with aria-invalid — The only existing true error summary with focus — Promoted to the shared pattern for every form; links from each line to its field
- src/components/site/contact-form.tsx · alert "1 field needs attention." / "N fields need attention." + "Your text is still here.", noValidate, first invalid field focused, six states idle / invalid / sending / delivered / failed / unavailable — Count wording, kept input, no clearing unless delivery is confirmed — Same wording in the workspace
- src/components/m8/financial-journey.tsx · div role="alert" class "call bad" above inputs with aria-invalid; src/components/m8/draft-field.tsx (label, aria-describedby help, text "Unsubmitted local draft; do not include secrets or protected records.") — Bounded validation, first-error focus, correction text; DraftField label/help wiring — Summary + per-field error used together; status region for the success sentence
- src/components/site/runway-try.tsx · p id "try-status" role="status" aria-live="polite", buttons "Calculate" and "Reset to sample" — Polite status for the calculated result — Same status sentence format everywhere

#### Notes

■ OBSERVED on the live calculator: a gross margin of 110% focused the field and explained the valid range; restoring 72% recalculated. ○ PROPOSED a summary-first pattern (focus to the summary, links to fields) shared by all forms. Source file: src/components/m8/funding-brief.tsx (summary) and src/components/m8/draft-field.tsx (field), with src/components/site/contact-form.tsx wording. Used on G01-S03, G02-S03, G03-S04, G03-S10, G05-S06, G06-S03, G08-S07. Try it: change gross margin to 110 and press Calculate, then enter 72 and press Calculate again. Board limitation: the engine cannot preset a field value per state, so the 390 held frame of state “invalid” shows the summary for gross margin 110 above a field that still holds the valid sample 72; in the product the field keeps the typed 110 with aria-invalid. Kept so the default form passes (acceptance: opens with valid sample values).

### G10-S08 · Review note for Custom 3% growth

- **Route:** `/programme/recovery-check?service=503 (check route; panel used inline on any workspace page)`
- **Kind:** Reuse + new state
- **Issues:** #96 #112 #1095 #61 #994
- **Lede:** Your note for the review of Custom 3% growth. If the service cannot take it, your text stays in this form and the message says what happened to your request and the one safe next step.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S08.unavailable` | 503 · unavailable | The service is unavailable — The service could not answer just now. Retrying repeats the same request safely. If it was recorded, submitting again will not record it twice. Your entries are kept in this form. You can retry in 10 seconds. | Submit again |
| `G10-S08.denied` | 403 · refused | Access to this was refused — Your current project role does not allow this. Retrying will not help until a project owner changes your access. Nothing was saved: this is a refusal, not an empty result. Your entries are kept in this form. | Check current project access → `G10-S06` |
| `G10-S08.signin` | 401 · signed out | Your session has ended — The service did not accept your sign-in. Sign in again through your organisation, then submit again. Nothing was saved. Your entries are kept in this form. | Submit again after signing in |
| `G10-S08.conflict` | 409 · changed | Someone changed this first — The service holds version 4; you edited version 3. Load the latest version, compare it with your entries, then submit again. Nothing was overwritten. Your entries are kept in this form. | Load the latest version |
| `G10-S08.latest` | Latest loaded | Loaded version 4. Your entries are unchanged — Latest on the service: “Funding plan requested from finance on 8 Dec.” Your note is not in it. Your note is still in the form, now based on version 4. Submit again when ready. | Submit again |
| `G10-S08.savedlatest` | Saved after change | Saved as version 5. — The service answered with version 5 for this note, on top of the version 4 you loaded. The text saved is the text in your form: “Shortfall in Sep 2028 needs a funding plan before approval.” | See confirmed next to the other states → `G10-S13` |
| `G10-S08.limited` | 429 · too many | Too many requests — The service asked for a pause before the next request. The request was refused before it was processed. Your entries are kept in this form. You can retry in 30 seconds. | Submit again |
| `G10-S08.unknown` | 503 · outcome unknown | The service is unavailable — The service could not confirm the result. The change may or may not have been recorded, so check before submitting again. The outcome is unknown. Your entries are kept in this form. | Check whether it was recorded |
| `G10-S08.notrecorded` | Checked: not recorded | Your note was not recorded — The service still holds version 3, without your note, so the earlier request did not change anything. It is safe to submit again. Your entries are kept in this form. | Submit again |
| `G10-S08.offline` | Offline | You are offline — The request did not leave this browser. Reconnect, then retry. Nothing was sent. Your entries are kept in this form. | Submit again |
| `G10-S08.pageerror` | Page did not load | This page did not load — This is not a missing page or an access decision: the address exists, and nothing was refused, saved or changed by this failure. The menu and your place in the workspace are still here. | Retry loading |
| `G10-S08.reloaded` | Page loaded | The page loaded — Retry loading worked. The earlier failure did not save, refuse or change anything. Your note is still a draft based on version 3 and has not been submitted. | Submit |
| `G10-S08.recovered` | Recovered | Saved as version 4. — The service answered with version 4 for this note, on top of the version 3 you edited. The text saved is the text that was kept in the form: “Shortfall in Sep 2028 needs a funding plan before approval.” | See confirmed next to the other states → `G10-S13` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Failure kinds | failureKind(status): 401 → sign_in; 403 → denied; 409 → conflict; 429 → rate_limited; 502 / 503 / 504 or no response while online → unavailable; no response while offline → offline; 400 / 404 / 422 return null and stay with the page’s own validation or not-found states | 6 kinds · src/lib/m8/service-recovery.ts |
| Wait | Retry-After as seconds or an HTTP date, capped at 300 s; default 30 s for 429 and 10 s for unavailable; shown as “You can retry in N seconds.” then “You can retry now.” | seconds · integer · countdown as text |
| Safe to repeat | A read is always repeatable; a write is repeatable only when it carried an idempotency key or was refused before acting (401, 403, 409, 429). A 503 on a write without a key offers “Check whether it was recorded” instead of “Submit again” | rule · service-recovery.ts |
| Outcome sentence | Always stated: “Nothing was saved / shown / overwritten / sent” or “The outcome is unknown”, followed by “Your entries are kept in this form.” (write) or “What was already on this page is kept.” (read) | text · never implied |
| Retained context | The page stays rendered; form values, selected run and project stay in place; the same idempotency key is reused on retry; drafts survive only as long as this tab (no draft persistence was added) | rule · #1095 “Not covered” |
| Version | Integer returned by the service for the note. Retry paths: draft based on 3 → saved as 4 (3 + 1). Conflict path: someone saved 4 first → latest loaded 4 → saved as 5 (4 + 1). Outcome-unknown path: check finds 3 unchanged → saved as 4 | integer · △ proposed fixture |
| Saved (tile) | “Not yet” until the service returns a version for this note; then “Version N” from the acknowledgement; never set from the button press alone | text · from the service answer |
| Page-level failure | (workspace)/error.tsx inside the shell: “This page did not load”, “You are offline” or “A newer version of the workspace is available”; shows only an error reference, never the raw message | 3 kinds · route-recovery |

#### Keyboard and focus

- When the panel appears after a user action, focus moves to its heading (tabindex −1); the heading and the outcome sentence are read. Tab then reaches the primary action, then the links.
- During a wait the primary button stays in the tab order with aria-disabled; pressing it sends nothing; the remaining seconds are announced through a polite status at a calm interval, then “You can retry now.”
- 403: there is no retry button; the first Tab stop after the heading is “Check current project access”.
- 409: “Load the latest version” reads the record, announces “Loaded version 4. Your entries are unchanged”, and focus returns to the note field.
- 503 outcome unknown: “Check whether it was recorded” reads the record and announces “Your note was not recorded”; focus moves to that heading so “Submit again” is the next Tab stop.
- Page did not load: “Retry loading” reloads the page segment; on success focus moves to the page heading and the draft is still in the field.
- After a successful retry the panel is removed, “Saved as version 4.” is announced in the status region and focus returns to the control that started the request.
- Failures at page load are announced (role="alert") but do not take focus, so the skip link stays the first stop.

#### Narrow widths (390 / 320)

- 390: the panel is full width under the form it belongs to; buttons stack, each 44 px; the heading wraps (overflow-wrap: anywhere).
- 320: the same; the “What each answer means” table scrolls inside its labelled region with the Answer column first.
- 200% zoom: the panel is not covered by any sticky bar; the countdown text stays next to the button it controls.

#### Reuse

- src/components/m8/service-recovery-panel.tsx (ServiceRecoveryPanel) + src/lib/m8/service-recovery.ts · headings "Your session has ended", "Access to this was refused", "Someone changed this first", "Too many requests", "The service is unavailable", "You are offline"; labels "Submit again", "Retry loading", "Load the latest version", "Check whether it was recorded", "Check current project access" — Everything, verbatim: focus to the panel heading, polite wait announcement, Retry focusable but inert (aria-disabled) during the wait, no retry on 403 — Adoption on real pages (none uses it yet), and the retained-context bar that names what is kept
- src/components/m8/service-recovery-check.tsx · heading "Owner response fixture · {status}", buttons "Save note" and "Load record", results "Loaded version N. Your entries are unchanged; submit again when ready." and "Saved as version N." — The note form, keyed write, read-then-save on conflict — Shown as a review note so the same flow reads as product
- src/app/(workspace)/error.tsx · "This is not a missing page or an access decision: the address exists, and nothing was refused, saved or changed by this failure.", "Error reference … · quote it when reporting the problem." — Route-level boundary inside the shell with Retry and return links — Listed as the page-level variant of the same pattern
- src/components/m8/missing-workspace-object.tsx · "This is not an access decision: nothing was refused, saved or changed." — Not-found wording kept apart from refusal and failure — Cross-reference only: 404 is not a retry state

#### Notes

◆ MERGED #1095 (GF-P14): the six inline states, their wording, waits and focus behaviour are in the source and passed its fixture check at 1440 / 1024 / 390 / 320. ■ OBSERVED no real page uses the panel yet; no owner API was called in that check. ○ PROPOSED adoption with a retained-context bar. △ PROPOSED FIXTURE the review note, its versions 3 → 4 (and 4 → 5 after a conflict) and the “Saved as version 4.” acknowledgement. Source file: src/components/m8/service-recovery-panel.tsx (with service-recovery-check.tsx and src/lib/m8/service-recovery.ts). Used on G01-S06, G01-S11, G03-S12, G05-S07, G06-S10, G08-S08. Sign-in route is #61; payment quote recovery stays with #994. Implementation child for adoption per page belongs under #96. States “503 · unavailable” and “503 · outcome unknown” share the merged #1095 heading “The service is unavailable” on purpose; they differ in the outcome sentence, the Saved tile and the action (Submit again vs Check whether it was recorded). Each state sets its own Based on / Saved tiles and context line (version 3, 4 or 5).

### G10-S09 · Choose how this dataset may be shared

- **Route:** `/data/sharing?dataset=DS-0131@1 (proposed; specimen of SharingMethodCard from G03-S07)`
- **Kind:** New screen
- **Issues:** #96 #100 #101 #102
- **Lede:** Each card is one way of sharing. Every card answers the same eight questions, so you can compare them line by line, and says plainly whether it is actually available.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S09.compare` | Compare | 2 of 5 methods fit the recorded terms — Direct read and aggregate outputs fit “internal analysis”. Export is not permitted by the terms. Query-only and proof-based sharing have no service. No method can be completed yet because the grant service is not connected. | See what each status means → `G10-S13` |
| `G10-S09.norights` | Rights unknown | Bank statement cannot be shared by any method — No terms are recorded for SNP-0029. Every card is unavailable for that reason first. Unknown rights are not treated as permission. | See how a refused state reads → `G10-S13` |
| `G10-S09.draft` | Draft: aggregate | Your choice is a draft in this browser — You chose “Aggregate / derived outputs only” for members of PRJ-014 and reviewers of its reports, for monthly billed revenue. Nothing has been granted and no one has been told. Submitting is not available yet because the grant service is not connected. | See local next to confirmed → `G10-S13` |
| `G10-S09.draftread` | Draft: direct read | Your choice is a draft in this browser — You chose “Direct read inside the workspace” for named members of PRJ-014, with customer ID and billing email withheld. Nothing has been granted and no one has been told. Submitting is not available yet because the grant service is not connected. | See local next to confirmed → `G10-S13` |
| `G10-S09.pending` | Waiting for the provider | Request received · no decision yet — The grant service received your request for aggregate outputs on 10 Dec 2026 at 14:02 UTC. Priya Nair has not decided. Nothing is shared until she grants it; this is not an approval. | See waiting next to the other states → `G10-S13` |
| `G10-S09.revoked` | Revoked | This grant was revoked — Access by direct read was withdrawn by the provider. New reads are refused from the next request. Results already produced keep the record of the data version they used. | See what a refusal says → `G10-S08` |
| `G10-S09.expired` | Expired | This grant ended on 30 Nov 2026 — The direct-read grant for PRJ-014 reached its expiry date. New reads are refused; nothing was deleted from the provider. Results already produced keep the record of the data version they used. | Start a new draft |
| `G10-S09.loadfail` | Could not load | The sharing methods did not load — The terms for this dataset could not be read just now, so no method is shown as permitted or refused. | See retry → `G10-S08` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Card fields | Eight fixed rows in a fixed order: Recipients · Purpose · Fields / derived outputs · Location · Retention / expiry · Revocation · Receipt · Actual availability; a card may not omit a row | 8 rows · owner direction of 10 Dec |
| Tag | Exactly one of: Permitted by the terms · Not permitted by the terms · Service not available · Optional · not connected; text plus tone, never colour alone | label |
| Counts | Methods 5 = permitted 2 + not permitted 1 + service not available 2 (query-only and proof-based) | count · integer · derived from the cards |
| Permitted vs available | Permitted = the recorded terms allow the method for this snapshot; available = a connected service can carry it out. A method can be permitted and not available | two independent facts |
| FZKML | One optional sharing method shown beside the others; no modelling, result, review or report screen requires it | scope rule · #102 limited to an eligible specialised sharing path |
| Rights unknown | No terms recorded for the snapshot (SNP-0029): every method unavailable; not the same as “not permitted” | state |
| Grant states | Draft (this browser, not submitted) → Waiting (received, reference and time, no decision) → Granted (read back, △ proposed fixture) → Expired (expiry date reached) or Revoked (withdrawn by the provider); each names what is kept and the next step | state · #100 grant design, #85 write contract |
| Expiry date | Date set on the grant; access ends at 00:00 UTC on the following day; △ proposed fixture 30 Nov 2026 for the direct-read grant | date · UTC |

#### Keyboard and focus

- Tab order: cards in reading order; a card permitted by the terms has one button named with its method (“Start a draft with direct read”, “Start a draft with aggregate outputs”); a card that is not permitted or has no service has no button and its reason is plain text read with the card.
- Starting a draft stays on this page, selects the matching draft state and moves focus to the page heading; the draft title “Your choice is a draft in this browser” is announced politely. Nothing is sent.
- Each card is a group with its title as accessible name; the eight rows are a description list, read label then value.
- Choosing a method moves focus to the next step’s heading; Back returns focus to the chosen card’s button.
- State changes (draft saved, revoked) are announced politely; a load failure after a user action is an alert with focus on its heading.

#### Narrow widths (390 / 320)

- 390: one card per row; the eight rows stack label above value; the tag sits under the title; the reason or button is last and full width (44 px).
- 320: the same; long values wrap; no row is hidden behind “more”.
- 200% zoom: one card per row; the first card’s title and tag are inside the first viewport under the heading.

#### Reuse

- src/components/m8/dataset-rights-reader.tsx (route /data/rights) · rights preview with role="alert" notice for unreadable selections — Rights read for an exact snapshot; unknown rights stay unknown — The method card itself (new): eight fixed rows + tag + one action or a reason
- src/components/m8/demo-licence.tsx and federation-preflight-disclosure.tsx — Scope rows and “what would be disclosed” wording — Same row discipline applied to every sharing method, with the proof-based method as one card among five
- G03-S07 “Choose how this dataset may be shared” (same canvas) — The five methods, their names, their order and the eight row labels — This board fixes the card anatomy and plain tag wording (G03-S07 tags the two permitted methods "Eligible · △ proposed"); G03-S08 and G03-S15 list the same five methods by name in tables

#### Notes

○ PROPOSED the card anatomy; the route does not exist at eace4cf7. △ PROPOSED FIXTURE DS-0131 / SNP-0031 terms and the revoked state (as on G03). ■ OBSERVED /data/rights and /data/provider-proposals exist and are reused by G03. Source file: new component, to sit beside src/components/m8/dataset-rights-reader.tsx; no existing file renders a sharing method. Used on G03-S07 (the five cards); G03-S08 (what each method needs) and G03-S15 (grants ledger) refer to the same methods by name; G03-S09 previews the aggregate method’s output. Grant design is #100, write contract #85, scoped evidence #101; #102 only as an eligible specialised path. Owner direction: FZKML is one optional method inside data sharing. Per state: rights unknown replaces all five cards with SNP-0029 “no terms recorded” cards; waiting, revoked and expired show only the requested or granted method with its receipt (△ proposed fixture, they assume a connected grant service); could not load hides the cards.

### G10-S10 · Payouts to data providers

- **Route:** `/marketplace/billing (proposed · held; specimen of HeldDecisionPanel from G07-S14)`
- **Kind:** Gated decision concept
- **Issues:** #96 #112 #100 #994
- **Lede:** Payouts are not available. This page says what has to be decided first, who decides, and what you can use in the meantime.
- **Gated decision:** Payouts to data providers — Not available: the owner decided on 24 December 2026 that GeFi does not hold or move money and pays no creator rewards. Counsel has not reviewed this. Anything else would need a new decision by the owner. No amount is owed, accrued or paid today.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S10.held` | Held | Not available: GeFi moves no money — There is no payout to request. “Request payout” is switched off: pressing it does nothing and nothing is sent. | See how unavailable differs from zero → `G10-S13` |
| `G10-S10.nozero` | Unavailable, not zero | “Unavailable” does not mean nothing is owed — No rate exists, so no amount can be calculated in either direction. The page shows “Unavailable — no rate agreed”, not 0.00. | See the metric states → `G10-S13` |
| `G10-S10.viewonly` | Not your decision | You can read this, not decide it — The decision belongs to the GeFi owner. Your role lets you read the options and what applies meanwhile. | See your current role → `G10-S06` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Held decision panel | Fixed parts in order: what is held · why · who decides · what is needed first · what applies until then · the options · the held action (disabled, with the reason beside it) | component · 7 parts |
| Held action | A button rendered with aria-disabled="true" and a visible reason; it stays in the tab order so the reason is reachable; activating it changes nothing and announces “Not available: needs an owner decision” | control · never working |
| Unavailable amount | “Unavailable — <reason>”; never 0.00, NaN, an estimate, “pending” or a currency symbol alone | text · DESIGN.md |
| Functions that must use this panel | Licensing, billing, payouts, subscriptions, bots, external execution, brokerage, investment, settled funds, certificates | list · brief quality bar item 8 |
| Usage records | Counts of reads or requests per dataset version and period; shown where a usage service exists; independent of any money | count · integer · period stated |

#### Keyboard and focus

- Tab order: summary tiles (not focusable) → held panel (a region labelled by its title) → options (plain list, not radio buttons: nothing can be chosen here) → the held action → state actions.
- The held action is focusable; Enter or Space does nothing except announce the reason through a polite status; focus stays on it.
- No dialog opens; there is nothing to dismiss with Escape.

#### Narrow widths (390 / 320)

- 390: the panel parts stack in the fixed order; the held action is full width with its reason directly under it.
- 320: option lines wrap; the “who decides” and “needed first” lines stay as separate labelled rows.
- 200% zoom: the same; the reason is never placed in a tooltip.

#### Reuse

- src/components/m8/payment-quote-states.tsx and payment-readback.tsx (quote / readback fixtures, role="alert" for failures) — Honest “no payment happened” wording and readback before any success claim — A single panel for a function that is not built, instead of a disabled form
- src/app/(workspace)/design-system/page.tsx · State gallery tile "Planned — Scheduled delivery — Needs a notification service." and button text pattern "{label} · unavailable" in Shell mobile actions (title "Not connected in this prototype") — Planned / unavailable wording with a reason — Owner, prerequisite, options and “until then” added as required parts
- src/components/m8/funding-programme.tsx (/funding: award and payment unavailable) — Unavailable money states kept apart from drafts — Same panel on every held commercial function

#### Notes

○ PROPOSED the panel anatomy; route proposed and held. ■ OBSERVED /funding and /data state that awards and payments are unavailable; payment quote recovery is a fixture (#994). Source file: new shared component, modelled on src/components/m8/payment-quote-states.tsx wording and the “Planned” tile in src/app/(workspace)/design-system/page.tsx. Used on G03-S17, G04-S12, G04-S13, G04-S14, G05-S12, G06-S14, G07-S12, G07-S13, G07-S14, G09-S08, G09-S09, G09-S10, G09-S13 and G09-S14. No provider revenue figure from the historical renders is reproduced.

### G10-S11 · Keyboard and touch

- **Route:** `/learn (proposed section “Keyboard and touch”; applies to every page)`
- **Kind:** Reuse + new state
- **Issues:** #96 #112 #1111
- **Lede:** Everything in the workspace can be done with a keyboard or by touch, without a mouse, hover or swipe. This page lists the keys and taps for the main tasks.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S11.keyboard` | Keyboard | Every control is reachable with Tab, in reading order — Pages are built so the focused control always shows a visible ring; focus order has been checked only in part. Nothing needs a shortcut, a hover or a drag. Disclosures open in place and never trap you inside. | Try the form → `G10-S07` |
| `G10-S11.touch` | Touch | Buttons are built to be at least 44 by 44 pixels — Buttons and links you tap are built to be at least 44 by 44 pixels with space between them; some existing controls are still smaller, down to 13 × 13 px checkboxes on Reports. Wide tables scroll inside their own area, so the page never slides sideways. Nothing needs a swipe or a long press. | Try the run list → `G10-S05` |
| `G10-S11.zoom` | Zoomed in | At 200% zoom the page becomes one column — Pages are built so that text grows, content stacks into one column and stays in the same order, with actions and labels kept. This has not yet been checked at 200% zoom. | See what has been checked → `G10-S14` |
| `G10-S11.sr` | Screen reader | Designed for screen readers; not yet checked with one — Headings, labels, table headers and status messages are in place for screen readers. A listening check with a screen reader has not been done yet, so problems may remain. | See what has been checked → `G10-S14` |
| `G10-S11.small` | Small targets found | Some existing controls are smaller than 44 pixels — A few checkboxes, the search field and some text links are smaller than the size this page promises. They work with a keyboard; by touch they are harder to hit. | See what has been checked → `G10-S14` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Tap target | Minimum 44 × 44 CSS px for any control at 390 / 320; at least 8 px between adjacent targets; WCAG 2.2 AA floor (24 × 24) is not the design target | px · design rule |
| Text size | Minimum 12 px; the existing 11 px tier is not used on any G board | px · design rule |
| Focus ring | Uses the focus token (#B3AAFF, --prit) on a dark surface; 2 px outline; never removed; a wrapper’s :focus-within ring counts for the search field | token · DESIGN.md |
| Focus order | Document order; no positive tabindex; first stop is the skip link; focus is moved only after a user action (to a destination heading, an error summary or a recovery heading), never on page load | rule · draft #1111 found two load-time focus moves |
| Focus not obscured | A focused control is never fully covered by the sticky action bar; the bar stops sticking when the viewport is 480 px tall or less | rule · WCAG 2.4.11 · draft #1111 |
| Tasks listed | Rows in the table = 10 | count · integer |
| No shortcuts | No single-key or Cmd+K shortcut is claimed (UX-CONTRACT “No Cmd+K shortcut is claimed”) | rule |

#### Keyboard and focus

- This page itself: skip link → header → table scroll region (arrow keys) → state actions → actions.
- All keys named here are standard browser keys; none is intercepted or redefined.
- Escape: closes the narrow menu (focus back to its button) and clears page search (focus stays in the field); it never discards typed form values.
- Every transition in G01–G09 names where focus lands; the default is the destination page heading.

#### Narrow widths (390 / 320)

- 390: the table scrolls inside its region with Task as the first column; summary tiles two per row.
- 320: rows become stacked cards: Task, then Keyboard, Touch and “Where you land” as labelled lines.
- 200% zoom: stacked cards; the first task is inside the first viewport.

#### Reuse

- src/components/m8/shell.tsx · skip link, main with tabindex −1, menu button with aria-expanded / aria-controls and Escape handling, sticky mobile action bar (.mbar) with "{label} · unavailable" — Skip link, in-flow menu, Escape + focus return — A stated 44 px target and a rule that the action bar never covers focus
- src/components/site/skip-to-content.tsx and site-header.tsx — Public skip link that focuses main without a history entry; Escape closes the public menu — Listed as the same paths on public pages
- src/components/m8/project-model-registry.tsx, missing-workspace-object.tsx, service-recovery-panel.tsx · headings with tabindex −1 that receive focus — “Focus lands on the destination heading” after a user action — Made a rule for every transition on G01–G09
- /learn (src/components/m8/learning-library.tsx) — Guides list and return-to-context links — A short “Keyboard and touch” guide entry

#### Notes

■ OBSERVED keyboard checks on the live site covered the public cash table, invalid-input focus and the workspace skip link; the workspace has 32–36 px controls and 14 / 12 / 11 px text tiers. ○ PROPOSED 44 px targets, 12 px minimum text and the focus rules. Draft PR #1111 (unmerged) records 13 × 13 px checkboxes on /reports, a 19 px search input and 14–17 px links, and fixes two load-time focus moves. Source file: src/components/m8/shell.tsx (skip link, menu, action bar) with src/components/site/skip-to-content.tsx. Used by every screen’s keyboard and narrow notes in G01–G09. Screen reader use needs additional validation.

### G10-S12 · Motion

- **Route:** `/design-system (proposed section “Motion”; rule in m8.css and site.css)`
- **Kind:** Reuse + new state
- **Issues:** #96 #112
- **Lede:** Nothing in the workspace animates, and nothing is explained by movement. The only thing that changes on its own is the retry wait, which counts down in words. If your device asks for reduced motion, every page works the same.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S12.standard` | Standard | Nothing animates; one sentence counts down — Menus and sections open at once, loading bars stand still under a loading message, and button colours change at once. The retry wait is a sentence that updates: “You can retry in 10 seconds.” | See the loading message → `G10-S13` |
| `G10-S12.reduced` | Reduced motion | Reduced motion is on: every page works the same — Because nothing animates, nothing visible changes. The setting also blocks any animation or transition added later and turns off smooth scrolling on the public site. The retry wait still counts down, as text only. This setting has not yet been checked in a browser. | See the retry wait → `G10-S08` |
| `G10-S12.countdown` | Timed wait | You can retry in 10 seconds — The wait is shown as a sentence that updates. Nothing flashes or spins, and you do not have to act within a time limit: when the wait ends the sentence says “You can retry now.” and the button works. | See the retry wait → `G10-S08` |
| `G10-S12.nomove` | No flashing | Nothing flashes, pulses or moves on its own — There are no auto-playing carousels, moving tickers or blinking alerts. New information appears in place with words, and is announced once. | See how messages are announced → `G10-S07` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Reduced-motion rule | @media (prefers-reduced-motion: reduce) sets animation: none and transition: none on every element inside .app (m8.css line 116) and inside .site, which also sets scroll-behavior: auto (site.css line 97) | CSS · runtime source of truth |
| Animations and transitions | Count of animation, transition and @keyframes declarations in src/app/(workspace)/m8.css, src/app/(public)/site.css and inline styles at eace4cf7, excluding the two reduced-motion overrides = 0 | count · integer · source search of 10 Dec 2026 |
| Changes on its own | Elements whose content changes without a user action = 1: the retry wait sentence in service-recovery-panel.tsx | count · integer |
| Needed to understand a page | Pieces of information carried only by movement = 0 | count · integer |
| Motion carries no meaning | Every state has a text label and, where it changes, a status announcement; removing all motion removes no information (DESIGN.md “Motion does not carry meaning; retain reduced-motion handling”) | rule |
| Countdown | Text “You can retry in N seconds.” updated from a timer; announced politely, not every second; then “You can retry now.”; not an animation and not a time limit on the user | text · service-recovery-panel.tsx |
| Loading placeholder | Three static bars (72%, 96%, 56% wide) marked aria-hidden under a role="status" message | decoration · workspace-loading.tsx |
| No timeouts | No state on any G board expires because the user was slow; expiry happens only to grants and sessions, with their own states | rule |

#### Keyboard and focus

- Nothing on this page depends on motion or timing; Tab order: table region (arrow keys scroll) → state actions → actions.
- “See the retry wait” opens the retry page in its unavailable state; focus lands on that page heading and the wait sentence is read by the polite status region once, then again only when it says “You can retry now.”
- Reduced motion is read from the device; there is no in-page switch to find, and no reload is needed when the setting changes.
- Status changes are announced once through a polite region; alerts only for errors that follow a user action.

#### Narrow widths (390 / 320)

- 390: the table scrolls inside its region with What as the first column.
- 320: rows become stacked cards with three labelled lines.
- 200% zoom: stacked cards; no content moves under a sticky element when focused.

#### Reuse

- src/app/(workspace)/m8.css line 116 and src/app/(public)/site.css line 97 · prefers-reduced-motion rules — Both rules as they are — A visible reference that lists what they affect; no new motion is added by any G board
- src/components/m8/workspace-loading.tsx · role="status" aria-busy panel with aria-hidden bars — Loading message with decorative bars — Named as motion-independent
- src/components/m8/service-recovery-panel.tsx · p role="status" aria-live="polite" "You can retry in N second(s)." / "You can retry now." — Text countdown — Named as the only time-based element

#### Notes

■ OBSERVED both reduced-motion rules exist in the source at eace4cf7 (m8.css:116, site.css:97); they were not exercised in a browser in the 10 Dec walkthrough. ■ OBSERVED a source search on 10 Dec 2026 found no animation, transition or @keyframes declaration other than those two overrides, so the earlier “four transitions” inventory was corrected to 0. ○ PROPOSED the motion inventory and the “no new motion” rule. Source file: src/components/m8/workspace-loading.tsx and src/components/m8/service-recovery-panel.tsx (the two components with time-based or decorative movement); the rule lives in src/app/(workspace)/m8.css. Used by every G board; G01-S14 (phone menu) and G05-S07 (job progress) are the screens most affected. Listed as “Not validated” on G10-S14.

### G10-S13 · What each status means

- **Route:** `/design-system (section “State gallery”, extended)`
- **Kind:** Reuse + new state
- **Issues:** #96 #112 #1095 #95
- **Lede:** The same five situations look and read differently everywhere: only in this browser, offline, waiting, refused, and confirmed by the service. Each says what happened, what is kept and what you can do next.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S13.all` | All five side by side | Five situations, side by side — Only in this browser, offline, waiting, refused and confirmed each have their own words, mark and next step. The list of all statuses gives every other status the same way, and the number formats keep zero, unknown, unavailable and not measured apart. | See the refusal panel → `G10-S08` |
| `G10-S13.denied` | Refused | Access to this was refused — Your current project role does not allow this. Retrying will not help until a project owner changes your access. Nothing was saved: this is a refusal, not an empty result. Your entries are kept. | See the refusal panel → `G10-S08` |
| `G10-S13.local` | Only in this browser | Draft · not submitted — Your review note for Custom 3% growth is kept in this tab. Nothing was sent and no one else can see it. It is gone if you reload. | See a local result → `G10-S02` |
| `G10-S13.offline` | Offline | You are offline — The request did not leave this browser. Reconnect, then retry. Nothing was sent. Your entries are kept. | See the offline panel → `G10-S08` |
| `G10-S13.pending` | Waiting | Received · no decision yet — The service received your review request on 10 Dec 2026 at 14:02 UTC, reference REQ-0412. No one has decided yet. This is not an approval. | See a sharing request waiting → `G10-S09` |
| `G10-S13.confirmed` | Confirmed | Saved · read back from the service — Note version 4 was saved on 10 Dec 2026 at 14:05 UTC and read back from the service with the same text. People with access to PRJ-014 can see it. | See where a saved run is labelled → `G10-S04` |
| `G10-S13.loading` | Loading | Loading this page… — Nothing has been calculated or changed yet. The page appears here when it is ready. | See navigation while loading → `G10-S06` |
| `G10-S13.empty` | Empty | No runs yet — This model has not been calculated in this project. Nothing failed: there is simply nothing here yet. | Enter numbers → `G10-S07` |
| `G10-S13.revoked` | Expired or revoked | This access has ended — A grant ends on its expiry date or when the provider withdraws it. New reads are refused from then on. Past usage records stay, and each result keeps the data version it used. | See an expired grant → `G10-S09` |
| `G10-S13.interrupted` | Interrupted | The service is unavailable — The service could not answer just now. Retrying repeats the same request safely. Your entries are kept. You can retry in 10 seconds. | See the retry panel → `G10-S08` |
| `G10-S13.stale` | Out of date | Out of date · inputs changed — This result uses revenue growth 3%; the draft now says 4%. The result is kept as it was until you recalculate. | See the out-of-date result → `G10-S02` |
| `G10-S13.recovered` | Recovered | Saved as version 4. — After the wait, the same request was accepted. The service answered with version 4, and the saved text is the text that was kept in the form. | See the retry panel → `G10-S08` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Local | Held in browser memory only (WorkspaceProvider drafts and local run snapshots); no request was made; lost on reload; never called saved | state · UX-CONTRACT |
| Disconnected / offline | navigator reports offline or the request never left: “Nothing was sent”; distinct from “unavailable” where the service did not answer | state · service-recovery.ts kind offline |
| Pending | The service acknowledged receipt (reference + time) and has not decided; shows the acknowledgement it is based on; never worded as approved, sent to a person or done | state · △ proposed fixture REQ-0412 |
| Denied | HTTP 403 from the owner API: no retry, “a refusal, not an empty result”; never rendered as an empty list or a zero | state · service-recovery.ts kind denied |
| Authoritative / success | A record read back from the service with a version and time; the only state allowed to say “saved”; shown with the acknowledgement; △ proposed fixture until a tenant session is exercised | state |
| Interrupted | No usable answer (502 / 503 / 504 or network error while online); wait 10 s by default; outcome sentence states whether repeating is safe | state · kind unavailable |
| Stale | An input version changed after the result; the result stays visible and labelled until recalculated | state · #99 / draft #1138 |
| Recovered | A retry that the service accepted; announces the returned version; equals the confirmed state reached after an interruption | state |
| Status count | Rows in “All statuses” = 16; cards = 5; number meanings = 5 | count · integer |
| Expired / revoked | A grant or session that ended at a stated date, or was withdrawn; new reads refused; past records kept with the data version they used; distinct from denied (never granted) and from unavailable (no answer) | state · △ proposed fixture 30 Nov 2026 · #100 |
| Label + icon + word | Every status is a text label with tone; tone colours (ok / warning / danger tokens) never appear without the word | rule · DESIGN.md “Status text always carries a label” |
| Cannot be divided | A ratio with a zero denominator is shown as “Unavailable — nothing to divide by”; never NaN% (the historical bots page showed NaN%) | rule · #96 |

#### Keyboard and focus

- Tab order: five cards in the order above (one button each) → “All statuses” table region → “Numbers” table region → state actions → actions.
- Each card button opens the matching state on its own page (for example “See the refusal panel” opens the retry page in its refused state); focus lands on that page heading and Back returns focus to this card’s button.
- Each card is a group named by its title; the tag is read as part of the name so “Refused, not allowed” is heard, not just a colour.
- Tables: caption first, column headers scope="col", status names scope="row"; arrow keys scroll the focused region.
- A state change on a real page is announced once: polite for local, pending, stale, recovered, confirmed; alert (after a user action) for refused, offline, interrupted.

#### Narrow widths (390 / 320)

- 390: cards one per row in the fixed order; both tables scroll inside their labelled regions with Status / Meaning as the first column.
- 320: “All statuses” becomes stacked cards (label, what happened, what is kept, next step).
- 200% zoom: one column; tags wrap under titles; no status is conveyed only by a coloured edge.

#### Reuse

- src/components/m8/state-gallery.tsx (StateGallery) · select "Preview state" with loading, empty, filtered_empty, partial, stale, unavailable, no_access, invalid, failed, local_success, unsupported_proof, simulated_pass; table caption "Distinct metric states; no NaN, bare units or fabricated zero" with rows Known zero "USD 0 · measured zero in this example", Unknown "— · source value unknown", Unavailable "— · service unavailable", Not measured "— · measurement has not run" — The vocabulary and the four metric rows, verbatim — Five situations side by side with “what is kept” and “you can still”; offline, pending, conflict, signed out, recovered and confirmed added; the zero-denominator row
- src/components/m8/state-panel.tsx (StatePanel) · tones info / warning / error, optional action link, heading level prop — The panel every state renders in — Tone "wait" and "ok" variants named for pending and confirmed
- src/app/(workspace)/design-system/page.tsx · "State gallery" 14 tiles (Loading … Planned) incl. "Partial — 3 of 4 participants reported", "Stale — Based on ASM-0007 v3", "Service error — Calculation service unreachable · Inputs kept. No run was created." — Tile wording for partial, stale and service error — Mapped onto the merged recovery headings so the gallery and the live panel use the same words
- src/lib/m8/service-recovery.ts + src/components/m8/service-recovery-panel.tsx (#1095) — Headings and outcome sentences for signed out, refused, conflict, interrupted, offline — Placed in one table with the non-service states

#### Notes

■ OBSERVED /design-system has a state gallery and a metric-state table; the source separates zero, unknown, unavailable and not measured. ◆ MERGED #1095 supplies the wording for signed out, refused, conflict, interrupted and offline. ○ PROPOSED the side-by-side matrix. △ PROPOSED FIXTURE the waiting (REQ-0412) and confirmed (note version 4) examples: no authenticated state was observed. Source file: src/components/m8/state-gallery.tsx and src/components/m8/state-panel.tsx. Used by every screen with states in G01–G09; compare G01-S06, G02-S16, G03-S12, G06-S10, G08-S08. Answers the G10 clause that local, disconnected, pending, denied and authoritative examples stay distinct. State “all” shows the full gallery; every other state narrows the cards and the status list to that one status (loading and empty hide both). The number-format table is a fixed legend and stays in every state.

### G10-S14 · What was checked

- **Route:** `/design-system (proposed section “What was checked”)`
- **Kind:** New screen
- **Issues:** #96 #112 #1095 #1111 #94
- **Lede:** Each line says whether a check was done, on what and when. A line that says “Not validated” means exactly that: it still has to be done.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G10-S14.partial` | Checked in part | 1 checked, 6 partly checked, 8 not validated — Desktop use of the public pages and the sample workspace was checked. Tablet and phone widths, focus order, chart tables and recovery states were checked in part. Everything else is still to do. | See the recovery states that were checked in part → `G10-S08` |
| `G10-S14.sr` | Screen reader | Screen reader: NOT validated — needs additional validation — No one has listened to these pages with a screen reader. Headings, labels, table headers and status messages are designed for it, but design is not a test result. | See keyboard and touch → `G10-S11` |
| `G10-S14.tenant` | Signed-in paths | Signed-in project paths: NOT validated — needs additional validation — Only signed-out pages and the local sample were exercised. Sign-in, refused, expired, changed and saved states with a real project have not been seen working; where they appear in this reference they are marked as examples that have not been seen working. | See the signed-out recovery state → `G10-S08` |
| `G10-S14.zoom` | Zoom and focus | 200% zoom is not validated; focus order is partly checked — Three keyboard checks were done on the live site. A full check of zoom and focus order exists as work in progress and is not counted here until it is finished and rerun. | See keyboard and touch → `G10-S11` |
| `G10-S14.widths` | Phone widths | 390 px on two pages; 1024 and 320 px on recovery states only — Home and the catalogue fit 390 px. Loading, error and recovery states fit 1024 and 320 px in an automated check. Other pages at these widths are designed, not checked. | See the component list → `G10-S01` |
| `G10-S14.empty` | Nothing recorded | No checks recorded for this page — When a page has no recorded checks, this list says so. It does not show a pass by default. | See the component list → `G10-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Checked | A named person or script exercised the item on a named build and date and recorded the result; here: the 10 Dec 2026 live walkthrough at desktop width on the listed pages | status |
| Partly checked | Some pages, states or widths were exercised and the rest were not; both halves are written on the row | status |
| Not validated | No test was run. Design intent, a stylesheet rule or a draft check does not change this status | status |
| Counts | 15 rows = Checked 1 (desktop 1440 px) + Partly checked 6 (390 px, 1024 px, 320 px, focus order, chart alternative, recovery states) + Not validated 8 (200% zoom, screen reader, signed-in paths, colour contrast, long labels, reduced motion, physical devices, live site vs source) | count · integer · derived from the rows |
| Live walkthrough | Audit of 10 Dec 2026: desktop and a 390 × 844 CSS-pixel viewport; keyboard checks on the public cash table, invalid-input focus and the workspace skip link; no transaction, contact form, invitation or account write was submitted | evidence · audit lines 14–73 |
| Automated recovery check | Merged PR #1095: test:route-recovery-browser and test:service-recovery-browser at 1440 / 1024 / 390 / 320 against fixtures behind GEFI_RECOVERY_CHECK=1; no real owner API was called | evidence · #1095 |
| Draft zoom and focus check | Open draft PR #1111: Chromium page zoom 100 / 200 / 400% on 23 workspace routes with a Tab walk; reports 0 failures on its own head; unmerged and not run on eace4cf7, so not counted. Its own “Not covered” list includes a screen-reader pass | evidence · not counted |
| First-priority journeys | G01 access and navigation, G02 model result to export, G03 provider intake and sharing | scope of the acceptance test |
| This design board | A clickable design at desktop, 390 and 320 layouts; it is a specification, not a test of the product, and adds no row to “Checked” | scope |

#### Keyboard and focus

- Tab order: table scroll region (arrow keys scroll) → state actions → actions. Status is text in its own column, read with the row header.
- Rows are not interactive; there is nothing to activate and no hidden detail.
- “NOT validated” is written in words in the Status cell; it is not conveyed by colour or an icon alone.

#### Narrow widths (390 / 320)

- 390: the table scrolls inside its labelled region; Check is the first column and Status the second, so both are visible without scrolling.
- 320: rows become stacked cards: Check, Status, then “What was done” and “What remains” as labelled lines.
- 200% zoom: stacked cards; the four summary counts stay above the list.

#### Reuse

- src/app/(workspace)/design-system/page.tsx · chip "Declared token pairs checked; full accessibility review outstanding" and "Token contrast checks are scoped evidence; every control still needs rendered accessibility review" — The honest scoping of what the token check proves — A row-by-row ledger with status, what was done and what remains
- UX-CONTRACT.md · "Target WCAG 2.2 AA; full conformance and assistive-tech review are not claimed." and "No static tool proves screen-reader usability or backend persistence." — The claim boundary — Made visible to readers of the reference
- /integration-review (cross-module status page, #112) — Service-gap reporting per module — Linked as the place where per-route adoption of shared parts is traced

#### Notes

■ OBSERVED (audit, 10 Dec 2026): desktop and 390 × 844 walkthrough; keyboard checks on the public cash table, invalid-input focus and the skip link; a screen-reader pass, a 200% zoom sweep, physical devices, an authorized tenant session and hosted-build-vs-source comparison were NOT done. ◆ MERGED #1095 recovery checks at 1440 / 1024 / 390 / 320 against fixtures. ○ PROPOSED this ledger. Draft #1111 (zoom, focus order, long labels, contrast at seven widths) is unmerged and is not counted; #96 criterion 4 (contrast, focus, keyboard, 200% zoom / reflow, long labels, chart alternatives) and criterion 6 (1440 / 1024 / 390) each have a row here. Screen reader and signed-in tenant paths need additional validation; nothing on this board claims they were validated. Source file: none (new section of src/app/(workspace)/design-system/page.tsx). Used by the #94 tracker and the #112 integration review for every G board.

## Dependencies

- Merged PR #1095 (GF-P14) supplies lib/m8/service-recovery.ts, components/m8/service-recovery-panel.tsx, workspace-loading.tsx and (workspace)/error.tsx. Its own text says no real reader uses the panel yet: adoption in each reader is separate work traced per route (project-model-registry, governance-review-reader, authorized-cash-review keep their own recovery today).
- Draft PR #1111 (#96) holds the only real-browser 200% / 400% zoom and focus-order check (scripts/zoom-focus-browser-check.mjs). It is open and unmerged; until it merges and is rerun on the audited commit, zoom and focus order stay "not validated" on G10-S14.
- An identity service and sign-in route (#61, #95): the 401 state names the identity service and links the access reader because no sign-in route exists at eace4cf7. G01-S05 proposes the route.
- An owner API that returns durable run, review and grant records with a version and an acknowledgement reference (#82 retained run, #85 / #100 grant write contract). Every authoritative / success specimen on this board is a △ proposed fixture until that readback exists.
- A screen-reader listening pass (at least one desktop and one mobile screen reader) on the first-priority journeys G01–G03. Nothing on this board replaces it.
- A signed-in tenant session against the owner API to exercise denied, expired, conflict and recovered states with real authorization (#95, #112).
- components/m8/shell.tsx as the single shell: the service pages (/workspace, /workspace/access, /workspace/models) currently use the legacy components/nav.tsx header with the label "M8 workspace"; G01-S13 replaces it and G10-S06 defines the shared parts.
- Runtime CSS src/app/(workspace)/m8.css and (public)/site.css own tokens and the prefers-reduced-motion rule; DESIGN.md mirrors them. Changes to control size (44 px targets) are CSS work under #96.

## Unresolved decisions

- Minimum control size: the workspace has controls of 32–36 px and draft #1111 records 13 × 13 px checkboxes on /reports, a 19 px search input and 14–17 px standalone links. Design asks for 44 × 44 px touch targets at 390 / 320. Decider: Design with the #96 owner. Blocks: sign-off of G10-S11 on phones.
- Smallest text tier: the workspace defines 14 / 12 / 11 px tiers; this board allows nothing below 12 px. Decider: #96 owner. Blocks: removing the 11 px tier from m8.css.
- Which screen readers and devices count as the validation set (for example one desktop and one mobile pairing) and who runs the pass. Decider: owner with Coordinator on #94. Blocks: the acceptance clause "screen-reader users can complete each first-priority journey".
- Adoption order for ServiceRecoveryPanel in real readers (project-model-registry in open PRs #770 / #775; governance-review-reader in #993; authorized-cash-review, which keeps its own recovery and is exercised by the check added in #1033). Decider: Coordinator (issue mapping) with each reader owner. Blocks: replacing per-reader recovery copy with the shared six states.
- Whether a 503 on a write without an idempotency key may ever offer "Submit again". Current merged behaviour: no, it offers "Check whether it was recorded". Decider: owner-API owner (#85). Blocks: any write form that cannot send a key.
- Whether the shell keeps the label "Demo perspective" or adopts the role-perspective copy in draft #1143. Decider: #95 owner. Blocks: final wording of the current-role part on G10-S06 and G01-S15.
- Whether the four status axes (Data, Compute, Verification, Environment) stay as the shell signature beside the five result labels of G02-S06, or collapse into the label. Decider: Design with #96 owner. Blocks: ScopeAndProvenance at 320 px.
- Whether authenticated success states may be published before a tenant session exists. Until decided every such state is labelled △ proposed fixture and shows the acknowledgement it would be based on.
- One wording for the five result labels: G02-S06 names the third and fourth kinds "Demo fixture" and "Browser-local" (chips "Demo fixture" and "Calculated in this tab · not saved"); this board shows them as "Demo data" and "Calculated in this tab". The five kinds and their rules are the same; only one wording may ship. Decider: Design with the #328 / #1074 owners. Blocks: final label text on G10-S04 and G02-S06.
- Sidebar entry "Federations": this board follows G01-S10 / G01-S13 and lists it as "Federation readiness · historical study" inside the collapsed "Advanced operations" group (owner direction of 10 Dec). Whether it leaves navigation entirely is the decision recorded on G01. Decider: owner. Blocks: the final destination count on G10-S06 (21 with the entry, 20 without).
- Colour contrast and long labels (#96 criterion 4): no rendered-page contrast pass or long-label pass exists for the audited commit; draft #1111 holds both and is unmerged. Decider: #96 owner. Blocks: moving those two rows on G10-S14 out of "Not validated".
- Fixture rounding (brief section 3): the delta 3% − RUN-2292 = +518,997 is computed from unrounded month-end cash (−927,715.40 − (−1,446,712.56) = 518,997.16); subtracting the rounded closing values gives 518,998. G10 shows only deltas against RUN-2291 (−2,124,028; −2,643,026; edge +38,980,258), which agree either way. Decider: Coordinator, for one rule (delta from unrounded values, as the brief) on boards that show the 2% delta. Blocks: nothing on G10.
- Hosted deployment identity: the live site was not compared with source commit eace4cf7. Decider: Coordinator. Blocks: treating any live observation as evidence about the source at that commit.

## Acceptance evidence

- Audit acceptance test for G10, in substance: keyboard and screen-reader users can complete each first-priority journey (G01 access, G02 result, G03 sharing); 320 / 390 px, 200% zoom, loading, empty, interrupted, stale, denied and recovered states are checked. Evidence expected: a row on G10-S14 moves from "Not validated" to "Checked" only with a named method, date, build and observer.
- Design surface: scope, status, tables, errors, retry, focused destination, row actions and return paths are consistent. Fixture: open G02-S09, G03-S12 and G06-S04 → each uses the same OutcomeSummary order (G10-S02), the same six recovery headings (G10-S08) and the same row-action naming (G10-S05).
- Loading: G10-S06 state "loading" → a status panel reads "Loading this page…" and "Nothing has been calculated or changed yet" while the header and menu still work; no result, zero or skeleton number is shown. G10-S13 state "loading" hides the five cards and the status list.
- Empty vs filtered empty vs unavailable vs zero: G10-S13 metric table → "USD 0 · measured zero", "— · source value unknown", "— · service unavailable", "— · measurement has not run" are four different rows; no NaN anywhere.
- Interrupted: G10-S08 state "unavailable" (503 with Retry-After 10) → heading "The service is unavailable", focus on the heading, "Submit again" is aria-disabled while "You can retry in 10 seconds." is announced politely, the note text is unchanged, and the same idempotency key is reused.
- Stale: G10-S02 state "stale" → the result stays visible with "Based on growth 3%; the draft now says 4%" and a Recalculate action; the previous numbers are not silently replaced.
- Denied: G10-S08 state "denied" (403) → heading "Access to this was refused", no retry control, the sentence "this is a refusal, not an empty result", and a link "Check current project access" to /workspace/access.
- Recovered: G10-S08 state "recovered" → "Saved as version 4." appears in the status region with the version the service returned; the draft that was kept is the text that was saved.
- Local, disconnected, pending, denied and authoritative stay distinct: G10-S13 (state "all") shows five cards with five different labels, icons-plus-words and next steps; no two share a heading, and only the authoritative card names a service record and acknowledgement (△ proposed fixture).
- Chart alternative: on G10-S03 press the "Exact values table" toggle with the keyboard → a table with caption, column and row headers shows the same 12 months and 3 runs; Sep 2028 for the 3% run reads −179,205.
- Arithmetic: 3% run closes Dec 2028 at −927,715, baseline at +1,196,313, difference −2,124,028; runway 20 months means 20 full months (Jan 2027–Aug 2028) end at or above zero and Sep 2028 is the first below zero.
- Error summary: G10-S07 opens with the valid sample values (gross margin 72); change gross margin to 110 and press Calculate → focus moves to the summary "1 field needs attention", the summary links to the field, the field carries the correction text "Enter a percentage from 0 to 100", and every typed value is still present.
- Navigation: on G10-S06 at 390 px the "Workspace navigation" button opens an in-flow list (no focus trap), Escape closes it and returns focus to the button, the current page has aria-current, and typing "provider" in "Find a workspace page" returns at least one destination.
- Row actions: every row action on G10-S05 has an accessible name that includes the row’s short name ("Open Custom 3% growth"), is reachable by Tab in row order and is at least 44 px tall at 390 / 320.
- Reduced motion: with prefers-reduced-motion: reduce, G10-S12 shows no animation or transition; the retry countdown still updates as text; nothing depends on movement to be understood.
- Held function: G10-S10 shows owner, prerequisite, options and what happens until decided, and its action is disabled with the reason beside it; activating it changes nothing.
- Validation honesty: G10-S14 lists 15 checks: 1 checked, 6 partly checked, 8 not validated (1 + 6 + 8 = 15); screen reader and signed-in tenant paths read "NOT validated — needs additional validation".
