# G08 · Reports and collaboration

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G08`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #98 #108 #109 #94 #95 #96 #97 #100 #101 #103 #104 #107 #112

## Journey

1. Start from the selected result — `G08-S01`
2. Build and preview locally — `G08-S02`
3. Save a version — `G08-S03`
4. Read the saved report — `G08-S04`
5. Reuse it as a template — `G08-S05`
6. Check who can open it — `G08-S06`
7. Set a schedule — `G08-S07`
8. Read delivery history — `G08-S08`
9. Revoke a delivery — `G08-S09`
10. Open the project — `G08-S10`
11. Invite a reviewer — `G08-S11`
12. Assign a remediation task — `G08-S12`
13. Discuss the exact run — `G08-S13`
14. Come back after a failure — `G08-S14`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G08-S01 | `/reports` | Reuse + new state | Reports | 7 |
| G08-S02 | `/reports (section “Build a report”)` | Reuse + new state | Build a report | 15 |
| G08-S03 | `/reports/saved (proposed)` | New screen | Saved reports | 12 |
| G08-S04 | `/reports/saved/RPT-0021?version=2 (proposed)` | New screen | Atlas runway — downside comparison | 7 |
| G08-S05 | `/reports/templates (proposed)` | Reuse + new state | Report templates | 8 |
| G08-S06 | `/reports/saved/RPT-0021/audience (proposed)` | Reuse + new state | Who can open this report | 8 |
| G08-S07 | `/reports/saved/RPT-0021/schedule (proposed)` | Reuse + new state | Schedule this report | 10 |
| G08-S08 | `/reports/saved/RPT-0021/deliveries (proposed)` | New screen | Delivery history | 12 |
| G08-S09 | `/reports/saved/RPT-0021/deliveries/DLV-0104/revoke (proposed)` | New screen | Revoke a delivery | 7 |
| G08-S10 | `/collaboration` | Reuse + new state | Projects and source-linked collaboration | 7 |
| G08-S11 | `/collaboration/invitations (proposed)` | Reuse + new state | Invitations | 14 |
| G08-S12 | `/collaboration/tasks (proposed; moved from /collaboration/assignments, which G05-S14 serves)` | Reuse + new state | Assignments | 14 |
| G08-S13 | `/collaboration/discussions/RUN-2292 (proposed)` | Reuse + new state | Discussion on RUN-2292 | 11 |
| G08-S14 | `/collaboration/return?from=MSG-0204 (proposed)` | New screen | Pick up where you left off | 11 |

### G08-S01 · Reports

- **Route:** `/reports`
- **Kind:** Reuse + new state
- **Issues:** #108 #98 #94
- **Lede:** Start from the result you selected. You can build a report, preview and download it on this device today. Saving, scheduling and delivery count only when the service confirms them.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S01.selected` | Selected result | This report follows the result you selected — RUN-2292 downside, MDL-0007 v1.3, ASM-0007 v4. The same run ID, assumptions version and privacy scope appear in the preview, the download and print. | Build a report → `G08-S02` |
| `G08-S01.baseline` | Not your latest run | This report shows the demo baseline RUN-2291, not your latest run — You opened Reports without a run in the address. Your latest calculation in this tab is LOCAL-RUN-88b1fd41 (3% growth, 20 months of runway). Nothing was changed. | Use my latest run |
| `G08-S01.local` | Browser-local run | Calculated in this tab · not saved — LOCAL-RUN-88b1fd41, 3% growth: runway 20 months, first shortfall Sep 2028 (−179,205), Dec 2028 closing cash −927,715. It is cleared when this tab reloads, so it can be previewed and downloaded but not pinned in a saved report. | Build a local preview → `G08-S02` |
| `G08-S01.expired` | Run no longer in this tab | That local run is gone — The address names LOCAL-RUN-88b1fd41, but this is a new browser session and browser-local runs are cleared on reload. No other result was substituted. | Use RUN-2292 instead |
| `G08-S01.offline` | Offline | You are offline — Saved reports, delivery history and project grants cannot be read. The local builder, preview, JSON download and print still work because they do not use the network. | Build a local preview → `G08-S02` |
| `G08-S01.noaccess` | No access | You do not have access to reports in PRJ-014 — Your membership of Atlas Runway Plan does not include reports. No report titles, sources or recipients are shown. | Open the project → `G08-S10` |
| `G08-S01.noproject` | Not in a project | You are not a member of a project with reports — You are signed in to Northwind Analytics (demo), but no project with reports is open to you. No report titles, sources or recipients are shown. |  |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Runway | Number of full months before month-end cash first goes below zero; “24+” when it never does inside the horizon. RUN-2292: 19. | months · integer · MDL-0007 v1.3 |
| First shortfall | First month whose month-end cash is below zero, with that month-end cash. RUN-2292: Aug 2028, −258,662. | month and USD · whole dollars · signed with − |
| Dec 2028 closing cash | Opening cash 5,400,000 + sum of 24 monthly net cash flows. RUN-2292 (2% growth): −1,446,713. | USD · whole dollars · run snapshot |
| Review state | Read from the review record for this exact run. “Not reviewed” means no submitted decision exists; a local review draft does not count. | status · /reviews/record (#98) |
| Demo fixture / browser-local | Demo fixture = frozen sample run shipped with the product. Browser-local = calculated in this tab, never stored, cleared on reload. | scope label · shown beside every result |
| Saved versions · Ready | Count of saved report versions in PRJ-014 and how many are in state Ready: 6 versions of 5 reports, 2 Ready (same list and time as G08-S03, 10 Dec 2026 10:20 UTC). | count · integer · report service (△ proposed) |
| Deliveries for RPT-0021 | Delivery attempts for all versions of RPT-0021 as of 10 Dec 2026 11:00 UTC: 8 = 3 acknowledged + 2 pending + 2 failed + 1 revoked (same ledger as G08-S08). | count · integer · delivery service (△ proposed) |
| 24 months · six inputs | The horizon Jan 2027 – Dec 2028 has 24 monthly rows; the six inputs are A-01 to A-06 of ASM-0007 (opening cash, first-month revenue, revenue growth, gross margin, first-month operating costs, operating-cost growth). | count · run snapshot |

#### Keyboard and focus

- Tab order: skip link → project context bar → result tiles → state tabs (arrow keys move between tabs) → cards in reading order → actions.
- Enter or Space on a card button opens that screen; focus lands on the new page heading (h1, tabindex −1) and the page title is announced.
- Switching state announces the new title through a polite status region; an error state (run gone, no access) uses role=alert once.
- Back returns to this screen with focus on the control that was used.
- “Use my latest run” and “Use RUN-2292 instead” change the state in place: focus stays on the state panel and the new title is announced; the result tiles are re-read only on request.
- No drawer or dialog on this screen. At 390 the workspace navigation is a disclosure button (aria-expanded); Escape closes it and returns focus to that button.

#### Narrow widths (390 / 320)

- 390: result tiles stack 2 × 2, cards become one column, the context bar wraps to three lines with run ID first.
- 320: tiles become one column; card rows stack label above value; every button is full width and at least 44 px tall.
- 200% zoom at 1280: one column of tiles with “Result in this report” first; the seven cards follow in one column with “Build a report” first so the first action is in the first screenful; no text below 12 px; no horizontal page scroll.

#### Reuse

- /reports · heading “Reports”, FinancialJourney view="reports" — Selected-run result, assumptions, the lede “Every report states its sources, versions, period and audience before any chart is chosen.” — Entry cards to saved reports, templates, delivery history and the project, each labelled available or proposed
- src/components/m8/report-continuity.tsx — The notice “This report shows the demo baseline RUN-2291, not your latest run” — A one-step action to switch to the latest run, and the expired-local-run recovery
- /reports · “Reopen a downloaded report” (src/components/m8/report-reopen.tsx), chip “Checked in this browser” — The local check of a downloaded .json report: “Nothing is uploaded or kept.” — An entry card beside the other report actions; a reopened local file is never listed as a saved or delivered report
- /reports · “Original static M8 reference example · not the selected run” — The eight report states (missing source, stale, queued, partial, superseded, no permission, access expired, filter mismatch) — They move out of the closed details block into the saved-report list as real row states (G08-S03)

#### Notes

■ OBSERVED 10 Dec 2026: the same local run carried 20-month runway, Sep 2028 shortfall and −927,715 into review and report. ◆ MERGED: /reports builder, continuity notice, local JSON and print. ○ PROPOSED: entry cards and their labels. △ PROPOSED FIXTURE: saved-report and delivery counts. Original 24 Investor/reports: report status, download and generate are carried; market sentiment and macro indicators are not (no dated input source).

### G08-S02 · Build a report

- **Route:** `/reports (section “Build a report”)`
- **Kind:** Reuse + new state
- **Issues:** #108 #98 #100
- **Lede:** Say who the report is for and what it cites, then generate a preview. Download and print work on this device now. Saving a version is a separate step and only counts when the service reads it back.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S02.ready` | Ready · local | Ready · local preview — Preview generated in this tab. Nothing was sent or published. It cites RUN-2291 and RUN-2292 at MDL-0007 v1.3, ASM-0007 v4. Labels carried into the file: demo fixture data, simulated compute, not reviewed, no proof. | Save report version |
| `G08-S02.localonly` | Cannot be saved | This run exists only in this tab and cannot be pinned — The draft cites LOCAL-RUN-88b1fd41 (3% growth: 20 months, first shortfall Sep 2028 −179,205, closing −927,715; +518,997 against RUN-2292). A saved report may cite only runs the service can read back. Nothing was sent. | Cite RUN-2292 instead |
| `G08-S02.blocked` | Blocked | Blocked · 2 items to fix — Sources: RB-0012 (rebalance proposal) no longer exists: discarded with the demo session reset; remove it from the report to continue. Named recipients: choose at least one named recipient, or pick another visibility. | I fixed both |
| `G08-S02.notgenerated` | Not generated | Not generated · no file exists yet — The draft has a title, purpose, audience and two pinned sources, but no preview has been generated for it. Download and print are unavailable until you generate one. | Generate preview |
| `G08-S02.stale` | Stale | Stale · a source changed after this preview — The page now selects RUN-2291 against LOCAL-RUN-88b1fd41. This preview still cites RUN-2291 against RUN-2292. The old preview stays readable and is marked superseded; it is not silently recalculated. | Generate preview again |
| `G08-S02.pending` | Save pending | Save requested · not yet confirmed — The report definition was submitted at 10 Dec 2026 10:14 UTC. No report ID has been returned yet, so this is not a saved report. Your local preview is unchanged. | Check save status |
| `G08-S02.saved` | Saved · read back | Saved as RPT-0021 version 2 — The service returned report RPT-0021, version 2, saved 10 Dec 2026 10:14 UTC by Priya Nair, with pinned sources RUN-2291 and RUN-2292 read back unchanged. Saving delivered it to nobody. | Open saved reports → `G08-S03` |
| `G08-S02.savefailed` | Save failed | Not saved · the report service did not confirm — The request ended without a report ID (no response after 30 seconds). Nothing is recorded as saved. Your title, purpose, audience, sources and the local preview are all kept in this tab. | Try again |
| `G08-S02.denied` | Cannot save | You can preview but not save reports in PRJ-014 — The service refused the save (reason code: report_author_required): your role allows building and downloading a local preview, not saving a version. Nothing was saved. Your title, purpose, audience and sources are kept in this tab. | Back to the preview |
| `G08-S02.offline` | Offline | You are offline — The preview, JSON download and print still work. Saving is paused because the service cannot be reached; nothing was queued on your behalf. | I am back online |
| `G08-S02.datasetsource` | Dataset source | Provider adoption report · source pinned from Adoption — Source: provider PRV-0007 Northwind Finance Operations (demo) · DS-0131 Billing export · SNP-0031 · 2 Dec to 10 Dec 2026 (UTC, both days included) · as read 10 Dec 2026 13:40 UTC. Measures, with the same definitions as the Adoption page: permitted uses 20 = 14 direct reads (GRT-0044) + 6 aggregate outputs (GRT-0045) + 0 (GRT-0046); grants used 2 of 3; refused requests 2, counted apart from uses; coverage 6 of 6 service months in the version. Earnings read “Unavailable · payments not implemented”. This report produces a file on this device only; it cannot be saved as a report version, scheduled or delivered. | Download preview (JSON) |
| `G08-S02.datasetfile` | Dataset file written | File written to this device · not sent — provider_adoption-DS-0131-SNP-0031-2026-12-02_2026-12-10-preview.json was written by your browser. Its first lines name the source (PRV-0007, DS-0131, SNP-0031), the period 2 Dec to 10 Dec 2026 (UTC), the as-read time and the measure definitions; it records delivered: false. GeFi keeps no copy and no access control travels with the file. | Back to the pinned source |
| `G08-S02.datasetdenied` | Not your dataset | You may not report on adoption of DS-0131 — Only members acting for provider PRV-0007 may read or report usage of its datasets. No source was pinned, no figures are shown and no file can be produced. The run-comparison builder is unaffected. | Build from a run instead |
| `G08-S02.datasetnoprovider` | No provider profile | You are not acting for a data provider — A provider adoption report starts from your own provider profile. No provider profile is linked to you in Northwind Analytics (demo), so there is no dataset to pin. This is not an error and it is not zero use. | Build from a run instead |
| `G08-S02.evidence` | Model evidence | Model evidence report · not generated yet — Sources: MDL-0012 v0.5 and its evaluation EVAL-0440, Jan–Jun 2025 test period; review REV-0058 is optional. No preview exists yet, so no figures are shown and nothing can be downloaded or printed. |  |

#### Fields

| Field | Detail |
|---|---|
| title | Report title · Give the report a title of at least 3 characters. · Atlas runway — downside comparison · ^.{3,}$ |
| purpose | Purpose (required) · Say what decision or audience this report is for, in at least 10 characters. · Brief the finance team on the downside case before the January board meeting · ^.{10,}$ |
| type | 1 · Report type · Choose one of the three report types. · Scenario comparison report · ^(Scenario comparison report\|Model evidence report\|Portfolio scenario report)$ |
| vis | 2 · Intended visibility · Choose private, named recipients or workspace. A public link is not available. · Named recipients · ^(Private\|Named recipients\|Workspace)$ |
| rcp | Named recipients (workspace members, separated by commas) · Choose at least one named recipient, or pick another visibility. · Tomás Weber, Leila Haddad, Ana Ribeiro, Kenji Mori · ^.{3,}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Closing-cash difference | Comparison run minus base run at Dec 2028, from the two published whole-dollar closings: −1,446,713 − 1,196,313 = −2,643,026, as on the public model page. Unrounded values give −2,643,025.45, which rounds to −2,643,025 in src/lib/m8/report-comparison.ts; which method is shown is an open decision (meta.decisions, #99 / #108). Stated only when model, version, currency, horizon and period basis match. | USD · whole dollars · signed with − · Dec 2028 month-end · run snapshots |
| Runway | Number of full months before month-end cash first goes below zero; “24+” when it never does inside Jan 2027 – Dec 2028. RUN-2291: 24+. RUN-2292: 19. LOCAL-RUN-88b1fd41: 20. | months · integer · MDL-0007 v1.3 |
| Closing cash | Dec 2028 month-end cash = opening cash 5,400,000 + sum of 24 monthly net cash flows. RUN-2291 +1,196,313 · RUN-2292 −1,446,713 · LOCAL-RUN-88b1fd41 −927,715. | USD · whole dollars · signed · run snapshot |
| 3% against RUN-2292 | LOCAL-RUN-88b1fd41 minus RUN-2292 closing cash = −927,715.40 − (−1,446,712.56) = +518,997.16, shown as +518,997: calculated before rounding (the rounded closings −927,715 and −1,446,713 differ by 518,998). | USD · whole dollars · signed · browser-local |
| Export state | blocked (an item must be fixed) · not generated (no preview for the current draft) · stale (a source or the selection changed after the preview) · ready (preview matches the current draft). | status · src/lib/m8/report-builder.ts exportState() |
| Intended visibility | Private, Named recipients or Workspace. In the local builder this records an intention only: “They receive no access or delivery.” Public link is not available. | choice · builder VISIBILITY |
| Labels | Carried into every preview and file: demo fixture data, simulated compute, not reviewed, no proof. | text list · draftFile().labels |
| Save pending / saved | Pending = submitted, no report ID returned. Saved = the service returned report ID, version number and saved time, and the pinned source IDs read back equal the draft. | status · △ proposed report service |
| Report version | Whole number that increases by 1 on each save; a saved version is never edited. RPT-0021: v1 saved 1 Dec 2026 08:55 UTC, v2 saved 10 Dec 2026 10:14 UTC. | integer · △ proposed |
| Save timeout | A save with no response after 30 seconds is shown as not saved; the client never assumes success. | seconds · integer · △ proposed |
| Dataset source (provider adoption) | Provider ID + dataset ID + exact snapshot + period, pinned by “Generate report” on the Adoption page: PRV-0007 · DS-0131 · SNP-0031 · 2 Dec – 10 Dec 2026 UTC, both days included, as read 10 Dec 2026 13:40 UTC. Readable only by members acting for that provider. | IDs + date range · usage ledger (G07-S10, △ proposed) |
| Permitted uses (in the dataset report) | Sum over grants of reads or output requests made under an active grant in the period: 14 (GRT-0044) + 6 (GRT-0045) + 0 (GRT-0046) = 20. Refused requests (REQ-0051, REQ-0052 = 2) are never counted as uses. | count · integer · same definition as G07-S10 |
| Grants used · coverage | Grants with ≥ 1 permitted use ÷ grants active in the period = 2 ÷ 3 (66.7%). Coverage = service months present in SNP-0031 ÷ months of its stated period Jun–Nov 2026 = 6 ÷ 6 (100.0%). | ratio · percent, 1 decimal · same definitions as G07-S10 |
| Dataset report output | Local JSON (provider_adoption-<dataset>-<snapshot>-<from>_<to>-preview.json) or print only. The file names source and period in its first fields and records delivered: false. No report ID, no version, no schedule, no delivery. | file · this device · △ proposed |

#### Keyboard and focus

- Tab order: title → purpose → report type → visibility → named recipients → Save report version → state tabs → source ledgers → Generate / Download / Print.
- Submitting with errors: an error summary (role=alert) appears above the form, focus moves to the summary, each link in it moves focus to its field; each field error is tied with aria-describedby.
- Generate preview announces “Preview generated in this tab. Nothing was sent or published.” through a polite status region; focus stays on the button.
- Save pending, saved and failed are announced once; on failure focus moves to the “Try again” button; the draft is never cleared.
- The print dialog is the browser’s own; Escape closes it and focus returns to “Print local preview”.
- Choosing “Public link — not available” and submitting puts the error on Intended visibility only; the other four fields keep their values and are not marked invalid.
- Arriving from “Generate report” on Adoption: focus lands on the h1, the state panel “Provider adoption report · source pinned from Adoption” is announced politely; “Download preview (JSON)” announces “File written to this device. Not sent.” and focus stays on the button. Denied and no-provider variants are announced once with role=alert / status and focus moves to “Build from a run instead”.

#### Narrow widths (390 / 320)

- 390: form fields are full width; the three ledgers scroll sideways inside their own labelled regions (“Sources, pinned versions” etc.), the page does not.
- 390 (dataset source): the pinned source wraps as four lines (provider, dataset, snapshot, period) above the measures; the file name breaks at hyphens inside its cell, never widening the page.
- 320: result tiles are one column; the action table stacks each row as a card with the action name as its heading.
- 200% zoom: the option list for visibility wraps; buttons stay at least 44 px tall.

#### Reuse

- /reports · ReportBuilder · heading “Build a report”, chip “Local preview in this tab” — Steps “1 · Report type”, “2 · Audience”, “3 · Sources, pinned versions”, “4 · Risk figures”; draftIssues(); the four export states and their exact labels — A fifth, separate action “Save report version” with pending / read back / failed states
- src/components/m8/comparison-report-preview.tsx — “Runs in this report”, “Checked before any difference is calculated”, “Inputs that differ between the runs” — The rule that a browser-local run can be previewed but not pinned in a saved version
- Download preview (JSON) · Print local preview — File name scenario_comparison-report-preview.json, audience.delivered = false, labels, source versions — A table that says in plain words what each action does and does not do
- Builder row “Authorized report version: Unavailable in this local builder” — The honest unavailable wording stays whenever the report service is not connected — Replaced by the read-back report ID and version only in the saved state
- G07-S10 Adoption · state “Report hand-off” (G07-S10.report) and its definitions — Provider PRV-0007, DS-0131 SNP-0031, the period 2 Dec – 10 Dec 2026 and the measure definitions (permitted use, grants used, refused requests, coverage, unavailable earnings) — A builder state that accepts a dataset-version-plus-period source and writes only a local file naming that source and period; denied and no-provider variants

#### Notes

◆ MERGED: builder steps, export states, JSON download and print (PRs #352, #620 line of work under #108). ■ OBSERVED: builder states “Authorized report version: Unavailable in this local builder” and “Delivery: Unavailable · local preview or JSON download only”. ○ PROPOSED: Save report version. △ PROPOSED FIXTURE: RPT-0021 v2 readback. Original 10 Investor/custom-reports: name, type, description, date range, visibility and reset are carried by the existing builder; saved reports need the readback designed here. ○ PROPOSED states .datasetsource / .datasetfile / .datasetdenied / .datasetnoprovider: the landing point of G07-S10.report (“Generate report” with DS-0131 SNP-0031 and 2 Dec – 10 Dec 2026 pinned), Original 46 Data Providers/insights (Generate Report) — local file only; implementation child under #108 with the usage ledger from #100. Reached on this board from the Templates card “Provider adoption report”. The provider-adoption states replace the tiles and context bar; the run ledgers and the form are not state-controlled in this prototype (meta.decisions, row and state targets). The Model evidence state (.evidence) is the landing point of the Model evidence template card and shows sources only until a preview is generated.

### G08-S03 · Saved reports

- **Route:** `/reports/saved (proposed)`
- **Kind:** New screen
- **Issues:** #108 #94 #107 #103
- **Lede:** Every saved report with its version, sources, period, state, audience and next action. A report that is still generating, failed or stale cannot be opened as if it were ready.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S03.loaded` | Loaded | 6 saved versions of 5 reports · read 10 Dec 2026 10:20 UTC — The list was read from the report service for PRJ-014. States are the service’s own; nothing here is inferred from your browser. | Open RPT-0021 v2 → `G08-S04` |
| `G08-S03.empty` | None yet | No saved reports in this project — Nobody has saved a report in PRJ-014 yet. This is an empty list, not an error, and not zero results of a search. | Build a report → `G08-S02` |
| `G08-S03.generating` | Generating | RPT-0023 is generating · not downloadable yet — Requested 10 Dec 2026 10:02 UTC. Two of three sections are complete; the narrative section is waiting. No file exists, so there is no Open, Download or Deliver action for this row. | Back to the list |
| `G08-S03.failed` | Failed | RPT-0020 failed · RB-0012 not found — The rebalance proposal RB-0012 was discarded with the demo session reset. No report file was produced and nothing was delivered. The report keeps its title, purpose and its other source, PF-01 @ 30 Nov 2026. | Fix sources → `G08-S02` |
| `G08-S03.stale` | Stale | RPT-0019 uses ASM-0007 v3 — Version 4 of the assumptions changed A-03. The old figures stay readable and are marked as history; they are not recalculated and not delivered by any schedule. | Build on v4 → `G08-S02` |
| `G08-S03.denied` | No permission | You cannot list saved reports in this project — The service refused the list (reason code: report_read_required). No titles, authors or recipients are shown. Reports shared with you by name still open from their own link. | Build a local preview → `G08-S02` |
| `G08-S03.expired` | Access expired | Your access ended 30 Nov 2026 — Your membership of PRJ-014 expired on 30 Nov 2026 23:59 UTC. The list is withheld. Files you downloaded earlier remain on your device; GeFi cannot recall them and does not refresh them. | How to come back → `G08-S14` |
| `G08-S03.offline` | Offline | Showing the list as last read · 10 Dec 2026 10:20 UTC — You are offline. The rows are the last ones read and may be out of date; Open is paused because current access cannot be checked. | Build a local preview → `G08-S02` |
| `G08-S03.unavailable` | List unavailable | Saved reports could not be read — The report service did not answer. This does not mean the project has no saved reports, and it does not mean any report failed. No rows and no counts are shown. | Try again |
| `G08-S03.riskexport` | Risk figures saved | Saved as RPT-0024 version 1 · Portfolio risk — From “Export risk figures” on Portfolio risk. The service returned RPT-0024 v1, generated 10 Dec 2026 11:30 UTC by Priya Nair. Period: 1 Jul – 30 Nov 2026. Source valuation: PF-01 at 30 Nov 2026 close, 108,204.00 USD, benchmark BM-01. Figures with method and observations: maximum drawdown −1.40% (month-end index, 5 month ends); monthly volatility 1.96% (sample standard deviation of monthly time-weighted returns, 5 returns); beta 0.81 against BM-01 (5 monthly pairs); share of variance by holding (3 monthly returns, indicative). Annualised volatility is withheld (5 of 12). Freshness: Current — no newer PF-01 valuation exists. Severity, confidence and value-at-risk are not shown: no method has been agreed. Saving delivered it to nobody. | Show portfolio risk reports |
| `G08-S03.risk` | Type: Portfolio risk | Type: Portfolio risk · 1 report — Filtered by report type. RPT-0024 v1 carries its period, source valuation, method and observation count for every figure, its generated time and its freshness. Freshness: Current while PF-01 has no newer valuation than 30 Nov 2026 close; Stale once one exists, never recalculated silently. Severity, confidence and value-at-risk are not part of a portfolio risk report until a method is agreed. | Clear the type filter |
| `G08-S03.riskempty` | No risk report | No portfolio risk report yet — Type filter: Portfolio risk. No portfolio risk report has been saved in PRJ-014. A risk report is created only from “Export risk figures” on Portfolio risk, and carries period, source valuation, method and observation counts. This is an empty list, not zero risk. | Clear the type filter |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Ready | A file for this exact version exists and every pinned source still has the pinned version as its current one. | state · report service |
| Generating | Requested and not finished. No file exists; never offered as downloadable. | state · report service |
| Stale | At least one pinned source now has a newer version than the pinned one. The stored file is unchanged. | state · derived by the service from pinned vs current versions |
| Failed · missing source | Generation stopped because a pinned source does not exist. No file exists. | state · report service |
| Superseded | A later version of the same report ID exists. The earlier version stays readable as history. | state · report service |
| Totals | One row per saved version. Ready 2 + Generating 1 + Stale 1 + Failed 1 + Superseded 1 = 6 versions, belonging to 5 reports (RPT-0019 to RPT-0023; RPT-0021 has 2 versions). | count · this list |
| Audience | Private = author only · Named recipients (n) = n named workspace members · Workspace = all current members of PRJ-014. The audience in effect, as confirmed by the service. | label · audience record (G08-S06) |
| Period | The reporting period fixed by the pinned sources: the monthly horizon of the cited runs, the test period of the cited evaluation, or the dates of the cited portfolio history. | date range · source snapshot |
| Saved time and author | When the service stored this version and who requested it. Shown in the Report cell after the title. | date and time · UTC · report service |
| Result count | Rows matching the search ÷ all rows, for example “6 of 6 reports”. An empty project shows the “None yet” state instead of a zero count; an unanswered request shows “List unavailable” with no count. | count · this list |
| Type filter | Report type of the saved version: Scenario comparison, Model evidence, Portfolio scenario or Portfolio risk. “Portfolio risk” lists only reports created by “Export risk figures” on Portfolio risk (G04-S07). The tiles above count the list as read at 10:20 UTC (6 versions); RPT-0024 was saved later, at 11:30 UTC, making 7 versions of 6 reports (Ready 3). | choice · report record (△ proposed) |
| Portfolio risk report | Saved copy of the G04-S07 figures for one period: period (1 Jul – 30 Nov 2026), source valuation (PF-01 at 30 Nov 2026 close, 108,204.00 USD), benchmark (BM-01), and per figure its value, method and observation count: maximum drawdown −1.40% (5 month ends), monthly volatility 1.96% (5 returns), beta 0.81 (5 pairs), share of variance (3 returns). Withheld and not-available figures keep their reason. No severity, confidence or value-at-risk until G04 decision 6 and this board’s risk-library decision are made. | record · figures and definitions from G04-S07 · △ proposed RPT-0024 |
| Generated | UTC time the service produced the saved risk report: 10 Dec 2026 11:30. | D MMM YYYY HH:MM · UTC · report service |
| Freshness (risk report) | Current = no PF-01 valuation newer than the pinned source valuation exists; Stale = a newer valuation exists (the stored figures are unchanged and not recalculated). Proposed rule; the risk-library freshness rule is an open decision. | state · derived from pinned vs latest valuation · △ proposed |

#### Keyboard and focus

- Tab order: search field → Clear filter → result count (a polite status, announced as “6 of 6 reports” after typing stops) → state tabs → ledger region (focusable, arrow keys scroll) → row actions in row order.
- Row actions are real buttons named with the report, for example “Open RPT-0021 v2”; rows without an action have no focus stop and their reason is text in the Next action cell.
- Enter on a row action opens the report; focus lands on its heading. Back returns focus to the same row action.
- A search with no match announces “0 of 6 reports match” and shows “Clear filter”, which is different from the empty project state.
- Escape in the search field clears the filter and keeps focus in the field. No drawer or dialog on this screen.
- “Type: Portfolio risk” is a toggle button (aria-pressed) after the search field; choosing it announces “1 of 7 reports · type Portfolio risk”, or the empty message “No risk report yet” when none exists; “Clear the type filter” returns focus to the toggle. Arriving from “Export risk figures”, focus lands on the h1 and “Saved as RPT-0024 version 1” is announced once.

#### Narrow widths (390 / 320)

- 390: tiles wrap 3 × 2; the ledger keeps its columns and scrolls sideways inside the region “Saved reports in PRJ-014”; the Report cell stays first.
- 320: tiles are 2 × 3; row actions stay 44 px tall; the search field is full width.
- 200% zoom: the ledger region gains a visible scroll hint; no horizontal page scroll.
- 390 (Portfolio risk): the type toggle sits under the search field, full width, 44 px; the RPT-0024 state text lists each figure on its own line with its observation count.

#### Reuse

- /reports · table inside “Original static M8 reference example” — Columns Report, Template, Sources · versions, Period, State, Visibility, Next action; the wording “Not downloadable yet” — A real list route, search, tiles that add up, and row actions that exist only for states that allow them
- /reports · “Report states” cards — Missing source, Stale, Queued, Partial, Superseded, No permission, Access expired — Each becomes a row state or a list state with its own recovery
- ScrollableLedger (prior boards) — Ledger scrolling inside a named, focusable region — —

#### Notes

○ PROPOSED states .riskexport / .risk / .riskempty: the landing point of “Export risk figures” on G04-S07 (Original 27 Investor/risk, Original 26 Investor/risk-analysis), and the Portfolio risk type filter with its empty state; severity, confidence and VaR stay unshown until G04 decision 6 and the G08 risk-library decision (meta.decisions 6). The G04 board must add the action targeting G08-S03.riskexport. ■ OBSERVED: /reports holds a static reference table inside a closed details block with four reports and eight state cards. ○ PROPOSED: this list route. △ PROPOSED FIXTURE: RPT-0019 to RPT-0023 and all times. Original 10 Investor/custom-reports (saved reports tab) and Original 24 Investor/reports (report status, download, view all). Rows open their named state: v2 → G08-S04.ready, v1 → G08-S04.superseded, RPT-0023 → .generating, RPT-0019 → .stale, RPT-0020 → G08-S02.blocked. RPT-0022 has no detail drawn in this prototype (see meta.decisions); in the build every Ready row has its own Open button. Implementation child for the service action: #108.

### G08-S04 · Atlas runway — downside comparison

- **Route:** `/reports/saved/RPT-0021?version=2 (proposed)`
- **Kind:** New screen
- **Issues:** #108 #98 #97
- **Lede:** A saved report version: the conclusion first, then the period, the input that changed, the sources and the review state. Everything shown is what was pinned when the version was saved.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S04.ready` | Ready | Ready · version 2 is current — The pinned sources RUN-2291 and RUN-2292 are still the current versions. You are reading the stored version, not a recalculation. | Check who can open it → `G08-S06` |
| `G08-S04.superseded` | Superseded | You are reading version 1 · superseded by version 2 — Version 1 was saved on 1 Dec 2026; two deliveries of it were acknowledged, and one of those was later revoked. It stays readable as history. Its figures equal version 2; version 2 added the limitations section. | Open version 2 |
| `G08-S04.stale` | Stale | Stale · ASM-0007 v5 was registered after this version — The assumptions moved from v4 to v5 on 11 Dec 2026. This report still describes v4. Figures stay readable and are marked “as recorded for ASM-0007 v4”; scheduled delivery of this report is skipped until someone saves a new version. | Build a new version → `G08-S02` |
| `G08-S04.missing` | Source removed | A pinned source can no longer be read — RUN-2292 is no longer readable by the report service. The stored report text remains, but the run link is disabled and the report cannot be regenerated or scheduled. No other run was substituted. | Back to saved reports → `G08-S03` |
| `G08-S04.noperm` | Not shared with you | This report is shared with named recipients only — You are a member of PRJ-014 but not one of the four named recipients of RPT-0021. The title is shown because you followed a direct link; the contents are withheld. | Back to saved reports → `G08-S03` |
| `G08-S04.revoked` | Access revoked | Your access to this report was revoked — Access to RPT-0021 v1 was revoked for you on 9 Dec 2026 16:40 UTC by Ana Ribeiro (revocation RVK-0102). The report no longer opens here. A copy you downloaded earlier is not changed by this. | Back to reports → `G08-S01` |
| `G08-S04.offline` | Offline | Offline · showing the copy loaded at 10:20 UTC — The report text is the copy already loaded in this tab. Current access and staleness cannot be checked while offline. | I am back online |

#### Chart → table

Month-end cash, 2028, USD (USD, Month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Conclusion | Generated sentence from the comparison run: runway and first month below zero. RUN-2292: 19 full months, Aug 2028. | text · from run snapshot, not written by a language model |
| Closing-cash difference | RUN-2292 minus RUN-2291 at Dec 2028, from the two published whole-dollar closings: −1,446,713 − 1,196,313 = −2,643,026. Unrounded values give −2,643,025; the method is an open decision (meta.decisions, #99 / #108). | USD · whole dollars · signed with − · run snapshots |
| First shortfall | First month whose month-end cash is below zero, with that month-end cash. RUN-2292: Aug 2028, −258,662 (Jul 2028 is still +35,778). RUN-2291: none in horizon. | month and USD · whole dollars · signed with − |
| Closing cash (USD) | Dec 2028 month-end cash; equals the last chart value of each run: RUN-2291 +1,196,313, RUN-2292 −1,446,713. | USD · whole dollars · signed · run snapshot |
| Month-end cash (chart) | Chart “Month-end cash, 2028, USD”: 12 months × 2 runs on one shared scale; the ringed bar is RUN-2292 in Aug 2028. Each value = previous month-end cash + revenue × gross margin − operating costs, where revenue grows by A-03 and costs by A-06 each month from the first-month values. | USD · whole dollars · monthly · MDL-0007 v1.3 |
| Runway (months) | Full months before month-end cash first goes below zero; “24+” if never inside Jan 2027 – Dec 2028. | months · integer |
| Version | Immutable saved copy. v2 is current; v1 is superseded. Figures in v1 and v2 are equal because the pinned sources are the same. | integer · report service |
| Review state | “Not reviewed”: no submitted decision exists for RUN-2292 in the review record. The report cannot change this. | status · /reviews/record (#98) |
| Percent inputs | Stored as fractions (0.06, 0.72, 0.01) and always displayed as 6%, 72%, 1% with the unit “/ month” where it is a monthly rate. | % · 0 decimals · ASM-0007 v4 |

#### Keyboard and focus

- Tab order: result tiles → the four ledgers, each a focusable scroll region → chart view buttons “Chart” and “Exact values table” (a pair of toggle buttons, aria-pressed) → state tabs → state action → actions.
- The chart is one image whose text alternative lists all 24 values by month and run; “Exact values table” replaces it with a table of the same 12 months × 2 runs, focusable and scrollable, with no pointer needed. Focus stays on the pressed button.
- Opening a version from the history table moves focus to the page heading and announces “Version 1, superseded by version 2”.
- Revoked, not-shared and source-removed states are announced once with role=alert; focus lands on the state title.
- No drawer or dialog on this screen; Escape has no action. Back returns to Saved reports with focus on “Open” in the RPT-0021 v2 row.

#### Narrow widths (390 / 320)

- 390: tiles stack 2 per row with Conclusion first; the chart keeps its 12 month groups of 2 bars across the available width (about 26 px a group, no sideways scroll) and only the first and last month are labelled, so the exact values table is one tap away above it.
- 320: the exact values table is the default view (the Chart button is still present); the four ledgers scroll inside their own regions; “Run · scenario” stays the first column.
- 200% zoom: as 320, with the five tiles in one column; the version history ledger keeps Version and State visible first; nothing below 12 px.

#### Reuse

- src/components/m8/comparison-report-preview.tsx — Tables “Runs in this report”, “Checked before any difference is calculated”, “Inputs that differ between the runs”; “None in horizon” — Version history and the superseded / stale / source-removed / revoked states of a stored version
- src/components/m8/cash-report-builder.tsx (reading order from PR #620) — Order: purpose and audience → conclusion → assumptions → cash by period → method and limitations → provenance → “What this report contains” — Applied to the comparison report; the contents list states that the review draft is excluded by default
- src/components/m8/report-download.tsx · “Export selected snapshot” — Explicit choice to include the “Unsubmitted review draft”, off each time — Same rule recorded for the saved version
- RunIdentityBar, RunwayResultCard (prior boards) — Run identity and result card patterns — —

#### Notes

◆ MERGED: comparison preview tables and the conclusion-first reading order. ○ PROPOSED: stored versions and their states. △ PROPOSED FIXTURE: RPT-0021 v1 / v2, ASM-0007 v5, RVK-0102. Month-end values verified with node against the MDL-0007 v1.3 formula. Implementation child for the service action: #108.

### G08-S05 · Report templates

- **Route:** `/reports/templates (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #108 #94
- **Lede:** A template fixes the report type, the kinds of source it needs, its sections and its method text. Three templates are built in; you can also keep one of your own. Templates that have no supported input are listed as not available.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S05.builtin` | Available | Templates available to PRJ-014 — Scenario comparison, Model evidence and Portfolio scenario are built in. Monthly downside brief (TPL-0004 v1) is a workspace template. Demo data is labelled as such. | Use Scenario comparison → `G08-S02` |
| `G08-S05.local` | Local draft | Template draft kept in this tab — “Quarterly downside brief” is a draft in this browser tab only. Nobody else can see it and it is cleared when the tab closes. | Save for the workspace |
| `G08-S05.pending` | Save pending | Template save requested · not yet confirmed — “Quarterly downside brief” was submitted 10 Dec 2026 10:31 UTC. No template ID has been returned; other members cannot see it. | Check save status |
| `G08-S05.saved` | Saved · read back | Saved as TPL-0005 version 1 — The service returned TPL-0005 v1 “Quarterly downside brief”, owner Priya Nair, saved 10 Dec 2026 10:31 UTC, visible to members of PRJ-014 who can build reports. | Build from TPL-0005 → `G08-S02` |
| `G08-S05.failed` | Save failed | Template not saved — The save of “Quarterly downside brief” ended without a template ID (no response after 30 seconds). Nothing was saved and other members cannot see it. The draft is kept in this tab. | Try again |
| `G08-S05.outdated` | Template outdated | TPL-0004 v1 names a section that no longer exists — The template includes “Risk figures”, which the Scenario comparison type does not support. Reports built from it skip that section and say so in “What this report contains”. | Build from it → `G08-S02` |
| `G08-S05.denied` | Read only | You can use templates but not save them — Your role in PRJ-014 allows building reports from templates. Saving a workspace template needs the report-author permission. | Keep a local draft |
| `G08-S05.offline` | Offline | Offline · built-in templates only — The three built-in templates work without the network. Workspace templates such as TPL-0004 cannot be read, so they are hidden rather than shown from memory. A draft you keep stays in this tab. | Use Scenario comparison → `G08-S02` |

#### Fields

| Field | Detail |
|---|---|
| tname | Template name · Enter a name of at least 3 characters. · Quarterly downside brief · ^.{3,}$ |
| tfrom | Start from · Choose the saved report to copy the structure from. · RPT-0021 v2 · Atlas runway — downside comparison · ^.+$ |
| taud | Default audience · Choose a default audience. · Named recipients · ^.+$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Template | Report type + required source kinds + section list + method text + default audience. Holds no figures and no run IDs. | record · src/lib/m8/report-builder.ts TEMPLATES; workspace templates △ proposed |
| Template version | Whole number increasing by 1 per save; a report records the template ID and version it was built from. | integer · △ proposed |
| Not available | No supported input or method exists, so the template cannot be started. Different from “blocked”, where a template exists but a chosen source is missing. | status · this screen |
| Reporting period | Fixed by the cited sources, not by the template: for cash-flow runs the monthly horizon recorded in the run snapshots (Jan 2027 – Dec 2028, 24 months); for the model evidence report the Jan–Jun 2025 test period of EVAL-0440; for the portfolio report 2 Jun – 30 Nov 2026. | date range · source snapshot |
| Template counts | 3 built in + 1 workspace template (TPL-0004 v1) + 1 provider adoption report (local file only, providers only) = 5 that can be started (6 after a draft is read back as TPL-0005 v1); 3 listed as not available (risk library, compliance, market sentiment). 8 cards in total. | count · this screen |
| Local draft / pending / saved | Local draft = kept in this tab, no ID. Pending = submitted, no template ID returned. Saved = template ID, version, owner and saved time read back. | status · △ proposed |

#### Keyboard and focus

- Tab order: state tabs → template cards in reading order (each card’s button is named with the template, e.g. “Use this template: Scenario comparison report”) → form fields → Keep template.
- Unavailable cards have no button; their reason is plain text read with the card.
- Form errors: summary receives focus; each error links to its field. Keeping the draft announces the kept message politely and switches the state tab to “Local draft”; focus stays on “Keep template”.
- “Start from” and “Default audience” are native selects: arrow keys change the value, Escape closes the list without changing it and focus stays on the select. No drawer or dialog on this screen.

#### Narrow widths (390 / 320)

- 390: cards are one column; card rows stack label above value.
- 320: the form fields and button are full width; the select lists use the platform picker.
- 200% zoom: card tags wrap under the title; nothing is clipped.

#### Reuse

- src/lib/m8/report-builder.ts · TEMPLATES — Labels “Model evidence report”, “Portfolio scenario report”, “Scenario comparison report”, their period and methodology text, the rule that model evidence “requires both MDL-0012 and its evaluation EVAL-0440” — A template list as its own route, plus a workspace-owned template with ID, version and owner
- /reports · ReportBuilder step “1 · Report type” — The three type choices — “Use this template” opens the builder with the type already chosen
- riskGroups() / totalRefusal() — “Not added: VaR is not additive.” Figures with different horizon or confidence stay in separate groups — The reason the risk library is listed as not available rather than invented

#### Notes

◆ MERGED: the three templates and their texts. Source wording for the portfolio period is “Jun 2 – Nov 30, 2026 (250 trading days of fixture history)”; that range holds 130 weekdays, so the day count is not repeated here and should be corrected in report-builder.ts under #108. ○ PROPOSED: template route and workspace template. △ PROPOSED FIXTURE: TPL-0004. Original 10 Investor/custom-reports (templates tab), Original 27 Investor/risk (risk library — decision, not designed), Original 09 Investor/compliance (compliance library — decision, not designed), Original 24 Investor/reports (market sentiment — not available). The former card “Provider usage report · Not available here” is retargeted: it is now “Provider adoption report” and opens G08-S02.datasetsource, the same landing point as G07-S10.report, so the hand-off is not contradicted (Original 46 Data Providers/insights). Implementation child for the service action: #108.

### G08-S06 · Who can open this report

- **Route:** `/reports/saved/RPT-0021/audience (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #108 #109 #95
- **Lede:** Choose the audience and see, person by person, what each one can open right now and why. Changing the audience is reviewed here first; it takes effect only when the service confirms it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S06.review` | Review | Review before you confirm — Nothing has changed yet. You are looking at what would happen if RPT-0021 v2 were opened to four named recipients: three could open it now, and Leila Haddad could not because her membership expired on 9 Dec 2026. | Confirm this audience |
| `G08-S06.pending` | Pending | Audience change requested · not yet in effect — Submitted 10 Dec 2026 10:16 UTC. Until the service confirms, RPT-0021 v2 opens only for its author, Priya Nair. Named recipients is recorded as intended, not in effect. Nobody new can open the report. | Check status |
| `G08-S06.granted` | In effect · confirmed | Named recipients in effect · confirmation AUD-0021-2 — The service confirmed at 10 Dec 2026 10:17 UTC: Tomás Weber, Ana Ribeiro and Kenji Mori can open RPT-0021 v2. Leila Haddad was recorded as intended but cannot open it (membership expired). Confirming the audience notified nobody; delivery is a separate step. | Read delivery history → `G08-S08` |
| `G08-S06.refused` | Refused | Audience change refused · nothing changed — The service refused (reason code: report_owner_required): only the author or the workspace owner may change the audience of RPT-0021. Version 2 still opens only for its author. | Back to the report → `G08-S04` |
| `G08-S06.changed` | Changed since review | Membership changed while you were reviewing — Tomás Weber’s role changed from Reviewer to Report observer at 10:15 UTC, after this preview was built. The preview is out of date, so Confirm is paused. | Refresh and review again |
| `G08-S06.empty` | No recipients | Choose at least one named recipient, or pick another visibility — Named recipients is selected but the list is empty. Confirm stays blocked until at least one person is added. | Review the four named recipients |
| `G08-S06.offline` | Offline | Offline · preview cannot be trusted — Memberships cannot be re-read while offline, so no “can open now” answers are shown and Confirm is paused. Your choice is kept in this tab. | I am back online · review again |
| `G08-S06.unavailable` | Preview unavailable | The permission preview could not be read — The service did not answer, so who can open RPT-0021 v2 is unknown. This is not the same as nobody: no “can open now” answers are shown and Confirm is paused. The audience already in effect is unchanged. | Try again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Can open now | Yes when the person has an active membership of PRJ-014 whose role includes this report and the audience in effect names them (or is Workspace). Read from the service at preview time. | yes / no with reason · permission projection (△ proposed) |
| Named | Count of people in the named list: 4 = 3 who can open now + 1 who cannot. | count · integer |
| Cannot open now | Named people whose membership or role does not allow opening this version at preview time, each with the reason: 1 (Leila Haddad, membership expired 9 Dec 2026 23:59 UTC). | count with reason · permission projection (△ proposed) |
| Outside the workspace | Named people who are not members of Northwind Analytics: 0. “Not available” because no audience may include them; this is a rule, not a count that happens to be zero. | count · rule: decision pending |
| Membership | Active with its end date, or Expired with the instant it ended, read from the membership record of PRJ-014. | status and date · UTC · membership record (#95) |
| Workspace audience today | All current members of PRJ-014 with report access: Ana Ribeiro, Priya Nair, Tomás Weber, Kenji Mori = 4. | count · membership records |
| Audience in effect | The audience last confirmed by the service, with its confirmation ID (AUD-0021-2, confirmed 10 Dec 2026 10:17 UTC). A reviewed or pending choice is not in effect; before confirmation a saved version opens only for its author. | label · △ proposed |
| Intended visibility (local builder) | What the local builder records: “Records the intended recipients. They receive no access or delivery.” | label · src/lib/m8/report-builder.ts VISIBILITY |
| Roles | Report observer: “Selected reports only, read-only. No data, models, runs or member list.” Reviewer: “Review packets for selected model runs. Can comment; cannot change data, models or members.” | role · src/lib/m8/collaboration-drafts.ts ROLES |
| Classification | Internal: for members of Northwind Analytics. Set by the author; printed in the report header. | label · report record |

#### Keyboard and focus

- Tab order: tiles → audience cards (a radio group: arrow keys move, Space selects) → state tabs → permission ledger (focusable region) → Confirm this audience.
- Selecting a card updates the ledger and announces “Preview updated: 3 of 4 can open now”. It does not submit.
- Confirm moves focus to the state title; pending, confirmed and refused are each announced once (refused with role=alert).
- If the preview goes out of date, Confirm becomes aria-disabled with the reason as its description, and focus moves to “Refresh and review again”.
- Confirmation happens in the page, not in a dialog; Escape has no action. Back returns to the report with focus on “Who can open it”.

#### Narrow widths (390 / 320)

- 390: audience cards stack; the permission ledger scrolls sideways inside “Permission preview · Named recipients” with Recipient as the fixed first column.
- 320: each ledger row becomes a card: name as heading, then “Can open now” first.
- 200% zoom: tiles become one column; Confirm stays visible at the end of the page, not fixed over content.

#### Reuse

- /reports · ReportBuilder step “2 · Audience” · “Intended visibility”, “Named recipients” — The four choices Private, Named recipients, Workspace, Public link (not available) and their detail text; PEOPLE Tomás Weber, Leila Haddad, Ana Ribeiro — Kenji Mori as a fourth △ proposed recipient; a per-person permission preview, and the difference between intended, pending and in effect
- src/lib/m8/collaboration-drafts.ts · ROLES — Role labels, scope and visibility sentences — Used as the “what they see / do not see” columns
- /collaboration overview wording — “Membership does not confer data rights.” “Sharing a document does not grant a data license.” — Stated on the copy every recipient receives
- ScopeChoiceExport, CommitPointSummary (prior boards) — Choice cards with an explicit commit point — —

#### Notes

■ OBSERVED: the builder records an intention only and says recipients “receive no access or delivery”; #108 reports that the historic design blurred Public and team access. ○ PROPOSED: permission preview and confirmation. △ PROPOSED FIXTURE: memberships, AUD-0021-2. Original 10 Investor/custom-reports (team visibility). Implementation child for the service action: #108.

### G08-S07 · Schedule this report

- **Route:** `/reports/saved/RPT-0021/schedule (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #108 #94
- **Lede:** Set how often the report is delivered, at what local time and in which timezone, and see the exact next run times in UTC. A schedule you keep here is a draft; it runs only after the service confirms it, and each run appears in delivery history with its own outcome.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S07.draft` | Draft · local | Draft schedule · not active — First Monday of each month, 09:00 Europe/Zurich, in-app, until 30 Jun 2027: 6 runs (4 Jan, 1 Feb, 1 Mar, 5 Apr, 3 May, 7 Jun 2027). This draft lives in this tab. No run is planned and nobody was notified. | Activate schedule |
| `G08-S07.refused` | Refused | Activation refused · nothing is scheduled — The service refused (reason code: workspace_owner_required): only the workspace owner may start a schedule. Your draft is kept in this tab. | Back to the report → `G08-S04` |
| `G08-S07.none` | No schedule | This report has no schedule — RPT-0021 is delivered only when someone chooses to deliver it. This is the normal state, not an error. | Start with first Monday |
| `G08-S07.pending` | Activation pending | Activation requested · not yet confirmed — Submitted 10 Dec 2026 10:52 UTC. No schedule ID has been returned, so no run is planned. The page still says “not active”. | Check status |
| `G08-S07.active` | Active · confirmed | Schedule SCH-0007 is active — The service confirmed SCH-0007 at 10 Dec 2026 10:52 UTC, owner Ana Ribeiro. Next run: 4 Jan 2027 08:00 UTC. Active means runs will be attempted; whether each delivery arrives is shown per run in delivery history. | Read delivery history → `G08-S08` |
| `G08-S07.paused` | Paused | Paused by Ana Ribeiro · 10 Dec 2026 11:05 UTC — No runs are attempted while paused. The listed run times are for reference only. Past deliveries are unchanged. | Resume |
| `G08-S07.skipped` | Run skipped | Run of 4 Jan 2027 was skipped · report stale — ASM-0007 v5 replaced v4 before the run. The schedule does not regenerate a report on new assumptions by itself, so nothing was delivered. The schedule stays active and will skip again until a new version is saved. | Build a new version → `G08-S02` |
| `G08-S07.nochannel` | No channel | Email is not available — No email delivery service is configured, so a schedule cannot use email. Nothing was sent. In-app notice is the only channel. | Use in-app notice |
| `G08-S07.ended` | Ended | Schedule ended 30 Jun 2027 — SCH-0007 reached its end date after 6 planned runs. No further runs are attempted. Its delivery history remains. | Read delivery history → `G08-S08` |
| `G08-S07.offline` | Offline | Offline · the schedule state cannot be read — Whether SCH-0007 is active, paused or ended is unknown while offline, so no state is shown from memory. A draft you keep stays in this tab. Activating is paused and nothing is queued. | I am back online |

#### Fields

| Field | Detail |
|---|---|
| cad | Cadence · Choose how often. · First Monday of each month · ^.+$ |
| time | Local time (24-hour, HH:MM) · Enter a 24-hour time such as 09:00. · 09:00 · ^([01]\d\|2[0-3]):[0-5]\d$ |
| tz | Timezone · Choose a timezone from the list. · Europe/Zurich · ^(UTC\|Europe/Zurich\|Europe/London\|America/New_York\|Asia/Singapore)$ |
| chan | Channel · Email is not available. Choose In-app notice. · In-app notice · ^In-app notice$ |
| end | Ends (YYYY-MM-DD, optional) · Enter a real date as YYYY-MM-DD, such as 2027-06-30, or leave empty. · 2027-06-30 · ^(20\d{2}-(0[1-9]\|1[0-2])-(0[1-9]\|[12]\d\|3[01]))?$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Local time and timezone | Wall-clock time in an IANA timezone. The run instant is that wall time converted to UTC for each date, so it shifts by one hour in UTC when summer time starts or ends. | HH:MM · IANA zone · stored with the schedule |
| Next run (UTC) | Europe/Zurich is UTC+1 in winter and UTC+2 in summer: 09:00 on 4 Jan 2027 = 08:00 UTC; 09:00 on 5 Apr 2027 = 07:00 UTC. | date and time · UTC |
| First Monday | The first calendar Monday of the month in the chosen timezone: 4 Jan, 1 Feb, 1 Mar, 5 Apr, 3 May, 7 Jun 2027. | date rule |
| Planned runs | Count of rule dates from activation to the end date inclusive: 6 for Jan – Jun 2027. | count · integer |
| First run if activated | The earliest rule date after today (10 Dec 2026) at the chosen wall time, in UTC: 4 Jan 2027 08:00 UTC. Shown as a preview while the schedule is a draft; it is a planned run only when the state is Active. | date and time · UTC · calculated in this tab |
| Runs so far | Run-log entries for this schedule, whatever their outcome: 0 while it is a draft. A skipped run counts as a run; a draft has none. | count · integer · run log (△ proposed) |
| Channel | In-app notice is the only available channel. Email is listed as not available because no email service is configured. | choice · decision pending |
| Paused / ended | Paused = active schedule with runs suspended by a person; missed runs are not attempted later. Ended = the end date passed; no further runs. | status · △ proposed scheduler |
| Draft / pending / active | Draft = kept in this tab. Pending = submitted, no schedule ID. Active = schedule ID and owner read back. Only active schedules run. | status · △ proposed scheduler |
| Skipped | A run that delivered nothing because the report was stale or a source was missing. Counted separately from failed deliveries. | run outcome |
| Attempts | A delivery is tried at most 3 times, 15 minutes apart; then it stays Failed until a person retries. | count · decision pending |

#### Keyboard and focus

- Tab order: tiles → cadence → local time → timezone → channel → end date → Keep schedule draft → state tabs → run ledgers → actions.
- An invalid time (for example 9am) shows the error on the time field only; focus moves to the error summary, then to the field.
- Keeping the draft announces the kept message and updates the “Next runs” ledger; the ledger caption is re-read (“Next runs, first Monday, 09:00 Europe/Zurich”).
- Activate, pause, resume and end are buttons; each result is announced once and focus stays on the state title. Refusals use role=alert.
- Choosing “Email — not available” and keeping the draft puts the error “Email is not available. Choose In-app notice.” on Channel only. Cadence, timezone and channel are native selects: Escape closes the list without changing the value. No dialog on this screen.

#### Narrow widths (390 / 320)

- 390: form is one column; the run ledger scrolls inside “Next runs”; local time and UTC stay adjacent columns.
- 320: each run becomes a two-line item: local time on the first line, UTC on the second.
- 200% zoom: the timezone select uses the platform picker; buttons at least 44 px.

#### Reuse

- /reports · static builder panel — The wording “Schedule ‘first Monday, 09:00 Europe/Zurich’ saved as a draft. Delivery is planned — no emails will be sent.” — A real form, the UTC run list, and the pending / active / paused / skipped / ended states
- /reports lede — “Delivery and scheduling are previews until a messaging service exists.” — Kept as the rule: the schedule is a draft until a scheduler confirms it
- src/lib/m8/collaboration-drafts.ts · zonedToUtc(), TIMEZONES — Wall time → UTC conversion and the refusal of times that do not exist in a zone — Europe/Zurich added to the list; the review shows both local and UTC, as the invitation review already does
- LocalDraftCard, CommitPointSummary (prior boards) — Local draft and commit-point patterns — —

#### Notes

■ OBSERVED: /reports says delivery and scheduling are previews; the static panel shows a draft schedule sentence only. ○ PROPOSED: schedule form, run list and states. △ PROPOSED FIXTURE: SCH-0007 and all run outcomes. UTC conversions verified with node (CET UTC+1, CEST UTC+2 from 28 Mar 2027). Original 10 Investor/custom-reports (schedule field). Implementation child for the service action: #108.

### G08-S08 · Delivery history

- **Route:** `/reports/saved/RPT-0021/deliveries (proposed)`
- **Kind:** New screen
- **Issues:** #108 #104 #112
- **Lede:** One row for every attempt to deliver this report to one person. A delivery is called acknowledged only when the delivery service returned a receipt; pending, failed and revoked are shown as what they are.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S08.acknowledged` | Acknowledged | DLV-0104 · acknowledged with receipt RCP-0104 — Submitted 10 Dec 2026 10:45 UTC; the delivery service acknowledged at 10:46 UTC that the in-app notice for RPT-0021 v2 was placed in Tomás Weber’s inbox. An acknowledgement says the notice arrived; it does not say he has read the report. | Revoke this delivery → `G08-S09` |
| `G08-S08.pending` | Pending | DLV-0105 · pending · no acknowledgement yet — Submitted 10 Dec 2026 10:58 UTC, attempt 1 of 3. The delivery service has not answered. This row is not counted as delivered and the report page does not show Kenji Mori as notified. | Cancel delivery |
| `G08-S08.cancelrequested` | Cancel requested | DLV-0105 · cancellation requested · not yet confirmed — Requested 10 Dec 2026 11:09 UTC. Until the service confirms, the delivery may still be acknowledged, so the row still reads Pending and Kenji Mori may still receive the notice. | Check status |
| `G08-S08.cancelled` | Cancelled | DLV-0105 · cancelled before acknowledgement · CXL-0105 — The service confirmed the cancellation at 10 Dec 2026 11:10 UTC, before any notice was placed, so nothing reached Kenji Mori. The row now reads Failed · cancelled by sender, not Revoked, because there was never any access to withdraw. Totals become 3 acknowledged, 1 pending, 3 failed, 1 revoked = 8. | Check the audience → `G08-S06` |
| `G08-S08.failed` | Failed | DLV-0107 · failed · recipient cannot open the report — Leila Haddad’s membership of PRJ-014 expired on 9 Dec 2026 23:59 UTC, so the delivery was refused before any notice was placed (reason code: recipient_cannot_open). Nothing reached her. The report and the other deliveries are unaffected. | See who can open it → `G08-S06` |
| `G08-S08.nochannel` | Channel unavailable | DLV-0108 · failed · email is not configured — An email delivery to the finance-team list was requested. No email service exists, so the request was refused and nothing left GeFi (reason code: channel_not_configured). Retrying cannot succeed until a service is accepted. | Back to the report → `G08-S04` |
| `G08-S08.revoked` | Revoked | DLV-0102 · revoked · RVK-0102 — Acknowledged on 1 Dec 2026 (RCP-0102), then revoked by Ana Ribeiro on 9 Dec 2026 16:40 UTC; the service confirmed that RPT-0021 v1 no longer opens for Leila Haddad. A copy she downloaded before that time is outside GeFi’s control. | Check the audience → `G08-S06` |
| `G08-S08.empty` | Nothing delivered | This report has not been delivered to anyone — No delivery has been submitted for RPT-0021. This is different from deliveries that failed: there are no rows at all. | Check the audience → `G08-S06` |
| `G08-S08.unavailable` | History unavailable | Delivery history could not be read — The delivery service did not answer. This does not mean nothing was delivered, and it does not mean deliveries failed. No counts are shown. | Back to the report → `G08-S04` |
| `G08-S08.offline` | Offline | Offline · showing the history as last read · 10 Dec 2026 11:00 UTC — The rows are the last ones read and may be out of date: a pending delivery may have been acknowledged or have failed since. Revoke and Cancel are paused because nothing can be confirmed offline, and nothing is queued. | I am back online |
| `G08-S08.denied` | No permission | You cannot read delivery history for this report — Only the author and the workspace owner can see who a report was delivered to (reason code: report_owner_required). Recipient names are withheld. | Back to the report → `G08-S04` |
| `G08-S08.revokedconfirmed` | DLV-0104 revoked | DLV-0104 · revoked · RVK-0104 — Acknowledged on 10 Dec 2026 at 10:46 UTC (RCP-0104), then revoked at 11:08 UTC; the service confirmed that RPT-0021 v2 no longer opens for Tomás Weber. The receipt stays in the record. A copy he downloaded before 11:08 UTC is outside GeFi’s control. | Check the audience → `G08-S06` |

#### Chart → table

Deliveries of RPT-0021 by outcome and version (deliveries, Outcome). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Delivery | One attempt to place one report version in front of one recipient on one channel. ID DLV-nnnn. | record · △ proposed delivery service |
| Pending | Submitted; the delivery service has returned neither a receipt nor a failure. Never described as sent or delivered. | outcome |
| Acknowledged | The delivery service returned a receipt ID and time for this delivery. Means the notice was placed; does not mean it was read. | outcome · receipt RCP-nnnn · UTC time |
| Failed | The delivery service returned a failure code, or 3 attempts passed with no acknowledgement. Nothing reached the recipient through GeFi. | outcome · failure code |
| Revoked | An acknowledged delivery whose access was later withdrawn, confirmed with a revocation ID. Counted once, as revoked, not also as acknowledged. | outcome · RVK-nnnn |
| Totals | 3 acknowledged + 2 pending + 2 failed + 1 revoked = 8. By version: v1 = 2, v2 = 6. | count |
| Acknowledged share | Acknowledged ÷ all deliveries = 3 ÷ 8 = 37.5%. Shown as “Unavailable — no deliveries” when the denominator is 0. | % · 1 decimal |
| Attempt n of 3 | Automatic attempts 15 minutes apart (DLV-0106: 10:43, 10:58, then 11:13; DLV-0105: 10:58, then 11:13). After the third without acknowledgement the delivery becomes Failed · no acknowledgement. | count · integer |
| Cancel (pending delivery) | Stopping a delivery that was never acknowledged, confirmed with a cancellation ID (CXL-nnnn). Nothing reached the recipient, so it is listed as Failed · cancelled by sender and is not a revocation. | action · CXL-nnnn · △ proposed |
| Channel | In-app = a notice in the recipient’s GeFi inbox, the only available channel. Email = not available; a request for it fails with channel_not_configured. | label · decision pending |
| Submitted (UTC) | The instant the first attempt was handed to the delivery service. | date and time · UTC · minute precision |
| Reason codes | recipient_cannot_open = the recipient’s membership or role does not allow opening the version. channel_not_configured = the requested channel has no service. Shown after the plain reason. | code · delivery service (△ proposed) |

#### Keyboard and focus

- Tab order: tiles → search → Clear filter → ledger region → row actions (“Revoke DLV-0104”, “See who can open it: DLV-0107”) → chart view buttons “Chart” / “Exact values table” (aria-pressed) → state tabs → state action. Rows whose next action is “None” have no focus stop. Cancelling a pending delivery is the button “Cancel delivery” in the opened delivery, named with its ID (“Cancel delivery DLV-0105”).
- Outcome is text plus a shape-coded chip, never colour alone; the receipt or reason cell is read after the outcome.
- New outcomes arriving while the page is open are announced politely, for example “DLV-0105 acknowledged, receipt RCP-0105”; focus does not move.
- Opening Revoke moves focus to the revocation page heading; Back returns to the same row action.
- “Cancel delivery” keeps focus on the state panel: “Cancellation requested, not yet confirmed” is announced politely, then “DLV-0105 cancelled, CXL-0105”. Escape in the search field clears the filter; there is no dialog.

#### Narrow widths (390 / 320)

- 390: tiles wrap 3 × 2; the ledger scrolls sideways inside “Deliveries of RPT-0021”; Delivery and Outcome are the first two columns at this width.
- 320: each delivery is a card: ID and outcome as heading, then recipient, version, receipt or reason, action.
- 200% zoom: the six tiles become one column with Deliveries first; the chart is replaced by its exact values table (4 outcomes × 2 versions).

#### Reuse

- /reports/disclosure-lineage · heading “Disclosure revision lineage” — The honest delivery wording: “Requested recipient”, “Recorded destination”, “Not performed · no transmission or filing receipt”, state “Delivery backend unavailable” — A per-recipient ledger where a receipt, not a button press, creates the word acknowledged
- /reports · builder row “Delivery: Unavailable · local preview or JSON download only” — Stays the wording whenever no delivery service is connected — Replaced by this ledger only when the service can be read
- src/lib/m8/report-builder.ts · draftFile().audience.delivered = false — The local file always says it was delivered to nobody — Unchanged: local downloads never appear in this ledger
- ScrollableLedger (prior boards) — Named scrollable ledger region — —

#### Notes

■ OBSERVED: no delivery exists at eace4cf7; /reports/disclosure-lineage shows “Not performed · no transmission or filing receipt”. ○ PROPOSED: delivery ledger and outcomes. △ PROPOSED FIXTURE: DLV-0101 to DLV-0108, receipts, revocation and CXL-0105. Counts verified with node. Rows open their named state: DLV-0102 → G08-S09.already, DLV-0104 → G08-S09.review, DLV-0105 → .pending (cancel continues in .cancelrequested / .cancelled, with totals 3 + 1 + 3 + 1 = 8), DLV-0107 → .failed, DLV-0108 → .nochannel; a confirmed revocation of DLV-0104 lands on .revokedconfirmed (2 + 2 + 2 + 2 = 8, verified with node). Kenji Mori is a fictional name that already appears in the /reports static reference table and on /admin; his Report observer membership of PRJ-014 here is a proposed fixture. Implementation child for the service action: #108.

### G08-S09 · Revoke a delivery

- **Route:** `/reports/saved/RPT-0021/deliveries/DLV-0104/revoke (proposed)`
- **Kind:** New screen
- **Issues:** #108 #109 #95
- **Lede:** Stop one person from opening this report in GeFi. Review exactly what will change and what cannot be undone; the revocation counts only when the service confirms it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S09.review` | Review | Nothing has been revoked yet — You are reviewing the revocation of DLV-0104. Tomás Weber can open RPT-0021 v2 now. His project membership and his review packet are not affected. | Back to delivery history → `G08-S08` |
| `G08-S09.pending` | Requested | Revocation requested · not yet acknowledged — Submitted 10 Dec 2026 11:08 UTC. Until the service confirms, assume Tomás Weber can still open the report. The delivery row still reads Acknowledged. | Check status |
| `G08-S09.done` | Revoked · confirmed | Revoked · RVK-0104 — The service confirmed at 10 Dec 2026 11:08 UTC that RPT-0021 v2 no longer opens for Tomás Weber (revocation RVK-0104, recorded with your name and your reason). Delivery history now shows DLV-0104 as Revoked. A copy he may have downloaded before 11:08 UTC cannot be recalled. | Back to delivery history → `G08-S08` |
| `G08-S09.failed` | Not revoked | Revocation failed · he can still open the report — The service did not confirm (no response after 30 seconds). Nothing changed: Tomás Weber can still open RPT-0021 v2 and the row still reads Acknowledged. Your reason is kept. | Try again |
| `G08-S09.refused` | Refused | You cannot revoke this delivery — Only the author of the report or the workspace owner may revoke (reason code: report_owner_required). Nothing changed. | Back to delivery history → `G08-S08` |
| `G08-S09.already` | Already revoked | This delivery was already revoked — You opened the revocation of DLV-0102 (RPT-0021 v1, Leila Haddad). DLV-0102 was revoked on 9 Dec 2026 16:40 UTC (RVK-0102). There is nothing further to revoke, and no second record was created. | Back to delivery history → `G08-S08` |
| `G08-S09.offline` | Offline | You are offline · nothing was requested — A revocation cannot be requested offline, and nothing is queued for later, because a delayed revocation could surprise you. Your reason is kept in this tab. | I am back online |

#### Fields

| Field | Detail |
|---|---|
| reason | Reason (recorded with the revocation) · Enter a reason of at least 10 characters. · Delivered before the review assignment was confirmed; this reviewer is not assigned to the board review · ^.{10,}$ |
| confirm | Type the delivery ID to confirm · Type DLV-0104 exactly. · DLV-0104 · ^DLV-0104$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Revocation | Withdrawal of one recipient’s ability to open one report version in GeFi, with a revocation ID, actor, time and reason. | record · RVK-nnnn · △ proposed |
| Requested vs revoked | Requested = submitted, no confirmation; access must be assumed to continue. Revoked = the service confirmed access now refuses. | status |
| Current state · After revocation | Current state = the outcome of DLV-0104 in delivery history now (Acknowledged, so the recipient can open RPT-0021 v2). After revocation = what the service will refuse once it confirms. | status · delivery record |
| Reason | Free text of at least 10 characters, stored with the revocation and shown in the revocation record to the author and the workspace owner. | text · 10+ characters · revocation record |
| Confirmation timeout | A request with no response after 30 seconds is shown as not revoked; access is assumed to continue. | seconds · integer · △ proposed |
| Cannot be recalled | GeFi does not control files after download or print, and says so before and after revoking. | statement · decision on wording pending |
| Who may revoke | The report author and the workspace owner. | rule · decision pending (#95) |

#### Keyboard and focus

- Tab order: tiles → “What revoking changes” ledger → reason → confirmation field → Request revocation → state tabs → state action → actions.
- Request revocation is a normal button, not a hover or swipe action; Enter in the confirmation field submits.
- Errors: a wrong delivery ID shows “Type DLV-0104 exactly” on that field; focus moves to the summary, then the field. The reason is never cleared.
- Requested is announced politely; confirmed with the revocation ID; failed with role=alert and focus on “Try again”.
- There is no dialog on this screen; Back leaves without changing anything and returns focus to the row action in delivery history.

#### Narrow widths (390 / 320)

- 390: the before / after ledger scrolls inside its region; Item stays the first column.
- 320: each item is a card with Before and After on separate lines; the two fields and the button are full width, at least 44 px.
- 200% zoom: tiles become one column; the consequence “Cannot be recalled” stays above the form.

#### Reuse

- /collaboration · access conditions “Access revoked”, “Membership expired”, “No access to this project” — The plain refusal sentences from contextBlock() — A revocation that targets one delivery of one report version, with its own confirmation
- /reviews/record pattern (PR #665 under #98) — “Only a 2xx body naming the recorded event counts as recorded. Anything else is shown as unconfirmed, never as success.” The record is re-read after every response — Same rule applied to revocation: requested, confirmed, failed
- CommitPointSummary, RecoveryPanel (prior boards) — Before / after table and recovery actions — —

#### Notes

○ PROPOSED: revocation flow. △ PROPOSED FIXTURE: RVK-0104 and times. Cancelling a pending delivery (CXL-0105) is designed on G08-S08, because nothing was acknowledged and so nothing is revoked. ◆ MERGED precedent: /reviews/record treats only a confirming response as recorded (#98, PR #665). #108 lists “Revocation between metadata and byte retrieval” as still open; this screen is the user-facing half and needs that service behaviour. Implementation child for the service action: #108.

### G08-S10 · Projects and source-linked collaboration

- **Route:** `/collaboration`
- **Kind:** Reuse + new state
- **Issues:** #109 #95 #98
- **Lede:** See who is in the project, what is outstanding and which exact results the work is attached to. Membership, data permission and financial review are three separate things.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S10.active` | Active member | You are an active member of PRJ-014 — Members, recent analyses and outstanding work are shown for Atlas Runway Plan. The members listed are demo data; your own sign-in and grants are checked again before anything is submitted. | Invite a reviewer → `G08-S11` |
| `G08-S10.emptyproject` | Empty project | PRJ-011 SME credit models has nothing yet — No linked analyses, members or tasks exist in PRJ-011 yet. A run from another project cannot be attached here. | Back to PRJ-014 |
| `G08-S10.revoked` | Access revoked | Your access to PRJ-014 was revoked — Drafts for PRJ-014 cannot be reviewed or kept. Your text is kept in this tab; nothing was sent. Member and artifact previews are withheld. | How to come back → `G08-S14` |
| `G08-S10.expired` | Membership expired | Your membership of PRJ-014 has expired — Drafts for PRJ-014 cannot be reviewed or kept. Your text is kept in this tab; nothing was sent. Nothing you submitted earlier was withdrawn by the expiry. | How to come back → `G08-S14` |
| `G08-S10.noaccess` | No access | You do not have access to PRJ-014 — Drafts for PRJ-014 cannot be reviewed or kept. No member names, runs or reports are shown. | Back to reports → `G08-S01` |
| `G08-S10.offline` | Offline | Offline — You are offline, so access to PRJ-014 cannot be re-checked. Your text is kept in this tab; nothing was sent. Review again when you are back online. | I am back online |
| `G08-S10.stale` | Project changed | The project changed since this page loaded — Previews of members and results are withheld until the project is reloaded; your text is kept. Tomás Weber’s role changed at 10:15 UTC. Recheck current grants before any submission. | Reload project |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Members | People with an active membership of PRJ-014 today: 4. | count · membership records (fixture in product today) |
| Invitations open | Invitations that are pending or acknowledged and not yet answered, expired or revoked: 1 + 1 = 2 of 7. | count · G08-S11 |
| Assignments open | Assignments that are pending or acknowledged and not done or withdrawn: 2 of 5. | count · G08-S12 |
| Role | Report observer or Reviewer (invitable); Workspace owner and Analyst are existing fixture roles. | label · collaboration-drafts.ts ROLES |
| Discussion on RUN-2292 | Messages in the thread attached to RUN-2292, whatever their post status: 5 = 3 posted + 1 pending + 1 failed (G08-S13). | count · integer · G08-S13 |
| Report versions saved | Saved versions in PRJ-014: 6, belonging to 5 reports (G08-S03). | count · integer · G08-S03 |
| Overdue | Open assignments whose due date is before today, 10 Dec 2026: 0 (TSK-0051 is due 18 Dec 2026; TSK-0052 has no due date). | count · integer · G08-S12 |
| Result | Runway in full months and Dec 2028 closing cash of the run: RUN-2291 24+ months, +1,196,313; RUN-2292 19 months, −1,446,713. | months · USD whole dollars, signed · MDL-0007 v1.3 |
| Membership | Active with its end date or “no end date”, from the membership record. | status and date · membership record (#95) |
| Immutable reference | A run ID with its model and assumptions version. A discussion or task stays attached to that snapshot and is never moved to a newer one. | rule · /collaboration overview |

#### Keyboard and focus

- Tab order: project picker → tiles → state tabs → the four cards → members ledger → recent analyses ledger → actions.
- Changing project announces “Project changed to PRJ-011 SME credit models. Drafts for PRJ-014 stay with PRJ-014.” and moves focus to the overview heading.
- Blocked states (revoked, expired, no access) are announced once with role=status as in the source; the ledgers are removed from the tab order, not just hidden visually.
- The project picker is a native select: arrow keys change the project, Escape closes the list without changing it. “Back to PRJ-014” and “Reload project” keep focus on the state panel and announce the new title. No drawer or dialog.

#### Narrow widths (390 / 320)

- 390: tiles wrap; cards one column; the members ledger scrolls inside “Members of PRJ-014”.
- 320: members become cards with name and role as heading; run references wrap after the run ID.
- 200% zoom: the five tiles and four cards are one column each, “Project membership” first; both ledgers keep Member / Run as the first column and scroll inside their regions; nothing below 12 px.

#### Reuse

- /collaboration · h1 “Projects and source-linked collaboration” — The page, the project picker PRJ-014 / PRJ-011, the heading pattern “PRJ-014 · Atlas Runway Plan overview” — Counts of open invitations, assignments and messages that link to their ledgers
- src/components/m8/collaboration-project-overview.tsx — The three columns “Project membership”, “Data permission”, “Financial review”; “Recent analyses · immutable sample references”; “Outstanding work”; “Members · fixture scope”; the artifact examples inaccessible / deleted / superseded / upload failed / stale — They become entry cards; the lifecycle select “pending, accepted, declined, expired, revoked, failed” becomes real ledger states on the next screens
- src/lib/m8/collaboration-drafts.ts · contextBlock() — The exact offline, revoked, expired and no-access sentences — Unchanged; reused as this screen’s states
- BoundContextBar (prior boards) — Project and run context bar — —

#### Notes

◆ MERGED: /collaboration overview, resources and labelled state examples (#109 closed 6 Dec 2026 as accepted design; #464, #598). ■ OBSERVED: “This project picker and its members are fixtures … No control below grants access, sends an invitation or approves a financial result.” ○ PROPOSED: counts and links to submitted records. △ PROPOSED FIXTURE: Tomás Weber and Kenji Mori as active members, all counts. Original 37 Developer/collaboration: owners and collaborators, invitation action, team updates and discussion entry are carried.

### G08-S11 · Invitations

- **Route:** `/collaboration/invitations (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #109 #95
- **Lede:** Invite a workspace member into this project with a role and an expiry. Review it first; keeping a draft sends nothing. A submitted invitation is listed with what actually happened to it: pending, acknowledged, accepted, declined, expired, revoked or failed.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S11.editing` | Editing | Invitation editor · nothing sent — Your text is kept in this tab while you work, separately for each project. It survives moving between pages and reloading, and is cleared by Cancel or by closing the tab. | Review invitation draft |
| `G08-S11.pending` | Pending | INV-0033 submitted · no acknowledgement yet — Submitted 10 Dec 2026 11:12 UTC and read back as INV-0033. The delivery service has not acknowledged the notice, so Marta Okafor may not have received anything. No membership exists. | Check status |
| `G08-S11.review` | Review · not sent | Review invitation draft · not sent — Project PRJ-014 Atlas Runway Plan. Recipient marta.okafor@example.com. Role Reviewer: review packets for selected model runs; can comment; cannot change data, models or members. Sees assigned review packets and their source runs. Expires 2026-12-17 17:00 America/New_York = 17 Dec 2026 22:00 UTC. Membership does not confer data rights. | Submit invitation |
| `G08-S11.kept` | Draft kept | Unsubmitted invitation draft; no email, token or permission was created — The reviewed draft was copied into this browser session’s draft list. Refresh clears it. It is not in the invitations list because it was never submitted. | Submit invitation |
| `G08-S11.acknowledged` | Acknowledged | INV-0033 acknowledged · receipt RCP-I033 — The delivery service acknowledged the in-app notice at 10 Dec 2026 11:16 UTC. This means the invitation arrived. It is not accepted: Marta Okafor has no access until she accepts, and it expires on 17 Dec 2026 22:00 UTC. | Check for an answer |
| `G08-S11.accepted` | Accepted | Accepted · membership MEM-0047 — Marta Okafor accepted on 11 Dec 2026 07:30 UTC. The service created membership MEM-0047: Reviewer in PRJ-014. She can now open assigned review packets. She has no data rights and cannot approve her own work. | Assign a task → `G08-S12` |
| `G08-S11.failed` | Failed | INV-0034 failed · invitee is not in the workspace — j.lindqvist@example.com is not a member of Northwind Analytics, and invitations to people outside the organization are not available (reason code: invitee_not_in_workspace). Nothing was delivered and no token exists. The form keeps the address, role and expiry. | Edit and review again |
| `G08-S11.expired` | Expired | INV-0036 expired on 30 Nov 2026 23:59 UTC — The invitation was delivered but not answered in time. The link no longer works and no membership was created. An expired invitation is never reactivated; a new one gets a new ID. | Invite again |
| `G08-S11.revoked` | Revoked | INV-0037 revoked · RVK-I037 — Revoked by Ana Ribeiro on 5 Dec 2026 12:00 UTC before it was answered; the service confirmed the link now refuses. Omar Haidari sees “This invitation was withdrawn”. | Back to the project → `G08-S10` |
| `G08-S11.changed` | Changed after review | The recipient changed after review — The recipient changed from marta.okafor@example.com after review. Review again before keeping or submitting. Nothing was submitted. | Review again |
| `G08-S11.blocked` | Cannot invite | You cannot invite people to PRJ-014 — Your role does not allow invitations (reason code: project_owner_required), or your own membership is revoked or expired. Your text is kept in this tab; nothing was sent. | Back to the project → `G08-S10` |
| `G08-S11.offline` | Offline | Offline — Your text stays in this tab. Reviewing and submitting are paused because access cannot be re-checked. When you are back online: “Back online. Review again to continue; nothing was sent while offline.” | I am back online |
| `G08-S11.empty` | None yet | No invitations have been submitted for PRJ-014 — Nobody has been invited to this project yet. This is an empty list, not a failed read and not zero results of a search. | Start an invitation |
| `G08-S11.unavailable` | List unavailable | Invitations could not be read — The service did not answer. Whether invitations exist, or what happened to them, is unknown; no rows and no counts are shown. Your editor text is kept in this tab. | Try again |

#### Fields

| Field | Detail |
|---|---|
| email | Invitee email · Enter an email address in the form name@example.com. · marta.okafor@example.com · ^[^\s@]+@[^\s@]+\.[^\s@]+$ |
| role | Role · Choose Report observer or Reviewer. · Reviewer · ^(Report observer\|Reviewer)$ |
| date | Expiry date (YYYY-MM-DD) · Enter a real date as YYYY-MM-DD, after today and at most 90 days ahead. · 2026-12-17 · ^20\d{2}-(0[1-9]\|1[0-2])-(0[1-9]\|[12]\d\|3[01])$ |
| time | Expiry time (24-hour, HH:MM) · Enter a 24-hour expiry time such as 17:00. · 17:00 · ^([01]\d\|2[0-3]):[0-5]\d$ |
| tz | Timezone · Choose a timezone from the list. · America/New_York · ^(UTC\|America/New_York\|Europe/London\|Asia/Singapore)$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Expiry | Wall-clock date and time in the chosen timezone, converted to one UTC instant: 2026-12-17 17:00 America/New_York (UTC−5) = 17 Dec 2026 22:00 UTC. Must be in the future and at most 90 days ahead. | date and time · both shown · zonedToUtc() |
| Draft (local) | Reviewed text kept in this browser session. Not in the ledger, has no ID, sends nothing. | status · session storage |
| Pending | Submitted and read back with an INV ID; the delivery service has not acknowledged. | status |
| Acknowledged | The delivery service returned a receipt: the invitation arrived. No access exists yet. | status · receipt RCP-Innn |
| Accepted | The invitee accepted and the service created a membership ID. Only this state gives access. | status · membership MEM-nnnn |
| Declined / expired / revoked | Declined = invitee answered no. Expired = no answer before the expiry instant. Revoked = withdrawn by the inviter, confirmed by the service. | status |
| Failed | The service returned a failure code; nothing was delivered. invitee_not_in_workspace = the address does not belong to a member of Northwind Analytics. | status · failure code |
| Attempt n of 3 | Automatic delivery attempts 15 minutes apart: INV-0033 at 11:12, then 11:27, then 11:42 UTC. | count · integer |
| Evidence | The ID that proves the status: delivery receipt (RCP-Innn), answer (ANS-nnnn), membership (MEM-nnnn) or revocation (RVK-Innn). A status without its ID is not shown. | ID · service readback |
| Totals | 1 accepted + 1 acknowledged + 1 pending + 1 failed + 1 declined + 1 expired + 1 revoked = 7. Open = acknowledged + pending = 2. Editor states (editing, review, kept, changed) show the list as of 11:10 UTC, before INV-0033 was submitted: 1 + 1 + 0 + 1 + 1 + 1 + 1 = 6. | count |

#### Keyboard and focus

- Tab order: tiles → email → role → date → time → timezone → Review invitation draft → state tabs → search → ledger region → row actions.
- Field errors land on the field that is wrong, first invalid in on-screen order (email, role, date, time, timezone); focus goes there; other fields keep their values. An invitation error never appears on the task form.
- Review moves focus to the review heading “Review invitation draft · not sent”; “Back to editing” returns focus to the first field.
- Submit announces “INV-0033 submitted, no acknowledgement yet” politely; acknowledged and accepted are announced when read; failures use role=alert.
- Ledger rows state their next action as text; revoke, cancel and invite-again are buttons in the opened invitation, each named with the ID (“Revoke INV-0032”).
- Role and timezone are native selects: Escape closes the list without changing the value. Escape in the search field clears the filter. There is no dialog: review and submit happen in the page.

#### Narrow widths (390 / 320)

- 390: form is one column; date, time and timezone stack; the ledger scrolls inside “Invitations for PRJ-014” with Invitation and Status first.
- 320: each invitation is a card: ID and status as heading, then invitee, role, expiry in UTC, evidence, action.
- 200% zoom: tiles become two columns; the review panel shows local and UTC expiry on separate lines.

#### Reuse

- /collaboration · “Project collaboration drafts” · invitation editor — Fields “Invitee email”, role, expiry date, time, timezone; hints “The person this draft would invite. Do not paste secrets.”, “After Dec 1, 2026; at most 90 days.”, “The review shows the UTC instant too.”; buttons “Review invitation draft”, “Cancel invitation draft” — A “Submit invitation” step after review, and a ledger of submitted invitations
- Review panel “Review invitation draft · not sent” — Rows Project, Recipient, Role, Visibility, Expires, Expires (UTC), Timezone, Status; “Local review only. Nothing has been sent, requested or confirmed by a server.”; “Keep invitation draft · this session only”; “Back to editing” — The review becomes the commit point for submission
- src/lib/m8/collaboration-drafts.ts · invitationErrors(), keepRefusal() — Per-field messages; “The recipient changed from … after review. Review again before keeping.”; 90-day limit — The fixed fixture clock (Dec 1, 2026) is replaced by the current time when a service is connected
- collaboration-project-overview.tsx · “Invitation lifecycle example” select — pending, accepted, declined, expired, revoked, failed — Each becomes a ledger status with its own evidence column; “acknowledged” is added between pending and accepted
- LocalDraftCard (prior boards) — Local draft card — —

#### Notes

◆ MERGED: invitation editor, local review, keep-for-session and field-level errors (#109, #464). ■ OBSERVED in the #109 acceptance: review displays Reviewer scope and 2026-12-08 17:00 America/New_York = 22:00Z “before keeping an unsubmitted draft. No email/grant receipt.” ○ PROPOSED: submission and ledger. △ PROPOSED FIXTURE: INV-0031 to INV-0037, receipts, MEM-0047, all invitee names. UTC conversion verified with node. Original 37 Developer/collaboration: “Verify invitation delivery … recipient access and revoked membership end to end”. Implementation child for the service action: linked to #109 (closed as accepted design).

### G08-S12 · Assignments

- **Route:** `/collaboration/tasks (proposed; moved from /collaboration/assignments, which G05-S14 serves)`
- **Kind:** Reuse + new state
- **Issues:** #109 #98
- **Lede:** Turn a discussion about an exact run into a remediation task with an owner. A task stays attached to the run it was written about. Assigning a task is not a review decision and approves nothing.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S12.editing` | Editing | Task editor · nothing created — The task is bound to RUN-2292 and stays with that run. Nothing is created while you type. | Review task draft |
| `G08-S12.fielderror` | Field error | Remediation task is empty — Enter the remediation task: the concrete change a reviewer can check and close. Nothing was reviewed or created. Your discussion text is unchanged and the source run is still RUN-2292. | I entered the remediation |
| `G08-S12.review` | Review · not sent | Review task draft · not sent — Project PRJ-014. Source run RUN-2292 (MDL-0007 v1.3, ASM-0007 v4 + A-03 = 2%). Discussion: as written. Remediation: “State the source for first-month revenue of 180,000”. Assign to Tomás Weber, no due date. Local review only. No task, assignment or message has been created. | Submit assignment |
| `G08-S12.kept` | Draft kept | Unsubmitted task draft; no task, assignment or message was created — The reviewed draft is in this browser session’s draft list with its source run RUN-2292. Refresh clears it. Tomás Weber has not been told anything. | Submit assignment |
| `G08-S12.pending` | Pending | TSK-0052 submitted · no acknowledgement yet — Submitted 10 Dec 2026 11:18 UTC and read back as TSK-0052. Tomás Weber is not shown the task until the delivery service acknowledges. The project overview counts it as open, not as assigned. | Check status |
| `G08-S12.acknowledged` | Acknowledged | TSK-0052 acknowledged · receipt RCP-T052 — Acknowledged 10 Dec 2026 11:21 UTC: the task is in Tomás Weber’s list, attached to RUN-2292. It is open. Acknowledged means it arrived, not that work has started. | Open the discussion → `G08-S13` |
| `G08-S12.failed` | Failed | TSK-0053 not assigned · role cannot take tasks — Kenji Mori is a Report observer: selected reports only, read-only. The service refused the assignment (reason code: assignee_role_insufficient). No task reached him. The text and source run are kept. | Reassign |
| `G08-S12.runchanged` | Source changed | The source run is no longer available — RUN-2292 is no longer available in PRJ-014, so the draft you reviewed has no source run. The task was not reattached to another run; it never is without your review. Nothing was submitted. | Review again |
| `G08-S12.done` | Done | TSK-0049 done · closure CLS-0049 — Priya Nair marked it ready on 4 Dec 2026; Tomás Weber, who did not do the work, closed it the same day (CLS-0049). Closing a task records that the change was checked. It is not an approval of RUN-2291. | Write a new task |
| `G08-S12.withdrawn` | Withdrawn | TSK-0050 withdrawn · source superseded — The task was written about RUN-2270 on ASM-0007 v3. When v4 replaced v3, Ana Ribeiro withdrew it (WDR-0050) instead of moving it to a new run. The original text stays readable. | Write a new task |
| `G08-S12.offline` | Offline | Offline — Your text stays in this tab. Reviewing and submitting are paused because access cannot be re-checked. Nothing was sent while offline. | I am back online |
| `G08-S12.denied` | Cannot assign | You cannot assign tasks in PRJ-014 — The service refused the assignment (reason code: task_assign_permission_required): Report observers can read selected reports and cannot create or assign tasks. No task was created. Your discussion and remediation text are kept in this tab. | Back to the project → `G08-S10` |
| `G08-S12.empty` | None yet | No assignments in PRJ-014 — Nobody has submitted a task in this project. This is an empty list, not a failed read: 0 open, 0 overdue. | Write a task |
| `G08-S12.unavailable` | List unavailable | Assignments could not be read — The service did not answer. Whether tasks exist, and which are open or overdue, is unknown; no rows and no counts are shown. Your draft is kept in this tab. | Try again |

#### Fields

| Field | Detail |
|---|---|
| run | Source run · Choose a source run from this project. · RUN-2292 · ^RUN-229[12]$ |
| comment | Discussion text · Enter the discussion about RUN-2292, in at least 10 characters. · First-month revenue of 180,000 has no stated source in ASM-0007 v4, and the downside case depends on it. · ^.{10,}$ |
| rem | Remediation task · Enter the remediation task: the concrete change a reviewer can check and close. · State the source for first-month revenue of 180,000 · ^.{10,}$ |
| who | Assign to · Choose a member of PRJ-014 who can take tasks. · Tomás Weber · ^(Priya Nair\|Tomás Weber\|Ana Ribeiro)$ |
| due | Due date (YYYY-MM-DD, optional) · Enter a real date as YYYY-MM-DD, such as 2026-12-18, or leave empty. ·  · ^(20\d{2}-(0[1-9]\|1[0-2])-(0[1-9]\|[12]\d\|3[01]))?$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Assignment | A remediation task with one assignee, bound to one project and one exact run (run ID + model version + assumptions version). | record · TSK-nnnn · △ proposed |
| Remediation task | “The concrete change a reviewer can check and close.” Required; at least 10 characters in this design. | text · collaboration-drafts.ts taskErrors() |
| Pending / acknowledged | Pending = submitted and read back, not yet acknowledged by the delivery service. Acknowledged = receipt returned; the task is in the assignee’s list. | status |
| Done | Marked ready by the assignee and closed by a different person, with a closure ID. Not a review decision. | status · CLS-nnnn |
| Withdrawn | Taken back by the person who assigned it, with a withdrawal ID. The text stays readable. | status · WDR-nnnn |
| Totals | 1 acknowledged + 1 pending + 1 failed + 1 done + 1 withdrawn = 5. Open = acknowledged + pending = 2 (TSK-0051, TSK-0052). Editor states (editing, field error, review, kept, source changed) show the list as of 11:15 UTC, before TSK-0052 was submitted: 1 + 0 + 1 + 1 + 1 = 4. | count · integer |
| Failed | The service returned a failure code and no task reached the assignee. assignee_role_insufficient = the assignee’s role cannot take tasks. | status · failure code |
| Attempt n of 3 | Automatic delivery attempts 15 minutes apart: TSK-0052 at 11:18, then 11:33, then 11:48 UTC. | count · integer |
| Source | The run the task was written about, with its assumptions version. Fixed at submission; never moved to a newer run. | run ID · assumptions version |
| Evidence | The ID that proves the status: delivery receipt (RCP-Tnnn), closure (CLS-nnnn) or withdrawal (WDR-nnnn). | ID · service readback |
| Due date | Optional. Display only; a passed date shows “Overdue · n days” and blocks nothing. Overdue today: 0. | date · decision pending |

#### Keyboard and focus

- Tab order: tiles → source run → discussion → remediation → assign to → due date → Review → state tabs → search → ledger → row actions.
- Clear Remediation task and review: the error summary lists one error; focus moves to Remediation task; aria-invalid is set on that field only; Discussion keeps its text and is not marked invalid.
- The inverse case marks Discussion only. Errors in the invitation form are never shown here.
- Review moves focus to “Review task draft · not sent”; “Back to editing” returns focus to the field last edited.
- Submit, acknowledged, failed and withdrawn are each announced once; failures use role=alert.
- Source run and Assign to are native selects: Escape closes the list without changing the value. Escape in the search field clears the filter. There is no dialog.

#### Narrow widths (390 / 320)

- 390: form one column; text areas grow with content; the ledger scrolls inside “Assignments in PRJ-014” with Task and Status first.
- 320: each assignment is a card: ID, status, then source run on its own line so the run ID is never truncated.
- 200% zoom: the review panel stacks label above value.

#### Reuse

- /collaboration · task editor — Fields source run, “Discussion text” (“What you found in this exact run.”), “Remediation task” (“The concrete change a reviewer can check and close.”); buttons “Review source-linked task draft”, “Cancel task draft” — Assignee and optional due date; a “Submit assignment” step; the ledger
- Review panel “Review task draft · not sent” — Rows Project, Source run, Discussion, Remediation, Status; “Local review only. No task, assignment or message has been created.”; “Keep task draft · this session only” — The review becomes the commit point for submission
- src/lib/m8/collaboration-drafts.ts · taskErrors(), TASK_ORDER, keepRefusal() — Localized errors per field, first-invalid focus order (source run, discussion, remediation), refusal to reattach a task to another run — Unchanged; they are the acceptance case from #109
- /reviews/record (#98) — Findings, remediation and decisions by assigned, independent reviewers — Linked, never duplicated: a task here does not resolve a finding there
- LocalDraftCard, RecoveryPanel (prior boards) — Draft and recovery patterns — —

#### Notes

◆ MERGED: task editor, localized field errors, source-run binding and keep-for-session (#109: “Localized error/inverse/isolation, project-switch and Back/reload recovery were actually exercised”). ■ OBSERVED in the #109 prompt: the earlier component assigned the shared error to Discussion. ○ PROPOSED: assignee, due date, submission and ledger. △ PROPOSED FIXTURE: TSK-0049 to TSK-0053 and all receipts. TSK-0053 (Kenji Mori, Report observer) is kept as the service-side role refusal: the form’s “Assign to” list correctly excludes him, so such a request reaches the service only another way, for example when his role changed between review and submit or through an integration; the service must refuse it either way. Implementation child for the service action: linked to #109 (closed as accepted design).

### G08-S13 · Discussion on RUN-2292

- **Route:** `/collaboration/discussions/RUN-2292 (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #109 #98 #108
- **Lede:** A conversation attached to one exact result. Each message shows whether it was actually posted. Messages are conversation, not audit records and not review decisions.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S13.draft` | Draft · local | Draft kept in this tab — Your message is saved in this tab while you type and is tied to PRJ-014 and RUN-2292. Nobody else can see it. | Post message |
| `G08-S13.pending` | Pending | MSG-0204 submitted · not yet posted — Submitted 10 Dec 2026 11:21 UTC. Other members do not see it until the service acknowledges. It is shown to you with “Pending · not yet posted” and a dashed outline, in its place in the thread. | Check status |
| `G08-S13.posted` | Posted | MSG-0204 posted · ACK-0204 — Acknowledged at 10 Dec 2026 11:22 UTC: the message is stored and visible to members who can open RUN-2292. From now on it is append-only; a correction is a new message that cites it. Posting notified nobody. | Create a task from this → `G08-S12` |
| `G08-S13.sent` | Post requested | MSG-0206 submitted · not yet posted — Your message was submitted at 10 Dec 2026 11:30 UTC and read back as MSG-0206. Other members do not see it until the service acknowledges. It is shown to you as “Pending · not yet posted”, in its place in the thread. |  |
| `G08-S13.failed` | Failed | MSG-0205 not posted · attachment upload failed — Upload failure: no attachment was uploaded or linked. The message text stays in the editor. It has no acknowledgement. Other members see nothing. | Back to the editor |
| `G08-S13.offline` | Offline | Offline · message kept, not posted — You pressed Post while offline. The message is kept in this tab with RUN-2292 and marked “Not posted · offline”. Nothing was queued to post by itself. When you are back online: “Back online. Review again to continue; nothing was sent while offline.” | I am back online |
| `G08-S13.denied` | Cannot post | You can read this discussion but not post — Report observers can read discussions on reports shared with them and cannot post (reason code: comment_permission_required). Your text is kept in this tab; nothing was sent. | Back to the project → `G08-S10` |
| `G08-S13.revoked` | Access revoked | Your access to PRJ-014 was revoked — The thread is withheld. A message you wrote but had not posted is kept in this tab; nothing was sent. Messages you posted earlier remain in the project under your name. | How to come back → `G08-S14` |
| `G08-S13.superseded` | Result superseded | A newer run exists · this discussion stays on RUN-2292 — RUN-2305 was run on ASM-0007 v5. This thread remains attached to RUN-2292 on v4 and is not moved. New messages here still refer to the older result and say so. | Keep discussing RUN-2292 |
| `G08-S13.empty` | No messages | No discussion on this run yet — Nobody has posted about RUN-2292. This is an empty thread, not a loading failure. | Start writing |
| `G08-S13.unavailable` | Thread unavailable | Messages could not be read — The discussion service did not answer. Whether there are messages is unknown. Your draft is kept in this tab. | Back to the report → `G08-S04` |

#### Fields

| Field | Detail |
|---|---|
| msg | Message · Enter a message of at least 2 characters. · Sensitivity row added in my local run; I will share figures once it is saved as an authorized run. · ^[\s\S]{2,}$ |
| ref | Refers to · Choose what this message is about. · RUN-2292 · this run · ^.+$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Message | Text by one member, attached to one exact object: a run, a task or a report version. | record · MSG-nnnn · △ proposed |
| Pending · not yet posted | Submitted; no acknowledgement. Visible only to the author. | status |
| Posted | The service acknowledged storage (ACK ID and time). Visible to members who can open the object. Does not mean anyone has read it. | status · ACK-nnnn |
| Failed | The service returned a failure code; the text stays in the editor. | status · failure code |
| Totals | 3 posted + 1 pending + 1 failed = 5 messages. Local drafts are not counted. After the draft is submitted as MSG-0206 (state “Post requested”): 3 posted + 2 pending + 1 failed = 6. | count · integer |
| Linked tasks | Tasks whose ID is cited by a message in this thread: TSK-0051 (MSG-0202) and TSK-0052 (MSG-0204) = 2. | count · integer · G08-S12 |
| Written (UTC) | When the author submitted the message. The acknowledgement time is in the Evidence cell. | date and time · UTC · minute precision |
| Attempt n of 3 | Automatic post attempts 15 minutes apart: MSG-0204 at 11:21, then 11:36, then 11:51 UTC. | count · integer |
| Conversation vs audit | Messages can be corrected by a new message. Audit events (who decided what, when) are immutable and live in the activity feed and the review record, not here. | rule · #109, #112 |
| Result under discussion | RUN-2292: runway 19 months, first shortfall Aug 2028 (−258,662), Dec 2028 closing cash −1,446,713. | months · USD · MDL-0007 v1.3 |

#### Keyboard and focus

- Tab order: tiles → messages ledger (a list in time order, focusable region; each message is a list item read as “Tomás Weber, 9 Dec 15:02, posted: …”) → message field → refers to → Post message → state tabs → actions.
- Enter in the message field adds a line; Ctrl+Enter or the Post button submits. This is stated under the field.
- After Post, focus stays in the message field; a polite status says “Submitted, not yet posted”, then “Posted” when acknowledged. Failures use role=alert and name the message.
- A pending or failed message has its status as text in the Status cell, not only an outline.
- New messages from others are announced as a count (“1 new message”) without moving focus.
- “Refers to” is a native select: Escape closes the list without changing the value. Escape in the message field does nothing, so text is never lost; there is no dialog.

#### Narrow widths (390 / 320)

- 390: the ledger becomes a message list: author and time on one line, text below, status under the text; it scrolls inside “Messages on RUN-2292”.
- 320: the composer stays at the end of the page (not fixed), full width, button at least 44 px.
- 200% zoom: the run identity in the context bar wraps with the run ID first; nothing below 12 px.

#### Reuse

- /collaboration · “Discussion text” field of the task editor — The rule that a discussion is written about an exact source run, with the hint “What you found in this exact run.” — A thread per run with a per-message post status
- collaboration-project-overview.tsx · activity note — “No server activity, delivery receipt, read/unread status or immutable audit event is supplied.” “Mentions and attachment names typed into a draft do not notify anyone, upload a file or grant rights. No end-to-end encryption or zero-retention guarantee is claimed.” Upload-failed example text — Kept as the form hint and the failed state; read/unread is not designed
- Superseded-version example — “An existing discussion remains on MDL-0007 v1.3 … Inspect its original packet instead of reassigning it.” — The superseded state on a run
- /reviews · link pattern /reviews?model=MDL-0007&source=demo&run=RUN-2292 — Opening the exact run packet from a collaboration reference — Linked from the thread header
- RunIdentityBar (prior boards) — Run identity bar — —

#### Notes

◆ MERGED: source-run binding of discussion text and the labelled upload-failed, superseded and offline examples (#109). ■ OBSERVED: no discussion storage or delivery exists. ○ PROPOSED: thread, post status and states. △ PROPOSED FIXTURE: MSG-0201 to MSG-0205, ACK IDs, RUN-2305. Original 37 Developer/collaboration: team updates and discussion composer entry. Implementation child for the service action: linked to #109 (closed as accepted design).

### G08-S14 · Pick up where you left off

- **Route:** `/collaboration/return?from=MSG-0204 (proposed)`
- **Kind:** New screen
- **Issues:** #109 #95 #96 #108 #101
- **Lede:** You came back through a link in a notice, after signing in again, or after something failed. This page lists what was kept in this tab, what was actually submitted, and the next step available to you.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G08-S14.returned` | Returned | Welcome back · your place was kept — You are signed in to Northwind Analytics and your membership of PRJ-014 is current. The link brought you to the discussion on RUN-2292. Drafts kept in this tab and the items you submitted are listed with the status the service reports now. | Continue in the discussion → `G08-S13` |
| `G08-S14.signedout` | Session ended | You were signed out · sign in to continue — Your session ended after you opened the link. The destination (PRJ-014, RUN-2292) is remembered for this tab. Drafts in this tab are still here; nothing was submitted while you were signed out. | I signed in |
| `G08-S14.expiredlink` | Invitation expired | This invitation has expired — You opened the invitation link for PRJ-014 as Marta Okafor. INV-0033 expired on 17 Dec 2026 22:00 UTC (17:00 America/New_York) without an answer. It cannot be accepted and no project content is shown. No membership was created. | Back to reports → `G08-S01` |
| `G08-S14.revoked` | Invitation withdrawn | This invitation was withdrawn — You opened the invitation link for PRJ-014 as Omar Haidari. Ana Ribeiro withdrew invitation INV-0037 on 5 Dec 2026 12:00 UTC, before you answered. Nothing about the project is shown. This is not an error on your side. | Back to reports → `G08-S01` |
| `G08-S14.membershipended` | Membership ended | Your membership of PRJ-014 has ended — The link is valid, but your membership expired on 30 Nov 2026 23:59 UTC. Drafts typed in this tab are kept for you to copy; they cannot be submitted. Items you submitted earlier remain in the project. | See the project state → `G08-S10` |
| `G08-S14.projectchanged` | Different project | You are in PRJ-011, the link is for PRJ-014 — This draft was reviewed for PRJ-014; the selected project is now PRJ-011. It was not attached to PRJ-011. Drafts stay with the project they were written for. | Switch to PRJ-014 |
| `G08-S14.missing` | Target missing | The item this link points to no longer exists — RUN-2292 can no longer be read. The discussion and tasks attached to it remain as historical references; no other run was substituted and your drafts were not moved. | Open the project → `G08-S10` |
| `G08-S14.unknownstatus` | Reply lost | We do not know yet whether MSG-0204 was posted — You submitted the message and the connection dropped before the service answered. It may or may not have been stored. It is shown as “Unconfirmed” — never as posted — until the thread is read again. | Check the thread → `G08-S13` |
| `G08-S14.offline` | Offline | Offline · showing what is in this tab only — Service items are hidden because their status cannot be read. Local drafts are listed. Nothing is submitted while offline and nothing is queued. | I am back online |
| `G08-S14.nothing` | Nothing kept | There is nothing to pick up — This tab holds no drafts for PRJ-014 and you have no pending items. Drafts are kept per browser tab; a draft written in another tab or on another device is not here. | Open the project → `G08-S10` |
| `G08-S14.accessrevoked` | Access revoked | Your access to PRJ-014 was revoked — The link is valid, but your membership of PRJ-014 was revoked. Project content is withheld. Drafts typed in this tab are kept for you to copy; they cannot be submitted. Items you submitted earlier remain in the project under your name. | Back to reports → `G08-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Kept in this tab | Rows whose “Where it lives” is This tab: 1 message draft + 1 task draft + 1 schedule draft = 3. Collaboration editor text is in the tab’s session storage, per project; it survives navigation and reload and is cleared by Cancel or by closing the tab. | count · integer · STORAGE_KEY gefi.collaboration.editor.v1 |
| Submitted items | Rows whose “Where it lives” is Service: MSG-0204, TSK-0051, DLV-0106, RPT-0021 v2 = 4. Each shows the status the service reports now; 3 local + 4 service = 7 rows. | count · integer · service readback |
| Needs your action | Service items whose next step is yours: TSK-0051, assigned to you and open = 1. The 2 pending items (MSG-0204, DLV-0106) wait on the service, not on you; local drafts are optional. | count · integer |
| Unconfirmed | A submission whose response was lost. Neither pending nor posted until the record is read again. | status · precedent: /reviews/record (PR #665) |
| Return destination | Project ID + object ID (run, report version, task) carried in the link and checked against your current grants before anything is shown. | route parameter · #95 / #101 |

#### Keyboard and focus

- On arrival focus lands on the page heading; the state title is announced once (role=status; role=alert for expired, withdrawn, membership ended and missing).
- Tab order: tiles → state tabs → ledger region → row actions named with their item (“Open draft: message on RUN-2292”).
- After sign-in the user returns to this page, focus on the heading, with “Signed in. Your place was kept.” announced.
- No timers move the user on automatically; every continuation is a button.
- Expired and withdrawn invitation links show one button, “Back to reports”; focus lands on the heading and the button is the next focus stop. No drawer or dialog; Escape has no action.

#### Narrow widths (390 / 320)

- 390: tiles wrap; the ledger scrolls inside “Your work in PRJ-014” with Item and State first.
- 320: each item is a card with its state as the second line and one full-width action, at least 44 px.
- 200% zoom: the state text wraps; actions stay below the text, never beside it.

#### Reuse

- /collaboration · restored-text notice — “Unsaved text for your projects was restored from this tab.” and the per-project session storage — A single re-entry page that lists drafts and submitted items together with their true status
- src/lib/m8/collaboration-drafts.ts · keepRefusal(), contextBlock() — “This draft was reviewed for PRJ-014; the selected project is now PRJ-011. It was not attached to PRJ-011.” and the revoked / expired / offline sentences — Applied on return from a link, not only inside the editor
- /reports · “Reopen a downloaded report” (report-reopen.tsx) — Checking a downloaded local report against its own inputs: “Reproduced: … matches its own inputs”; “This is a consistency check of the file, not a review or verification.” — Offered as the recovery when a local run or report is gone
- /workspace/access (G01) — Organization sign-in and current grants — Return keeps the destination across sign-in
- RecoveryPanel, LocalDraftCard (prior boards) — Recovery and draft patterns — —

#### Notes

Screen-level actions are omitted so that an expired or withdrawn invitation link shows exactly one button, “Back to reports”, which opens G08-S01.noproject (no PRJ-014 content); every other continuation is a row action or the state button. ◆ MERGED: per-project session drafts, restore notice, project-switch refusal and offline recovery (#109: “offline keep refused, text/run retained, reconnect requires fresh review”). ■ OBSERVED 10 Dec 2026: /workspace/access asks users to sign in through their organization but offers no entry action (G01 repairs that). ○ PROPOSED: re-entry page. △ PROPOSED FIXTURE: all items and statuses. Screen reader and signed-in tenant paths were not validated. Implementation child for the service action: linked to #109 (closed as accepted design).

## Dependencies

- A report record service (#108, open): save a report with title, purpose, template, pinned source versions, reporting period, methodology, labels, author and an immutable version number, and read it back by ID. At eace4cf7 the builder on /reports states “Authorized report version: Unavailable in this local builder”; every saved report on this board is a proposed fixture until that readback exists.
- Pinned sources must be durable. A browser-local run (LOCAL-RUN-88b1fd41) is cleared on reload and cannot be pinned in a saved report; a saved report may cite only runs the service can read back (designed here with the demo fixtures RUN-2291 and RUN-2292). Saving a browser-local result as an authorized run is the G02 run-persistence contract, not this board.
- A template record: template ID, version, owner, required source kinds, section list, default audience and methodology text. The three templates in src/lib/m8/report-builder.ts (Model evidence report, Portfolio scenario report, Scenario comparison report) are code constants; a workspace-saved template needs persistence and an owner.
- A permission projection for report audiences: for each visibility (Private, Named recipients, Workspace) and each recipient, the service returns what that person can currently open, with grant ID and expiry. The builder today only “Records the intended recipients. They receive no access or delivery.”
- A schedule record and a scheduler: cadence, wall-clock time, IANA timezone, next run instant in UTC, owner, and a run log with one entry per attempt. /reports states “Delivery and scheduling are previews until a messaging service exists.”
- A delivery service with one receipt per recipient per report version: delivery ID, channel, submitted time, acknowledgement ID and time, or failure code. Without an acknowledgement ID no screen on this board uses the words sent, delivered or shared. /admin shows “Notifications: In-app only · email planned”; no email service exists and the in-app channel is the only one designed as available.
- Implementation ownership (convention on #94: Coordinator owns issue mapping, Design owns artboard and state IDs): the service actions on G08-S02 to G08-S09 (save, template, audience, schedule, delivery, revocation) need narrow implementation children linked to #108; those on G08-S11 to G08-S14 (invitation, assignment, discussion, return) link to #109, which is closed as accepted design; review state stays with #98 and identity / grants with #95.
- A revocation record: who revoked, when, which delivery or grant, the acknowledgement that access now refuses, and the plain statement that copies already downloaded cannot be recalled.
- Invitation, assignment and discussion write contracts (#109 closed as design; no service): submit, readback by ID, delivery acknowledgement, accept / decline, expiry, revocation, and per-message post acknowledgement. src/lib/m8/collaboration-drafts.ts is explicit that nothing there “sends an invitation, creates a task or checks real grants”.
- Current identity and project grants from the authorized project picker on /workspace/access (#95, G01). The project picker inside /collaboration is a labelled fixture; a submit action must check the real grant, not the fixture.
- Review state shown on a report is read from the review record (#98, /reviews/record). A report never upgrades a local review draft to a decision, and a discussion or assignment is not an approval.
- Nothing on this board requires, advertises or routes through FZKML or federation. Reports, invitations, assignments and discussion work on ordinary workspace access.

## Unresolved decisions

- Delivery channels (owner: GeFi product owner). Decide whether report delivery and invitations go by in-app notice only or also by email, the retry limit (designed: 3 attempts) and how long receipts are kept (designed: for the life of the report). Blocks G08-S07, G08-S08 and G08-S11 email rows. Until decided, email shows “Not available — no email service is configured” and only in-app delivery is offered.
- Public links and recipients outside the organization (owner: GeFi product owner with legal / privacy). The builder lists “Public link” as not available. Decide whether a report may ever leave the workspace, with what redaction and expiry. Blocks any external audience. Until decided the audience choices are Private, Named recipients (workspace members only) and Workspace.
- Who may save, schedule and revoke (owner: workspace owner role model, #95). Designed: the author and the workspace owner may save versions and revoke; only the workspace owner may start a schedule. Confirm before build; it blocks the denied states on G08-S03, G08-S07 and G08-S09.
- Stale rule (owner: finance methodology owner). Designed: a saved report becomes Stale when any pinned source gets a newer version, and scheduled runs skip a stale or missing-source report instead of regenerating silently. Confirm whether a schedule may regenerate on the newest versions automatically; designed answer is no.
- Revocation reach (owner: GeFi product owner with legal / privacy). Revocation stops further opening of the report in the product. Decide what, if anything, is promised about copies already downloaded or printed; designed wording promises nothing beyond the product.
- Risk report library (Original 27 Investor/risk): define severity, freshness, methodology and filters for portfolio-level exposure before a risk library is populated (owner: finance methodology owner). This board keeps the existing rule that figures with different horizon or confidence are shown apart and never summed, and designs no risk library. Designed now: one entry path only — “Export risk figures” on G04-S07 saves a report of type Portfolio risk (G08-S03.riskexport, RPT-0024) carrying period, source valuation, method, observation counts, generated time and freshness; the Saved reports type filter “Portfolio risk” (G08-S03.risk) and its empty state (G08-S03.riskempty). Severity, confidence and value-at-risk stay unshown until this decision and G04 decision 6 (risk method, horizon, confidence) are made. The action itself is drawn on the G04 board (G04-S07 actions) and must target G08-S03.riskexport.
- Market sentiment, macro indicators and alerts (Original 24 Investor/reports): these need a separately defined, dated input source (owner: GeFi product owner). Not designed; the template list shows them as “Not available — no dated input source”.
- Compliance report library (Original 09 Investor/compliance): define jurisdiction, requirement, owner and next due date before any compliance library or status exists (owner: legal / compliance; designed in G06 as requirements due inside standards). This board offers the review-evidence template only and shows no blanket compliance status.
- Collaboration roles (owner: workspace owner role model, #95). The source defines two invitation roles, Report observer and Reviewer. Decide whether an Analyst (edit) role can be invited and whether a reviewer may be outside the organization. Until decided the invitation form offers the two existing roles for workspace members.
- Discussion storage and retention (owner: GeFi product owner with legal / privacy). Decide retention period, edit / delete rules and whether mentions notify. Designed: messages are editable until acknowledged, then append-only; mentions notify nobody until a delivery contract exists; no end-to-end encryption or zero-retention claim is made.
- Assignment due dates and notifications (owner: workspace owner). The overview on /collaboration says “No budget, due date, member assignment or notification is inferred.” Designed: an optional due date, shown as display only; overdue blocks nothing.
- Comparison rounding (owner: model owner with #99 / #108; recorded on G02). The public model page and guides publish RUN-2292 minus RUN-2291 as −2,643,026 (the two whole-dollar closings subtracted); src/lib/m8/report-comparison.ts subtracts unrounded values and gives −2,643,025, and the same method gives +518,997 for the 3% run against RUN-2292 (rounded closings differ by 518,998). This board shows −2,643,026 for the published demo pair and +518,997 for the local run, each with its method in the definitions. Blocks the final wording of the difference on G08-S02 and G08-S04 until one method is chosen.
- Row and state targets (owner: Design; prototype scope, not a product decision). Rows, cards and state buttons now open the named outcome: Saved reports opens RPT-0021 v2 (ready), v1 (superseded), RPT-0023 (generating), RPT-0019 (stale) and RPT-0020 (builder, blocked); delivery rows open DLV-0102 (Revoke, already revoked), DLV-0104 (Revoke), DLV-0105, DLV-0107 and DLV-0108; invitation and assignment rows open their own states; template cards open the builder in the Model evidence or Blocked state; a confirmed revocation returns to Delivery history with DLV-0104 shown as revoked (G08-S08.revokedconfirmed); an expired or withdrawn invitation link returns to Reports in the no-project state (G08-S01.noproject). Still open in the prototype: RPT-0022 has no drawn detail (its row reads “Ready to open” without a button); DLV-0101, DLV-0103, DLV-0106, INV-0031, INV-0032 and TSK-0051 have no state of their own. Extra ledgers (tables) and forms are not state-controlled by the engine, so the builder’s run ledgers and form stay visible under its provider-adoption states, the Inputs, Version history and Contents ledgers stay visible under G08-S04.noperm / .revoked, and the revocation form stays visible under G08-S09.already. Screen actions are not state-controlled either, so G08-S01.noaccess and .noproject still show the four Reports actions. In the build each of these is hidden by the state; every Ready row opens its own report.

## Acceptance evidence

- Open /reports with RUN-2292 selected → the result reads “Runway 19 months · first shortfall Aug 2028 (−258,662) · Dec 2028 closing cash −1,446,713” with MDL-0007 v1.3, ASM-0007 v4 and RUN-2292 visible before any chart.
- Build “Scenario comparison report” for RUN-2291 against RUN-2292 → preview shows closing-cash difference “RUN-2292 minus RUN-2291 = −2,643,026 USD”; Download preview (JSON) and Print local preview stay available and labelled local; “Save report” is a separate action whose success appears only with report ID RPT-0021, version and saved time read back.
- Try to save a report that cites LOCAL-RUN-88b1fd41 → refused with “This run exists only in this tab and cannot be pinned”; the 3% result (20 months, Sep 2028 −179,205, −927,715) stays downloadable as local JSON.
- Saved reports list with the six proposed versions of five reports → tiles read Ready 2, Generating 1, Stale 1, Failed 1, Superseded 1 (total 6); only Ready rows offer “Open”; the Generating row reads “Not downloadable yet”.
- Audience preview for RPT-0021 v2, Named recipients → table lists 4 recipients: 3 can open now, 1 cannot (Leila Haddad, membership expired 9 Dec 2026); the Public link row reads “Not available”.
- Schedule “First Monday, 09:00 Europe/Zurich” → next four runs read 4 Jan 2027 08:00 UTC, 1 Feb 2027 08:00 UTC, 1 Mar 2027 08:00 UTC, 5 Apr 2027 07:00 UTC; keeping it locally shows “Draft schedule · not active” and no run is claimed.
- Delivery history for RPT-0021 → 8 deliveries = 3 acknowledged + 2 pending + 2 failed + 1 revoked; only the 3 acknowledged rows show a receipt ID and acknowledged time; no pending or failed row uses the word sent.
- Revoke DLV-0104 → “Revocation requested · not yet acknowledged” until confirmation RVK-0104 is read back; a failed revocation states that Tomás Weber can still open RPT-0021 v2 and the row still reads Acknowledged.
- Invitations ledger → 7 invitations = 1 accepted + 1 acknowledged + 1 pending + 1 failed + 1 declined + 1 expired + 1 revoked; expiry 17 Dec 2026 17:00 America/New_York is also shown as 22:00 UTC.
- Assignment form: keep Discussion, clear Remediation task, submit → the error is on Remediation task only, focus moves there, Discussion text and source run RUN-2292 are retained (reproduces the #109 field-level case).
- Discussion on RUN-2292 → 5 messages = 3 posted (acknowledged) + 1 pending + 1 failed; the failed message keeps its text with “Try again”; going offline never shows a message as posted.
- Re-entry (G08-S14.expiredlink): open the INV-0033 invitation link after 17 Dec 2026 22:00 UTC → “This invitation has expired”, no project content is shown, the next step reads “ask Ana Ribeiro for a new invitation” and the only button is “Back to reports”.
- Re-entry (G08-S14.returned) as Priya Nair → the ledger lists 3 local drafts (message, task, schedule) as “This tab” and 4 service items with the status the service reports: MSG-0204 Pending, TSK-0051 Acknowledged · open, DLV-0106 Pending, RPT-0021 v2 Ready; G08-S14.unknownstatus shows a lost reply as “Unconfirmed”, never as posted.
- Audit acceptance test for G08 (10 Dec 2026): a reader sees the exact source and audience, and can distinguish a local download, a pending invitation or a queued report from an acknowledged delivery. Evidence: exact source = pinned RUN-2291 / RUN-2292 · MDL-0007 v1.3 · ASM-0007 v4 on G08-S02 and G08-S04; audience = G08-S06 permission preview; local download = G08-S02.ready (“Ready · local preview”, file says delivered: false); pending invitation = G08-S11.pending (INV-0033, no receipt); queued report = G08-S03.generating (RPT-0023, “Not downloadable yet”); acknowledged delivery = G08-S08.acknowledged (DLV-0104 with receipt RCP-0104). Each of the five uses a different label and only the last shows a receipt ID.
- Export risk figures from G04-S07 → G08-S03.riskexport reads “Saved as RPT-0024 version 1 · Portfolio risk” with period 1 Jul – 30 Nov 2026, source valuation PF-01 at 30 Nov 2026 close (108,204.00 USD), method and observation counts (drawdown 5 month ends, monthly volatility 5 returns, beta 5 pairs, variance shares 3 returns), generated 10 Dec 2026 11:30 UTC and freshness “Current”; no severity, confidence or value-at-risk is shown. Type filter “Portfolio risk” with no risk report → G08-S03.riskempty reads “No risk report yet — the risk-report library (severity, freshness, method) is not defined” with no rows and no count.
- Generate report on G07-S10 (G07-S10.report) → G08-S02.datasetsource shows provider PRV-0007, DS-0131 Billing export SNP-0031, 2 Dec – 10 Dec 2026 (UTC) and the adoption measure definitions (20 permitted uses = 14 + 6 + 0; grants used 2 of 3; refused requests 2, not uses); the only output is a local JSON file whose name and contents state the source and period, with delivered: false; Save report version is not offered. G08-S02.datasetdenied (not acting for PRV-0007) and G08-S02.datasetnoprovider show no figures and no file. The Templates card “Provider usage report” opens this state instead of reading “Not available here”.
- Reopen a downloaded report from G08-S01 → the existing local check answers “Reproduced” or “Not reproduced”; the file is never listed in Saved reports or Delivery history.
- Every screen at 390 px and 320 px: no horizontal page scroll, ledgers scroll inside their named region, all targets at least 44 px, no text below 12 px. Screen reader and signed-in tenant paths were not validated and are listed as open.
