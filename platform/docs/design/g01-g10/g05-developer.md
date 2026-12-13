# G05 · Developer work: my models, versions, release, data coverage, training jobs, approvals, environments, monitoring and shared assignments

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G05`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / SME Credit Pilot · Kenji Mori, model builder). Held commercial functions appear only as decision panels.

**Issues:** #97 #99 #103 #105 #109 #82 #95 #98 #100 #101 #112 #1140

## Journey

1. Developer work — `G05-S01`
2. My models — `G05-S02`
3. Pick a version — `G05-S03`
4. Change and save a draft — `G05-S04`
5. Check data coverage and window — `G05-S05`
6. Submit a training job — `G05-S06`
7. Follow the job, retry — `G05-S07`
8. Benchmark and costs — `G05-S08`
9. Request approval — `G05-S09`
10. Owned release — `G05-S10`
11. Deployment environment — `G05-S11`
12. Production start / stop (held) — `G05-S12`
13. Monitoring, alerts, logs — `G05-S13`
14. Shared assignments — `G05-S14`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G05-S01 | `/home (developer entry; project and version kept in the link)` | Reuse + new state | Developer work | 8 |
| G05-S02 | `/models?source=demo · /workspace/models` | Reuse + new state | My models | 9 |
| G05-S03 | `/workspace/models?project=…&version=… · /models/[slug]/versions/[versionId]` | Reuse + new state | SME 12-month default classifier versions | 9 |
| G05-S04 | `/models/builder?model=MDL-0012&source=demo` | Reuse + new state | Model selection | 10 |
| G05-S05 | `/evaluation (data availability) · /data` | Reuse + new state | Dataset coverage and backtest window | 12 |
| G05-S06 | `/deployments/jobs/new (proposed)` | New screen | Submit a training job | 12 |
| G05-S07 | `/deployments/jobs · /deployments/jobs?example=retry-running` | Reuse + new state | Job history preview | 12 |
| G05-S08 | `/evaluation · /scenarios · /models/[slug]/compare` | Reuse + new state | Benchmark and costs | 9 |
| G05-S09 | `/reviews/operation · /reviews/record` | Reuse + new state | Approvals | 13 |
| G05-S10 | `/deployments (release reference) · /models/[slug]/versions/[versionId]` | Reuse + new state | Owned release | 10 |
| G05-S11 | `/deployments · /deployments?state=degraded` | Reuse + new state | Deployment release and recovery | 11 |
| G05-S12 | `/deployments/production (proposed · held)` | Gated decision concept | Production start, stop and configuration | 3 |
| G05-S13 | `/deployments#h-slo · /evidence/operation · /deployments/jobs` | Reuse + new state | Monitoring, alerts and logs | 12 |
| G05-S14 | `/collaboration` | Reuse + new state | Projects and source-linked collaboration | 12 |

### G05-S01 · Developer work

- **Route:** `/home (developer entry; project and version kept in the link)`
- **Kind:** Reuse + new state
- **Issues:** #95 #97 #105 #109 #1140
- **Lede:** Everything you own or were asked to look at in the projects you can open, with the next thing each one needs. Only recorded events are listed; nothing is estimated.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S01.ready` | Work listed | Your work is listed from recorded events — Each card names the exact project, model version, job or deployment it came from. The counts add up to the lists behind them. | Open My models → `G05-S02` |
| `G05-S01.empty` | Nothing yet | No work is recorded for you in these projects — This is an empty list, not a fault. You own no model and nobody has assigned you one in PRJ-011 or PRJ-014. | Open My models → `G05-S02` |
| `G05-S01.partial` | Partly available | Jobs and deployment activity are unavailable — The model list was read. The job and deployment services did not answer, so those cards are withheld. “Unavailable” is shown, never 0. | Try again |
| `G05-S01.signedout` | Session ended | A current browser session is required — Sign in through your organization and try again. Project data was cleared from this page when the session ended; your link keeps the project and version. | I have signed in · check again |
| `G05-S01.offline` | Offline | You are offline — This list is the last one read at 12:01 UTC on 1 Dec 2026 and may be out of date. Nothing can be submitted while offline. An export made now holds this kept list and says so in the file. | Check again |
| `G05-S01.export` | Choose export scope | Choose what goes into the file — Pick the projects, the versions and the file type, then download. The file holds the records and IDs listed for you here: models, versions, jobs, releases and assignments. Dataset rows never leave: DS-0102 v3 is compute-only. |  |
| `G05-S01.exported` | File saved | File saved on this device · no receipt — Demo data. gefi-developer-work-PRJ-011-MDL-0012-v0.6-2026-12-01.json holds 1 project, 1 model version and its 6 training jobs, read at 12:01 UTC on 1 Dec 2026. GeFi keeps no record of this export: there is no receipt, and nobody else is told. | Change the scope |
| `G05-S01.denied` | No project access | You have no current access to PRJ-011 or PRJ-014 — You are signed in, but neither project is among this session’s current grants. No model, job or deployment is read for a project you cannot open. This is different from an empty list: work may exist, and it is not shown. | Check access again |

#### Fields

| Field | Detail |
|---|---|
| xp | Projects in the file · Choose one or both projects you can open · PRJ-011 SME Credit Pilot · ^PRJ-0 |
| xv | Versions in the file · Choose which model versions to include · Selected version only · MDL-0012 v0.6 (draft) · ^.+$ |
| xc | Contents · Dataset rows cannot be exported: DS-0102 v3 is compute-only. Choose records and IDs only · Records and IDs listed here · no dataset rows · ^Records and IDs |
| xf | File type · Choose JSON or CSV · JSON file saved on this device · ^(JSON\|CSV) file saved on this device$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Needs you now | Count of open warnings on records that name you as requester or model owner: a job you submitted that is on its last attempt (JOB-0412) + a deployment of a model you own with an open incident (DEP-009 · INC-0012) = 2. Someone else may own the fix; the card names who | integer · as of the time in the context bar · job and deployment services |
| Drafts not sent | Count of reviewed drafts kept in this browser session that no service has received: 1 approval request + 1 assignment = 2 | integer · this browser only |
| My models | Owned = model record owner is you. Assigned to me = an open assignment names you and the model. A model is counted once; owned wins | integer · model registry + assignments |
| Training jobs | Count of jobs in the selected projects whose submitter is you, by latest recorded stage. 1 + 1 + 1 + 1 + 2 = 6 | integer · job service, latest event per job |
| ID handed on | The identifier the next step must receive and re-read from its owner service before showing anything | text · exact ID, never a display name |
| Unavailable | The owning service did not answer or the session may not read it. Shown as the word “Unavailable”; never as 0 or an empty chart | text |
| As of | The time the lists were last read from their services, shown in the context bar: 1 Dec 2026 (demo clock). Offline shows the last read time, 12:01 UTC | date and UTC time · this page |
| Last attempt | Attempts started = maximum attempts (2 of 2). If this attempt fails, the job cannot be started again under the same job ID | integer of integer · job service |
| Export scope | Projects × versions chosen in the form; the file holds only records this session may read in that scope: model, version, job, release, deployment, alert and assignment IDs with their status and time read. Demo: 1 project + 1 version + 6 jobs + 1 assignment | text · JSON or CSV · file name carries project, model, version and read date |
| No receipt | A local export is made in this browser and saved on this device. No service records it, so there is no export ID, no audit entry and no notice to anyone; the page says so instead of “exported” | scope label |
| Dataset rows (export) | Never included: rows stay under the dataset version’s permitted use (DS-0102 v3 compute-only). Choosing them is refused with the field message | rule · /data rights |
| Documentation | Links only to guides and method pages published in Resources: out-of-time-validation, result-evidence-checklist, methods/runway-calculation. Items under “In preparation” are not linked | routes · lib/site/resource-guides.ts |
| Record created / What the next step checks | The record the step writes, and the check the next step makes on the ID it receives. A step that cannot make its check shows the message in the last column and stops | text · one row per step |

#### Keyboard and focus

- Tab order: skip link, board navigation, journey steps, the five “Where to go next” cards in reading order (one button each), the handoff table region, the state action, then My models, Training jobs and Shared assignments. Summary tiles are text and take no focus.
- At 390 the navigation sits behind the button “Workspace navigation” (aria-expanded). Enter or Space opens it in place; Escape closes it and returns focus to the button; choosing a destination closes it and moves focus to that page’s heading. The same applies on every screen of this board.
- Each card is one link-button; Enter or Space opens it and focus lands on the destination page heading.
- The handoff table is a focusable scroll region (arrow keys scroll); its caption is read first.
- “Try again” announces “Checking…” then the result in a polite status region; focus stays on the button.
- Back returns here with focus on the heading “Developer work”.
- Export: “Choose what to export” opens the scope state and moves focus to the Projects select; Tab runs Projects, Versions, Contents, File type, Download local file. An invalid choice (dataset rows) moves focus to the error summary; a valid download announces “File saved on this device. No receipt.” politely and focus stays on the button.
- Documentation card links are ordinary links announced with “opens in Resources”; they open in the same tab and Back returns here.

#### Narrow widths (390 / 320)

- 390: the four summary tiles stack in one column with “Needs you now” first, so the JOB-0412 card and its button are reached within the first two screens; cards stack; the handoff table scrolls sideways inside its own region with the Step column first.
- 320: card rows wrap to label above value; buttons are full width and at least 44 px high; no text below 12 px.
- 200% zoom: tiles and cards become one column; the table region keeps its own scrollbar so the page does not scroll sideways.
- 390 export: the four selects stack full width under the Export data card; the “No receipt” line sits directly above Download local file so it is read before the file is saved.

#### Reuse

- /home (heading “Home”) — Project home, role label, links into models, data and deployments — A developer view that lists owned and assigned work by exact record, the handoff table, and a return link that keeps project and version
- /workspace/models (heading “Authorized models”) — “The link keeps the project and version, so reloading reopens the same resources after your access is checked again.” — The same link rule applied to job, release and deployment links
- Original 39 Developer/developer-overview — Intent: activity for testing, deployment, collaboration; create model, upload dataset, Export Data, View Documentation; Total Funding tile and funding events — Activity only from recorded events; upload moves to /data; Export Data becomes a scope-chosen local file with no receipt; View Documentation links published guides only (#1140); Total Funding tile and funding events omitted until G09 (#110) decides funding associations
- ScopeChoiceExport (prior boards B2 / B4) — Choose the scope, then see exactly what leaves and that no receipt exists — Applied to the developer’s projects and versions; dataset rows excluded by rights
- /resources/guides/[slug] and /resources/methods/runway-calculation (published) — Guide pages “How to evaluate a financial forecast out of time”, “A practical evidence checklist for model results” and “How the runway calculation works” — A documentation card that links only published items; the home page’s two links to /resources#in-preparation are the #1140 repair

#### Notes

■ OBSERVED /home calls a static role label a selector (10 Dec audit). ◆ MERGED /workspace/models keeps project and version in the link. ○ PROPOSED developer view and handoff table. △ PROPOSED FIXTURE job, release, alert and assignment IDs. Original 39 Developer/developer-overview (Export Data and View Documentation entries; Total Funding tile and funding events omitted, decision with G09 #110). #1140 owns the published-guide destinations. Implementation child for a recorded export: none; a local export needs no service. ◇ FRAME BY STATE: empty, partial, signed-out and denied replace or hide the tiles and cards and set their own context line. Prototype limit: the export form and the record-handoff ledger are not state-scoped in the engine, so they still render under signed-out and denied; the product hides both until a session with a project grant exists.

### G05-S02 · My models

- **Route:** `/models?source=demo · /workspace/models`
- **Kind:** Reuse + new state
- **Issues:** #97 #82 #95
- **Lede:** The models you own and the ones assigned to you, each with its current version, lifecycle, review and whether it can run. Open one to see its versions.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S02.demo` | Demo workspace | Showing the demo workspace — These six records are demo fixtures. “Mine” is worked out from the owner field and your open assignments. Lifecycle, review and execution capability are separate facts: “deployed” does not mean it can run here. | Open MDL-0012 versions → `G05-S03` |
| `G05-S02.tenant` | Tenant unavailable | Persisted registry unavailable — The authenticated, durable model-version API is not connected. Demo fixtures have not been substituted. | Choose demo fixtures explicitly |
| `G05-S02.authorized` | Authorized project | Stored model versions in an authorized project — Demo data. Read from the owner service for one project you are granted: GF-M38 Startup runway tracker · version 1.0.0 (runway-1_0_0). Read-only. Running or activating a model is not offered here, so no organization, version or result is created by this page. | Show the demo workspace |
| `G05-S02.denied` | Not permitted | This project is not among this session’s current grants. — No model rows are shown for a project you cannot read, and the registry is not asked about it. Your link still names the project so an owner can see what you asked for. | Show the demo workspace |
| `G05-S02.none` | No versions | No model versions are stored in this project. Nothing has been created for you. — An empty project is not an error and is not the same as “unavailable”. | Open model builder → `G05-S04` |
| `G05-S02.nomatch` | No match | No matching demo models — Try another name, owner, class or project. This is an empty filter result, not a service failure. | Reset filters |
| `G05-S02.bad` | Unverifiable answer | The model registry answered with data this page cannot verify, so nothing is shown. — Nothing was changed. The previous list is not kept on screen, so you never act on rows that may be wrong. | Try again |
| `G05-S02.loading` | Checking access | Checking your access to PRJ-011… — The project you chose is kept. No rows are shown until the check finishes, and rows from the project you were looking at before are removed first. | Show the result |
| `G05-S02.offline` | Offline | You are offline — The demo workspace list is part of this page and stays readable. The stored versions of an authorized project cannot be read offline, and the last list read for it is not kept on screen. | Check access again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Owned | Model record owner equals the signed-in person. Demo: owner field of the fixture; authorized: owner from the model service | text · per model |
| Assigned to me | At least one open assignment names you and this model version | text · assignments service; demo: fixture TSK-0044 |
| Lifecycle | One of draft, validated, approved, deployed, retired; recorded on the version. Counts: 2 + 2 + 1 + 1 = 6 | status · demo rows carry “· fixture” |
| Review | One of not requested, in review, approved, approved with conditions; separate from lifecycle | status · review record |
| Execution capability | “Local research sample available” or “Research runtime unavailable”, with the stated reason. Independent of review and licence | status + reason · capability service |
| Version | The newest version that is not a draft; Lifecycle and Review describe that version. When you own a newer draft it is named in brackets (“draft v0.6 open”) and is not counted in the lifecycle totals | vN.N · exact · model registry |
| Project / class | The project that holds the model, and its class: predictive, deterministic, generative or grounded narrative. Class decides which evaluation protocol and which actions apply | PRJ ID · class name |
| Mine | Owned, Assigned to me, or Read only, in that order of precedence. 1 + 1 + 4 = 6 | one value per model |
| Other models I can read | Models in the selected projects that are neither owned by nor assigned to you: 6 − 1 − 1 = 4 | integer |
| N of 6 demo models | Rows after filters / all demo models; announced as “6 of 6 demo models · across the selected project scope” | integer / integer |

#### Keyboard and focus

- Tab order: source links (Repository catalogue, Demo workspace, Tenant workspace), search, class, project, sort, Apply filters, Reset filters, table region, row actions.
- Typing in search filters after Apply filters (Enter in the search box applies); “Clear model search” returns focus to the search box.
- The result count is a status region: “6 of 6 demo models”. An empty result announces “No matching demo models”.
- After a project or version read settles, focus moves to the versions heading, or to the problem message if the read failed (current behaviour of /workspace/models).
- Row action Enter opens versions; Back returns to the same filters with focus on the heading.

#### Narrow widths (390 / 320)

- 390: class, project and sort collapse behind one “Filters” button under the search box, so the first model row (MDL-0012) starts inside the first viewport; the table scrolls sideways inside the region “Model records; scroll horizontally for all columns” with Model / owner first.
- 320: each summary tile is full width; row action button is at least 44 px high and sits under the row on its own line.
- 200% zoom: filters become one column; the table keeps its region scroll.

#### Reuse

- /models (heading “Model registry”; sources “Repository catalogue”, “Demo workspace”, “Tenant workspace”) — Search, class / project / sort filters, “Apply filters”, “Reset filters”, the seven-column table and its caption “Typed demo registry · lifecycle, review and execution remain separate” — A “Mine” column (owned / assigned / read only) and a row action that opens versions instead of only the builder
- /workspace/models (heading “Authorized models”, list “Stored model versions”) — Project select, “Check access again”, version buttons, all six failure messages — Entry from My models with project kept; the same “Mine” rule from the owner service
- Original 42 Developer/my-models — Intent: draft, testing, approved, deployed with context-sensitive view / edit / monitor — Row action depends on lifecycle and capability; no funding progress, no collaborator count until those associations exist

#### Notes

■ OBSERVED /models?source=persisted answers “Persisted registry unavailable”. ◆ MERGED six demo models and the authorized read-only registry (#82). ○ PROPOSED “Mine” column and versions action. △ PROPOSED FIXTURE the authorized-project state. Original 42 Developer/my-models. Implementation child: #82 (durable model-version read with owner). Signed-in tenant paths were not validated. ◇ FRAME BY STATE: tenant, denied, bad and loading hide the tiles and table; none and nomatch hide the table; authorized shows only the one stored GF-M38 version (class label Venture / Growth from lib/m8/evaluation-evidence-list.ts). Lifecycle cells keep the short “· fixture” chip from the /models demo fixtures.

### G05-S03 · SME 12-month default classifier versions

- **Route:** `/workspace/models?project=…&version=… · /models/[slug]/versions/[versionId]`
- **Kind:** Reuse + new state
- **Issues:** #97 #82
- **Lede:** Every version of this model, which one is deployed, and which one you are working on. A version never changes after it is saved; a change makes a new version.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S03.selected` | Version selected | v0.6 is selected — The link holds project PRJ-011 and version v0.6. Reloading reopens the same version after your access is checked again. v0.5 stays exactly as it was approved. | Open in builder → `G05-S04` |
| `G05-S03.notfound` | Not found | Not found in this project. It may never have existed here, or this session no longer has it. — No other version is opened in its place. | Back to this project’s versions |
| `G05-S03.loading` | Loading | Loading the exact version… — The version list stays visible. Nothing from another version is shown while this one loads. | Show the loaded version |
| `G05-S03.unavailable` | Version service unavailable | Requested version unavailable — The version service is unavailable for this model. The identity you asked for, v0.6, is kept in the link; no other version is shown in its place. | Back to versions |
| `G05-S03.badid` | Invalid link | That identifier is not valid. Choose a project and version from the lists instead. — The link was edited or cut short. Nothing was asked of the registry. | Choose a version |
| `G05-S03.superseded` | Newer version exists | You are looking at v0.5; v0.6 is newer — v0.5 is the deployed version and cannot be edited. Changes go to draft v0.6. Nothing you do to v0.6 changes what is deployed. | Switch to v0.6 |
| `G05-S03.unbound` | No execution binding | Not bound: no accepted implementation evidence for this version in this project. — The version record exists, but nothing proves which code and environment would run it. It can be read and compared; it cannot be run or released yet. | Recheck execution and access |
| `G05-S03.denied` | Access ended | Your access to PRJ-011 has ended — The versions of MDL-0012 are no longer shown, including v0.6. The link still names project PRJ-011 and version v0.6. A draft kept in this browser stays in this browser; nothing was deleted. | Back to My models → `G05-S02` |
| `G05-S03.offline` | Offline | You are offline — The versions list was last read at 12:01 UTC on 1 Dec 2026 and is shown as read. A version never changes after it is saved, so the rows are still true; a newer version may exist that is not listed. | Check again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Version | An immutable saved state of a model: definition, configuration, pinned dataset versions. Any change creates the next version | vN.N + version ID · model service |
| Working version | The newest draft you own. At most one draft per model per owner | vN.N |
| Deployed version | The version quoted by an active deployment record in a named environment | vN.N · environment · deployment ID |
| Evaluation | The evaluation record bound to this exact version; “None yet” when no evaluation quotes it; “Not kept” when the historic record was not retained | ID or text |
| Does not cover | An approval or evaluation is valid only for the version it names; it is never carried to another version | rule · shown in words |
| Rollback target | An earlier version that is approved, schema-compatible and has a usable digest. v0.4 and v0.3 fail these tests, so none exists | eligibility · /deployments rollback rule |
| Lifecycle (versions list) | draft, validated, approved, deployed or retired, plus two closed outcomes shown only on this list: rejected (a review refused it; the reason follows) and superseded (replaced by a later version before any review) | status · version record |
| Review | The review decision that names this exact version: not requested, in review, approved, approved with conditions or rejected, with its record ID when one exists | status · review record |
| Release / deployment | The release that quotes this version and the deployment serving it, or “None”; for an older version, the reason it cannot be a rollback target | IDs or text |
| Versions | Count of rows in the versions list: v0.3, v0.4, v0.5, v0.6 = 4 | integer |

#### Keyboard and focus

- Tab order: back link, version rows (each version is a button with aria-current on the selected one), row actions, state tabs.
- Enter on a version selects it; focus moves to the heading “Version v0.6” when the read settles, or to the problem message if it failed.
- Loading announces “Loading the exact version…” politely; the problem panel uses an alert role.
- Back from the builder returns here with the same version selected and focus on the page heading.

#### Narrow widths (390 / 320)

- 390: summary tiles stack; the versions table scrolls sideways in its region with Version first.
- 320: “What you can do” wraps under each row; action buttons are full width, 44 px high.
- 200% zoom: long IDs break inside words instead of pushing the page wider.

#### Reuse

- /models/[slug]/versions/[versionId] (heading “{model.name} version”) and /models/[slug]/compare (“Compare {model.name} versions”) — The route for one exact version, which today answers “Requested version unavailable” for catalogue definitions and lists no MDL-0012 versions; the local comparator of two model version files with matching run manifests (“Files stay on this device”, #324) — A versions table per model with deployed / working markers and a “does not cover” rule for approvals (the table itself is proposed)
- /evaluation “Evaluation states” — “Stale · Model changed to v0.6-draft · EVAL-0440 still describes v0.5 only.” — The same rule shown on the versions table for evaluations and approvals
- /workspace/models version panel (“Version {versionId}”, “Current activation”, “Capabilities declared”, “Implementation evidence”) — Read-only version detail, “Back to this project’s versions”, “Recheck execution and access” — Entry from My models; the unbound state explained in plain words with next action
- /deployments rollback rule — “No eligible rollback target”: v0.4 rejected, v0.3 schema-incompatible — The same reasons shown on the versions table so the developer sees them before release

#### Notes

◆ MERGED read-only authorized version panel (#82), local version-file comparator (#324) and the exact-version route, which today answers “Requested version unavailable”. ■ OBSERVED v0.4 / v0.3 rollback reasons on /deployments. ○ PROPOSED versions table and “does not cover” rule. △ PROPOSED FIXTURE v0.6 draft and the four-row versions list. Implementation child: #82. Original 42 Developer/my-models. ◇ FRAME BY STATE: notfound, unavailable, badid and denied hide the tiles and the version list; superseded shows v0.5 tiles and its own context line. Row marker △ on v0.6 marks the proposed-fixture draft, explained by the context chip.

### G05-S04 · Model selection

- **Route:** `/models/builder?model=MDL-0012&source=demo`
- **Kind:** Reuse + new state
- **Issues:** #97 #82
- **Lede:** Describe the change you are making to this model and save it as a new draft version. The deployed version is not touched.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S04.editing` | Editing | You are editing a copy of v0.5 — Nothing is saved until you choose Save as draft v0.6. The task, dataset version and model family apply to predictive models only. |  |
| `G05-S04.local` | Kept locally | Draft v0.6 is kept in this browser session — The model service is not connected, so there is no stored version and no version ID yet. Other people cannot see this draft. Closing the tab keeps the text; clearing site data removes it. | Check data coverage → `G05-S05` |
| `G05-S04.saved` | Saved and read back | Draft v0.6 saved · read back from the model service — Demo data. Receipt: version ID mdl-0012-0_6_0, stored 1 Dec 2026 11:20 UTC, based on v0.5. The tiles show the stored values, read back after saving, not the ones you typed. | Check data coverage → `G05-S05` |
| `G05-S04.unconfirmed` | Save not confirmed | Saved state not confirmed — The save request was sent but no read-back arrived. The version may or may not exist. This page will not guess: your draft stays here unchanged and no second save is sent automatically. | Check whether it was saved |
| `G05-S04.conflict` | Changed elsewhere | A newer draft v0.6 already exists — Someone with write access saved v0.6 at 11:12 UTC while you were editing. Your text was not saved over it. The tiles show the stored v0.6 and your unsaved draft. | Open the stored v0.6 → `G05-S03` |
| `G05-S04.incompatible` | Incompatible data | DS-0111 v2: currency EUR vs USD expected — map or exclude before running — The chosen dataset version does not match the model’s input schema. The draft can be kept, but it cannot be submitted for training with this dataset. | Back to editing |
| `G05-S04.denied` | Read only | You can read this model but not save versions — Your role in PRJ-011 does not include saving model versions. The form is read-only and nothing was sent. | Back to versions → `G05-S03` |
| `G05-S04.failed` | Save failed | The model registry is unavailable right now. Nothing was changed; try again. — Your draft is still in this browser session with every field as you left it. | Try again |
| `G05-S04.offline` | Offline | You are offline · the draft is kept in this browser — Draft v0.6 based on v0.5 keeps every field as you left it. Nothing was sent, and nothing will be sent by itself when the connection returns. | Back to editing |
| `G05-S04.expired` | Session ended | Your session ended before the draft was saved — The change summary and choices for MDL-0012 v0.6 are still in this browser. Nothing was stored by the model service, and project data that was read from the service has been cleared from the page. | I have signed in · back to editing |

#### Fields

| Field | Detail |
|---|---|
| nm | Change summary · Enter 12 to 200 characters saying what changed and why, with no space at the start or end · Exclude DS-0111 v2 until its currency is mapped to USD · ^\S[\s\S]{10,198}\S$ |
| task | Task · Choose “Binary default within 12 months”. A different task needs a new model, not a new version of MDL-0012 · Binary default within 12 months · ^Binary default within 12 months$ |
| data | Training dataset version · Choose a dataset version you may use for training · DS-0102 v3 (compute-only) · ^.+$ |
| family | Model family · Choose a model family · Gradient-boosted trees · ^.+$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Draft | A version that can still be edited by its owner and cannot be approved, released or deployed | lifecycle status |
| Kept locally | Stored only in this browser session storage for this project; not visible to anyone else; not a version | scope label |
| Read back | After a save the page re-reads the version from the service and shows the stored values; “saved” is shown only with the returned version ID and stored time | rule · UTC timestamp |
| Based on | The version the draft was copied from; recorded on the new version | vN.N |
| Training dataset version | The exact dataset version pinned to this model version; its permitted use must include training (“compute-only” allows training in place, no export of rows) | ID + version · /data rights |
| Research runtime unavailable | No runtime is connected for this model class in this project; the builder can describe but not run | capability text |
| Change summary | Free text, 12 to 200 characters, stored with the new version and shown to approvers | text · required |
| Task | What the model predicts. Fixed for all versions of one model: a different task starts a new model | one value · model record |
| Model family | The kind of model that training will fit: gradient-boosted trees or a logistic scorecard. Boosting rounds and tree depth on the training submission apply to gradient-boosted trees only | one value · version record |
| Saved at (UTC) | The stored time returned by the model service with the version ID; demo value 1 Dec 2026 11:20 UTC | UTC date and time · read-back receipt |

#### Keyboard and focus

- Tab order: change summary, task, dataset version, model family, Save as draft v0.6, state tabs.
- Invalid submit: focus moves to the error summary, which lists each field as a link; Enter on a link moves focus to that field. Each field error is tied to its input.
- Valid submit: the saved message is announced politely and focus moves to the state heading.
- Conflict state: focus lands on the conflict heading; both versions are in a two-column table with row headers so each difference is read as “field, yours, stored”.
- Escape does nothing destructive; leaving the page with unsaved edits asks once and keeps the text either way.

#### Narrow widths (390 / 320)

- 390: fields are full width, one per row; the hint sits under its field; the Save button is full width and 44 px high.
- 320: select options wrap; the two-column conflict table becomes stacked pairs.
- 200% zoom: summary tiles stack; no horizontal page scroll.

#### Reuse

- /models/builder (heading “Model selection” for any model other than MDL-0007; “Atlas cash-flow & runway” for MDL-0007) — Model selection view and its availability sentence for MDL-0012. The predictive steps are a reference shown on the MDL-0007 builder page under “Eligible ML branch (other templates)” (“Shown for predictive tasks only — not on deterministic models”): Task: binary default → Schema & permitted use → DS-0102 v3 (compute-only) → Model & configuration → Compatibility → Run — A save step with read-back, the local-draft / unconfirmed / conflict states, and removal of “Advanced hyperparameters” from the builder (they move to the training submission)
- /models/builder for MDL-0007 — Seven builder steps, calculation graph, reconciliation check C-01, D-04(Jan 2027) = 129,600 − 400,000 = −270,400 USD — Nothing changed; the working browser calculation stays as it is (see G02)
- LocalDraftCard (prior boards) — “Kept in this browser” wording and scope — Used for the unsaved version draft

#### Notes

◆ MERGED builder model selection and predictive branch reference; percentage entry for rates (#97). ■ OBSERVED a disabled “Advanced hyperparameters” button sits in the builder’s ML branch reference (#97). Original 43 Developer/training shows training parameters in several unrelated tabs. ○ PROPOSED save with read-back and its failure states. △ PROPOSED FIXTURE v0.6 and its version ID. Implementation child: #82 (create and save with read-back). Original 39 Developer/developer-overview (create model). Signed-in tenant write paths were not exercised. ◇ FRAME BY STATE: saved shows the read-back values as tiles; local, unconfirmed, conflict and denied have their own tiles; expired hides them. Prototype limit: the form is not state-scoped, so it stays visible under denied (the product renders it read-only) and expired. Cross-field rules (dataset currency against the model schema) are shown by the incompatible state, not by live validation: the engine checks one field against one pattern.

### G05-S05 · Dataset coverage and backtest window

- **Route:** `/evaluation (data availability) · /data`
- **Kind:** Reuse + new state
- **Issues:** #103 #100 #99
- **Lede:** Choose the window to train, validate and test on, or start from a preset, and see which months each pinned dataset version actually covers. Missing is shown as missing, not as zero.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S05.gap` | Gap found | One month is missing and the held-out window is not mature — SNP-0031 has no file for Aug 2026. For MDL-0012, loans from Dec 2025 onward have not had 12 months to show an outcome, so only 5 of the 12 held-out months can be scored today. | Prepare a training submission → `G05-S06` |
| `G05-S05.norights` | Rights unknown | Coverage is unavailable for SNP-0029 Bank statement — Rights are unknown for this dataset, so its rows are not read and no coverage figure is worked out. This is “Unavailable”, not 0%. | Back to coverage |
| `G05-S05.preset` | Preset applied | Preset applied: Last 36 months — The months were filled in for you: training Jul 2023 – Dec 2024 (18), validation Jan – Jun 2025 (6), held-out Jul 2025 – Jun 2026 (12) = 36 months, all inside DS-0102 v3 coverage (Jan 2023 – Jun 2026). Labels have matured for 29 of the 36 months; only 5 of the 12 held-out months can be scored today, so a held-out comparison is not possible yet. | Prepare a training submission → `G05-S06` |
| `G05-S05.outside` | Outside coverage | Training start is outside the data this version covers — Training start Jul 2022 is before DS-0102 v3 begins (Jan 2023), so 6 months, Jul – Dec 2022, have no data in this version. The window was not used and nothing was submitted. Training start is now filled in as Jan 2023, the first covered month; your other months are kept. | Use Jan 2023 |
| `G05-S05.complete` | Complete | Every requested month is covered and matured — Demo data for a later date (1 Jul 2027): 42 of 42 months covered, 42 of 42 labels matured. Coverage is read from the dataset version, so it cannot change without a new version. | Prepare a training submission → `G05-S06` |
| `G05-S05.overlap` | Window overlaps | Test period overlaps training — Held-out start Oct 2024 falls inside training (Jan 2023 – Dec 2024), so Oct, Nov and Dec 2024 would be used both to fit and to test. A month can be in one part only, so this window was not used and nothing was submitted. Held-out start is now filled in as Jul 2025, the month after validation ends (Jun 2025); held-out end Jun 2026 is kept, giving 12 held-out months. | Use Jul 2025 |
| `G05-S05.stale` | Version changed | A newer dataset version exists: DS-0102 v4 — Your model version pins v3. Coverage shown is for v3 and stays valid for v3. Nothing is switched for you; pinning v4 makes a new model version. | Open in builder → `G05-S04` |
| `G05-S05.nodata` | No market data | Market data is unavailable — No licensed market data source is connected, so there is no asset-class coverage, symbol list, stream or export to show. The strategy fixture BT-0031 is a recorded demo, not live coverage. | Back to coverage |
| `G05-S05.offline` | Offline | Coverage could not be refreshed — You are offline. The figures shown were read at 11:52 UTC on 1 Dec 2026 for the exact versions named; they cannot be wrong for those versions, but a newer version may exist. | Check again |
| `G05-S05.zero` | Zero-row month | A file arrived for the month with 0 rows — Demo data: if the Aug 2026 file for SNP-0031 had arrived empty, the month would count as covered (12 of 12 months, 100.0%) and show 0 rows, with the note “file received, no invoices”. That is a measured zero. It is different from “missing” (no file) and from “Unavailable” (not permitted or not read). | Back to the current coverage |
| `G05-S05.denied` | Not permitted | You may not read DS-0102 v3 — Your role in PRJ-011 does not include reading this dataset version, so its months and rows are not shown and no percentage is worked out. The rights are recorded (compute-only); this is about your access, not about the dataset. MDL-0012 v0.6 still pins DS-0102 v3. | Back to coverage |
| `G05-S05.loading` | Reading | Reading coverage for DS-0102 v3… — Coverage is read month by month from the exact version. Figures appear only when every requested month has been read, so a part-read window is never shown as a gap. | Show the result |

#### Fields

| Field | Detail |
|---|---|
| wp | Window preset · Choose a preset, or Custom to set every month yourself · Full coverage · Jan 2023 – Jun 2026 (42 months) · ^.+$ |
| ts | Training start · Enter a month as Mon YYYY between Jan 2023 and Jun 2026, the months DS-0102 v3 covers · Jan 2023 · ^((Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 202[345]\|(Jan\|Feb\|Mar\|Apr\|May\|Jun) 2026)$ |
| te | Training end · Enter a month as Mon YYYY between Jan 2023 and Jun 2026, the months DS-0102 v3 covers · Dec 2024 · ^((Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 202[345]\|(Jan\|Feb\|Mar\|Apr\|May\|Jun) 2026)$ |
| vs | Validation start · Enter a month as Mon YYYY between Jan 2023 and Jun 2026, the months DS-0102 v3 covers · Jan 2025 · ^((Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 202[345]\|(Jan\|Feb\|Mar\|Apr\|May\|Jun) 2026)$ |
| ve | Validation end · Enter a month as Mon YYYY between Jan 2023 and Jun 2026, the months DS-0102 v3 covers · Jun 2025 · ^((Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 202[345]\|(Jan\|Feb\|Mar\|Apr\|May\|Jun) 2026)$ |
| hs | Held-out start · Enter a month as Mon YYYY between Jan 2023 and Jun 2026, the months DS-0102 v3 covers. It must come after validation ends · Jul 2025 · ^((Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 202[345]\|(Jan\|Feb\|Mar\|Apr\|May\|Jun) 2026)$ |
| he | Held-out end · Enter a month as Mon YYYY between Jan 2023 and Jun 2026, the months DS-0102 v3 covers · Jun 2026 · ^((Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 202[345]\|(Jan\|Feb\|Mar\|Apr\|May\|Jun) 2026)$ |

#### Chart → table

SNP-0031 Billing export: invoice rows received per month (rows, Month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Covered months | Months in the requested window with at least one file received for that month ÷ months requested. 11 ÷ 12 = 91.7% | count and % to 1 decimal · dataset version manifest |
| Missing month | No file was received for the month. Different from a month whose file has 0 rows (shown as 0) and from “Unavailable” (not permitted or not read) | shown as “missing”, never 0 |
| Rows received | Count of invoice rows in the month’s file. Sum of 11 months = 2,530; mean per covered month = 2,530 ÷ 11 = 230.0 | rows · integer · SNP-0031 |
| Window | Training + validation + held-out months, in date order, no overlap. 24 + 6 + 12 = 42 | months · inclusive month ranges |
| Label matured | A loan month whose 12-month outcome period ended on or before the as-of date. As of 1 Dec 2026: originations up to Nov 2025. 24 + 6 + 5 = 35 of 42 | months · as-of date stated |
| Held-out test | Months never used to fit or tune; reported once per version. Validation months tune the model and are never reported as a result | months |
| Labels matured by part | Matured months ÷ months in each part as of the stated date. 1 Dec 2026, full coverage: training 24 of 24, validation 6 of 6, held-out 5 of 12 (Jul – Nov 2025); all 12 held-out months mature by Jun 2027 | months · as-of date stated |
| Freshness | Hours since the newest input record. 52 − 24 = 28 hours over the limit | hours · /deployments fixture |
| Walk-forward | Fit on the trailing 3 years, test on the next year, move forward one year. 10 years give 7 test years (2018 – 2024) = 84 months | months |
| Permitted use | The use recorded for the dataset version in Data: compute-only (training in place, no row export), internal analysis, demo metadata, “Rights unknown” or “Not checked” | text · /data rights |
| Requested window | The first and last month the model version asks for, inclusive, with the month count | month range (count) |
| Unavailable (coverage) | Rows were not read because rights are unknown, no source is connected or you may not read them. No count or percentage is shown | the word “Unavailable”, never 0% |
| Window preset | A named set of the six month fields. Full coverage: Jan 2023 – Jun 2026 = 24 + 6 + 12 = 42. Last 36 months: Jul 2023 – Jun 2026 = 18 + 6 + 12 = 36 (training shortened, validation and held-out unchanged). Matured labels only: Jan 2023 – Nov 2025 = 24 + 6 + 5 = 35, every label matured. Editing any month sets the preset to Custom | months · presets derived from the pinned version’s coverage |
| Window months (form) | Six inclusive months as Mon YYYY. Each must lie inside the dataset version’s coverage (DS-0102 v3: Jan 2023 – Jun 2026); then training end < validation start ≤ validation end < held-out start ≤ held-out end | month · checked per field against coverage, then across fields |
| Outside coverage | Months of the window with no data in the pinned version: Jul – Dec 2022 = 6. The nearest covered month is filled in; nothing is checked further | months · DS-0102 v3 manifest |
| Corrected held-out start | The month after the last training or validation month: validation ends Jun 2025 → Jul 2025. Held-out end is kept; Jul 2025 – Jun 2026 = 12 | month · filled in, user confirms |
| Labels matured (preset) | Last 36 months: 18 + 6 + 5 = 29 of 36 as of 1 Dec 2026 | months |
| Training-only / out-of-sample (BT-0031) | Months used only to fit the first fold: 36. Months that are tested once: 84. 36 + 84 = 120 | months · BT-0031 setup |

#### Keyboard and focus

- Tab order: chart region, “Exact values table” toggle, coverage table region, row action, window tables, state tabs.
- The chart has a text reading and a toggle that reveals the exact table; Enter or Space toggles, focus stays on the toggle and the table follows it in the tab order.
- The missing month is read as “Aug 2026, missing” in the table, not as blank.
- State change announces its title in a polite status region; refused states use an alert.
- Window form: Tab runs Window preset, Training start, Training end, Validation start, Validation end, Held-out start, Held-out end, Check this window. Choosing a preset fills the six months and announces “Preset applied: Last 36 months, 36 months” politely; focus stays on the preset select.
- A month outside coverage or an overlap moves focus to the error summary; its link moves focus to the field that was filled in for you (Training start or Held-out start), whose new value is read with the reason.

#### Narrow widths (390 / 320)

- 390: summary tiles stack; the chart keeps its 12 bars on one shared width (about 26 px each) with only the first and last month labelled, and the missing month keeps its “?” marker; the tables scroll sideways with the first column first.
- 320: the chart is replaced by its exact table by default; the toggle offers the chart.
- 200% zoom: tables keep their region scrollbars; headings wrap.
- 390 window form: the preset select comes first, then the six months in pairs (start above end) per part, one field per row, 44 px high; the Check this window button is full width.

#### Reuse

- /evaluation (heading “Evaluation”: “Pick the protocol that fits the model class. Each result binds to an immutable run with its data, configuration and runtime mode.”) — Protocol by model class; the strategy reference “BT-0031 · momentum factor screener · historical simulation” with period, universe, benchmark and costs; the “Evaluation states” examples “Invalid period · Test period overlaps training” and “Incomplete data · Results will exclude 1 month; labelled partial” — A data-availability step before a run: covered months, missing months and label maturity for the exact dataset version
- /data (heading “Dataset inputs”), /data/rights — Dataset versions, rights preview, SNP-0031 / SNP-0029 rights — Coverage read only where rights allow; “Unavailable” for unknown rights
- /models/builder predictive branch — “DS-0111 v2: currency EUR vs USD expected — map or exclude before running” — The same compatibility message on the coverage row
- Originals 35 Developer/backtesting and 40 Developer/market-data — Intent: choose model and historical window or preset, inspect data availability, configure run; market coverage by asset class — Window form with presets validated against coverage, preset / outside-coverage / overlap states; market coverage held as a decision
- /evaluation “Evaluation states” (“Invalid period · Test period overlaps training”) — The overlap message — A corrected held-out start filled in for the user to confirm

#### Notes

◆ MERGED BT-0031 setup and the predictive-branch compatibility message. ■ OBSERVED SNP-0031 rights recorded, SNP-0029 rights unknown. ○ PROPOSED coverage and label-maturity step. △ PROPOSED FIXTURE monthly row counts, the 42-month window and DS-0102 v4. Originals 35 Developer/backtesting (choose model and historical window or preset), 40 Developer/market-data. ○ PROPOSED window form, presets and filled-in corrections. Implementation children: #100 (dataset version and rights read), #103 (window and label-maturity check). ◇ FRAME BY STATE: preset, complete, zero and denied replace tiles and table rows; zero replaces the chart with Aug 2026 = 0 rows (2,530 ÷ 12 = 210.8 per covered month); complete and loading hide the chart. Per-part label maturity is a tile, so it follows the state. Prototype limit: the window form and the BT-0031 ledger are not state-scoped; the form still shows the full-coverage months under the preset state.

### G05-S06 · Submit a training job

- **Route:** `/deployments/jobs/new (proposed)`
- **Kind:** New screen
- **Issues:** #105 #97 #112
- **Lede:** Choose the exact model version and dataset version, set the training parameters and limits, and review what will be sent. This is the only place training parameters are set.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S06.editing` | Editing | Nothing has been submitted — Fill in the parameters and choose Review submission. You will see exactly what would be sent before anything is sent. |  |
| `G05-S06.reviewed` | Reviewed draft | Reviewed · kept as a draft · not submitted — Would send: MDL-0012 v0.6, DS-0102 v3, training Jan 2023 – Dec 2024, learning rate 0.05, 400 rounds, depth 4, seed 20261201, 2 attempts, limits as shown. Submitting needs the job service and your builder role in PRJ-011. The Submit button is unavailable here. | See a sent submission (demo) |
| `G05-S06.pending` | Sent, not confirmed | Submission sent · waiting for the job ID — Demo data. Request key req-7f3a was sent at 12:00:00 UTC. No job ID has come back yet. Sending the same key again returns the same job, so it is safe to check. | Check again |
| `G05-S06.accepted` | Accepted | Job JOB-0412 accepted · queued — Demo data. Receipt from the job service: job JOB-0412, run RUN-3052, manifest digest a1c4…(64 characters shown in full on the job page), request key req-7f3a, queued 1 Dec 2026 12:00:00 UTC, position 1 of 1. | Follow JOB-0412 → `G05-S07` |
| `G05-S06.notrainable` | Not trainable | No training applies to a deterministic model — MDL-0007 Atlas cash-flow & runway is calculated from its assumptions. “No accuracy score or train/test split applies.” There is nothing to train and no job is created. | Open model builder → `G05-S04` |
| `G05-S06.refused` | Refused | Submission refused: dataset use not permitted — DS-0111 v2 has no recorded permission for training and its currency does not match. Nothing was queued. Your parameters are kept. | Open data coverage → `G05-S05` |
| `G05-S06.overlimit` | Over the limit | Input is larger than this project allows — The selected window needs more than the 1 MiB input ceiling for this job class. The job was not created. Limits are enforced before queueing, so no compute was used. | Back to editing |
| `G05-S06.failed` | Service unavailable | The job service did not answer — Nothing was queued. Your reviewed draft is unchanged in this browser session. | Back to the draft |
| `G05-S06.duplicate` | Already submitted | This submission already exists as JOB-0412 — Demo data. Request key req-7f3a was sent a second time. The job service returned the job it had already created: JOB-0412, RUN-3052, queued 1 Dec 2026 12:00:00 UTC. No second job was created and nothing was charged twice. | Follow JOB-0412 → `G05-S07` |
| `G05-S06.stale` | Version changed | The reviewed draft no longer matches the model version — MDL-0012 v0.6 was replaced by v0.7 after you reviewed this submission. The review named v0.6, so it cannot be sent as it is. Your parameters are kept. | Back to editing |
| `G05-S06.denied` | Not permitted | You cannot submit jobs in PRJ-011 — Your role in PRJ-011 lets you read models and jobs, not submit them. The reviewed draft for MDL-0012 v0.6 on DS-0102 v3 is kept in this browser and nothing was queued. | Back to the draft |
| `G05-S06.offline` | Offline | You are offline · nothing was sent — The reviewed draft for MDL-0012 v0.6 keeps its request key req-7f3a. If a submission was already on its way, sending the same key again later returns the same job, so checking is safe. | Back to the draft |

#### Fields

| Field | Detail |
|---|---|
| mv | Model version · Choose a draft predictive version you own. A deployed version cannot be retrained, and a deterministic model has nothing to train · MDL-0012 v0.6 (draft, predictive) · ^MDL-0012 v0\.6  |
| ds | Dataset version · Choose a dataset version whose permitted use covers training. DS-0111 v2 cannot be used until its currency is mapped to USD · DS-0102 v3 (compute-only) · ^DS-0102 v3  |
| lr | Learning rate · Enter a number above 0 and up to 1, for example 0.05 · 0.05 · ^(0\.\d*[1-9]\d*\|1(\.0+)?)$ |
| rounds | Boosting rounds · Enter a whole number from 10 to 2000 · 400 · ^([1-9]\d\|[1-9]\d\d\|1\d\d\d\|2000)$ |
| depth | Maximum tree depth · Enter a whole number from 1 to 12 · 4 · ^([1-9]\|1[0-2])$ |
| seed | Random seed · Enter a whole number from 0 to 99999999 · 20261201 · ^\d{1,8}$ |
| att | Maximum attempts · Choose 1 or 2 · 2 · ^[12]$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Learning rate | Shrinkage applied to each boosting round; 0 < value ≤ 1 | number · unitless · this submission only |
| Boosting rounds | Number of trees fitted in sequence; 10 – 2000 | integer · this submission only |
| Maximum tree depth | Largest number of splits from root to leaf; 1 – 12 | integer · this submission only |
| Random seed | Fixes sampling so the same inputs give the same model | integer · recorded in the job specification |
| Maximum attempts | How many times the service may start the job, including recovery after a lost worker; 1 or 2 | integer · job specification maxAttempts |
| Limits (ceilings) | CPU 90 s · memory 1,073,741,824 bytes = 1 GiB · wall 300 s = 5 min · artifact 67,108,864 bytes = 64 MiB · cost 500,000 micro-units = 0.5 units, currency not recorded | per job · project ceilings |
| Request key | An idempotency key generated once per reviewed submission; the same key always returns the same job | text · job specification idempotencyKey |
| Manifest digest | A 64-character fingerprint of everything the job will use: model version, dataset version, parameters, limits | hex · shown in full on the job page |
| Lease | Time a worker may hold the job without reporting, 60 s; after it expires the supervisor may start the next attempt | seconds |
| Model version / Dataset version | The exact versions the job will read. The model version must be a draft predictive version you own; the dataset version must permit training and match the model’s currency | IDs + versions · model registry and /data rights |
| Training window | First and last month of data used to fit: Jan 2023 – Dec 2024, inclusive = 24 months | month range (count) · from the coverage step |
| Input ceiling | Largest job input the project accepts: 1,048,576 bytes = 1 MiB. Checked before queueing | bytes · job specification maxInputBytes |
| Queue position (receipt) | Rank among the project’s queued jobs at the moment of acceptance: 1 of 1 | integer of integer · can change |
| Queued at | UTC time the job service recorded the first “Queued” event; demo value 1 Dec 2026 12:00:00 UTC | UTC date and time · job service |

#### Keyboard and focus

- Tab order: model version, dataset version, learning rate, boosting rounds, depth, seed, maximum attempts, Review submission, state tabs.
- Invalid submit: focus moves to the error summary “There is a problem”; each entry links to its field; the field error text is read with the field.
- Valid submit: focus moves to the review heading; the review is a definition list read as “label, value”.
- Pending: “Waiting for the job ID” is announced once; “Check again” keeps focus and announces the outcome.
- No keyboard shortcut submits; Enter in a text field moves to review, never straight to sending.

#### Narrow widths (390 / 320)

- 390: one field per row; number fields use the numeric keypad; the review list stacks label above value.
- 320: long IDs break inside words; buttons are full width and 44 px high.
- 200% zoom: the limits tile wraps to five lines; nothing is cut off.

#### Reuse

- /deployments/jobs job specification (“Technical details”: Job, Manifest digest, Job specification digest, Attempts started “n of maxAttempts”) — The shared JobState fields, ceilings and attempt rules, exactly as the read-only preview shows them — A submission form in front of the same contract, with review-before-send and a receipt
- /models/builder predictive branch (“Model & configuration”, “Gradient-boosted trees · Advanced hyperparameters”) — The model family and compatibility checks — The parameters are entered here and nowhere else
- CommitPointSummary (prior boards) — Review of exactly what would be sent, with authority and action needed — Used for the reviewed draft
- Original 43 Developer/training — Intent: submit, progress, logs — Parameters appear only on this submission (the original leaked them into unrelated tabs)

#### Notes

◆ MERGED JobState contract and ceilings as shown on /deployments/jobs. ○ PROPOSED submission screen and its states; no job is created in this prototype. △ PROPOSED FIXTURE JOB-0412, RUN-3052, request key, queue position. Original 43 Developer/training. Implementation child: #105 (browser-authorized job submission). Real job execution was not exercised. ◇ FRAME BY STATE: pending, accepted, duplicate, notrainable, refused and overlimit replace the tiles so no state shows “Sends anything now? No” beside a receipt. Prototype limit: the engine shows one status line (“Fix the highlighted fields. Nothing was saved.”) plus per-field errors; the linked error summary and focus move in kbd are specification, not demonstrated. Cross-field refusals (model class, dataset permission and currency) are shown as states (notrainable, refused), not as live validation.

### G05-S07 · Job history preview

- **Route:** `/deployments/jobs · /deployments/jobs?example=retry-running`
- **Kind:** Reuse + new state
- **Issues:** #105 #112 #97
- **Lede:** Follow your training jobs: where each one is, how many attempts it has used, what it measured, and what you can do next. Stages come from recorded events only; there is no percentage bar.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S07.recovered` | Running after recovery | Evaluating · attempt 2 of 2 — The first worker stopped reporting; its lease ended at 12:01:01 and the job was queued again at 12:01:03. Attempt 2 holds a lease until 12:02:20. There is no retry after this attempt. | Request cancellation |
| `G05-S07.limit` | Resource limit | Resource limit exceeded — JOB-0410 used 1,073,741,825 bytes of memory against a ceiling of 1,073,741,824: “Over by 1 byte”. The job failed and the snapshot still records a lease. Recovery requires the supervisor to confirm that execution stopped. | Submit again → `G05-S06` |
| `G05-S07.queued` | Queued | Queued · position 1 of 2 — The job is waiting for a worker. Position is among your project’s queued jobs and can change when a job ahead is canceled. No start time is promised. | Request cancellation |
| `G05-S07.cancelpending` | Cancellation requested | Worker acknowledgement pending — The recorded request has reached the service. The snapshot has no acknowledgement that execution stopped. Closing this page only affects the browser. | Check again |
| `G05-S07.canceled` | Canceled | Canceled · acknowledged by the worker at 12:00:16 — Execution stopped. No output receipt was recorded, so there is no result. Measured use up to the stop is retained. | Submit again → `G05-S06` |
| `G05-S07.retry` | Retry queued | Attempt 1 of 2 stopped reporting · attempt 2 is queued — The worker stopped reporting and its lease ended at 12:01:01 UTC. The supervisor queued attempt 2 at 12:01:03 UTC under the same job ID, the same manifest and the same request key. You do not start a retry yourself; the supervisor does while attempts remain. | See attempt 2 |
| `G05-S07.completed` | Completed | Completed · output receipt OUT-0409 — Demo data. JOB-0409 finished on attempt 1 at 11:42:09 UTC and recorded output receipt OUT-0409 for run RUN-3051. Review its evidence before using the result. Completion is not approval. | Open benchmark and costs → `G05-S08` |
| `G05-S07.stale` | Not refreshed | Showing the last snapshot read at 12:01:22 UTC — The job service has not answered since. The stage shown may be out of date; nothing here is counting forward by itself. | Check again |
| `G05-S07.sample` | Sample only | Sample snapshot — not a live job — Synthetic snapshots illustrate the job record: Running after recovery, Cancellation requested, Cancellation acknowledged and Resource limit exceeded. Live job history, cancellation and recovery require an authorized service connection. | Back to JOB-0412 |
| `G05-S07.exhausted` | Failed, no attempt left | Failed · attempt 2 of 2 · no attempt is left — Demo data. JOB-0412 failed in Evaluating at 12:02:05 UTC on its second and last attempt. No lease is held, so there is nothing for the supervisor to recover and the job will not start again. No output receipt was recorded, so there is no result. A new request is needed to run again. | Submit again → `G05-S06` |
| `G05-S07.empty` | No jobs yet | You have not submitted a job in PRJ-011 — The job list was read and is empty. This is not a fault and not the same as “unavailable”: there are 0 jobs, so there are no stages, attempts or costs to show. | Submit a training job → `G05-S06` |
| `G05-S07.denied` | Not permitted | You can read JOB-0412 but you cannot cancel it — Your role in PRJ-011 is now read only. Requesting cancellation needs the builder role, even for a job you submitted. The stages, events and measurements stay readable. Nothing was sent. | Back to JOB-0412 |

#### Chart → table

JOB-0412: seconds recorded in each stage (seconds, Stage). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Stage | Latest recorded stage of the job: Queued, Preparing, Training, Evaluating, Publishing, Completed, Failed, Cancellation requested, Canceled. The shared contract also names Proving and Verifying; an ordinary training job does not pass through them and nothing on this screen requires them | status · job service event |
| Progress | The current stage and attempt, with the time of the last event. No percentage is shown because the contract records stages, not fractions. Loss and accuracy are shown only when a measurement event carries them | text |
| Attempt | Number of times the job has been started. “2 of 2” = attempt ÷ maxAttempts. “Before first attempt” while attempt = 0 | integer of integer |
| Queue position | Rank among this project’s queued jobs by queued time; 1 is next | integer of integer · can change |
| Seconds in stage | Timestamp of the next event − timestamp of the stage’s first event. 1 + 1 + 61 + 17 + 2 = 82 s from 12:00:00 to 12:01:22. A stage still running has no value | seconds · UTC events |
| Against ceiling | “Within ceiling” when measured ≤ ceiling, else “Over by n” in the resource’s unit; the share is measured ÷ ceiling. CPU 6 ÷ 90 = 6.7%. Memory 134,217,728 ÷ 1,073,741,824 = 12.5%. “Not measured” when the service recorded no value | status + % to 1 decimal |
| Not measured vs 0 | “Not measured” = the field is null. “0” = the service recorded zero (JOB-0410 cost 0 units). They are never merged | rule |
| Retry | The supervisor starting the next attempt of the same job after a lease expires, while attempts remain. Same job ID, manifest and request key. Not a browser action: for a failed job with no lease the contract says “A new request is needed to run again.” | service action · who: the supervisor |
| Who may act | Request cancellation and Submit again: the requester (builder role in the project). Next attempt and recovery of a stuck job: the supervisor. Review of a completed output: a reviewer. Summary field “Who acts” on /deployments/jobs | role per action |
| Submit again | Creating a new job from an old one’s settings. New job ID and new request key; the old job is unchanged | action |
| Output receipt | The record that a job produced an output for a named run. Without it nothing from the job can be used | ID · job service |
| Lease | Time a worker may hold a job without reporting: 60 s. Attempt 1 started 12:00:01, so its lease ended 12:01:01; attempt 2 started 12:01:20, so its lease runs to 12:02:20 | seconds · UTC · job specification leaseSeconds |
| Supervisor | The job service’s own recovery process. It is not a person and not a control on this page | service role |
| Last recorded event (UTC) | Time and stage of the newest event the job service recorded for the job, 1 Dec 2026. Nothing on the page counts forward from it | UTC time · job service |
| Result | “None yet” while the job can still finish; “None” when it ended without an output receipt; otherwise the output receipt and run ID | text or IDs |
| My jobs | Jobs in PRJ-011 submitted by you, by latest stage: 1 completed + 1 failed + 1 canceled + 1 running + 2 queued = 6 | integer · job service |

#### Keyboard and focus

- Tab order: jobs table region, row actions, chart region, “Exact values table” toggle, events region, measurements region, state tabs.
- Each table region is focusable and scrolls with arrow keys; captions are read first (“Recorded job events in service order”).
- A new event is announced politely as “JOB-0412: Evaluating, attempt 2” and does not move focus.
- Request cancellation opens a confirmation in place (not a dialog): focus moves to its heading; Escape or Cancel returns focus to the button with nothing sent.
- After “Check again” focus stays on the button and the result is announced.

#### Narrow widths (390 / 320)

- 390: summary tiles stack with JOB-0412 first; the jobs table scrolls sideways with Job first; the chart’s six stage bars share the width and the still-running stage keeps its “?” marker.
- 320: the chart shows its exact table by default; row actions sit under their row, 44 px high.
- 200% zoom: verified for the current preview at 720 CSS px (docs/session05-job-history.md); the list keeps the same region pattern.

#### Reuse

- /deployments/jobs (heading “Job history preview”; examples “Running after recovery”, “Cancellation requested”, “Cancellation acknowledged”, “Resource limit exceeded”) — Summary (“Affected model run”, “Last recorded event”, “Can the financial result be used?”, “Next step”, “Who acts”), “Recorded use against configured ceilings”, “Recorded job events in service order”, “Technical details” — A list of my jobs above the single-job view, queue position, the retry / submit-again distinction with who may do each (from the summary field “Who acts”), and the completed state with its receipt. Today the page shows job sample-retry-running and run sample-run-retry-running
- docs/session05-job-history.md — “The history preserves event order and attempt number. The measurements table distinguishes unavailable values from measured zero and retains the configured ceilings.” — The same rules applied to the list and the stage chart
- RecoveryPanel (prior boards) — Failure with retained context and one next action — Used for limit, cancel-pending and stale states
- Original 43 Developer/training — Intent: queued, running, completed with progress, pause, logs, download — Progress from recorded stages; logs = events table; pause and download held as decisions

#### Notes

◆ MERGED /deployments/jobs read-only preview with four synthetic examples; event times, ceilings and measurements for JOB-0412 are those of sample-retry-running. ○ PROPOSED my-jobs list, queue position, retry vs submit again and the who-may-act table (actors as in the current summary field “Who acts”). Implementation child: #105 (authorized job read, cancel and recovery routes). △ PROPOSED FIXTURE JOB-0409 – JOB-0414, OUT-0409, RUN-3051. Original 43 Developer/training. Real job execution and human screen-reader coverage were not exercised. ◇ FRAME BY STATE: every state names its own job in the context line; limit, queued, canceled and completed show that job’s tiles and hide the JOB-0412 stage chart; retry shows the list as of 12:01:03 UTC (JOB-0413 and JOB-0414 not yet queued, 4 jobs); exhausted shows JOB-0412 failed with the chart extended by 43 s of Evaluating (12:01:22 → 12:02:05; 82 + 43 = 125 s) △ PROPOSED FIXTURE; empty hides tiles, table and chart. Rows for JOB-0413, JOB-0411 and JOB-0410 open their own states (queued, canceled, limit). Prototype limit: the three JOB-0412 ledgers (events, recorded use, who may act) are not state-scoped and still render under empty.

### G05-S08 · Benchmark and costs

- **Route:** `/evaluation · /scenarios · /models/[slug]/compare`
- **Kind:** Reuse + new state
- **Issues:** #103 #99 #105
- **Lede:** What each model version is compared against, whether that comparison can be made yet, and what the runs cost in compute. Each figure names the run it came from.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S08.partial` | Partial | Not comparable yet — Both versions were scored by JOB-0409 on the same 5 matured held-out months; the earlier evaluation of v0.5 (EVAL-0440) covered other months and is not used. Seven months have no outcome yet, so no “better” or “worse” is stated and no headline metric is shown. The record EVAL-0463 is marked partial. | Request approval → `G05-S09` |
| `G05-S08.different` | Different data | These runs cannot be compared — EVAL-0440 scored v0.5 on Jan – Jun 2025 using DS-0102 v3, DS-0108 v5 and DS-0111 v2. This run scored v0.6 on Jul – Nov 2025 using DS-0102 v3 only. The data and the months differ, so no difference is worked out. | Submit a scoring job → `G05-S06` |
| `G05-S08.comparable` | Comparable | Comparable · same data, months, outcome and protocol — Demo data for 1 Jul 2027: all 12 held-out months matured for both versions. The comparison lists each metric with its sample size and interval, and the model, data and configuration differences between the versions. | Request approval → `G05-S09` |
| `G05-S08.nobench` | No benchmark | No benchmark series selected — Nothing has been chosen to compare this run against, so relative figures show “—” and no difference is worked out. The run’s own figures are unchanged. | Back to the benchmark |
| `G05-S08.noreceipt` | No result | No result: this job has not recorded an output receipt — JOB-0412 is still running. There is nothing to benchmark and nothing is estimated from a running job. Its recorded use so far (CPU 6 s, peak memory 128 MiB) is in the compute table. | Follow JOB-0412 → `G05-S07` |
| `G05-S08.nocost` | Cost not measured | Cost is not measured for 4 of 6 jobs — Two jobs recorded a cost (0.118 and 0). Four recorded none. The total is the sum of recorded values only and says how many jobs it covers. No currency is recorded, so no money amount is shown. | Back to the benchmark |
| `G05-S08.unavailable` | Unavailable | Evaluation service unavailable — The benchmark could not be read. The last values are not kept on screen. Your selection (v0.6, RUN-3051) is kept. | Try again |
| `G05-S08.denied` | Not permitted | You may not read EVAL-0463 — The evaluation of MDL-0012 v0.6 (RUN-3051) is limited to its model owner and the reviewer assigned to it, and this session is neither. Job compute and cost are read from the job service and stay visible. | Back to training jobs → `G05-S07` |
| `G05-S08.offline` | Offline | You are offline — The benchmark and cost tables were last read at 12:01 UTC on 1 Dec 2026 for v0.6, RUN-3051 and JOB-0409 – JOB-0414. Completed runs do not change; JOB-0412 may have finished since. | Check again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Benchmark | The reference a result is compared against: an earlier version on the same data (predictive), the baseline run (deterministic), or a stated reference portfolio (strategy) | named per class |
| Difference in closing cash | Run − baseline RUN-2291, Dec 2028 closing cash, worked out from unrounded values and then rounded. Local run: −927,715.40 − 1,196,312.88 = −2,124,028 USD. RUN-2292: −1,446,712.56 − 1,196,312.88 = −2,643,025 USD (subtracting the rounded figures would give −2,643,026) | USD · whole dollars · signed · MDL-0007 v1.3, ASM-0007 v4 |
| Runway | Number of full months before month-end cash first goes below zero; “24+” when it never does inside Jan 2027 – Dec 2028. RUN-2292: 19; RUN-2291: 24+ | months · integer |
| CPU time / Peak memory / Artifact size | CPU seconds used; largest memory held at any moment; size of the stored output. 1 GiB = 1,024 MiB = 1,073,741,824 bytes | s · MiB or GiB · MiB · job measurements |
| Same data and window? | Yes only when dataset version (or assumptions version) and evaluation months are identical for both sides; any exception is named | yes / no + exception |
| Comparable | Same dataset version, same evaluation months, same outcome definition, same protocol. All four must hold | yes / no with the failing item named |
| Partial evaluation | An evaluation over fewer months than the declared held-out window: 5 of 12 | months of months |
| Cost | Recorded costMicros ÷ 1,000,000. 118,000 ÷ 1,000,000 = 0.118 units. Currency not recorded, so no symbol | units · 3 decimals |
| Cost against ceiling | Cost ÷ 0.5 units. 0.118 ÷ 0.5 = 23.6%; 0 ÷ 0.5 = 0.0% | % to 1 decimal |
| CPU / memory / artifact against ceiling | 41 ÷ 90 = 45.6%; 402 ÷ 1,024 MiB = 39.3%; 12 ÷ 64 MiB = 18.8% | % to 1 decimal · JOB-0409 |
| Total recorded | Sum over jobs with a recorded value only: CPU 41 + 9 + 6 = 56 s; cost 0.118 + 0 = 0.118 units. The number of jobs covered is always shown | sum (n jobs) |
| Trading costs (strategy) | Fees 5 bps + slippage 10 bps = 15 bps of traded value at each monthly rebalance | basis points · BT-0031 setup |

#### Keyboard and focus

- Tab order: benchmark table region, cost table region, comparability table region, state tabs, actions.
- Each refused comparison is read as “Not comparable yet: 5 of 12 months matured”, never as an empty cell.
- “Not measured” is text in the cell, so it is read aloud; a dash is used only where a column does not apply and is read as “does not apply”.
- State change is announced politely; “Try again” keeps focus.

#### Narrow widths (390 / 320)

- 390: tiles stack; all three tables scroll sideways in their own regions with the first column first.
- 320: the cost table shows Job, Cost and Cost against ceiling first; other columns are reached by scrolling the region.
- 200% zoom: long row labels wrap; regions keep their scrollbars.

#### Reuse

- /evaluation reference sections “Financial validation · MDL-0007 v1.3 · RUN-2291 / RUN-2292” and “BT-0031 · momentum factor screener · historical simulation” — Protocol per class; “No accuracy score or train/test split applies”; benchmark “Equal-weight universe”; costs “5 bps fees + 10 bps slippage · monthly rebalance · next-open fills”; “Evidence about one defined historical simulation — not a forecast and not proof of real execution.” — One benchmark table across my models with a comparability test and the reason when a comparison is refused
- /scenarios (heading “Scenario Studio”: “Compare exact deterministic runs, prepare an unsubmitted conditional-generation request and inspect a recorded synthetic reference.”; section “Compare recorded cash scenarios”) and /models/[slug]/compare — Baseline vs changed-assumption comparison of exact runs (RUN-2291, RUN-2292, the local run); the local comparator of two model version files with matching run manifests — Entry from a job’s output receipt with run and version kept
- /evaluation “Evaluation states” — “Missing benchmark · No benchmark series selected · Relative metrics shown as —.”, “Stale · Model changed to v0.6-draft · EVAL-0440 still describes v0.5 only.” and the EVAL-0440 setup (“Train Jan 2021 – Dec 2024”, “Test Jan – Jun 2025 · out-of-time”, “Data DS-0102 v3 · DS-0108 v5 · DS-0111 v2”) — The comparability test that refuses EVAL-0440 as a benchmark for v0.6
- /deployments/jobs measurements table — Measured vs ceiling, “Not measured”, “units · currency not recorded” — A per-job cost table with totals that state how many jobs they cover
- RunIdentityBar (prior boards) — Run, model version, assumptions, source and privacy scope with the result — Used on every benchmark row
- Original 35 Developer/backtesting — Intent: results, analysis, comparison tabs (contents not pictured) — Comparable held-out results defined; optimizer held as a decision

#### Notes

◆ MERGED evaluation protocols per class, BT-0031 setup and the measurements table. ■ OBSERVED at 3% growth the local run carried −$927,715 closing cash into review and report. ○ PROPOSED comparability test and cost totals. △ PROPOSED FIXTURE EVAL-0463, RUN-3051 and job measurements for JOB-0409. Original 35 Developer/backtesting. Implementation children: #103 (comparable held-out evaluation), #105 (job cost read). BT-0031 and EVAL-0440 results are demo fixtures and are not repeated as performance. ◇ FRAME BY STATE: different, comparable, nobench and denied rewrite the MDL-0012 row and tile; noreceipt and unavailable hide tiles and table. The per-job compute ledger is read from the job service and stays visible by design.

### G05-S09 · Approvals

- **Route:** `/reviews/operation · /reviews/record`
- **Kind:** Reuse + new state
- **Issues:** #98 #105 #103 #97
- **Lede:** Ask for a release decision on one exact version, with the evaluation and data it was checked on. You can request; a different person decides.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S09.editing` | Editing | No request has been made — Choose the version, environment and approver. You cannot choose yourself: the person who owns a version cannot approve it. |  |
| `G05-S09.draft` | Reviewed draft | Reviewed · kept as a draft · not sent — Would send to Tomás Weber: MDL-0012 v0.6, Paper, EVAL-0463 (partial), OUT-0409, RUN-3051, DS-0102 v3 and your note. Sending needs the review service and your builder role. No approver has been told. | See a received request (demo) |
| `G05-S09.pending` | Awaiting decision | Request REQ-0073 received · awaiting decision — Demo data. Receipt from the review service: request REQ-0073, received 1 Dec 2026 12:20 UTC, assigned to Tomás Weber, for version digest of v0.6. Received is not approved. The version cannot be released yet. | See decision example |
| `G05-S09.approved` | Approved with conditions | REV-0072 · approved with conditions · v0.6 · Paper — Demo data. Decision receipt REV-0072 by Tomás Weber, 2 Dec 2026 09:14 UTC, bound to the v0.6 digest and EVAL-0463. Conditions: Paper only; re-evaluate when all 12 held-out months have matured. This is a review decision. It does not deploy anything and does not approve any financial result. | Open owned release → `G05-S10` |
| `G05-S09.refused` | Changes requested | Not approved · changes requested — Demo data. Decision on REQ-0073 by Tomás Weber, 2 Dec 2026 09:14 UTC: the partial held-out evidence is not enough for Paper use. The note and the request stay on the record. v0.5 remains the approved version. | Open benchmark and costs → `G05-S08` |
| `G05-S09.stale` | Version changed | This request no longer matches the version — v0.6 was replaced by v0.7 after the request was made. The request and any decision on it apply to v0.6 only and are kept for the record. v0.7 has no request. | Start a new request |
| `G05-S09.self` | Cannot self-approve | You cannot approve your own version — You are the owner of MDL-0012. The decision buttons are not shown to you; only the request form is. This is a rule of the role policy, not a fault. | Back to the request |
| `G05-S09.failed` | Not sent | The request was not sent — The review service did not answer. No request exists and no approver was told. Your reviewed draft is unchanged. | Back to the draft |
| `G05-S09.withdrawn` | Withdrawn | Request REQ-0073 withdrawn — Demo data. You withdrew the request on 1 Dec 2026 at 12:45 UTC, before a decision. The review service recorded the withdrawal; Tomás Weber no longer has it in his queue. v0.6 has no decision and cannot be released. | Start a new request |
| `G05-S09.expired` | Approval expired | REV-0072 no longer covers a new release — Demo data. The condition “re-evaluate when all 12 held-out months have matured” fell due on 1 Jul 2027 and no re-evaluation is recorded. The decision stays on the record for v0.6, but it cannot be quoted by a new release. A release already made is not changed by this page. | Open benchmark and costs → `G05-S08` |
| `G05-S09.noreviewer` | No reviewer | No reviewer is available in PRJ-011 — Nobody in this project holds the reviewer role apart from you, and you own MDL-0012. The request for v0.6 can be written and kept as a draft, but there is nobody to send it to. This is an empty list, not a fault. | Back to the request |
| `G05-S09.revoked` | Decision withdrawn | REV-0072 was withdrawn by the reviewer — Demo data. Tomás Weber withdrew the decision on 3 Dec 2026 at 10:02 UTC with the note “Paper use should wait until the held-out window has matured.” The decision stays on the record for v0.6 but no longer allows a release or a deployment. REL-0021 is marked “approval withdrawn”. | Start a new request |
| `G05-S09.offline` | Offline | You are offline · nothing was sent — The reviewed draft for MDL-0012 v0.6 (Paper, EVAL-0463, OUT-0409, RUN-3051) is kept in this browser. The approvals table shows what was last read at 12:01 UTC on 1 Dec 2026. | Back to the draft |

#### Fields

| Field | Detail |
|---|---|
| ver | Version to approve · Choose a version that has no decision yet. v0.5 already has REV-0058 · MDL-0012 v0.6 · ^MDL-0012 v0\.6$ |
| env | Environment requested · Choose where the release may be used · Paper · ^.+$ |
| who | Approver · Choose a reviewer in this project other than yourself · Tomás Weber (reviewer, risk) · ^(Tomás Weber\|Leila Haddad)  |
| why | What changed and what you are asking · Enter 12 to 500 characters. Do not include private data · v0.6 excludes DS-0111 v2. Held-out evidence is partial (5 of 12 months). Asking for Paper use only. · ^\S[\s\S]{10,498}\S$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Approval | A recorded review decision for one exact version (by digest) in one named environment, with conditions if any | record ID · decision · decider · UTC time |
| Request | A recorded ask for a decision; has its own ID and a received time. Received ≠ approved | REQ ID · review service |
| Covers | The version and environment a decision applies to. Nothing else is covered | vN.N · environment |
| Approved with conditions | Approved for the stated use provided the listed conditions hold; each condition is listed in words | status |
| Evidence quoted | The evaluation, output receipt, run and dataset version the request is based on; the approver sees exactly these | IDs |
| Separation of duties | The requester and the decider must be different people in the same project (pending the role-policy decision) | rule |
| Stale request | A request whose version has been replaced; kept, never re-pointed | status |
| Who may approve | A reviewer in the same project who is not the owner of the version; the owner may only request. Shown as a rule until the role-policy decision is made | role · review service |
| Environment requested | Where the release may be used if approved: Research or Paper. Production is not offered | one value |
| Approver | The reviewer the request is sent to. Must hold the reviewer role in PRJ-011 and must not own the version | person · role |
| Decision | Approved, approved with conditions, not approved (changes requested), or none yet; recorded with decider and UTC time | status · review decision receipt |
| Intended use | The use the requester states for the version, quoted to the approver and fixed on the release | text |
| Withdrawn / expired | Withdrawn = the requester cancelled before a decision. Expired = a dated condition of the decision fell due unmet; the decision stays on record but cannot be quoted by a new release | two statuses · review service |

#### Keyboard and focus

- Tab order: version, environment, approver, note, Review request, approvals table region, state tabs.
- Invalid submit: focus to the error summary; each entry links to its field. The note field announces remaining characters only when fewer than 50 remain.
- Valid submit: focus moves to the review heading; the draft status is announced politely.
- Decision states: focus lands on the decision heading; the conditions are a list read item by item.
- Withdraw asks for confirmation in place; Escape returns focus to the Withdraw button with nothing changed.

#### Narrow widths (390 / 320)

- 390: fields stack; the approvals table scrolls sideways with Record first.
- 320: the conditions list wraps; buttons are full width and 44 px high.
- 200% zoom: tiles stack; the long evidence line wraps at the separators.

#### Reuse

- /reviews/operation (heading “Selected operation review”) and /reviews/record — Review of prerequisites for a selected deployment or job with exact return focus; review record reader — A request form bound to a version, with pending / decided / stale states and a receipt for each
- /deployments release reference — “Review: approved with conditions (fixture). Artifact validation: not established. Deployment: … These are separate dimensions; the review label does not establish operational permission.” — The same separation kept: approval does not deploy
- /models registry “Review” column — not requested · in review · approved · approved with conditions — The states the column can show are the ones designed here
- /reviews (“Review · SME 12-month default classifier”: “Author Kenji Mori · reviewer Tomás Weber · approver Leila Haddad (data) + Tomás Weber (risk)”) and /evaluation “Evaluation states” — The fictional reviewers already named for MDL-0012, and “Stale · Model changed to v0.6-draft · EVAL-0440 still describes v0.5 only.” — The same people offered as approvers; the stale rule applied to approval requests
- CommitPointSummary (prior boards) — What would be sent, to whom, on what authority — Used for the reviewed draft

#### Notes

◆ MERGED /reviews/operation context and return focus; REV-0058 fixture wording. ○ PROPOSED request form and decision states; no request is sent in this prototype. △ PROPOSED FIXTURE REQ-0073, REV-0072, v0.7. Who may approve is an open decision. Implementation child: #98 (review request, decision receipt bound to the version digest). Signed-in tenant paths were not validated. ◇ FRAME BY STATE: every outcome state rewrites the “Request status” and, where it changes, the “Existing approval” tile. New state revoked (REV-0072 withdrawn 3 Dec 2026 10:02 UTC, reviewer note) △ PROPOSED FIXTURE, opened from G05-S10.revoked. Prototype limit: the approvals ledger is not state-scoped.

### G05-S10 · Owned release

- **Route:** `/deployments (release reference) · /models/[slug]/versions/[versionId]`
- **Kind:** Reuse + new state
- **Issues:** #105 #97
- **Lede:** A release fixes one approved version, its artifact, its evidence and its limits so that what is deployed can always be traced back. You own it; you cannot edit it after it is made.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S10.fixture` | Current fixture | Release reference for v0.5 · incomplete — Review, artifact validation and deployment are three separate facts: the review label does not establish operational permission, and the artifact has no usable digest. | Open environments → `G05-S11` |
| `G05-S10.gate` | Missing release gate | Draft · no release approval for this exact version — v0.6 has no decision bound to its digest. A fixture approval for v0.5 cannot be reused. The release cannot be created. | Request approval → `G05-S09` |
| `G05-S10.ready` | Ready to create | All four inputs are present for v0.6 — Demo data. Version digest, artifact digest from OUT-0409, evaluation EVAL-0463 and decision REV-0072 are present and name the same version. Creating the release records them together; it does not deploy. | See the created release |
| `G05-S10.created` | Created | REL-0021 created · immutable — Demo data. Receipt: release REL-0021, created 2 Dec 2026 09:40 UTC by Kenji Mori, for MDL-0012 v0.6, artifact digest in full, REV-0072, EVAL-0463, intended use Paper only. Read back from the release service. It cannot be edited; a change needs a new version and a new release. | Open environments → `G05-S11` |
| `G05-S10.mismatch` | Inputs disagree | The approval names a different version — REV-0058 covers v0.5; the artifact is from v0.6. A release must quote one version throughout, so it was not created. | Request approval → `G05-S09` |
| `G05-S10.expired` | Licence expired | A data licence this release depends on has expired — Demo data: licence LIC-D-0108 for DS-0108 has expired. The release record stays intact, but scoring is blocked until the custodian supplies current-use rights for the exact dataset version. | Check data coverage → `G05-S05` |
| `G05-S10.denied` | Not the owner | You can read this release but you do not own it — Only the model owner, Kenji Mori, can create a release for this model. Nothing was changed. | Back to versions → `G05-S03` |
| `G05-S10.pending` | Create not confirmed | Release requested · not confirmed — Demo data. The request to create a release for MDL-0012 v0.6 (REV-0072, EVAL-0463, artifact from OUT-0409) was sent at 09:40 UTC on 2 Dec 2026. No release ID has been read back, so no release is shown and nothing can be deployed from it yet. | Check again |
| `G05-S10.failed` | Not created | The release was not created — The release service did not answer. No release exists for MDL-0012 v0.6. The four inputs (version digest, artifact digest, EVAL-0463, REV-0072) are unchanged and still agree. | Back to the inputs |
| `G05-S10.revoked` | Approval withdrawn | REV-0072 was withdrawn by the reviewer — Demo data. Tomás Weber withdrew the decision on 3 Dec 2026 at 10:02 UTC. REL-0021 stays on the record and still names REV-0072, but it is marked “approval withdrawn” and cannot be deployed to any environment. Nothing that is already deployed was changed by the withdrawal. | Open approvals → `G05-S09` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Release | An immutable record that ties one version digest, one artifact digest, one evaluation, one review decision and the intended-use limits together | REL ID · created by · UTC time |
| Owned release | A release whose model owner is you. Only the owner can create it; nobody can edit it | rule |
| Artifact digest | The full 64-character fingerprint of the trained artifact. An abbreviated digest is not accepted | hex · job output receipt |
| Intended use | What the release may be used for, in words, with what it must not be used for | text · fixed at release |
| Review vs validation vs deployment | Three separate facts: a decision by a reviewer; a check that the artifact matches its digest; a record that an environment is serving it | three statuses, never merged |
| Rollback target | An earlier release that is approved, schema-compatible and has a full digest. None exists for MDL-0012 | yes / no with reason |
| Budget vs actual | Budget = a stated planning figure from the original story. Actual = measured cost. Actual is unknown, so no comparison is made | text |
| Consumers | The named systems that read scores from a deployment. Here: 2 fictional consumers in PRJ-011 | names · deployment record |
| Deployed as | The deployment and environment that serve this release, “Not deployed”, or “Never” | DEP ID · environment |
| Can it be deployed as recorded? | Yes only when the release has a full artifact digest, a decision for the same version and a named environment. v0.5 fails the first test | yes / no with the failing item |

#### Keyboard and focus

- Tab order: constraint cards in reading order (each card’s action is one button), releases table region, state tabs.
- A card with no action reads its reason (“A release without a full digest cannot be deployed or rolled back to.”) as part of the card.
- Create moves focus to the “REL-0021 created” heading and announces it; the receipt is a definition list.
- Back from environments returns with focus on the heading “Owned release”.

#### Narrow widths (390 / 320)

- 390: cards stack in one column; the releases table scrolls sideways with Release first.
- 320: card rows put label above value; digest text breaks inside words.
- 200% zoom: tiles and cards one column; no horizontal page scroll.

#### Reuse

- /deployments (heading “Deployment release and recovery”; section “Immutable release reference · MDL-0012 v0.5”; details “Artifact, evidence, access, runtime and intended-use constraints”) — Every constraint row quoted on the cards; the links “Inspect MDL-0012 v0.5”, “Review DEP-009 prerequisites”, “Inspect DEP-009 evidence” — A release list per model, the ready / created / mismatch states, and the create step with read-back
- /models/[slug]/versions/[versionId] — The route for one exact version identity (today it answers “Requested version unavailable”) — The release quotes the version; the version page links back to its release
- /models/builder tabs (“Versions”, “Releases” shown as “Prototype only — this interaction is not connected”) — The intent of a Releases tab — This screen is what that tab opens
- Original 38 Developer/deployment — Intent: status per environment with start / stop / configure — Release separated from environment; live writes held on G05-S12

#### Notes

◆ MERGED immutable release reference and its constraint list on /deployments (#572). ■ OBSERVED artifact digest unavailable; builder “Releases” tab not connected. ○ PROPOSED release list and create-with-read-back. △ PROPOSED FIXTURE REL-0021, REV-0072. Implementation child: #105 (release record with full artifact digest and read-back). Original 38 Developer/deployment. ◇ FRAME BY STATE: gate, ready, created, mismatch, pending, failed and revoked concern v0.6 and replace the v0.5 tiles, hide the v0.5 cards and set their own context line. Copy reworded from lib/m8/deployment-preview.ts: “C-12 / schema v5 (design reference); DS-0115 excluded in the original story” → “Configuration C-12 · input schema v5 · DS-0115 excluded”; the historic “200 USD/month budget” is not shown (no measured billing record). Prototype limit: the releases ledger is not state-scoped (it lists REL-0021 with △ in every state).

### G05-S11 · Deployment release and recovery

- **Route:** `/deployments · /deployments?state=degraded`
- **Kind:** Reuse + new state
- **Issues:** #105 #101
- **Lede:** See where each release is running, what state that environment is in, and what you may do there. Today only a Paper example exists; nothing here changes a running service.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S11.degraded` | Degraded | DEP-009 is deployed on late data — DS-0108 is 52 hours old against a 24-hour limit. Scores made now would use old inputs. Nothing on this page changes a running service. | Open monitoring → `G05-S13` |
| `G05-S11.stale` | Stale telemetry | Current status unknown — This is the last-known snapshot. Current freshness and service status are unknown and cached metrics are withheld. No healthy status is inferred. | Open monitoring → `G05-S13` |
| `G05-S11.reviewed` | Impact reviewed | Unsubmitted pause impact review — Scope PRJ-011 / DEP-009 / MDL-0012 v0.5. Intent: stop admission of new paper scores for the two consumers. No in-flight job is stopped or acknowledged here. No open orders or positions closed, no funds moved, no result approval revoked or granted. Authorization: not checked. Acknowledgement: not sent. | Record simulation only |
| `G05-S11.simulated` | Simulation recorded | Simulation recorded · no service action — SIM-DEP-009-1 · DEP-009 · MDL-0012 v0.5 · pause → paused. Authorization: not checked · service acknowledgement: not sent. Existing job leases and financial outputs were not changed. Navigation or reload clears this local history. | See what a real operation needs → `G05-S12` |
| `G05-S11.rollback` | Rollback blocked | Rollback blocked: no eligible immutable target with compatible evidence — v0.4 was rejected; v0.3 is schema-incompatible. No current artifact was replaced. No target is auto-selected. | Open owned release → `G05-S10` |
| `G05-S11.partial` | Partial rollout | 1 of 2 consumers acknowledged — One consumer acknowledged the release; the other is unavailable. A partial rollout is not acceptance of any financial result. | Open monitoring → `G05-S13` |
| `G05-S11.denied` | Permission denied | You are not authorized for this operation — Pausing or retiring DEP-009 needs the operator role in PRJ-011, granted by the owner service. A role label shown on this page grants nothing. Nothing was sent. | Back to DEP-009 |
| `G05-S11.notconfigured` | Not configured | No runtime — No runtime or consumer binding is selected for this environment, and no endpoint is available. This is “not configured”, not “down”. | See what is held → `G05-S12` |
| `G05-S11.unknown` | Unknown example | Deployment example unavailable — The requested state is unknown or repeated. No different deployment was substituted. | Choose the starting example |
| `G05-S11.queued` | Rollout pending | Rollout queued · no consumer has acknowledged — DEP-009 for MDL-0012 v0.5 is queued in Paper. Neither of the 2 consumers has acknowledged the artifact and configuration, so no score has been produced and there is no result to use. Queued is not deployed. | Back to DEP-009 |
| `G05-S11.offline` | Offline | You are offline — The DEP-009 example is part of this page and stays readable. An impact review can be prepared offline because it never leaves this page; it is still only a preview. | Back to DEP-009 |

#### Fields

| Field | Detail |
|---|---|
| op | Proposed operation · Choose an operation to preview · Pause new work · ^.+$ |
| reason | Review reason · Enter a reason between 12 and 500 characters for this local impact review. Do not include private data. · DS-0108 is 28 hours past its freshness limit · ^\S[\s\S]{10,498}\S$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Environment | A named place a release can run, with its own data, compute and permission scope: Research (offline preview), Paper (simulated scoring, no financial execution), Production (not available) | name · fixed list pending the naming decision |
| Deployment | A record that one release is served in one environment to named consumers | DEP ID |
| Stage | The deployment’s current recorded stage, e.g. Deployed (fixture), Queued, Partially deployed, Paused (simulation), Blocked | status · deployment record |
| Freshness | Hours since the newest input record: 52. Limit 24. Over by 52 − 24 = 28 hours | hours · DS-0108 · story fixture |
| Partial rollout | Consumers that acknowledged ÷ consumers named: 1 of 2 | count of count |
| Simulation receipt | SIM-DEP-009-n: a local record that a preview was made on this page; authorization not_checked, acknowledgement not_sent; cleared on reload | ID · this page only |
| Impact review | A statement of what an operation would do to jobs, consumers and financial effects, prepared before any operation | text · unsubmitted |
| Affected model run | The model version, project and deployment the state applies to, and whether a financial run or output receipt is linked | IDs + text |
| Last event | The newest recorded event for the deployment in this example, in words | text · deployment record |
| Next step · owner | The one next action and the role that owns it | text · role |
| Proposed operation / Review reason | The operation to preview (pause new work, rollback, retire) and a 12 to 500 character reason kept with the local impact review | one value · text |
| Consumers acknowledged | Consumers that confirmed they loaded the release ÷ consumers named: 0 of 2 queued, 1 of 2 partial | count of count |

#### Keyboard and focus

- Tab order: environment cards, state examples table region, proposed operation, review reason, Inspect proposed effect, state tabs.
- Invalid reason: the error “Enter a reason between 12 and 500 characters…” is tied to the field and focus returns to the field (current behaviour).
- Valid inspect: focus moves to the impact review heading; “Record simulation only” moves focus to the receipt heading.
- Choosing a state example updates the link (so Back returns to it) and announces the new stage.
- “Apply operation · unavailable” is a disabled button with its reason in text next to it, reachable by reading order.

#### Narrow widths (390 / 320)

- 390: environment cards stack; the state table scrolls sideways with State first; the form is one column.
- 320: checked for the current page at 320 (#572); fact lists put label above value.
- 200% zoom: cards one column; the long impact review wraps.

#### Reuse

- /deployments (heading “Deployment release and recovery”; “DEP-009 · paper-scoring decision”; chip “Demo deployment — no live service”) — All 15 labelled state examples, “Review a proposed operational effect” form (operation, reason, “Inspect proposed effect”), “Record simulation only”, “Apply operation · unavailable”, local simulation history — An environment row (Research / Paper / Production) above the deployment so a release’s place is visible; links from release and to monitoring keep deployment and version
- /deployments shell axes — “Data: Demo metadata · freshness issue”, “Compute: Simulated service”, “Verification: Not integrated”, “Environment: Paper” — Unchanged
- /deployments/jobs origin rule — “This navigation origin does not establish that this synthetic job belongs to that deployment.” — Kept: the Research card links to jobs without claiming they belong to DEP-009
- Original 38 Developer/deployment — Intent: development, staging, production status; requests, latency, uptime; start, stop, configure, metrics, logs — Environments designed; uptime not shown (no denominator); live writes held

#### Notes

◆ MERGED /deployments with 15 state examples, local pause / retirement preview and rejected rollback targets (#572). ○ PROPOSED environment row and its links. No fixture added: every DEP-009 value is the current page’s. Original 38 Developer/deployment. Live operations are unavailable and were not exercised. ◇ Each example row opens its own state (degraded, queued, partial, stale, rollback, simulated; missing release gate opens G05-S10.gate). FRAME BY STATE: stale, partial, queued, rollback and simulated rewrite the stage tiles; notconfigured and unknown hide tiles and rows. Copy reworded from lib/m8/deployment-preview.ts (“story consumers”, “in this independent story”, “in the story”, “local story”, not_checked / not_sent) into plain product language; stage labels keep the short “(fixture)” chip.

### G05-S12 · Production start, stop and configuration

- **Route:** `/deployments/production (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #105 #112
- **Lede:** Starting, stopping or reconfiguring a live service is not available. This page shows the decision that is needed first and what you can use until then.
- **Gated decision:** Live operation of a deployed model — A live start, stop or configuration change acts on a running service that other people and systems depend on. It needs a named permitted actor, one exact release (with a full artifact digest), one named environment, and an observed result from the runtime as the receipt. None of the four exists today.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S12.held` | Held | Held for an owner decision — Live start, stop and configuration changes are not available until the product and operations owners decide. Paper is the highest environment you can use today. | Open environments → `G05-S11` |
| `G05-S12.optionc` | If reads come first | If chosen: read-only production status — If read-only production status is chosen, you would see stage, the metrics window and logs for a production deployment, scoped to its release, with no write control. Stale or missing telemetry would be withheld exactly as on Paper. | Open monitoring → `G05-S13` |
| `G05-S12.denied` | If not permitted | If operations are allowed later: not your role — If live operations are allowed later, a model builder without the operator role would see the status and “You cannot start or stop this deployment. Ask an operator in PRJ-011.” with no control shown. | Open owned release → `G05-S10` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Permitted actor | A person whose role, checked by the owner service at the time of the operation, allows it. A label in the page grants nothing | role · owner service |
| Observed result | What the runtime reports after the operation: time, release digest, state. This, not the click, is the receipt | record |
| Held | A function the product does not offer until the named decision is made; shown with its owner and prerequisite | status |
| Requested vs acknowledged | Requested = this product recorded the ask. Acknowledged = the runtime confirmed it happened. Success is shown only for acknowledged | two statuses |
| Configuration version | A numbered, stored set of runtime settings for one deployment; a change creates the next number and is read back before it is called saved | integer · runtime contract (not yet defined) |

#### Keyboard and focus

- Tab order: decision panel (read as one region with heading), options list, the disabled action with its reason, requirements table region, state tabs.
- The held action is a disabled button that stays in the reading order with the text “Unavailable: held for an owner decision”; it cannot be activated by Enter or Space.
- State tabs follow the tabs pattern: arrow keys move, Enter selects, focus moves to the state heading.

#### Narrow widths (390 / 320)

- 390: the decision panel is one column; options are a list; the requirements table scrolls sideways with Operation first.
- 320: the disabled action is full width with its reason on the line below, 12 px or larger.
- 200% zoom: panel text wraps; no horizontal page scroll.

#### Reuse

- /deployments operation preview — “Authorization: Not checked · service operation unavailable”, “Acknowledgement: Not sent · no service response or durable receipt”, “Apply operation · unavailable” — The same wording as the holding position for production
- /deployments/jobs cancellation rule — “Worker acknowledgement pending”: requested is not canceled — The same requested / acknowledged split for start, stop, configure and rollback
- Original 38 Developer/deployment — Intent only: start, stop, configure per environment — No working control; decision recorded in the tracker

#### Notes

■ OBSERVED “Live operations are unavailable.” on /deployments. ○ PROPOSED gated concept: no control works. Tenant write paths and external operations were not exercised in the 10 Dec audit. Original 38 Developer/deployment. ◇ State copy rewritten without “Concept only” and UI narration; issue and screen references removed from the gate text (owner #105 stays in meta.decisions).

### G05-S13 · Monitoring, alerts and logs

- **Route:** `/deployments#h-slo · /evidence/operation · /deployments/jobs`
- **Kind:** Reuse + new state
- **Issues:** #105 #101 #112
- **Lede:** What the deployed version measured in a stated window, which alerts are open and who has seen them, and the recorded events behind them. If telemetry is old or missing, the numbers are withheld.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S13.open` | Alert open | 1 alert open · not acknowledged — Input freshness for DS-0108 is 28 hours over its limit. The other two rules are within limit. Two measures have no rule because nothing was recorded to compute them. | Assign follow-up → `G05-S14` |
| `G05-S13.withheld` | Telemetry withheld | Telemetry withheld for stale telemetry — Telemetry for DEP-009 is stale, so no current value or healthy status is inferred. The tiles show “Withheld”, not the last numbers and not zero. | Open environments → `G05-S11` |
| `G05-S13.ackdraft` | Acknowledgement draft | Prepared · not recorded — Would record: ALR-0031 acknowledged by Kenji Mori for DEP-009 / MDL-0012 v0.5 with your note. The alert service is not connected, so the alert still shows “Not acknowledged” to everyone else. | See a recorded acknowledgement (demo) |
| `G05-S13.acked` | Acknowledged | ALR-0031 acknowledged · receipt ACK-0019 — Demo data. Recorded by the alert service 1 Dec 2026 12:31 UTC: acknowledged by Kenji Mori, for DEP-009 and MDL-0012 v0.5. The alert stays open until freshness is back under 24 hours; acknowledging did not change the deployment. | Open environments → `G05-S11` |
| `G05-S13.nowindow` | No window | No time series exists for this deployment — The window’s start and end were not recorded, so there is no chart over time: only the five fixed values in the table. A chart appears when a service supplies dated observations. | Back to the open alert |
| `G05-S13.quiet` | No alerts | No open alerts in the stated window — Demo data. Every rule with data is within its limit. Two measures still have no rule; “no alerts” does not mean they are healthy. | Open environments → `G05-S11` |
| `G05-S13.notdelivered` | Alert not delivered | The alert was raised but nobody was notified — Demo data. ALR-0031 exists in the product, but no delivery channel is configured for PRJ-011, so no person received it. It is listed here for anyone with the operator or builder role who opens this page. | Assign follow-up → `G05-S14` |
| `G05-S13.offline` | Offline | You are offline — Shown as last read. An acknowledgement cannot be recorded offline; your draft note is kept. | Check again |
| `G05-S13.ackpending` | Sent, not confirmed | Acknowledgement sent · not confirmed — Demo data. Your acknowledgement of ALR-0031 for DEP-009 / MDL-0012 v0.5 was sent at 12:31 UTC on 1 Dec 2026. No receipt has come back, so the alert still shows “Not acknowledged”. | Check again |
| `G05-S13.already` | Already acknowledged | ALR-0031 was already acknowledged by Ana Ribeiro — Demo data. Receipt ACK-0018, 1 Dec 2026 12:28 UTC, for DEP-009 and MDL-0012 v0.5. Your acknowledgement was not recorded over hers and your note is kept as a draft. The alert is still open. | Assign follow-up → `G05-S14` |
| `G05-S13.denied` | Not permitted | You can read alerts for DEP-009 but not acknowledge them — Acknowledging needs the operator role in PRJ-011 or ownership of the deployed model, and this session has neither. The alert ALR-0031, the metrics and the logs stay readable. Nothing was recorded. | Assign follow-up → `G05-S14` |
| `G05-S13.resolved` | Alert closed | ALR-0031 closed · freshness back under 24 hours — Demo data. The newest DS-0108 record was 3 hours old at 2 Dec 2026 08:10 UTC, against the 24-hour limit, and the alert service closed ALR-0031 at that time. ACK-0019 and INC-0012 stay on the record. Closing the alert did not change the deployment or approve any score made on late data. | Open environments → `G05-S11` |

#### Fields

| Field | Detail |
|---|---|
| ack | Acknowledge alert · Choose the alert · ALR-0031 · Input freshness over 24 hours · ^.+$ |
| note | What you checked · Enter 12 to 300 characters. Do not include private data · Confirmed DS-0108 v5 is the pinned input; asked the data custodian for a refresh time · ^\S[\s\S]{10,298}\S$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Monitoring window | The period the metrics cover. Here: the original simulated 24-hour window; start and end timestamps not recorded | duration · start/end required for a service window |
| Input freshness | Hours since the newest input record of the named dataset: 52. Over limit by 52 − 24 = 28 | hours · DS-0108 |
| Request error rate | Errors ÷ requests in the window: 7 ÷ 3,412 = 0.21% (0.2052% before rounding). A transport statistic, not model quality | % to 2 decimals · with numerator and denominator |
| Latency p50 / p95 | The 50th and 95th percentile request time: 38 / 112 ms. Fixture values; raw timings unavailable | milliseconds |
| Availability | Not shown: no denominator (expected service time) is recorded. “Unknown”, never 100% or 0% | text |
| Alert | A recorded breach of one rule for one deployment and version, with its measured value | ALR ID |
| Acknowledged | A named person recorded that they have seen the alert and own the next step; has its own receipt and time. Does not close the alert | ACK ID · person · UTC time |
| Incident | A record grouping an alert’s investigation: INC-0012 | INC ID |
| Withheld | A value exists from an earlier time but is not shown because it may no longer be true | text |
| Limit | The threshold in the alert rule: freshness 24 hours, request errors 1%, latency p95 250 ms. Demo limits from the example deployment | unit of the metric |
| Opened | When the rule was first breached. Only an original clock time (07:48) exists; the date and timezone were not recorded | time · “date not recorded” shown in words |
| Status | Open (breach continues), closed (back within limit), “Within limit” (rule has data, no breach) or “No rule” (nothing recorded to compute it) | status per rule |
| Drift / delayed-label quality | How far inputs have moved from training data, and accuracy once outcomes are known. Both “Unknown”: no distribution and no matured labels are recorded for DEP-009 | text · never replaced by uptime or request success |
| Scores described as affected | 1104, a count stated in the example incident story; no records were inspected to confirm it | integer · story value, not a measurement |

#### Keyboard and focus

- Tab order: alerts table region, row action, metrics table region, logs region, acknowledge alert, note, Review acknowledgement, state tabs.
- A new alert is announced assertively once: “Alert: input freshness 28 hours over limit, DEP-009”. Routine refreshes are announced politely.
- Acknowledgement review: focus moves to the review heading; the recorded state moves focus to the receipt heading.
- “Withheld” and “Unknown” are text in the cell, so they are read aloud.
- Tables are focusable scroll regions with captions read first.

#### Narrow widths (390 / 320)

- 390: tiles stack; the alerts table scrolls sideways with Alert first; metrics and logs keep their own regions.
- 320: the acknowledge form is one column; buttons full width, 44 px high.
- 200% zoom: limit text wraps under its value; no horizontal page scroll.

#### Reuse

- /deployments section “Incident and monitoring scope” (table caption “Fixed illustration, not current telemetry; each value keeps its source and unit”) and “INC-0012 · investigate the original freshness story” — Five metric rows with denominators and limits; the withheld rule “Telemetry withheld for …”; the four story log lines — An alerts list with rule, acknowledgement and incident; acknowledgement draft and receipt; “no rule” rows for measures without data
- /evidence/operation (heading “Selected operation evidence”) — Evidence context for the selected deployment or job with return focus — Linked from each alert so the evidence opens for the same deployment and version
- /deployments/jobs events table — “Recorded job events in service order” — The same events pattern for deployment logs
- Original 41 Developer/monitoring — Intent: per-model environment, accuracy, response time, uptime, error rate, refresh, alerts — Uptime and accuracy not shown without data; alert acknowledgement tied to the deployed version

#### Notes

◆ MERGED incident and monitoring scope, withheld rule and INC-0012 story on /deployments. ■ OBSERVED window timestamps not recorded; no chart is drawn because no series exists. ○ PROPOSED alerts list and acknowledgement. △ PROPOSED FIXTURE ALR-0031, ACK-0019. Original 41 Developer/monitoring. Implementation children: #105 (dated telemetry window, alert and acknowledgement record), #101 (scoped operation evidence). Alert routing is an open decision. ◇ FRAME BY STATE: withheld replaces the tiles and the Measured column with “Withheld”; acked and already show the acknowledgement receipt in the alert row; quiet and resolved rewrite the freshness tile and alert row. 3412 and 1104 are shown with thousands separators; “Story limit”, “original fixture” and “original story” were removed from the cells. Prototype limit: the fixed-illustration ledger is not state-scoped, so its labelled demo values still render under withheld. The acknowledge select has one option because ALR-0031 is the only open alert in the fixture. Row marker △ on ALR-0031 marks a proposed-fixture record. ○ No chart by design: no window start or end is recorded (nowindow).

### G05-S14 · Projects and source-linked collaboration

- **Route:** `/collaboration`
- **Kind:** Reuse + new state
- **Issues:** #109 #95 #105
- **Lede:** Work other people have asked you to do, and work you have asked of them. Each assignment points at one exact model version, run, job or alert, so nobody has to guess what it is about.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G05-S14.inbox` | Assigned to me | 1 assignment is open for you — TSK-0044 keeps its source: RUN-2292 of MDL-0007 v1.3 with ASM-0007 v4. “This reference stays attached to its original snapshot”: if a newer run exists, the assignment still points at RUN-2292. | Open source result → `G05-S08` |
| `G05-S14.draft` | Draft kept | Kept in this browser session · not sent — Would create: an assignment about PRJ-011 / DEP-009 / ALR-0031 / INC-0012 for the data custodian role, with your question and proposed remediation. Creating it needs the assignment service and a named current member. No task exists and nobody was notified. | See a created assignment (demo) |
| `G05-S14.pending` | Sent, not delivered | TSK-0045 created · delivery not confirmed — Demo data. The assignment exists (created 1 Dec 2026 12:40 UTC) but the assignee has not opened it and no delivery acknowledgement was recorded. It is not “delivered”. | See accepted example |
| `G05-S14.accepted` | Accepted | TSK-0045 accepted by Priya Nair — Demo data. Receipt: opened 1 Dec 2026 13:02 UTC, accepted 13:05 UTC by Priya Nair, for DEP-009 / ALR-0031. Accepted means she owns the next step; it is not a fix and not an approval of any result. | Open monitoring → `G05-S13` |
| `G05-S14.declined` | Declined | TSK-0045 declined · no owner — Demo data. The assignee declined with the note “Not the custodian for DS-0108”. The assignment has no owner and the alert is still open. | Choose another member |
| `G05-S14.revoked` | Access revoked | Access revoked — Your access to PRJ-014 was revoked. Assignment text, the source run and the member list are no longer shown. TSK-0044 is listed by ID only so you can tell the project owner which one it was. | Back to developer work → `G05-S01` |
| `G05-S14.expired` | Membership expired | Membership expired — Your membership of PRJ-014 has passed its end date. Drafts you wrote stay in this browser, but nothing can be created and the source run is not shown. | Back to developer work → `G05-S01` |
| `G05-S14.wrongproject` | Wrong project | A run from another project cannot be attached here. — You chose RUN-2292 (PRJ-014) while working in PRJ-011. Each assignment belongs to the project of its source. Nothing was created. | Back to the form |
| `G05-S14.offline` | Offline | You are offline — Nothing was sent while offline. When you are back online the page says “Back online. Review again to continue; nothing was sent while offline.” | Back online |
| `G05-S14.none` | Nothing assigned | No assignments in this project yet — An empty list. Nothing is assigned to you and you have assigned nothing in this project. |  |
| `G05-S14.failed` | Not created | The assignment was not created — The assignment service did not answer. No task exists and nobody was notified. Your draft about PRJ-011 / DEP-009 / ALR-0031 / INC-0012 is unchanged in this browser. | Back to the draft |
| `G05-S14.newer` | Newer run exists | A newer run exists · TSK-0044 still points at RUN-2292 — Demo data. RUN-2293 was recorded for MDL-0007 v1.3 after the assignment was made. The assignment is not moved to it: what Ana Ribeiro asked about is RUN-2292 (2% growth, runway 19 months), and that is what opens from here. | Open source result → `G05-S08` |

#### Fields

| Field | Detail |
|---|---|
| src | Source · Choose the exact record this is about · PRJ-011 · DEP-009 · ALR-0031 · INC-0012 · ^.+$ |
| to | Assign to · Choose a current member of the source’s project, or the custodian role for its dataset · Data custodian for DS-0108 (role) · ^.+$ |
| ask | Discussion: what you are asking · Enter 12 to 500 characters. Do not include private data · DS-0108 is 28 hours past its 24-hour limit. When will it be refreshed? · ^\S[\s\S]{10,498}\S$ |
| fix | Proposed remediation · Enter 12 to 500 characters · Refresh the connector credential, then confirm the newest record time here · ^\S[\s\S]{10,498}\S$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Assignment | A request to a named current member of a project about one exact source record, with a question and a proposed remediation | TSK ID · assignments service |
| Source | The exact record the assignment is about: project + model version + run, job, deployment or alert. It never changes after creation | IDs |
| Runway (RUN-2292) | Number of full months before month-end cash first goes below zero: 19 months, first negative month Aug 2028, at 2% growth | months · integer · MDL-0007 v1.3 · ASM-0007 v4 · demo fixture |
| Status | Draft (this browser only) → created → accepted or declined → closed by the assigner. “Delivered” is shown only with an acknowledgement | status |
| Delivery | Whether the assignee’s session recorded opening it, with UTC time. “Not sent” for drafts; “not confirmed” after creation without an open | text · UTC time |
| Reviewer role | “Review packets for selected model runs. Can comment; cannot change data, models or members.” | role · /collaboration ROLES |
| Access condition | Active member, access revoked, membership expired, or no access to this project; checked when the page opens and before anything is created | status · owner service |
| Assign to | The person or role that will own the next step. A role (data custodian) is resolved to a named current member before the assignment is created | person or role · membership service |
| Discussion / Proposed remediation | Your question and the fix you suggest, 12 to 500 characters each, kept with the assignment | text · required |
| Closing cash (RUN-2292) | Month-end cash for Dec 2028 at 2% growth: −1,446,713 USD | USD · whole dollars · signed · MDL-0007 v1.3 · ASM-0007 v4 |

#### Keyboard and focus

- Tab order: project picker, assignments table region, row actions, source, assign to, discussion, proposed remediation, Review assignment, state tabs.
- Invalid submit: focus moves to the first invalid field and its error is read (current behaviour of the collaboration drafts); an error summary lists all problems.
- Valid submit: focus moves to the review heading “Review the exact discussion and remediation below”.
- Changing project clears the review, keeps each project’s own draft, and announces the new project name.
- Access-lost states use an alert; focus moves to the state heading and the form is removed from the tab order.

#### Narrow widths (390 / 320)

- 390: tiles stack; the assignments table scrolls sideways with Assignment first; the form is one column (checked for the current drafts at 390).
- 320: the source select wraps its long option text; buttons are full width and 44 px high.
- 200% zoom: fields keep their labels above; the review list stacks.

#### Reuse

- /collaboration (heading “Projects and source-linked collaboration”: “Inspect fictional project scope and prepare unsubmitted drafts. Current service identity and grants are checked separately.”) — Project picker, access conditions (“Active member (can invite)”, “Access revoked”, “Membership expired”, “No access to this project”), source-linked remediation draft with source run, comment and remediation, per-field errors, review of exactly what would be kept, offline guard — Assigned-to-me and assigned-by-me lists; an assignee; sources beyond runs (job, deployment, alert); created / accepted / declined states with receipts
- collaboration-project-overview — “No budget, due date, member assignment or notification is inferred.”, “This reference stays attached to its original snapshot”, “A run from another project cannot be attached here.” — The same sentences kept on the new states
- LocalDraftCard and BoundContextBar (prior boards) — Draft scope label and bound source context — Used for the kept draft and for each assignment row
- Original 37 Developer/collaboration — Intent: owners and collaborators, invitation, team updates, discussion — Assignments designed for developer work; invitations and discussion storage are on G08

#### Notes

◆ MERGED collaboration drafts, access conditions and offline guard (#464, #598). ■ OBSERVED the fixtures name PRJ-011 “SME credit models” here and “SME Credit Pilot” on /models and /deployments; the collaboration fixture supplies no members or tasks for PRJ-011 (“Empty project example. No linked analyses, members or tasks are supplied for PRJ-011.”), so the PRJ-011 members and Kenji Mori’s reviewer role in PRJ-014 are proposed fixtures. ○ PROPOSED assignment lists and delivery states; nothing is sent in this prototype. △ PROPOSED FIXTURE TSK-0044, TSK-0045 and their receipts. Implementation child: #109 (assignment storage, delivery acknowledgement, membership check). Original 37 Developer/collaboration. Signed-in tenant paths were not validated. ◇ FRAME BY STATE: pending, accepted and declined rewrite the TSK-0045 row; revoked and expired show TSK-0044 by ID only; none hides the table. Prototype limit: cross-field validation (a PRJ-014 run while working in PRJ-011) is shown by the wrongproject state; the engine validates one field against one pattern. Row marker △ marks proposed-fixture records (TSK-0044, TSK-0045), explained by the context chip.

## Dependencies

- Authenticated, durable model-version API (#82; the registry text names #58, #59, #81 and #82). At eace4cf7 /models?source=persisted answers “Persisted registry unavailable” and /workspace/models is read-only (“Running or activating a model is not offered here”). Create, edit and save-with-readback on G05-S03 and G05-S04 stay proposed fixtures until it lands.
- Browser-authorized job routes from the shared JobState contract: submit with an idempotency key, read by job ID with immutable run and manifest identity, cancel, and supervisor recovery (docs/session05-job-history.md: “An enabled live history view needs browser authentication, an authorized job read with immutable run and manifest identity, and Session 01’s mounted cancellation and recovery routes”). G05-S06 and G05-S07 depend on it.
- A recorded link from a job to a financial or evaluation run. Today the job contract records “no linkage to a financial run”, so /deployments/jobs offers no review or export. The handoff job → output receipt → evaluation on G05-S07 and G05-S08 needs that field.
- A complete artifact digest for each release. The current release reference says “Artifact digest: Unavailable. The original abbreviated 7d1a…3c is not a usable immutable digest.” G05-S10 cannot mark a release immutable without it.
- Review submission, reviewer identity and decision receipt (#98) bound to the exact version digest and evaluation. REV-0058 is a fixture, “not an owner-service approval”. G05-S09 authoritative state depends on the service.
- Dataset version, rights and current-use decision reads (#100): coverage on G05-S05 is computed only from versions the session may read; a dataset with unknown rights shows “Unavailable”, never 0%.
- A service-backed telemetry window with start and end timestamps, alert routing and an acknowledgement record tied to the deployed version (#105, #101). The current page states the window timestamps were not recorded and withholds telemetry in stale, failed and inactive stories.
- Assignment storage, delivery acknowledgement and membership checks (#109). /collaboration keeps drafts in this tab only: “no invitation, email, permission, task or message is created.”
- Screen reader behaviour and signed-in tenant paths were not validated in the 10 Dec 2026 audit; real job execution was not exercised (docs/session05-job-history.md). Each needs separate validation before any state here is called verified.

## Unresolved decisions

- Requester-started retry of a failed job. The current job contract lets only the supervisor start the next attempt (after a lease expires); for a failed job with no lease it says “A new request is needed to run again.” A) keep supervisor recovery + Submit again (recommended; matches the contract), B) add a requester retry that reuses the job ID while attempts remain. Decided by the job-service owner with #105 / #112; until decided G05-S07 shows no Retry button.
- Pause for training jobs (Original 43 shows pause). The shared job contract has cancel_requested and canceled, and no paused stage. A) keep cancel + submit again (recommended; matches the contract), B) add a pause/resume stage with its own lease rules. Decided by the job-service owner with #105 / #112; blocks any pause control on G05-S07.
- Environment names. The originals show development / staging / production; the product today uses Research (offline preview), Paper (DEP-009) and no production runtime. A) keep Research → Paper → Production, B) rename to the historic three. Decided by the product owner with #105; blocks the labels on G05-S11.
- Live start, stop and configuration writes to a production runtime (Original 38). Held as a gated decision on G05-S12: who is a permitted actor, which exact release and environment, and what observed result is the receipt. Decided by the product owner and the operations owner with #105.
- Who may approve a release, and whether the model owner may approve their own version. Recommended: a second person with the reviewer role in the same project; the owner can only request. Decided by the workspace owner role policy with #98; blocks the authoritative state on G05-S09.
- Licensed market data (Original 40): which asset classes, symbols, frequency, latency / freshness, sample / date preview, and stream or export rights GeFi may offer. No market data source is connected. Decided by the product owner with the data-rights owner (#100); until then G05-S05 shows “Unavailable: no licensed market data source” and no stream or export control.
- Optimizer, live monitor and analysis tabs for backtesting (Original 35 names the tabs; their contents were not pictured). Recommended: no optimizer until optimisation constraints and a held-out protocol are defined; comparison reuses /models/[slug]/compare and /scenarios. Decided by the evaluation owner with #103; blocks nothing on this board.
- Funding progress on a model row (Original 42). Funding association is not part of the registry. Decided with G09 (#110); until then “My models” has no funding column.
- Total Funding tile and funding events on the developer overview (Original 39 shows a “Total Funding” tile and “Received … funding” activity). Omitted from G05-S01 until G09 (#110) decides whether and how funding is associated with a model, bot or bounty and what record evidences it; no funding figure or event is shown or estimated. Decided with G09 (#110).
- Tests association on a model row (Original 42): whether “tests” means evaluation records bound to a version (recommended) or a separate test suite. Decided by the evaluation owner with #103; G05-S03 shows evaluation records only.
- Download of a trained artifact (Original 43). Needs artifact transport, rights on the training data (DS-0102 v3 is compute-only) and an output receipt. Recommended: no download from the job page; open the output receipt instead. Decided by the data-rights owner with #100 / #105.
- Currency of job cost. The contract records cost in micro-units of an unstated currency (“units · currency not recorded”). Decide the currency and price source before any money figure, budget or billing is shown. Decided by the job-service owner; billing itself stays outside this board.
- Project name for PRJ-011. /models calls it “SME Credit Pilot”; the collaboration fixtures call it “SME credit models”. One name must be chosen by the fixture owner (#96) before assignments quote it.
- Alert routing: who receives a deployment alert and by which channel. No message channel is connected. Recommended: in-product inbox for project members with the operator role; no email until a delivery acknowledgement exists. Decided by the operations owner with #105 / #109; blocks the “delivered” state on G05-S13.

## Acceptance evidence

- Audit acceptance test for G05: for one named version, MDL-0012 v0.6, a developer can trace the source (DS-0102 v3, G05-S05), the attempt (JOB-0412, attempt 2 of 2, G05-S07), the result (output receipt OUT-0409 · RUN-3051 · EVAL-0463, G05-S08) and the environment (release REL-0021 for Paper, not deployed, G05-S10; the deployed v0.5 is DEP-009 · Paper, G05-S11), identify a failure (JOB-0410 “Resource limit exceeded”, over by 1 byte, G05-S07) and see who may retry (the supervisor starts the next attempt; the requester submits again; table “Who may act on a job”, G05-S07) and who may approve (a reviewer other than the owner, G05-S09).
- My models: /models?source=demo lists 6 demo models with lifecycle counts draft 2 + validated 2 + approved 1 + deployed 1 = 6, and for Kenji Mori: owned 1 (MDL-0012) + assigned to me 1 (MDL-0007) + other project models 4 = 6. Lifecycle, review and execution capability are three separate columns.
- Persisted source: /models?source=persisted shows “Persisted registry unavailable” with the action “Check authorized workspace access”; demo fixtures are never substituted.
- Authorized registry: /workspace/models?project=<id>&version=<id> reopens the same project and version after reload; a project outside the session grants shows “This project is not among this session’s current grants.” and no rows.
- Version handoff: saving a builder change never alters v0.5; it creates draft v0.6 with its own ID, and the read-back panel shows the stored values. A save without read-back shows “Saved state not confirmed” and the draft stays in this browser.
- Coverage: SNP-0031 shows 11 of 12 requested months (91.7%), 2,530 rows, Aug 2026 missing (no file received), and SNP-0029 shows “Unavailable: rights unknown” with no percentage.
- Backtest window: MDL-0012 window is 24 training + 6 validation + 12 held-out months = 42; as of 1 Dec 2026 labels have matured for 5 of the 12 held-out months, so held-out comparison is “Not comparable yet”.
- Strategy window: BT-0031 Jan 2015 – Dec 2024 = 120 months = 36 training-only + 84 out-of-sample (7 one-year folds, 2018–2024); cost per rebalance = 5 bps fees + 10 bps slippage = 15 bps.
- Training parameters (learning rate, boosting rounds, depth, seed) appear only on the training submission G05-S06 and in the read-only job specification; no other screen has a parameter control.
- Deterministic model: selecting MDL-0007 on the training submission shows “No training applies to a deterministic model” and offers Open model builder; no job is created.
- Queue: 6 jobs = 1 completed + 1 failed + 1 canceled + 1 running + 2 queued. JOB-0412 shows “Running after recovery”, attempt 2 of 2, stage Evaluating, and recorded stage time 1 + 1 + 61 + 17 + 2 = 82 s before Evaluating started.
- Measured zero vs unavailable: JOB-0410 shows cost “0 units · currency not recorded” (measured zero); JOB-0412 shows cost “Not measured”; wall time shows “Not measured” for every job.
- Retry: while attempts remain, the supervisor starts the next attempt under the same job ID after a lost worker (JOB-0412: attempt 1 → 2); the page has no browser retry button. JOB-0412 at attempt 2 of 2 has no attempt left, and “Submit again” opens G05-S06 prefilled, creating a new job ID with a new request key. The table “Who may act on a job” names the actor for retry, cancellation, recovery, submit again and review.
- Cancellation: after Request cancellation the screen shows “Worker acknowledgement pending” and never “Canceled” until the canceled event is recorded.
- Approval: an approval recorded for v0.5 is shown as “Does not cover v0.6”; changing the version after requesting approval marks the request stale and keeps the reviewer note.
- Environment: /deployments?state=degraded shows input freshness 52 hours against a 24-hour limit, exceeded by 28 hours, and request errors 7 / 3,412 = 0.21%; /deployments?state=stale withholds every metric.
- Production: G05-S12 has no working start, stop or configure control; the held action is disabled and the page states the decision, owner and prerequisite.
- Assignments: an assignment keeps its source run and model version; a run from another project cannot be attached; the kept draft says “Kept in this browser session · not sent”.
- Form rules: on G05-S06 choosing MDL-0012 v0.5, MDL-0007 v1.3 or DS-0111 v2 is refused with a message naming the reason; on G05-S09 choosing v0.5 (already decided by REV-0058) or Kenji Mori as approver is refused; every default value passes its rule.
- Zero, missing and unavailable stay distinct: a month with a file of 0 rows counts as covered and shows 0 (G05-S05.zero); a month with no file shows “missing”; unknown rights or no read permission show “Unavailable” with no percentage; an empty job list shows 0 jobs (G05-S07.empty), not “unavailable”.
- Last attempt failed: G05-S07.exhausted shows JOB-0412 failed on attempt 2 of 2 with no lease, no retry and no result, and offers only Submit again (new job ID, new request key).
- Deterministic comparison: RUN-2292 against RUN-2291 shows −2,643,025 USD (from unrounded values) and runway 19 months vs 24+; the local run shows −2,124,028 USD.
- Export and documentation: on G05-S01 “Choose what to export” opens G05-S01.export; choosing “Also include dataset rows” is refused with “Dataset rows cannot be exported: DS-0102 v3 is compute-only”; a valid download shows G05-S01.exported “File saved on this device · no receipt” and never “exported” with an ID. The Documentation card lists only published Resources items and no /resources#in-preparation link (#1140).
- Backtest window choice: on G05-S05 the default window (Full coverage) passes; choosing the preset “Last 36 months” shows G05-S05.preset with 18 training + 6 validation + 12 held-out = 36 months, labels matured 29 of 36; a month outside Jan 2023 – Jun 2026 is refused with the coverage range (G05-S05.outside); held-out start Oct 2024 shows G05-S05.overlap with Jul 2025 pre-filled.
- Return route: every screen link carries project, model, version and (where present) job or run; Back returns to the same selection and moves focus to the page heading.
