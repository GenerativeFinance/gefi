# G03 · Provider intake and sharing

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G03`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #85 #100 #101 #57 #102 #95 #1127 #1081 #1119 #1126 #1082 #1095

## Journey

1. Provider identity — `G03-S01`
2. Registration: connect the source — `G03-S03`
3. Describe the dataset (local draft) — `G03-S04`
4. Schema and sensitive fields — `G03-S05`
5. Rights preview — `G03-S06`
6. Choose a permitted sharing method — `G03-S07`
7. Recipient, purpose and expiry — `G03-S10`
8. Save and review — `G03-S11`
9. Submit: what the service answered — `G03-S12`
10. Provider review of the proposal — `G03-S13`
11. Exact version and readback — `G03-S14`
12. Retry, refusal and revocation — `G03-S15`
13. Downstream usage — `G03-S16`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G03-S01 | `/data/provider (proposed)` | New screen | Your provider profile | 8 |
| G03-S02 | `/data?dataset=DS-0102@3` | Reuse | Dataset inputs | 6 |
| G03-S03 | `/data/connections (proposed, G01-S12) + /data/connector-recovery` | Reuse + new state | Where does the data stay? | 8 |
| G03-S04 | `/data (section "Prepare metadata draft")` | Reuse + new state | Describe the dataset | 6 |
| G03-S05 | `/data (section "Fields in the typed schema")` | Reuse + new state | Schema and sensitive fields | 8 |
| G03-S06 | `/data/rights` | Reuse + new state | Dataset rights preview | 7 |
| G03-S07 | `/data/sharing?dataset=DS-0131@1 (proposed)` | New screen | Choose how this dataset may be shared | 6 |
| G03-S08 | `/data/sharing/methods (proposed)` | New screen | What each sharing method needs | 5 |
| G03-S09 | `/data/sharing/aggregate-preview?dataset=DS-0131@1 (proposed)` | New screen | What the recipient would receive | 5 |
| G03-S10 | `/data/sharing/grant?dataset=DS-0131@1&method=direct-read (proposed)` | New screen | Who may use it, for what, until when | 7 |
| G03-S11 | `/data/sharing/review?dataset=DS-0131@1 (proposed)` | New screen | Save and review | 6 |
| G03-S12 | `/data/sharing/submission?dataset=DS-0131 (proposed)` | New screen | What the service answered | 12 |
| G03-S13 | `/data/provider-proposals?revision=3` | Reuse + new state | Provider proposal review fixture | 5 |
| G03-S14 | `/data?dataset=DS-0131@1 (readback state proposed; dataset read: GET /v1/projects/PRJ-014/datasets/DS-0131)` | Reuse + new state | Exact version and readback | 8 |
| G03-S15 | `/data/sharing/grants?dataset=DS-0131@1 (proposed)` | New screen | Grants, refusals and revocation | 9 |
| G03-S16 | `/data/usage?dataset=DS-0131@1 (proposed)` | New screen | How your data has been used | 9 |
| G03-S17 | `/data/market-data (proposed · held)` | Gated decision concept | Licensed market data | 3 |

### G03-S01 · Your provider profile

- **Route:** `/data/provider (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85 #95
- **Lede:** Who you are sharing as, and everything you have described or shared from this workspace. Start a new dataset here, or open one to see its exact version, who may use it and how it has been used.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S01.enrolled` | Enrolled | You are enrolled as a provider for this workspace — Enrolment ENR-0007 is current. You may describe datasets, record their terms and propose versions for PRJ-014. | Connect a source → `G03-S03` |
| `G03-S01.noprofile` | No profile | No provider profile for this workspace yet — You are signed in to Northwind Analytics (demo), but nobody has enrolled you as a data provider here, so there is no dataset list to show. Ask the workspace owner, Ana Ribeiro, to enrol you. Nothing you prepare locally is lost. | Prepare a local draft → `G03-S04` |
| `G03-S01.pending` | Enrolment pending | Your enrolment request is waiting for a decision — A request to enrol you was recorded on 9 Dec 2026 (reference ENR-REQ-0019) and has not been decided. Until it is, the service refuses every provider write. | Prepare a local draft → `G03-S04` |
| `G03-S01.lapsed` | Enrolment ended | Your provider enrolment is no longer current — Enrolment ENR-0007 ended on 9 Dec 2026. Versions you registered before then stay readable and keep their identities. New datasets, new terms and new versions are refused until you are enrolled again. | See what was refused → `G03-S12` |
| `G03-S01.denied` | No write permission | You can read datasets here but not provide them — Your role in PRJ-014 allows reading dataset metadata. Providing data needs the dataset write permission as well as an enrolment. Nothing was changed. | Open dataset inputs → `G03-S02` |
| `G03-S01.offline` | Offline | You are offline — Your profile and dataset list cannot be checked now, so none of them is shown as current. The local draft in this tab is still here. | Retry |
| `G03-S01.empty` | No datasets yet | You are enrolled and have not registered a dataset yet — Enrolment ENR-0007 is current and you have no registered datasets. Local drafts in this tab are listed separately and are not counted. | Connect a source → `G03-S03` |
| `G03-S01.unavailable` | Profile unavailable | Your provider profile could not be read — You are online and signed in, but the service did not return your enrolment or your dataset list. No count and no earlier list is shown until it answers. The local draft in this tab is unaffected. | Try again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Sharing as | The provider identity bound to your session by the enrolment record; every write is attributed to it | text · provider ID + display name · enrolment read (proposed) |
| Enrolment | Current when a verified enrolment for this provider and workspace exists and has not ended; otherwise Pending, Ended or None | status · text + date (UTC) · enrolment read (proposed) |
| Registered datasets | Count of datasets the dataset read returns for this provider in PRJ-014: DS-0131 and DS-0129 = 2. Local drafts are never counted | count · integer · GET /v1/projects/:projectId/datasets |
| Local drafts in this tab | Count of LOCAL-DATA drafts held in this browser tab; lost on reload; limit 50 per session | count · integer · browser memory |
| Sharing now | Number of grants on this version whose start is past, expiry is ahead and which are not revoked; "unused" = active with 0 recorded events | count · integer · grant contract (proposed) |
| Used by | Completed results whose recorded binding names this snapshot ID; a browser-local run never appears | list of result IDs · result bindings |
| Exact version | Snapshot ID, version number and "as of" date of the newest version the dataset read returns; "None" for a local draft, which has no version | identifier + integer + date (UTC) · dataset read |
| Rights recorded | The use the bound policy permits, in plain words, with policy ID and version; "Unknown · no policy recorded" when no policy is bound; "Requested … (intent only)" for a draft | text · recorded policy |
| State | Registered · read back (acknowledged, and 4 of 4 identities matched on G03-S14, with the date), Registered · rights missing, or Local draft · unsubmitted | status · text + date (UTC) · readback and browser memory |
| People who may use your data now | Distinct recipients named on the active grants of your versions. Names, not a count, because project membership can change between reads | list of names · text · grant contract (proposed) |
| Earnings | Not a measure on this board. /data states "Payments not implemented"; provider value is G07 | text · none |
| Quality summary | No measure is defined. Shown as "Unavailable" until a quality check and its owner are decided; never 0 | status · text · none (owner decision) |
| Freshness | The "as of" date of the current version. No staleness threshold is defined (owner decision) | date · UTC · snapshot |
| Latest activity / Latest refusal | The newest usage record and the newest refused request for any version of this provider; same records as G03-S16 | date-time · UTC, minute precision · usage ledger and grant contract (proposed) |

#### Keyboard and focus

- Tab order: state summary → "Connect a source" → dataset table (a labelled scroll region) → each row action, named with its dataset, for example "Open version for Billing export" → page actions: "Open dataset inputs", "Downstream usage", "Adoption for this period", "Usage and revenue statement", "Licensed market data (held)". "Adoption for this period" and "Usage and revenue statement" are links (they change page, with the period in the address); focus lands on the h1 of the opened page.
- Enter or Space activates a row action; focus lands on the h1 of the opened screen; Back returns focus to the row action that was used.
- When the enrolment state changes after "Retry", the new heading is announced through a polite status region; a refusal uses an alert.
- No dialog or drawer on the desktop layout, so Escape does nothing here. At 390 the workspace navigation opens as a drawer: Escape closes it and focus returns to the "Workspace navigation" button.
- The state "No datasets yet" keeps the table region in the tab order with the sentence "No registered datasets", so a keyboard user does not land on an empty region.

#### Narrow widths (390 / 320)

- 390: summary tiles two per row; the dataset table becomes one card per dataset with the labels repeated; row actions are full width and 44 px tall.
- 320: tiles one per row; identifiers such as SNP-0031 wrap, they are never cut off.
- 200% zoom: the table region scrolls sideways inside "Datasets you provide"; the page itself does not.
- Smallest text 12 px.

#### Reuse

- /data — h1 "Dataset inputs", role "Data custodian", buttons "Check dataset rights" and "Inspect provider proposal fixture" — The dataset workbench stays the place where versions are selected and inspected — A provider-owned collection entry above it: identity, enrolment, datasets, drafts and usage in one list
- /data static reference — "Provider earnings — · Payments not implemented · illustrative records below" — The honest unavailable wording for earnings — Nothing; no money measure is added
- G01-S04 access states (no membership, expired, offline) and G01-S06 project choice — Missing-membership and offline patterns — Provider-specific causes: not enrolled, pending, ended, no write permission
- B5 Data board — BoundContextBar, RecoveryPanel — Context bar and recovery panel — Enrolment in the bound context
- G07-S10 "Adoption and coverage" and G07-S11 "Usage and revenue statement" (same canvas, provider pages /data/adoption and /data/statements) — Both pages as designed on G07, for the same provider PRV-0007, version SNP-0031 and period 2 Dec to 10 Dec 2026 — Two entry actions from the provider overview, so Overview, Datasets, adoption and statement are reachable from one place

#### Notes

■ OBSERVED in source: /data wording and the earnings line. ○ PROPOSED: the provider page and its route. △ PROPOSED FIXTURE: PRV-0007, ENR-0007, DS-0131, DS-0129, grants and usage (signed-in tenant paths were not exercised by the 10 Dec 2026 audit and still need validation). The list doubles as the provider work queue asked for by the audit journey "Data-provider marketplace and commercial reporting" (#100); quality and freshness are owner decisions recorded in meta. Original 47 Data Providers/portfolio evidences navigation intent only ("Data Provider Not Found" + Go Back): the "No profile" state is its recovery. Original 44 Data Providers/data provider: owner-scoped overview kept, its revenue and quality figures are not reproduced. One entry for the four historical provider tabs (Originals 44, 45, 46, 48: Overview, Datasets, Market Insights, Revenue): Overview = this page; Datasets = the table above and "Open dataset inputs" (G03-S02); Market Insights = "Adoption for this period", which in the product opens G07-S10 /data/adoption?dataset=DS-0131@1&from=2026-12-02&to=2026-12-10; Revenue = "Usage and revenue statement", which in the product opens G07-S11 /data/statements?provider=PRV-0007&dataset=DS-0131@1&from=2026-12-02&to=2026-12-10. Prototype link: the engine cannot open another board, so both actions land on G03-S16.adoption and G03-S16.statement, which carry the same provider, version, period and counts (20 permitted uses, 2 refused) and the "Unavailable, not 0.00" money wording of G07-S11. Each state now draws its own frame: "No datasets yet" shows Registered datasets 0 and only the local draft row; "No profile", "Enrolment pending", "Offline" and "Profile unavailable" show no dataset count and only the local draft row; "No write permission" shows no table; "Enrolment ended" keeps the readable versions. The overview card carries the measures; what each rests on is in the definitions (recipients of the 3 active grants; no quality service, not a score of 0; the "as of" date with no freshness rule; the usage record under GRT-0044; the refused request REQ-0052, no access changed).

### G03-S02 · Dataset inputs

- **Route:** `/data?dataset=DS-0102@3`
- **Kind:** Reuse
- **Issues:** #100 #85 #1126
- **Lede:** Choose the exact dataset version for a new analysis: its task, permitted output, when permission was evaluated, and what you can do next. Synthetic catalogue; labelled local demo.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S02.current` | Current version | DS-0102 v3 · Current version — The recorded terms permitted this use when the snapshot was created and still do on the browser date. Current authorization for this project reads "Not evaluated": nothing checks it yet, and the page lists the four things such a check would need. | Check dataset rights → `G03-S06` |
| `G03-S02.expired` | Permission expired | DS-0108 v5 · Not usable for a new calculation — The recorded terms expired on 2026-12-01. FR-112 completed on 2026-11-24 while they were in force, so its binding is unchanged, but its outputs now require review. A previous run does not make an expired input ready. | Open the current version, DS-0102 v3 |
| `G03-S02.superseded` | Superseded | DS-0102 v2 · Superseded — v3 corrects v2. The earlier version is kept so that earlier results can be reproduced; it is not offered for a new calculation. | Open the current version |
| `G03-S02.mismatch` | Schema mismatch | DS-0111 v2 · Not usable for a new calculation — This version is missing loan_status_12m, which the selected task needs. The earlier version v1 still has it. | Open the current version |
| `G03-S02.noaccess` | No access | DS-0120 v1 · Not accessible to this project — This snapshot belongs to another project. Its metadata and terms are not shown; only the identifiers a result already recorded are visible. | Open the current version |
| `G03-S02.missing` | Version unavailable | Dataset version unavailable in this session — The address names a version this session does not hold, for example a local draft after a reload. No other version is shown in its place. | Open DS-0102 v3 explicitly |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Recorded policy | The data policy whose digest the snapshot bound when it was created; evaluated at the snapshot date and at the browser date | status · permitted or blocked with reason · synthetic catalogue (dataset-versions-example.json) |
| Current authorization | The service decision that combines project grant, current policy version and server clock. Always "Not evaluated" today because no HTTP route exposes it | status · text · none (missing route) |
| Superseded | A version that a later snapshot of the same dataset corrects or replaces; kept for reproducibility | status · text · catalogue lineage |
| Results comparable | Same schema and neither version corrects history; otherwise not comparable | yes / no with reason · version comparison |
| Which version am I viewing? | Dataset ID, version number and whether it is the current version of that dataset | identifier + integer + status · synthetic catalogue |
| Which output is permitted? / Can I download raw records? | The output types the recorded policy lists (here aggregate metrics only). Raw-record download reads "Unavailable" whenever the source is provider-local | text · recorded policy |
| Version situation to check | The four worked journeys on /data, each tied to one example version | text · docs/session11-dataset-versions.md |

#### Keyboard and focus

- Existing behaviour: Tab to the version selector, arrow keys choose, Enter applies; the selected-version heading receives focus after a change.
- "Inspect snapshot identity" is a native disclosure: Enter or Space opens it, focus stays on the summary.
- The comparison table is a labelled scroll region reachable by Tab.
- Back returns to the previous version with focus on the heading.
- No dialog or drawer on this page: Escape has no effect, and choosing a version never opens an overlay.

#### Narrow widths (390 / 320)

- 390: the results table stacks one result per block with labels repeated (existing styles.stack); checked at 390 px in Session 11.
- 320: digests break anywhere inside the disclosure; nothing is cut off.
- 200% zoom: the comparison region scrolls inside itself; native 200% zoom was checked for the rights preview, not for this page.
- Buttons are at least 44 px tall.

#### Reuse

- /data — DatasetVersionOverview: "Which version am I viewing?", "What financial task does it support?", "Which output is permitted?", "Can I download raw records?", "When was permission evaluated?", "What can I do next?" — All six answers, the version timeline, the comparison table and "Completed results that used DS-…"; the page lede is quoted unchanged — Nothing on the page; this board adds entry from the provider profile and exit to rights and sharing
- /data — "Version situations to check" (four journeys, docs/session11-dataset-versions.md) — The four journeys exactly as checked at 1440 and 390 px — Mapped here as states so the provider journey can link to each
- ?dataset=<id>@<version> carried into /federations and /evidence; merged PR #1126 keeps focus on the version picker — Exact version in the address; Back restores it — The same parameter is carried into the proposed sharing screens

#### Notes

■ OBSERVED in source at eace4cf7: every quoted heading and all four journeys. ◆ MERGED: #1126. ○ PROPOSED: only the links in and out, and a row action per journey that opens its state. Each version state draws its own tiles and context bar; "Version unavailable" shows no tiles and no table. The catalogue (DS-0102, DS-0108, DS-0111, DS-0120) is the existing synthetic one, kept separate from this board’s △ provider fixtures.

### G03-S03 · Where does the data stay?

- **Route:** `/data/connections (proposed, G01-S12) + /data/connector-recovery`
- **Kind:** Reuse + new state
- **Issues:** #100 #85 #1119
- **Lede:** Registration starts with where the records live. Choose to leave them where they are and connect in place, and check that the connection can be reached before you describe the dataset.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S03.healthy` | Reachable | CN-12 is reachable and its credential is current — Checked 10 Dec 2026 09:40 UTC. This says the connection answers; it does not say any dataset is registered, permitted or ready for a calculation. | Describe the dataset → `G03-S04` |
| `G03-S03.expiredcred` | Credential expired | SYN-LEDGER v2: Credential expired — The synthetic credential for SYN-CN-A has expired. Readiness for SYN-LEDGER v2 is not established and nothing is shown from cache. | Simulate custodian re-authorisation of SYN-CN-A |
| `G03-S03.restored` | Re-authorised | SYN-LEDGER v2: Credential re-authorised (simulated) — The simulated re-authorisation applies to SYN-LEDGER v2 in this view only. Metadata readiness is re-established for this example; execution is still unavailable and no grant, policy or roster entry changed. | Simulate expiry of the SYN-CN-A credential again |
| `G03-S03.offline` | Connector offline | SYN-ARCHIVE v1: Connector offline — Synthetic connector SYN-CN-B is unreachable, so its credential cannot be checked. Nothing is shown from cache. The custodian must bring SYN-CN-B back online. Re-authorising a credential does not reach an offline connector. | Prepare a local draft → `G03-S04` |
| `G03-S03.stale` | Stale version | SYN-LEDGER v1: Stale version — Superseded by SYN-LEDGER v2; kept only to reproduce earlier results. The connector credential is not the blocker and is not checked. | Open the current version, SYN-LEDGER v2 |
| `G03-S03.none` | No connection | No connection is set up for this provider — There is nothing to check yet. No connection is set up, which is different from a connection that cannot be reached. | Prepare a local draft → `G03-S04` |
| `G03-S03.checking` | Checking | Checking connection CN-12… — A new check has started and has not answered yet. Until it does, "Reachable" and "Credential" read "Checking", not Yes and not No, and the result from 10 Dec 2026 09:40 UTC is shown with its time, not as current. | Show the result |
| `G03-S03.nocheck` | You are offline | You are offline, so no connection can be checked — This is about your browser, not about a connector: CN-12 may be perfectly reachable. Every row reads "Not checked" with the time of its last check, and nothing is marked unreachable. | Retry the check |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Reachable | The connector answered the most recent check. Judged before the credential: an offline connector never reads as a credential problem | yes / no · connections read (proposed); fixture: connector-recovery.ts |
| Credential | Current, Expired, or "Cannot be checked" when the connector is unreachable | status · text · connections read (proposed) |
| Last check | Time of the most recent successful or failed check; "Not checked · simulated" for the synthetic fixture | date-time · UTC, minute precision |
| Leaves your site | The complete list of what a connection sends: schema, row counts, quality summary. Anything not listed stays | list · text · connector contract (design intent) |
| Stale version | A version superseded by a later one; staleness is judged first, so re-authorising never makes it current | status · text · catalogue lineage |
| Serves | The datasets or synthetic versions whose records are read through this connection | list · text · connections read (proposed) |
| What it blocks | The readiness that cannot be established while the connection is unreachable or its credential is not current; "Nothing" when the last check passed | text · derived from Reachable and Credential |
| Never leaves | What a connection does not send: raw records. Stated on /data as design intent, not as a runtime guarantee | text · connector contract (design intent) |
| Checking / Not checked | Checking: a check is in flight and has no answer. Not checked: no check could run (browser offline, or a simulated fixture). Neither is "No" | status · text · connections read (proposed) |

#### Keyboard and focus

- Tab order: the three location cards (each ends in a button named by its action, for example "Use connection CN-12"; the planned card has no button and its reason is plain text) → connection table, a labelled scroll region. A connection with a problem carries a row button "Open recovery for SYN-CN-A" (or SYN-CN-B) that shows the matching outcome below and moves focus to its heading; CN-12 carries "Check CN-12 again".
- In the recovery fixture, focus moves to the outcome heading only after a recovery action, never on first load (existing behaviour); the outcome is a status region and is announced.
- Where no control can recover (connector offline), the guidance is part of the announced outcome, so nothing is hidden behind a missing button.
- Changing the synthetic version resets its simulated credential, so one version never shows another’s status.
- No dialog or drawer: recovery is inline, Escape has no effect, and after "Simulate custodian re-authorisation of SYN-CN-A" focus stays on the outcome heading so the opposite action is the next Tab stop.

#### Narrow widths (390 / 320)

- 390: location cards stack; the connection table becomes one block per connection with labels repeated.
- 320: the "Leaves your site" lists wrap under their labels; card buttons are full width and 44 px tall.
- 200% zoom: the connection region scrolls sideways inside "Connections for this provider".
- Checked at 1440, 1024 and 390 px for the fixture (comment 7573802254); the proposed list is not yet checked.

#### Reuse

- /data#reg — "Register a dataset · step 1 of 4: where does the data stay?" with steps Location, Schema, Rights, Approval; cards "Connect data in place · Not connected" and "Upload permitted data · Planned" — Step names, both cards and their "Leaves your site" / "Never leaves" lists, with one change: the source list ends "and — only during an approved run — model updates"; that federated-training clause is left out here because intake does not route through federation (owner direction) — The section is taken out of the closed "Original static M8 reference example" disclosure and made the first registration step (10 Dec audit: "Connections" led to a closed disclosure)
- /data/connector-recovery — h1 "Connector recovery fixture", h2 "Synthetic connector readiness", select "Synthetic dataset version" (merged PR #1119) — All four outcomes and their exact wording: Credential expired, Credential re-authorised (simulated), Connector offline, Stale version; "Execution: unavailable in this fixture." — A connection list for the provider, and the outcomes reachable from a connection row
- G01-S12 Connections — Route and heading of the Connections page — Provider-scoped rows

#### Notes

■ OBSERVED in source: both location cards, the step names and the four fixture outcomes. ◆ MERGED: #1119. ○ PROPOSED: provider connection list. △ PROPOSED FIXTURE: CN-12. Original 44 Data Providers/data provider and Original 40 Developer/market-data: connector recovery reused; no stream is started. Row buttons "Open recovery for SYN-CN-A" / "Open recovery for SYN-CN-B" open the matching recovery outcome on this screen; "No connection", "Checking" and "You are offline" draw their own connection rows and location cards; the recovery outcomes hide the location cards so the outcome is not read under a choice of location.

### G03-S04 · Describe the dataset

- **Route:** `/data (section "Prepare metadata draft")`
- **Kind:** Reuse + new state
- **Issues:** #100 #85 #1081
- **Lede:** Write down what the dataset is, when its records happened and became available, and what you intend it to be used for. This keeps a draft in this browser tab only. It is not a submission and it does not create a dataset version.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S04.editing` | Not kept yet | Nothing is kept yet — The fields hold what you typed. Until you choose "Keep unregistered metadata draft" there is no draft, and nothing has left this page. | Mark sensitive fields first → `G03-S05` |
| `G03-S04.kept` | Draft kept (local) | This draft is not a usable dataset version — Session-local only: the LOCAL-DATA identifier, version 1 and the pending-review status. Refreshing the tab discards them. Still required for registration and use: provider enrolment, an authorized project, a verified source artifact, a rights policy and a bound snapshot. | Preview the recorded terms, POL-0131 v1 → `G03-S06` |
| `G03-S04.duplicate` | Same draft exists | This exact draft is already kept — The session already holds this exact metadata draft; no duplicate was created. Changing any field makes a different draft. | Open the kept draft |
| `G03-S04.limit` | Session limit | This local session is limited to 50 metadata drafts — Nothing was added. Drafts already kept stay readable. Reloading the tab starts a new local session and discards them all. | Open the kept draft |
| `G03-S04.reloaded` | Lost on reload | The draft is gone because the tab was reloaded — Drafts live in this tab only. The address still names the draft, but it is no longer held and nothing was saved anywhere else. | Start the draft again |
| `G03-S04.nosubmit` | Submit unavailable | Submit to provider review · unavailable — Provider review submissions need an authenticated registration endpoint. A draft stays unpublished. | Go to save and review → `G03-S11` |

#### Fields

| Field | Detail |
|---|---|
| name | Dataset name · Enter a name of 3 to 80 characters · Billing export · ^\S.{1,78}\S$ |
| owner | Metadata owner · Enter the person or team who answers for this description (at least 2 characters) · Priya Nair · ^\S.*\S$ |
| columns | Typed schema (name:type:unit, comma-separated) · Each field needs name:type:unit, for example amount:decimal:USD · invoice_id:string:none, customer_id:string:none, billing_email:string:none, invoice_date:date:UTC, service_month:month:UTC, amount:decimal:USD, currency:string:ISO-4217, status:string:none · ^\s*[a-z_0-9]+:[a-z]+:[^,:]+(\s*,\s*[a-z_0-9]+:[a-z]+:[^,:]+)*\s*$ |
| eventTime | Event time (ISO UTC) · Use a UTC time such as 2026-11-30T23:59:59Z · 2026-11-30T23:59:59Z · ^\d{4}-(0[1-9]\|1[0-2])-(0[1-9]\|[12]\d\|3[01])T([01]\d\|2[0-3]):[0-5]\d:[0-5]\dZ$ |
| availableTime | Availability time (ISO UTC) · Use a UTC time such as 2026-12-02T08:00:00Z, on or after the event time · 2026-12-02T08:00:00Z · ^\d{4}-(0[1-9]\|1[0-2])-(0[1-9]\|[12]\d\|3[01])T([01]\d\|2[0-3]):[0-5]\d:[0-5]\dZ$ |
| artifactOrigin | Artifact origin reference · Enter a non-secret reference of at least 3 characters. Keep credentials and personal records out of the form · billing-system export job 2026-12-01 · ^\S.+\S$ |
| license | Rights / license reference · Name the agreement or policy this description relies on (at least 3 characters) · Northwind internal data policy 2026 · ^\S.+\S$ |
| storage | Proposed storage boundary · Choose a storage boundary · Provider-local · ^(Provider-local\|Tenant storage)$ |
| purpose | Requested purpose · Choose a purpose · evaluation · ^(training\|evaluation\|derived artifact)$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Event time | When the last described record happened. Must be a real UTC date and time written YYYY-MM-DDTHH:MM:SSZ | date-time · ISO 8601 UTC · typed by the provider |
| Availability time | When the data became available for use; same format, and on or after the event time (2026-12-02T08:00:00Z is 1 day 8 hours 1 second after 2026-11-30T23:59:59Z). The order check compares the two fields on save | date-time · ISO 8601 UTC · typed by the provider |
| Typed schema | Comma-separated name:type:unit entries. Malformed and duplicate entries are listed and cannot be marked or kept as fields | text · 8 fields in this fixture · typed by the provider |
| Proposed storage boundary | Provider-local (records stay with the provider) or Tenant storage. A proposal; nothing enforces it for a draft | choice · text · draft |
| Requested purpose | The intended use: training, evaluation or derived artifact. Records intent; it is not a right | choice · text · draft |
| LOCAL-DATA identifier | An identifier made in this browser for a draft; it is never a dataset ID and never resolves on the service | identifier · text · browser memory |
| Pending local review | The status of a kept draft. It means "not submitted"; it is not the service status pending_review | status · text · browser memory |
| Dataset name / Metadata owner | Free text: name 3 to 80 characters, owner at least 2. The owner is the person or team who answers for the description, not an account | text · typed by the provider |
| Artifact origin reference / Rights / license reference | Non-secret free text of at least 3 characters naming where the artifact came from and which agreement the description relies on; neither is verified for a draft | text · typed by the provider |
| Retained / Reads raw records / Becomes a dataset version | The three fixed answers for a metadata draft: the proposal fields, in this tab only; no; no | text · /data "Prepare metadata draft" |

#### Keyboard and focus

- Tab order follows the form; each field has a visible label and its hint is tied to it, so the hint is read with the field.
- Enter in a text field or activating "Keep unregistered metadata draft" validates. On error an alert reads "Correct the marked metadata fields." and focus moves to the first invalid field; on success the status line announces the retained draft.
- "Submit to provider review · unavailable" is a disabled button described by its help text; it stays in the reading order so the reason is reachable.
- "Clear draft form" asks nothing and empties the fields; focus stays on the button.
- No dialog or drawer: Escape never clears the form or discards the kept draft. After a successful keep, focus stays on "Keep unregistered metadata draft" and the panel "This draft is not a usable dataset version" becomes the next Tab stop.

#### Narrow widths (390 / 320)

- 390: one field per row; the long schema field wraps to several lines and grows with its content.
- 320: the three buttons stack, each full width and 44 px tall.
- 200% zoom: hints stay under their fields; no sideways scrolling.
- Checked at 1440, 1024 and 390 px for the sensitive-field draft (comment 7573802254).

#### Reuse

- /data — DataWorkbench form h2 "Prepare metadata draft" with labels "Dataset name", "Metadata owner", "Typed schema (name:type:unit, comma-separated)", "Event time (ISO UTC)", "Availability time (ISO UTC)", "Artifact origin reference", "Rights / license reference", "Proposed storage boundary", "Requested purpose" — Every field, the four bullets (Retained, Reads raw records, Session-local, Before it can be used), the error alert "Correct the marked metadata fields." — Nothing in the form
- /data — buttons "Keep unregistered metadata draft", "Clear draft form", "Submit to provider review · unavailable" and the help text "Provider review submissions need an authenticated registration endpoint. A draft stays unpublished." — All three buttons and the help text — A visible next step from the kept draft to rights, sharing and review; a "lost on reload" state
- /data — h3 "This draft is not a usable dataset version" with "Session-local only", "Still required for registration and use", "Before it can be used in an analysis" — The three lists — Linked from the provider profile row

#### Notes

■ OBSERVED in source: the form, its labels, the three buttons and every quoted sentence. ◆ MERGED: #1081. ○ PROPOSED: the onward links and the reload state. △ PROPOSED FIXTURE: the Billing export values. Original 45 Data Providers/datasets ("Upload Dataset" with no form pictured): intake designed here as a local description, with no upload. Prototype limit (engine: one pattern per field): the cross-field rule "Availability time on or after Event time" is specified in defs and kbd and is enforced by the product on save, but the prototype checks each field alone, so an availability time before the event time would still keep the draft here. The form itself is not state-scoped; the "Lost on reload" state replaces the tiles.

### G03-S05 · Schema and sensitive fields

- **Route:** `/data (section "Fields in the typed schema")`
- **Kind:** Reuse + new state
- **Issues:** #100 #1127 #1081 #85
- **Lede:** Check each field, its type and unit, and mark the ones whose values are sensitive. Your marking stays in this tab. It becomes a recorded classification only after a review that does not exist yet.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S05.local` | Local marking | Sensitive fields (local marking only) — customer_id · personal identifier, billing_email · contact detail. The marking stays in this tab’s draft; it is not part of the shared dataset schema and is not sent anywhere. | Preview rights → `G03-S06` |
| `G03-S05.nocategory` | Category missing | Choose a category for billing_email — A field is marked sensitive but has no category. The draft is not kept until each marked field has one of: Personal identifier, Contact detail, Financial account, Precise location, Other sensitive value. | Choose "Contact detail" |
| `G03-S05.setaside` | Field removed | Sensitive marking not applied for billing_email — The field is not in the typed schema any more, so the draft will not keep its marking. It applies again if the field returns. | Restore the field |
| `G03-S05.nonerecorded` | None recorded | No classification is recorded for this dataset — The service holds no classification record for this dataset. That is different from a record that marks nothing. Your local marking is not a record. | See the pending state |
| `G03-S05.pendingreview` | Pending review | Classification proposed · pending review — A classification proposal (revision 1) is recorded for the current schema and is waiting for review. Nobody has reviewed it, and no later status exists yet, so this page cannot say more than "proposed". | See why "approved" is missing |
| `G03-S05.approvedmissing` | Approved: not available | An approved classification cannot be shown — Classification review is not set up: who reviews, which statuses exist and how a decision is recorded have not been decided. Until they are, nothing here reads "approved", and no later step may rely on an approved classification. | Back to local marking |
| `G03-S05.otherschema` | Schema changed | The classification on record is for a different schema — The newest classification record was made for an earlier schema. It is not applied to the current one, and older records are not used in its place. Both schema digests are listed under the record. | Back to local marking |
| `G03-S05.invalid` | History invalid | The classification history cannot be trusted — The record history failed its checks (for example a repeated revision or a changed digest). No markings are shown from it, and a new proposal on this history is refused. | Back to local marking |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Fields | Number of well-formed, non-duplicate entries in the typed schema: 8 | count · integer · draft |
| Marked sensitive (local) | Fields ticked in this tab, each with one category: customer_id and billing_email = 2; with Not marked 6, 2 + 6 = 8 | count · integer · browser memory (PR #1081) |
| Category | One of Personal identifier, Contact detail, Financial account, Precise location, Other sensitive value | choice · text · data-workspace.ts sensitiveCategoryLabels |
| Recorded classification | The answer of the classification read: none_recorded, none_marked, marked, not_recorded_for_schema or history_invalid | status · text · contract #1127 (design only, no route) |
| pending_review | The only status the classification contract defines. It means proposed and unreviewed | status · text · #1127 |
| In an aggregate output | What the aggregate method would do with the field: group by, sum, count, filter or never list | text · sharing-method definition (proposed) |
| Type / Unit | The second and third parts of each name:type:unit entry, exactly as typed | text · typed schema |
| Not marked | Fields with no local sensitive mark: 8 − 2 = 6 | count · integer · browser memory |
| Approved classification | No such state exists in the classification contract (#1127). Always "Not available" until the owner decides the review statuses | status · text · none (owner decision) |

#### Keyboard and focus

- Tab order: each field row is checkbox then category select; the select is named "Category for <field>".
- If a marked field has no category when the draft is kept, focus moves to that select and the alert names the field (existing behaviour).
- The table is a labelled scroll region reachable by Tab; the recorded-classification column is plain text, never a control.
- State changes are announced through a polite status region.
- No dialog or drawer: Escape closes only an open native category list and leaves focus on that select; clearing a mark returns focus to its checkbox.

#### Narrow widths (390 / 320)

- 390: each field becomes a block: name, type and unit on one line, then the checkbox and category select full width.
- 320: the category select wraps under the checkbox; both are 44 px tall.
- 200% zoom: the field table scrolls inside "Fields in the typed schema".
- Checked at 1440, 1024 and 390 px for local marking (comment 7573802254); the recorded-classification column is proposed and unchecked.

#### Reuse

- /data — list "Fields in the typed schema", checkbox per field, select "Category for <field>" with "Choose a category" (merged PR #1081) — The marking controls, the five categories, the malformed and duplicate handling, the sentence "Mark fields whose values are sensitive. The marking stays in this tab’s draft; it is not part of the shared dataset schema and is not sent anywhere." — A table that puts the local marking beside the recorded classification so the two are never confused
- /data — "Sensitive marking not applied for …: the field is not in the typed schema, so the draft will not keep it. It applies again if the field returns." — The set-aside message — Shown as its own state
- Issue #1127 read states (none_recorded, none_marked, marked, not_recorded_for_schema, history_invalid) — The five read answers, one state each — The explicit "Approved: not available" state

#### Notes

■ OBSERVED in source: local marking, categories, set-aside message. ◆ MERGED: #1081. ○ PROPOSED: the comparison table and the read states of #1127, which is an open design-only contract. △ PROPOSED FIXTURE: the pending_review record. No screen on this board shows an approved classification. Each read state draws its own tiles and "Recorded classification" column; "Field removed" shows 7 fields (1 marked + 6 not marked = 7) without billing_email.

### G03-S06 · Dataset rights preview

- **Route:** `/data/rights`
- **Kind:** Reuse + new state
- **Issues:** #100 #85
- **Lede:** Check supplied metadata for permitted uses, output types, corrections, and retention. Files stay in this browser. The preview tells you what the recorded terms say on a date you choose; it is not a current permission from the service.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S06.permitted` | Permitted by terms | The recorded terms permit internal analysis on 10 Dec 2026 — POL-0131 v1 is active on the preview date and allows evaluation and derived artifacts with aggregate metrics. This is a reading of the supplied terms in your browser. Current provider terms, workspace permissions and release require the owning service. | Choose a sharing method → `G03-S07` |
| `G03-S06.unknown` | Rights unknown | SNP-0029 Bank statement has no recorded terms — No policy is bound to this snapshot, so the preview has nothing to evaluate. Unknown is not "permitted" and not "refused": no sharing method is eligible until terms are recorded. | See the sharing methods for it → `G03-S07` |
| `G03-S06.inactive` | Terms not active | The terms are not active on the date you chose — On 15 Jul 2027 the recorded terms have ended (30 Jun 2027). The data is still retained until 30 Nov 2027, but no new use is permitted. | Return to 10 Dec 2026 |
| `G03-S06.revoked` | Revoked | A later policy revokes these terms — A later policy version is supplied that revokes the earlier terms. The preview shows the action the terms require for outputs already produced; it does not carry it out. | See what this means for sharing → `G03-S07` |
| `G03-S06.wrongscope` | Wrong project | The file describes a dataset for another provider or project — The dataset, provider and project in the file do not belong together for PRJ-014, so no use is previewed. | Load the bundled example |
| `G03-S06.badfile` | File not usable | The file could not be checked — The file is not a JSON object with dataset, snapshot and snapshotPolicy, or its policy or snapshot identity does not reproduce. Nothing is previewed from it. | Load the bundled example |
| `G03-S06.checking` | Checking | Checking snapshot and policy identities… — The browser is recomputing the identities from the file. Nothing is sent anywhere. | Show the result |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Recorded terms | The policy bound to the snapshot when it was created (ID and version) | identifier + version · text · supplied metadata |
| Terms active | From 00:00 UTC on the policy start date to 00:00 UTC on its end date; the end date itself is excluded, so the last full day of use is 29 Jun 2027 | date range · D MMM YYYY (UTC) · supplied policy |
| Retention ends | The date after which the data must no longer be kept under these terms; independent of when use ends | date · UTC · supplied policy |
| Permitted / Not permitted | The shared evaluateUse result for one use and output on the preview date, under the supplied terms only | status · text · browser evaluation |
| Current authorization | The service decision for this project today. Not evaluated: no route exposes it | status · text · none |
| Rights unknown | No policy is bound to the snapshot. Distinct from "Not permitted", which is a policy answer | status · text · supplied metadata |
| Raw records | Where the rows are held: "Stay with the provider" when the source is provider-local | text · supplied metadata |
| Output allowed | The output types the supplied policy lists for a permitted use; "None" when the use is not permitted | text · supplied policy |
| What it means for sharing | Which of the five sharing methods on G03-S07 the answer makes eligible or ineligible | text · derived (proposed) |

#### Keyboard and focus

- Existing behaviour: Tab to the file chooser, the example button and the UTC date field; changing the date updates the table and announces the new result.
- The uses table is a real table with row headers; it is reachable as a labelled scroll region.
- "Inspect selected metadata" is a native disclosure.
- Errors are announced as alerts and focus stays on the control that caused them.
- No dialog or drawer: the file chooser is the operating system’s own; cancelling it with Escape returns focus to "Choose a file" and leaves the previous preview unchanged.

#### Narrow widths (390 / 320)

- 390: the uses table stacks one use per block; checked at 390 px in Session 05.
- 320: dates wrap under their labels.
- 200% zoom: checked with native 200% zoom in Chrome for Testing (docs/session05-dataset-rights.md).
- Human screen-reader coverage was not exercised; that remains to be validated.

#### Reuse

- /data/rights — h1 "Dataset rights preview", lede "Check supplied metadata for permitted uses, output types, corrections, and retention. Files stay in this browser." — The page, the bundled synthetic example, local JSON loading, the UTC date field — Nothing on the page
- DatasetRightsReader — "Dataset and snapshot", "Provider and project", "Policy at snapshot", "Policy used for preview", "Policy dates (UTC)", "Retention ends (UTC)", "Allowed output types in supplied policy", "Checking snapshot and policy identities…" — All labels and the six previewed uses: training, evaluation, derived artifacts, synthetic release, redistribution, raw-record disclosure — A last column that says what each use means for the sharing methods, and a "Rights unknown" state for a snapshot with no policy
- docs/session05-dataset-rights.md — verified at 1440, 768 and 390 px and at native 200% zoom — The verified states: revoked terms, wrong scope, older policy, retention, recovery — Onward link to the method choice

#### Notes

■ OBSERVED in source: the page, its labels and its verified states. ○ PROPOSED: the sharing column, the rights-unknown state and the onward link. △ PROPOSED FIXTURE: POL-0131 v1 dates. Fixtures from the brief: SNP-0031 rights recorded (internal analysis); SNP-0029 rights unknown. Each state draws its own tiles and uses table: rights unknown, wrong project, file not usable and checking show no uses table; terms not active and revoked show every use as not permitted.

### G03-S07 · Choose how this dataset may be shared

- **Route:** `/data/sharing?dataset=DS-0131@1 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85 #101 #57 #102
- **Lede:** Each card is one way of letting someone use the data. A card can be chosen only when the recorded terms allow it and the service for it exists; every other card says exactly why not. Choosing a method starts a draft; it grants nothing.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S07.eligible` | Two eligible | Two of five methods are permitted by the recorded terms — Direct read inside the workspace and aggregate outputs fit "internal analysis". The other three cards each carry their own reason. On the live service none can be completed yet, because the grant service is not connected; the two eligible cards continue with demo data. | Compare what each method needs → `G03-S08` |
| `G03-S07.norights` | Rights unknown | SNP-0029 Bank statement cannot be shared by any method — No terms are recorded for this snapshot. Every card is unavailable for the same first reason, and each still lists what it would need. Unknown rights are not treated as permission. | Check its rights → `G03-S06` |
| `G03-S07.draftonly` | Local draft | A local draft cannot be shared — The selected item is a LOCAL-DATA draft, not a registered version. You can see which methods its requested purpose would fit, but no card can be chosen until a version exists and has been read back. | Go to save and review → `G03-S11` |
| `G03-S07.revoked` | Terms revoked | The recorded terms were revoked — A later policy revokes POL-0131 v1. No method can start a new grant. Existing grants are listed with what the terms require for results already produced. | Review affected grants → `G03-S15` |
| `G03-S07.superseded` | Version superseded | A newer version of this dataset exists — SNP-0031 has been superseded. New sharing should use the current version; grants on the earlier one keep working until they expire or are revoked. | See why SNP-0031 is superseded → `G03-S14` |
| `G03-S07.offline` | Offline | You are offline — Eligibility comes from the recorded terms and cannot be rechecked now. The cards stay readable but none can be chosen. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Methods the terms allow | Count of methods whose every requirement is permitted by POL-0131 v1 on the current date: direct read and aggregate outputs = 2 of 5 | count · integer of 5 · recorded policy |
| Methods available now | Count of methods that are both allowed by the terms and backed by a working service and grant contract. On the live service at eace4cf7: 0 | count · integer of 5 · service capability |
| Eligible | Allowed by the recorded terms. Says nothing about whether the service exists | status · text · recorded policy |
| Not permitted by the terms | The policy answers no for a use this method requires (here: redistribution, raw-record disclosure) | status · text · recorded policy |
| Service not configured / not integrated | The terms might allow it, but GeFi has no service for it. A capability gap, not a refusal | status · text · capability matrix (/evidence) |
| Fields withheld by your marking | Fields you marked sensitive locally; withheld from direct read by your own choice, not by an approved classification | list · text · local marking (#1081) |
| Receipt | The record a recipient or provider can point to afterwards: an acknowledgement reference for the grant, and a usage record for each use | text · grant and usage contracts (proposed) |
| Recipients | Who may use the data under the method: named people, a project, or a verifier | text · grant contract (proposed) |
| Purpose | The one use the grant is for; it must be a use the recorded terms permit | text · grant contract (proposed) |
| Fields / derived outputs | Exactly what the recipient can read or receive: named fields, named totals, or a proof statement. For direct read: 8 − 2 withheld = 6 fields | list · text · grant contract (proposed) |
| Location | Where the data is when it is used, and whether any copy leaves the provider | text · method definition (proposed) |
| Retention / expiry | How long anything is kept on the recipient side and when access stops; never later than the end of the terms, 30 Jun 2027 | text + date (UTC) · recorded policy and grant |
| Revocation | What ending the grant early stops, and what it cannot undo | text · method definition (proposed) |
| Actual availability | Whether the method can be completed on the live service today, independently of eligibility | status · text · capability matrix (/evidence) |

#### Keyboard and focus

- Tab order: state summary → the five cards in reading order. An available card ends with one button named by its method ("Choose direct read"). An unavailable card has no button; its reason is ordinary text in the card, so it is read in order and never hidden in a tooltip.
- Enter or Space on a card button opens the next step with focus on its h1; Back returns focus to the same button.
- Card tags ("Eligible", "Not permitted by the terms", "Service not configured", "Optional · not integrated") are text, not colour alone.
- Changing state announces the new heading through a polite status region.
- No dialog, drawer or tooltip: Escape has no effect; nothing on a card opens on hover or focus.

#### Narrow widths (390 / 320)

- 390: cards stack in one column in the same order; inside a card each of the eight facts is a label above its value.
- 320: card padding reduces; buttons are full width and 44 px tall; no text below 12 px.
- 200% zoom: cards stay one column; nothing scrolls sideways.
- Order never changes between widths, so "the third card" means the same method everywhere.

#### Reuse

- /data static reference — chips "Compute-only", "Incomplete rights · Permitted purpose missing · Can’t be selected for any run until set", "Unsupported · Federation not supported for this source" — The three honest unavailable patterns — One card per method with the same eight facts, so methods can be compared line by line
- /evidence — h1 "Scoped evidence inspection"; "Each mechanism is independent — one does not imply another"; row "Zero-knowledge computation proof · Would prove a named computation ran on committed inputs. Not available in GeFi runs." — The capability wording for the proof-based card, word for word in meaning — Placement: the proof method appears here only, as one optional card among five (owner direction on #57 / #102)
- B2 Trust board ScopeChoiceExport; B5 Data board YourDataHerePanel — Scope choice card layout and "what leaves" panel — Method cards
- /federations — h1 "Federation readiness" — Nothing on this screen — Not linked from the intake path; it stays an advanced operation

#### Notes

○ PROPOSED: the whole screen. △ PROPOSED FIXTURE: eligibility of SNP-0031 under POL-0131 v1. ■ OBSERVED in source: /evidence states zero-knowledge proof is "Not available in GeFi runs" and "Not integrated with this GeFi run." Owner direction: FZKML appears only here, as one optional method. Original 45 Data Providers/datasets: "grant recipients / purpose / method / scope" designed as five method cards. Each state redraws the five cards: in "Rights unknown", "Local draft", "Terms revoked", "Version superseded" and "Offline" every card shows its own unavailable reason and no "Choose" button, and the tiles and context bar follow the selected version.

### G03-S08 · What each sharing method needs

- **Route:** `/data/sharing/methods (proposed)`
- **Kind:** New screen
- **Issues:** #101 #100 #85 #57 #102
- **Lede:** One row per method: what the recorded terms must allow, which service must exist, and what the method does and does not establish. Use it to understand an unavailable card; nothing here can be switched on from this page.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S08.matrix` | All five | Two methods fit the terms; none is connected on the live service — The table separates three different reasons a card can be unavailable: the terms say no, the service does not exist, or the method is optional and not integrated. They need different people to act. | Back to the method cards → `G03-S07` |
| `G03-S08.termsno` | Terms say no | Time-limited export: the recorded terms do not permit it — POL-0131 v1 answers "Not permitted" for redistribution and for raw-record disclosure. Only you, as provider, can change that, by recording new terms as version 2. A higher policy version does not change what earlier results were allowed to do. | Preview the terms → `G03-S06` |
| `G03-S08.noservice` | No service | Query-only access: no service is configured — The terms would allow aggregate answers. GeFi has no query-only execution service, so the method cannot be offered to anyone, for any dataset. This is unavailable, not refused. | Preview the aggregate output → `G03-S09` |
| `G03-S08.proof` | Proof: optional | Proof-based sharing: optional and not integrated — Proof-based sharing is not connected to this dataset, to MDL-0007 or to any GeFi run, and no verifier returns a result here, so no "verified" state can be shown. Choosing any other method never involves it. | Back to the method cards → `G03-S07` |
| `G03-S08.unknown` | Capability unknown | The capability list could not be read — GeFi could not load which services exist. Each method that needs a service reads "Unknown": not available and not refused. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Terms must permit | The uses and output types the recorded policy must answer "Permitted" for, on the current date | list · text · recorded policy |
| Service it needs | The GeFi service and contract without which the method cannot run for anyone | list · text · capability matrix |
| SNP-0031 today | The combined answer for this version: Eligible · service missing, Not permitted by the terms, Service not configured, or Optional · not integrated | status · text · policy + capability |
| Establishes / Does not establish | The plain limits of what a method shows afterwards, in the manner of the "Does not establish" column on /evidence | text · design statement |
| Minimum group rule | An aggregate is withheld when it describes fewer than 10 invoices (proposed; owner decision) | integer threshold · 10 · proposed |
| What unblocks it | The one change that would make the method selectable for this version | text · design statement |
| Who decides | The role that owns that change; people are not named | role · text · board decisions |

#### Keyboard and focus

- Both tables are real tables with row headers and are labelled scroll regions reachable by Tab; arrow keys scroll a focused region.
- Each row of "Method requirements" ends with one button named by what it opens (for example "Why export is not permitted"); it opens the explanation on this page or the next step, with focus on the new heading. The second table has no controls.
- State tabs are buttons; the selected one is marked as pressed and the heading change is announced.
- Back returns to the method cards with focus on the card that was opened.
- No dialog or drawer: Escape has no effect on this read-only page.

#### Narrow widths (390 / 320)

- 390: each method becomes a block with the five facts as label and value pairs; the second table becomes "Establishes" and "Does not establish" under each method name.
- 320: long service names wrap; no text below 12 px.
- 200% zoom: tables scroll inside "Method requirements"; the page does not.
- Tap targets 44 px.

#### Reuse

- /evidence — "Capability matrix · this model, run and runtime", columns "Plain meaning", "Would establish (if real)", "Does not establish"; rows "Secure aggregation", "Differential privacy", "Zero-knowledge computation proof", "Transport / storage encryption" — The matrix pattern and the honest states "Not integrated", "Not configured", "Not requested" — The same pattern applied to sharing methods instead of to a model run
- /evidence/proof-profile — h1 area "Recorded numeric proof profile", "Independent capability status", "Unsupported by this proof profile." — The recorded fixture stays where it is, labelled "Recorded fixture" — A plain pointer from the proof method row; no route through it
- /evidence — "Profitability · statistical accuracy · fairness · legal compliance · confidentiality of any borrower." — The "does not establish" list for a proof — Adapted to customers of a billing export
- /federations — h1 "Federation readiness", "No live participant service is connected to this view." — Unchanged — Not part of sharing; listed only so the boundary is explicit

#### Notes

■ OBSERVED in source: the /evidence capability matrix, its states, and "A small fixed-scope proof exists separately in engineering." ○ PROPOSED: the method requirements table. Applies the owner boundary to #57 / #102: federation and proof are not prerequisites for any other method or module. Row actions open the matching explanation (export, query-only, proof) or the next step (direct read, aggregate). "Capability unknown" redraws the table with "Unknown" where the service list is needed; export stays "Not permitted by the terms" because that answer comes from the terms, not from the capability list. Ownership: grant routes and the aggregate service are implementation children of #85; the capability read is #101; an eligible specialised sharing path, if retained, is #102.

### G03-S09 · What the recipient would receive

- **Route:** `/data/sharing/aggregate-preview?dataset=DS-0131@1 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85
- **Lede:** With "aggregate outputs only", the recipient gets these monthly totals and nothing else: no invoice rows, no customers, no e-mail addresses. Check the totals before you decide who may request them.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S09.preview` | Preview | This is a preview for you, not a release — The totals are computed for you as provider. Nobody else has received them. They become available to a recipient only after a grant is acknowledged by the service. | Choose recipient, purpose and expiry → `G03-S10` |
| `G03-S09.withheld` | Month withheld | A month with fewer than 10 invoices is withheld — In this example period, Dec 2026 holds 7 invoices on the preview date, so its row reads "Withheld · fewer than 10 invoices". It is not shown as 0 and it is left out of the total, which reads "5 of 6 months". | Back to the full preview |
| `G03-S09.empty` | No invoices | No issued invoices in this period — The version has no rows with status "issued" in the chosen months, so there is nothing to release. | Back to the full preview |
| `G03-S09.unavailable` | Service unavailable | The aggregate cannot be computed now — The aggregate service did not answer. No totals are shown from an earlier request, because they might not match this version. | Retry |
| `G03-S09.stale` | Version changed | These totals are for an earlier version — The preview was made for SNP-0031 and a newer version now exists. Totals are never carried from one version to another. | See why SNP-0031 is superseded → `G03-S14` |

#### Chart → table

Monthly billed revenue from SNP-0031 (USD, Service month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Billed revenue | Sum of amount over invoices with status "issued", grouped by service_month | USD · whole dollars, thousands separator · SNP-0031 |
| Invoices | Count of distinct invoice_id with status "issued" in the service month | count · integer · SNP-0031 |
| Billed revenue, Jun to Nov 2026 | 151,200 + 156,800 + 162,300 + 168,100 + 173,900 + 178,600 = 990,900 | USD · sum of released months · SNP-0031 |
| Invoices counted | 198 + 204 + 211 + 219 + 224 + 228 = 1,284 | count · sum of released months |
| Months shown / withheld | Shown + withheld = months in the period: 6 + 0 = 6. A month is withheld when Invoices is below 10 | count · integer · minimum group rule (proposed) |
| Service month | The calendar month the invoice bills for, UTC | month · MMM YYYY · field service_month |
| Released? | Yes when the month has 10 or more invoices and is part of the output; "Withheld" otherwise. Total row: number of released months | yes / withheld · minimum group rule (proposed) |
| Relation to the runway model | None automatic. First-month revenue 180,000 in ASM-0007 v4 is an assumption set by the modeller; it is not written by this output | text · ASM-0007 v4 |

#### Keyboard and focus

- The chart has a button "Exact values table" that shows the same numbers as a table; the button comes directly after the chart in tab order.
- The exact-output table is a labelled scroll region with row headers. In "Month withheld" the chart table reads Dec 2026 as missing; the exact-output table reads it "Withheld · fewer than 10 invoices".
- A withheld month is announced as "Withheld, fewer than 10 invoices", never as zero.
- The state button moves focus to the h1 of the next screen.
- No dialog or drawer: switching between "Chart" and "Exact values table" keeps focus on the pressed toggle and Escape has no effect.

#### Narrow widths (390 / 320)

- 390: the chart keeps six bars with values printed above them; the table shows all four columns without sideways scrolling.
- 320: the chart is replaced by the exact table by default (bars would be under 44 px wide); the toggle still offers the chart.
- 200% zoom: the table scrolls inside "Exact output the recipient would receive".
- No colour-only meaning: withheld rows carry the word "Withheld".

#### Reuse

- B4 Analysis board chart with "Exact values table" toggle — Bars on one scale with an exact table alternative — A "Released?" column and the withheld-month rule
- /data — "Which output is permitted? Aggregate metrics only, under recorded terms" — The wording "aggregate metrics only" — A concrete picture of what that output is for this dataset
- B5 Data board YourDataHerePanel — The "what leaves" statement — Totals and counts named exactly

#### Notes

○ PROPOSED: the screen and the minimum group rule (owner decision). △ PROPOSED FIXTURE: all six monthly totals and counts; they are arithmetically consistent (verified with node) and are not observed data. The exact-output table is the screen table so each state can redraw it: "Month withheld" is a labelled example period Jul to Dec 2026 (156,800 + 162,300 + 168,100 + 173,900 + 178,600 = 839,700; 204 + 211 + 219 + 224 + 228 = 1,086; 5 shown + 1 withheld = 6; Dec 2026 is illustrative, since SNP-0031 is as of 1 Dec 2026); "No invoices" and "Service unavailable" show no chart and no table.

### G03-S10 · Who may use it, for what, until when

- **Route:** `/data/sharing/grant?dataset=DS-0131@1&method=direct-read (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85
- **Lede:** Name the recipient, the purpose and the date access ends. The form checks your choices against the recorded terms and keeps a draft in this browser. It does not create a grant.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S10.editing` | Editing | Nothing is saved yet — The recipient list shows only people who are members of PRJ-014 now. The purpose list shows what POL-0131 v1 permits, and names what it does not. | Back to the method cards → `G03-S07` |
| `G03-S10.saved` | Draft saved (local) | Draft grant saved in this browser — Recipients: Ana Ribeiro and Tomás Vidal (PRJ-014). Purpose: evaluation, cash-flow runway planning with MDL-0007 v1.3. Access: 10 Dec 2026 to 31 Mar 2027, 111 days. This is a draft. No grant ID exists and nobody can read anything yet. | Go to save and review → `G03-S11` |
| `G03-S10.purposeno` | Purpose not permitted | Training is not permitted by the recorded terms — POL-0131 v1 allows evaluation and derived artifacts. The option is listed so you can see it was considered, and it cannot be saved. | Choose evaluation |
| `G03-S10.toolong` | Expiry too late | Access cannot end after the recorded terms — You entered 15 Jul 2027. The terms end on 30 Jun 2027, which is 202 days from today. The form keeps your date in the field and saves nothing. | Use 31 Mar 2027 |
| `G03-S10.notmember` | Recipient left | A recipient is no longer a member of PRJ-014 — Tomás Vidal was in your draft but is not in the current member list. He is removed from the draft and named here, so the change is visible. | Continue with Ana Ribeiro |
| `G03-S10.conflict` | Overlapping grant | An active grant already covers this — GRT-0044 (active since 2 Dec 2026) already gives the same recipients direct read for the same purpose until 31 Mar 2027. A second identical grant would add nothing. | Open existing grants → `G03-S15` |
| `G03-S10.offline` | Offline | You are offline — Membership and terms cannot be rechecked. You can keep typing; the draft is saved locally and marked "not rechecked". | Keep editing |

#### Fields

| Field | Detail |
|---|---|
| recipient | Recipient · Choose who may read. Only members of PRJ-014 can be chosen for this method · PRJ-014 members: Ana Ribeiro, Tomás Vidal · ^PRJ-014 members: .+$ |
| purpose | Purpose · Choose a purpose the recorded terms permit (evaluation or derived artifacts) · Evaluation: cash-flow runway planning with MDL-0007 v1.3 · ^(Evaluation\|Derived artifacts): .+$ |
| fields | Fields · Choose which fields may be read. Fields you marked sensitive are not offered · 6 fields (customer_id and billing_email withheld) · ^6 fields.*$\|^amount.*$ |
| start | Access starts (UTC date) · Use a real date from today, 2026-12-10, to 2027-06-29, written YYYY-MM-DD · 2026-12-10 · ^(2026-12-(1\d\|2\d\|3[01])\|2027-0[135]-(0[1-9]\|[12]\d\|3[01])\|2027-04-(0[1-9]\|[12]\d\|30)\|2027-02-(0[1-9]\|1\d\|2[0-8])\|2027-06-(0[1-9]\|[12]\d))$ |
| expiry | Access ends (UTC date) · Use a real date after the start and no later than 2027-06-30, when the recorded terms end, written YYYY-MM-DD · 2027-03-31 · ^(2026-12-(1[1-9]\|2\d\|3[01])\|2027-0[135]-(0[1-9]\|[12]\d\|3[01])\|2027-04-(0[1-9]\|[12]\d\|30)\|2027-02-(0[1-9]\|1\d\|2[0-8])\|2027-06-(0[1-9]\|[12]\d\|30))$ |
| note | Note to the recipient (optional) · At most 200 characters; do not include personal data · For the January 2027 runway review · ^.{0,200}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Recipient | The people or project who may use the data under this grant; for direct read, current members of PRJ-014 only | list of names · text · project membership read |
| Purpose | One use the recorded terms permit, with the model or report it serves | choice · text · POL-0131 v1 |
| Access starts / ends | UTC dates. Access begins at 00:00 UTC on the start date and stops at 00:00 UTC on the end date, the same end-excluded convention as the recorded terms. The start must be a real date from 2026-12-10 to 2027-06-29; the end must be after the start and on or before 2027-06-30. The order of the two is compared on save | date · YYYY-MM-DD typed, shown as D MMM YYYY · draft |
| Grant length | End date − start date in whole days: 10 Dec 2026 to 31 Mar 2027 = 21 + 31 + 28 + 31 = 111 days | days · integer · computed |
| Longest possible grant from today | Terms end − today in whole days: 10 Dec 2026 to 30 Jun 2027 = 21 + 31 + 28 + 31 + 30 + 31 + 30 = 202 days | days · integer · computed from POL-0131 v1 |
| Fields offered | Fields in the schema minus fields marked sensitive locally: 8 − 2 = 6 | count · integer · draft |
| Draft grant | A set of choices kept in this browser. It has no ID and gives no access | status · text · browser storage |
| Method / Terms end | The method chosen on G03-S07, and the end of the recorded terms: POL-0131 v1 ends at 00:00 UTC on 30 Jun 2027 | text + date (UTC) · method choice and recorded policy |
| Fields | The set the recipient may read: all 6 offered fields, or only amount, service_month, currency and status (4 fields) | list · text · draft |
| Note to the recipient | Optional free text of 0 to 200 characters, shown to the recipient with the grant | text · draft |

#### Keyboard and focus

- Tab order follows the form: Recipient, Purpose, Fields, Access starts, Access ends, Note, "Save draft grant".
- On an invalid save, an error summary appears above the form, receives focus, and lists each problem as a link to its field; each field also carries its own message.
- On a valid save, the status line announces the saved draft with its dates and length in days; focus stays on the button.
- Selects are native; arrow keys change the value; a "not permitted" option is selectable so its explanation can be read, and then fails validation.
- No dialog or drawer: Escape closes only an open native select and never clears typed dates. The start and end dates are also compared with each other on save; if the end is not after the start, the message appears on "Access ends".

#### Narrow widths (390 / 320)

- 390: one field per row; date fields use the numeric keyboard; the summary tiles are two per row.
- 320: tiles one per row; the save button is full width and 44 px tall.
- 200% zoom: hints stay under their fields; the error summary wraps.
- Dates are typed as text with a visible format, so no calendar widget has to be operated.

#### Reuse

- /data static reference — "Access grants · DS-0102": "SME Credit Pilot · compute-only · Active", "Atlas Runway Plan · Not granted", disabled "Revoke a grant…" — Grant list wording and the Active / Not granted chips — A form that drafts a grant: recipient, purpose, fields, start, expiry
- B5 Data board LocalDraftCard; G01 form pattern (error summary, per-field error) — Local draft card and the form error pattern — Policy-bound limits on purpose and expiry
- DraftField component (draft-field.tsx) — Labelled field with hint — Date limits tied to the recorded terms

#### Notes

○ PROPOSED: the whole screen; it needs the sharing-grant contract. △ PROPOSED FIXTURE: recipients (Tomás Vidal is a fictional modeller), dates and GRT-0044. Day counts verified with node. Prototype limit (engine: one pattern per field, fixed saved message): the cross-field rule "Access ends after Access starts" is specified in defs and kbd but not enforced by the prototype, and the saved message and the "Draft saved" panel always quote the default choices (10 Dec 2026 to 31 Mar 2027, 111 days); the product computes both from the fields. Original 45 Data Providers/datasets: "grant recipients / purpose / method / scope, access expiry" designed here.

### G03-S11 · Save and review

- **Route:** `/data/sharing/review?dataset=DS-0131@1 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85 #1127
- **Lede:** Everything that would be submitted, in one place: the dataset description, its terms, the version to bind and the grant. Reading it changes nothing. Submitting is one explicit action, and this page says plainly whether that action exists.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S11.local` | Draft review | This is a local draft review. Nothing has been submitted — All five parts are held in this browser. "Submit for provider review" is unavailable: GeFi cannot receive provider submissions yet. Nothing has been sent. | See how a submission is answered → `G03-S12` |
| `G03-S11.changed` | Changed since review | The draft changed after you last reviewed it — The expiry was edited in another step. The table shows the new value, and the confirmation tick is cleared so an old review cannot approve new contents. | I have read the changes |
| `G03-S11.ready` | Ready to submit | Ready to submit: one action, with your name on it — Commit point. Submitting sends the dataset, the terms and the version to the service as Priya Nair for provider PRV-0007. It needs a current enrolment and the dataset write permission. It does not grant access to anyone: the grant is sent only after the version has been read back. | Submit for provider review (demo) → `G03-S12` |
| `G03-S11.sending` | Submitting | Submitting: waiting for the service to answer — The three writes are sent in order: dataset, terms, version. Until an acknowledgement arrives, the submission reads "waiting", not "submitted". If you leave now the draft is still here. | Show the answer → `G03-S12` |
| `G03-S11.unknown` | No answer | The service did not answer. The outcome is unknown — The request left this browser and no answer came back. The submission may or may not have been recorded; it is neither a success nor a failure until you check. | Check by reading back → `G03-S14` |
| `G03-S11.offline` | Offline | You are offline — Nothing can be sent. The draft review stays complete and readable in this browser. | Back to draft review |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Draft review | A reading of local drafts. It has no reference, no time on the service and no reviewer | status · text · browser |
| Submitted | Yes only when the service has returned an acknowledgement reference and time for the write; otherwise No or Unknown | yes / no / unknown · acknowledgement |
| Persisted version | A snapshot the dataset read returns, with its ID and digests. A draft never has one | identifier · text · GET /v1/projects/:projectId/datasets/:datasetId |
| Write step | The repository write that would carry the part: register, policy, snapshot (existing functions); grant (proposed contract) | text · apps/api/src/dataset-rights.ts |
| Commit point | The single action that sends the writes. It names the actor, the provider, the authority needed and what it does not do | text · design rule |
| Grant length | 10 Dec 2026 to 31 Mar 2027 = 111 days; in "Changed since review" the edited end 28 Feb 2027 gives 21 + 31 + 28 = 80 days | days · integer · computed |
| Where it is now | Local draft, or Local marking only: every part is held in this browser until an acknowledgement exists | status · text · browser |
| After acknowledgement | What the service would return for the part once the write is recorded | text · write response (proposed) |
| Who would decide | Provider review checks the requested use against the terms (G03-S13); the service then records or refuses each write (G03-S12) | text · design statement |

#### Keyboard and focus

- Tab order: state summary → review table (labelled scroll region) → "Edit" link per part → confirmation checkbox → the submit button.
- The submit button is disabled until the checkbox is ticked; when the service route is unavailable it stays disabled and is described by the reason text.
- On submit, focus moves to the status region, which announces "Submitting" and then the answer; a refusal is an alert.
- If the draft changes, the checkbox is cleared and the status region says so.
- No dialog: the commit point is inline text directly above the button, so there is nothing for Escape to close. Each "Edit" link opens its step with focus on the h1; Back returns focus to that "Edit" link.

#### Narrow widths (390 / 320)

- 390: each part becomes a block with its four facts as label and value pairs; "Edit" is a full-width 44 px link under each block.
- 320: long values wrap; the commit-point text stays above the button, never beside it.
- 200% zoom: the table scrolls inside "Contents of the submission".
- The submit button is the last control on the page at every width.

#### Reuse

- /data — disabled button "Submit to provider review · unavailable" with "Provider review submissions need an authenticated registration endpoint. A draft stays unpublished." — The disabled action and its explanation, unchanged in meaning — A complete review table before it, so the user sees what the unavailable action would send
- /data#reg steps "Location, Schema, Rights, Approval" — The four step names — Review placed before Approval, with the write step named for each part
- B6 Review board CommitPointSummary; B5 LocalDraftCard — Commit-point summary and local draft card — Draft review, submission and persisted version shown as three different things
- B8 Collaboration board "no claim of sending without an acknowledgement" — The rule — Applied to provider writes

#### Notes

■ OBSERVED in source: the disabled submit and its explanation. ○ PROPOSED: the review table and commit point. △ PROPOSED FIXTURE: the ready, submitting and unknown states (signed-in write paths were not exercised and need validation). Original 45 Data Providers/datasets: "submission / readback, rejection, retry" start here. Walkthrough timeline: G03-S04 to G03-S12 show the first registration of Billing export as it stands before acknowledgement ACK-0131-01; G03-S01 and G03-S14 to G03-S16 show the same dataset afterwards. The draft grant keeps the 10 Dec 2026 demo date of G03-S10, so its dates are later than the 2 Dec acknowledgement shown on G03-S12; the implementation uses one clock. Classification review is #1127; the write routes are an implementation child of #85.

### G03-S12 · What the service answered

- **Route:** `/data/sharing/submission?dataset=DS-0131 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85
- **Lede:** A submission is three writes in order: the dataset, its terms, then the version. Each can be refused for its own reason. Each answer says which write stopped, why, what was kept, and the one thing to do next.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S12.ack` | Acknowledged | The service recorded the dataset, the terms and the version — Demo answer: acknowledgement ACK-0131-01, recorded for DS-0131 at 2 Dec 2026 09:10 UTC: dataset DS-0131, policy POL-0131 version 1, snapshot SNP-0031. This is the acknowledgement of the write, not yet a confirmed version: the next step reads it back and compares it. No access has been granted. | Read the version back → `G03-S14` |
| `G03-S12.permission` | Not enrolled | Refused: you are not currently enrolled as a provider — Answer: dataset_provider_permission_required. The service found no current verified enrolment for you in this workspace. Nothing was written. Submitting again will be refused in the same way. | Open your provider profile → `G03-S01` |
| `G03-S12.exists` | Dataset exists | A dataset with this ID is already registered — Answer: dataset_exists. A dataset cannot be registered twice, and registering does not update it. Your description was not written. If this is the same dataset, add terms or a new version to the existing one. | Open the existing dataset → `G03-S14` |
| `G03-S12.policyversion` | Terms version too low | The terms need a higher version number — Answer: policy_version_must_increase. The latest recorded terms for this dataset are POL-0131 version 1, and you sent version 1 again. Terms are never overwritten: new terms are version 2. The dataset write was kept; the terms and the version were not written. | Review as version 2 → `G03-S11` |
| `G03-S12.snapexists` | Version already recorded | This exact version is already recorded — Answer: snapshot_exists. The service already holds SNP-0031. This usually means an earlier submission succeeded and its answer did not reach you. Nothing was duplicated. | Read the version back → `G03-S14` |
| `G03-S12.binding` | Binding mismatch | The version does not match the registered dataset or terms — Answer: snapshot_binding_mismatch. The version names a dataset, schema digest or policy digest that differs from what the service holds. A common cause: the schema or terms were edited in the draft after the dataset and terms were written. The dataset and terms are kept; the version was not written. | Compare with the registered values → `G03-S14` |
| `G03-S12.policyintegrity` | Terms integrity failed | The stored terms failed an integrity check — Answer: dataset_policy_integrity_failed. The terms held by the service no longer reproduce their recorded identity. This is a fault in stored data, not in what you typed. Nothing new was written, and retrying cannot fix it. | Back to draft review → `G03-S11` |
| `G03-S12.snapintegrity` | Version integrity failed | The stored version failed an integrity check — Answer: dataset_snapshot_integrity_failed. A version held by the service (for a correction, its parent) no longer reproduces its recorded identity. Nothing new was written, and retrying cannot fix it. | Back to draft review → `G03-S11` |
| `G03-S12.notfound` | Not found | The dataset, terms or parent version was not found for this project — Answer: not_found. Either it does not exist or it belongs to another project; the service gives the same answer for both, so GeFi does not guess which. Nothing was written. | Open your provider profile → `G03-S01` |
| `G03-S12.timeout` | No answer | No answer arrived. The outcome is unknown — This is not one of the service answers. The request was sent and nothing came back, so it is neither a success nor a refusal. | Check by reading back → `G03-S14` |
| `G03-S12.session` | Signed out | Your sign-in ended before anything was sent — This is not one of the service answers. Your session was no longer valid, so the service did not accept the request: none of the three writes was attempted and nothing was recorded. | Back to save and review → `G03-S11` |
| `G03-S12.busy` | Service busy | The service is not taking submissions right now — This is not one of the service answers. The service said it is temporarily unavailable, or is receiving too many requests, before any write was attempted. Nothing was recorded, so trying again later cannot create a duplicate. | Back to save and review → `G03-S11` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Service answer | The exact code the write returns. The eight refusal codes come from the repository errors named in issue #100 comment 7573802254 | code · text · proposed POST routes (#85) |
| Write that refused | Which of the three writes stopped. Earlier writes in the same submission stay recorded. The pairing of each code with a write is this design's reading of the repository functions; the route contract (#85) must confirm it | register / policy / snapshot · text · to be confirmed |
| Acknowledgement | A reference and UTC time returned by the service for a recorded write. Required before any "recorded" wording | reference + date-time · UTC, minute precision · write response (proposed) |
| What is kept | What the service holds after the answer, and that the browser draft is always kept | text · write response + browser |
| Integrity failed | Stored terms or a stored version no longer reproduce their recorded SHA-256 identity. A fault to report, never a retry | status · text · repository check |
| Not found | Absent, or not readable by this project. Deliberately indistinguishable | status · text · repository read |
| Plain meaning / What to do next | One sentence per answer in everyday words, and the single recovery offered for it | text · design statement |
| Not a service answer | No answer, an ended sign-in or a busy service. The writes were not judged, so none of the eight refusal codes applies. Only "No answer" leaves the outcome unknown; the other two mean nothing was sent | status · text · transport handling (pattern of merged PR #1095) |

#### Keyboard and focus

- After submitting, focus moves to the answer heading. A refusal is announced as an alert, an acknowledgement as a status.
- The answers table is a labelled scroll region; each row ends with one button named by its answer (for example Show “Not enrolled”), which selects that answer below and moves focus to its heading. The whole mapping can still be read without activating anything.
- Each state has exactly one primary action; Tab reaches it directly after the explanation.
- Back returns to the review with the draft intact and focus on the submit button.
- No dialog: every answer is an inline panel, so Escape has nothing to close and a refusal can never be dismissed unread.

#### Narrow widths (390 / 320)

- 390: the answers table becomes one block per answer: code, write step, meaning, what is kept, next step.
- 320: long codes such as dataset_provider_permission_required break at underscores and stay fully visible.
- 200% zoom: the table scrolls inside "Write answers and recoveries".
- Codes are shown in a 12 px or larger monospace face beside the plain heading, never instead of it.

#### Reuse

- apps/api/src/dataset-rights.ts — repository writes register, policy, snapshot guarded by datasets:write and a verified provider enrolment (approveProvider) — The three writes and their eight errors, unchanged — HTTP routes that return them, and one distinct screen state per error
- Merged PR #1095 — inline 401 / 403 / 409 / 429 / 503 recovery in the workspace — The inline recovery panel and retained context — Domain refusals shown separately from transport failures
- B3 Workspace board RecoveryPanel — Heading, cause, what is kept, next action — Names the write step that refused
- provider-proposal-fixture.ts — errors proposal_snapshot_mismatch, proposal_policy_mismatch, proposal_dataset_mismatch — The fixture already checks full identities before showing a revision — The same strictness expected of the real writes

#### Notes

○ PROPOSED: routes and screen. The eight codes are ■ REPORTED as repository errors in issue #100 comment 7573802254 (Session 03 read-only validation); apps/api is not part of the extracted web source, so they were not re-read here, and which write returns which code is a reading to confirm in #85; HTTP status numbers are not defined and none is shown. △ PROPOSED FIXTURE: ACK-0131-01 and every answer example; tenant write paths were not exercised.

### G03-S13 · Provider proposal review fixture

- **Route:** `/data/provider-proposals?revision=3`
- **Kind:** Reuse + new state
- **Issues:** #100 #85
- **Lede:** After a submission is recorded, its requested use is checked against the recorded terms. This worked example shows the three outcomes for one proposal: waiting, refused and eligible. It does not publish anything.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S13.eligible` | Eligible | Revision 3 · Eligible for review — The recorded terms cover evaluation with aggregate metrics. This revision can proceed to review. Fixture outcome only. Provider submission and publication require an authorized owner service. | See the readback for your own dataset, DS-0131 → `G03-S14` |
| `G03-S13.pending` | Pending | Revision 1 · Pending policy check — The submission is recorded in the fixture. Its requested use is still awaiting a policy check. Recorded is not the same as checked, and checked is not the same as published. | Open revision 3 |
| `G03-S13.refused` | Refused | Revision 2 · Refused — The request asks to export raw records. The recorded policy permits aggregate metrics only, and this source is provider-local. The refusal stays in the history; a new revision is a new submission. | Open revision 3 |
| `G03-S13.unavailable` | Revision unavailable | Proposal revision unavailable — Choose an available revision above to inspect its evidence. The address named a revision this proposal does not have, or its identities did not reproduce. | Open revision 3 |
| `G03-S13.real` | Your proposal | Your own proposal is not in this worked example — The worked example is DS-0102. A proposal for DS-0131 Billing export would appear here with the same three outcomes once GeFi can receive provider submissions. Until then it has no status. | Back to save and review → `G03-S11` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Pending policy check | A recorded submission whose requested use has not been checked yet (no check time) | status · text · provider-proposal-fixture.ts |
| Eligible for review | The recorded terms permit the requested use and output at the check time. Not an approval and not a publication | status · text · admitUse in the fixture repository |
| Refused | The recorded terms do not permit the requested use or output at the check time; the reason is shown | status · text + reason · admitUse in the fixture repository |
| Submitted / Checked | Fixture times of the submission and of the policy check | date-time · ISO 8601 UTC · fixture |
| Evidence identities | Snapshot SHA-256, Schema SHA-256, Recorded policy SHA-256 of the revision’s source | SHA-256 hex · inside a disclosure · synthetic catalogue |
| Revision / Source version / Requested use | The proposal revision number, the dataset version it was made from, and the use plus output type it asks for | integer + identifier + text · provider-proposal-fixture.ts |

#### Keyboard and focus

- Existing behaviour: the revision links form a navigation landmark "Proposal revisions"; the current one is marked as the current page.
- "Evidence identities for revision N" is a native disclosure; digests wrap anywhere.
- The unavailable state is an alert and is announced on load.
- The added table is a labelled scroll region with the revision as row header.
- No dialog or drawer: choosing a revision changes the address and moves focus to the revision heading; Escape has no effect.

#### Narrow widths (390 / 320)

- 390: revision links wrap to two rows; the table becomes one block per revision.
- 320: ISO times wrap after the date.
- 200% zoom: digests break inside the disclosure; the page does not scroll sideways.
- Links are 44 px tall.

#### Reuse

- /data/provider-proposals — h1 "Provider proposal review fixture", nav "Proposal revisions" with "Revision 1", "Revision 2", "Revision 3", "Back to dataset inputs" — The page, the three revisions and their status labels "Pending policy check", "Refused", "Eligible for review" — A revisions table so the three can be compared without changing page
- Same page — "Fixture outcome only. Provider submission and publication require an authorized owner service."; dl "Requested use", "Source version", "Snapshot as of", "Recorded use policy"; disclosure "Evidence identities for revision N"; "History · Revision N" — Every label and the history list — A "Your proposal" state that says the real proposal is not shown here
- Same page — alert h2 "Proposal revision unavailable" with "Choose an available revision above to inspect its evidence." — The unavailable state — None

#### Notes

■ OBSERVED in source: the page, its three outcomes and every quoted sentence. ○ PROPOSED: the comparison table and the "Your proposal" state. Search for "provider" finds this page after G01-S10 (10 Dec audit: it returned no match). Row actions open each revision on this page; "Your proposal" hides the worked-example table and switches the identity back to Atlas Runway Plan.

### G03-S14 · Exact version and readback

- **Route:** `/data?dataset=DS-0131@1 (readback state proposed; dataset read: GET /v1/projects/PRJ-014/datasets/DS-0131)`
- **Kind:** Reuse + new state
- **Issues:** #100 #85 #101
- **Lede:** After the service acknowledges a write, GeFi reads the version back and compares it, identity by identity, with what was acknowledged. Only a version that reads back the same is offered for sharing or for a calculation.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S14.match` | Read back: match | SNP-0031 is recorded and reads back the same — The four identities returned by the dataset read equal the four acknowledged by the write (ACK-0131-01). This version now has an identity that results can bind to. It is recorded; it is not yet shared with anyone, and current authorization is still "Not evaluated". | Review the grant for this version |
| `G03-S14.mismatch` | Mismatch | The version read back differently: 3 of 4 identities match — The schema SHA-256 returned by the read differs from the one acknowledged. The version is not offered for sharing or calculation, and the difference is shown side by side. Nothing is corrected silently. | See what a binding mismatch means → `G03-S12` |
| `G03-S14.pending` | Reading back | Acknowledged; reading the version back — The write was acknowledged at 09:10 UTC on 2 Dec 2026. The read has not returned yet. Until it does, the version is shown as "acknowledged, not yet confirmed" and cannot be selected. | Show the readback |
| `G03-S14.notfound` | Not found | The read found no such version for this project — After an unanswered submission, the read returns nothing for SNP-0031. So the version was not recorded, or it is not readable by PRJ-014. It is safe to review and submit again. | Back to save and review → `G03-S11` |
| `G03-S14.superseded` | Superseded | SNP-0031 has been superseded by a correction — A later version corrects this one. SNP-0031 stays readable with the same identities so earlier results can be reproduced; it is not offered for new work. Results on the two versions are not comparable where history was corrected. | See downstream usage → `G03-S16` |
| `G03-S14.noaccess` | No access | This session may not read the version — The read was refused for your session. The identities acknowledged earlier are not shown as confirmed. | Open your provider profile → `G03-S01` |
| `G03-S14.offline` | Offline | You are offline — The version cannot be read back now. The last comparison is shown with its time and marked "not rechecked". | Retry |
| `G03-S14.grantcommit` | Submit the grant | Version confirmed. Submit the grant for SNP-0031? — Commit point. Submitting sends one grant for this exact version as Priya Nair for provider PRV-0007: direct read for Ana Ribeiro and Tomás Vidal, for evaluation with MDL-0007 v1.3, 6 of 8 fields, ending 31 Mar 2027. It needs a current enrolment. Access begins only when the service returns a grant reference; until then nobody can read anything. The demo continues with GRT-0044, the grant recorded for this version on 2 Dec 2026. | Submit the grant (demo) → `G03-S15` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Readback | Number of the four identities for which the value returned by the dataset read equals the value acknowledged by the write: 4 of 4 | count of 4 · integer · write acknowledgement vs GET /v1/projects/:projectId/datasets/:datasetId |
| Snapshot ID | The identifier of one immutable version of a dataset | identifier · text · service |
| Snapshot / Schema / Recorded policy SHA-256 | SHA-256 identities of the version body, of its field list and of the terms it bound. Shown shortened as first 4 … last 4 characters with the full value in a disclosure | hex · 64 characters · service |
| Current | The newest version of the dataset that this project may read and that is not superseded | status · text · catalogue lineage |
| As of | The date the version describes the data as of | date · UTC · snapshot |
| Persisted version | Acknowledged and read back with 4 of 4 identities matching. A draft, an acknowledgement alone, or a mismatch is not one | status · text · readback |
| Match | Yes when the acknowledged and the returned value are identical character for character; otherwise No. Readback = number of Yes rows out of 4 | yes / no · computed in the browser |
| Recorded terms / Current authorization | As on G03-S06: the policy bound to the snapshot, and the service decision for this project today, which nothing evaluates yet | text · recorded policy / none |
| Grant commit point | The single action that sends the draft grant after a 4 of 4 readback. In the demo it is acknowledged as GRT-ACK-0044 at 2 Dec 2026 09:20 UTC, 9 minutes after the readback at 09:11 | reference + date-time · UTC, minute precision · grant contract (proposed) |

#### Keyboard and focus

- After the readback returns, the status region announces "4 of 4 identities match" or the mismatch count; focus stays where the user is.
- The comparison table is a labelled scroll region with the identity as row header; mismatching rows carry the word "No" and are listed first.
- Full digests sit in a native disclosure per row; Enter or Space opens it and a "Copy" button follows it.
- The primary action is offered only in the match state; in other states the explanation comes first in tab order.
- "Review the grant for this version" opens the commit point inline, not as a dialog: focus moves to its heading, "Submit the grant" is the last control in it, and Escape returns to the match result with focus on "Review the grant for this version".

#### Narrow widths (390 / 320)

- 390: each identity becomes a block: name, acknowledged value, returned value, match.
- 320: shortened digests stay on one line; full values wrap anywhere inside the disclosure.
- 200% zoom: the comparison scrolls inside "Readback comparison".
- Tap targets 44 px.

#### Reuse

- /data — "Which version am I viewing?" with disclosure "Inspect snapshot identity": "Snapshot ID", "Snapshot SHA-256", "Schema SHA-256", "Recorded policy SHA-256"; note "Exact binding of this recorded snapshot, not a current-use authorization or proof." — The four identities, their names and the note — A comparison of acknowledged and read-back values, and a "match" result
- /data — version timeline "DS-… versions" with "(viewing)", "superseded · as of", "current · as of" — The timeline wording — A row for the local draft that says "Not a version"
- GET /v1/projects/:projectId/datasets/:datasetId? (project-evidence-routes.ts) — The only existing dataset HTTP route — The web app calling it after a write (it does not at eace4cf7)
- B5 Data board RunIdentityBar pattern — Identity bar — Readback result in the bar

#### Notes

■ OBSERVED in source: the identity disclosure and the read route. ○ PROPOSED: the readback comparison. △ PROPOSED FIXTURE: SNP-0031 digests (shortened placeholders, not real hashes), ACK-0131-01 and times. Original 45 Data Providers/datasets: "submission / readback" designed here. The version timeline is drawn as cards so each state can redraw it; "Mismatch" lists the differing identity first (b82d…77c0 is a placeholder like the others); "Not found" and "No access" show no comparison and no versions.

### G03-S15 · Grants, refusals and revocation

- **Route:** `/data/sharing/grants?dataset=DS-0131@1 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85
- **Lede:** Every grant on this version, whether it is active, expired, refused or revoked, and what happens to results that already used the data. Revoking is one explicit action; the page shows what it affects before you take it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S15.active` | Active | Three grants are active on SNP-0031 — Each active grant shows the acknowledgement it rests on. One of them (GRT-0046) has not been used yet. Two requests were refused and stay listed with their reasons. | Review revoking GRT-0044 |
| `G03-S15.confirm` | Revocation review | Revoke GRT-0044? Read what it affects first — Commit point. Revoking ends direct read for Ana Ribeiro and Tomás Vidal from the next read. It does not delete RUN-2291 or RUN-2292 and does not change their numbers; under the recorded terms those two results then need review. It cannot be undone: giving access again is a new grant. It needs you, as provider, or the workspace owner. | Revoke GRT-0044 (demo) |
| `G03-S15.revoked` | Revoked | GRT-0044 is revoked — Acknowledgement REV-ACK-0044 at 10 Dec 2026 15:05 UTC, by Priya Nair. Direct read by Ana Ribeiro and Tomás Vidal ended at that time. RUN-2291 and RUN-2292 are marked "needs review" and keep their bindings. The grant stays in this list as revoked; it is not removed. | See downstream usage → `G03-S16` |
| `G03-S15.pending` | Revocation pending | Revocation sent; waiting for the service — No acknowledgement has arrived. The grant is shown as "revocation requested", not as revoked, and reads may still be served until the service confirms. | Check again |
| `G03-S15.expired` | Expired | GRT-0046 expired on 31 Jan 2027 — The end date passed and the grant ended by itself; nobody revoked it. It was never used (0 recorded requests). An expired grant is not a revoked one: no result needs review because of it. | Draft a new grant → `G03-S10` |
| `G03-S15.refused` | Request refused | REQ-0051 was refused: the terms do not permit export — Tomás Vidal asked for a time-limited export. POL-0131 v1 answers "Not permitted" for redistribution, so the request was refused without reaching you as a decision. The requester sees the same reason. No access changed: no grant was created and existing grants are as they were. | Compare what each method needs → `G03-S08` |
| `G03-S15.retry` | Retry after failure | The revocation could not be recorded — The service answered with an error and recorded nothing. GRT-0044 is still active. Your choice is kept, and retrying sends the same revocation once. | Retry the revocation |
| `G03-S15.notowner` | Not yours to revoke | You may not revoke this grant — The grant belongs to a different provider, or your enrolment is not current. Nothing changed. | Open your provider profile → `G03-S01` |
| `G03-S15.offline` | Offline | You are offline — Grant states cannot be rechecked and no revocation can be sent. The list shows what was last read, with its time, marked "not rechecked"; a grant shown as active may since have expired. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Active grants | Grants acknowledged, started, not expired and not revoked: GRT-0044, GRT-0045, GRT-0046 = 3 | count · integer · grant contract (proposed) |
| Refused requests | Requests answered "refused" with a reason: REQ-0051 and REQ-0052 = 2. A refusal never becomes a grant | count · integer · grant contract (proposed) |
| Unused | An active grant with 0 recorded usage events. Zero, not unavailable | status · text · usage ledger (proposed) |
| What each party sees | The grant read returns the same reference, version, method, purpose and dates to the provider and to each recipient; withheld field names are shown to recipients, values never | text · grant contract (proposed) |
| Revoked | Ended by an explicit action before its end date, with an acknowledgement reference and time | status · text + reference · grant contract (proposed) |
| Expired | Ended because its end date passed. Needs no review of results | status · text · grant contract (proposed) |
| Needs after revocation | The action the recorded policy requires for outputs already produced (existingArtifactAction), here: review | text · recorded policy |
| Results that used this version | Completed results whose binding names SNP-0031: RUN-2291 and RUN-2292 = 2. The browser-local run is not counted | count · integer · result bindings |
| Grant / request | GRT-… is a grant the service acknowledged; REQ-… is a request that was refused and never became a grant. 3 grants + 2 requests = 5 rows | identifier · text · grant contract (proposed) |
| Access | Start date to end date in UTC: access begins at 00:00 on the start date and stops at 00:00 on the end date. For a refused request, the date it was made | date range · D MMM YYYY · grant contract (proposed) |
| Acknowledged GRT-ACK-… | The reference the service returned when it recorded the grant; GRT-ACK-0044 was returned at 2 Dec 2026 09:20 UTC | reference + date-time · UTC, minute precision · grant contract (proposed) |
| Summary after a change | The five tiles always add up to the rows: active + revoked + expired = 3 grants, refused = 2 requests. After revoking GRT-0044: 2 + 1 + 0; after GRT-0046 expires: 2 + 0 + 1 | count · integer · grant contract (proposed) |

#### Keyboard and focus

- Tab order: summary → grants table → row action "Review revocation for GRT-0044" → affected-results table → "What each party sees for GRT-0044" → "Downstream usage".
- The revocation review is an inline panel, not a dialog: focus moves to its heading; "Cancel" is first and returns focus to the row action; "Revoke GRT-0044" is last.
- After the acknowledgement, the status region announces "GRT-0044 is revoked" with the reference; focus moves to the heading of the result.
- A failed revocation is an alert; "Retry the revocation" receives focus.
- Escape inside the revocation review does the same as "Cancel": the panel closes, nothing is sent, and focus returns to "Review revocation for GRT-0044". Escape never confirms.

#### Narrow widths (390 / 320)

- 390: each grant becomes a block; the row action is a full-width 44 px button; the affected-results table becomes one block per result.
- 320: recipient lists wrap; references such as REV-ACK-0044 stay whole.
- 200% zoom: both tables scroll inside their named regions.
- The destructive action is labelled with the grant ID at every width.

#### Reuse

- /data static reference — "Access grants · DS-0102", disabled button "Revoke a grant…", note "Revocation review lists affected runs (FR-118) and deployments (DEP-009) first." — The rule that the review lists affected work before the action — A working review step with the affected results and a commit point
- /data — "Later policy: Revoked … Existing outputs that used this version now need: …" and "completed while the recorded terms permitted it; the result’s binding is unchanged." — The revocation wording for results — Applied per grant as well as per policy
- /data/rights — revoked and expired terms preview (docs/session05-dataset-rights.md) — The supplied artifact action after revocation or expiry — Linked from the revoked state
- B6 Review board CommitPointSummary; B3 RecoveryPanel — Commit point and recovery — Revocation as a commit point with a receipt

#### Notes

■ OBSERVED in source: the disabled "Revoke a grant…" and its rule; revocation wording on /data. ○ PROPOSED: grant list, revocation review and receipt. △ PROPOSED FIXTURE: all grants, requests, acknowledgements and the link from RUN-2291 / RUN-2292 to SNP-0031; run numbers are the brief fixtures, unchanged. Original 45 Data Providers/datasets: "access expiry / revocation, rejection, retry". The row button "Review revocation for GRT-0044" opens the revocation review on this screen, and "Open refusal REQ-0051" opens the refusal. "Revoked", "Revocation pending", "Expired" and "Offline" redraw the tiles (revoked: 2 + 1 + 0 = 3 grants; expired: 2 + 0 + 1 = 3) and the grant rows; the two explanatory tables below the list are not state-scoped and describe GRT-0044 in every state.

### G03-S16 · How your data has been used

- **Route:** `/data/usage?dataset=DS-0131@1 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85 #101
- **Lede:** For one exact version and a named period: which results used it, through which grant and method, and how often. A method nobody used reads 0; a method with no service reads "Unavailable"; they are never mixed.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S16.recorded` | Usage recorded | 22 events are recorded for SNP-0031 in this period — 20 permitted uses (14 direct reads and 6 aggregate requests, with 0 on the unused grant) and 2 refused requests. Two authorized runs bound this version. | Manage grants → `G03-S15` |
| `G03-S16.zero` | No use yet | No use has been recorded in this period — The version is shared and nobody has used it between the chosen dates. Every active grant reads 0. This is a real zero: the ledger answered and it is empty. | Show the period with usage |
| `G03-S16.unavailable` | Usage unavailable | Usage cannot be shown: the usage ledger is not available — Usage could not be read, so no count is known and nothing reads 0. | Manage grants → `G03-S15` |
| `G03-S16.notshared` | Not shared | This version has never been shared — SNP-0029 Bank statement has no recorded terms and no grant, so there is nothing to count. It reads "Not shared", not a table of zeros. | Check its rights → `G03-S06` |
| `G03-S16.review` | Results need review | Two results need review after a revocation — GRT-0044 was revoked on 10 Dec 2026 at 15:05 UTC. RUN-2291 and RUN-2292 completed before that and keep their bindings and numbers; under the recorded terms they now need review. Who carries out that review has not been decided yet. | Open the revocation → `G03-S15` |
| `G03-S16.stale` | Period not final | Today is not complete — The period ends today, 10 Dec 2026, and more events may arrive. The counts are marked "so far" and carry the time they were read. | Show recorded usage |
| `G03-S16.offline` | Offline | You are offline — Usage cannot be refreshed. The last counts are shown with their read time and are not current. | Retry |
| `G03-S16.adoption` | Adoption for this period | Adoption and coverage, 2 Dec to 10 Dec 2026 — For Billing export SNP-0031 in this period: 20 permitted uses through 2 of 3 grants (GRT-0046 is unused and reads 0), 2 refused requests, and 2 results that used the version (RUN-2291, RUN-2292). These are the same usage records as the table below. No quality check is recorded for this version. | Usage and revenue statement |
| `G03-S16.statement` | Usage and revenue statement | Statement for 2 Dec to 10 Dec 2026: usage only — The statement lists the same 20 permitted uses per grant (14 + 6 + 0). Rate, accrued and paid read "Unavailable" on every line, not 0.00: no agreement or approved price exists for this version and payments are not implemented. The period is open, so the statement is not final. | Back to your provider profile → `G03-S01` |

#### Chart → table

Recorded events by grant or request, 2 Dec to 10 Dec 2026 (events, Grant or request). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Grants used (adoption) | Active grants with at least one permitted use in the period: GRT-0044 and GRT-0045 = 2 of 3; same definition as G07-S10 | count · integer · usage ledger (proposed) |
| Rate / Accrued / Paid (statement) | "Unavailable" while no agreement, approved price or payout service exists; never 0.00. Defined on G07-S11 | status · text · USD when defined |
| Recorded events | Permitted uses + refused requests in the period: 20 + 2 = 22 | count · integer · usage ledger (proposed) |
| Permitted uses | Sum of events on active grants: 14 (GRT-0044) + 6 (GRT-0045) + 0 (GRT-0046) = 20 | count · integer · usage ledger (proposed) |
| Refused requests | Requests refused in the period: REQ-0051 (export) + REQ-0052 (direct read for training) = 2 | count · integer · grant contract (proposed) |
| Events in period | Reads (direct read) or output requests (aggregate) with a UTC time from 2 Dec 2026 00:00 to 10 Dec 2026 23:59 | count · integer · usage ledger (proposed) |
| 0 | The ledger answered and holds no event for this grant in the period | count · integer |
| Unavailable | No service exists for the method, or the ledger could not be read; no count is known | status · text |
| Not permitted | The recorded terms do not allow the method, so no grant and no permitted use can exist | status · text · POL-0131 v1 |
| Results that used this version | Authorized runs whose recorded binding names SNP-0031: RUN-2291 and RUN-2292 = 2 | count · integer · result bindings |
| Period | A reporting period in UTC with both dates included: 2 Dec to 10 Dec 2026 = 9 days. The dataset became available on 2 Dec 2026, so the period cannot start earlier | date range · D MMM YYYY |
| Last event (UTC) | Time of the newest permitted use or refused request for the row inside the period; "No event yet" for a grant with 0 events; "None" where no grant can exist | date-time · D MMM YYYY HH:MM UTC · usage ledger (proposed) |
| Chart values | One bar pair per grant or request in the period. Permitted uses: 14 (GRT-0044) + 6 (GRT-0045) + 0 (GRT-0046) + 0 (REQ-0051) + 0 (REQ-0052) = 20. Refused requests: 0 + 0 + 0 + 1 + 1 = 2. A refused request gave 0 uses, which is a true zero. Methods for which no grant can exist (query-only, proof-based) are not charted; the usage table reads them "Unavailable" | count · integer · same ledger as the table |
| Earnings | Not a measure on this board; payments are not implemented and provider value is held for G07 | text · none |

#### Keyboard and focus

- Tab order: summary → period fields → chart → "Exact values table" button → usage table → results table.
- The exact-values table has a value in every cell: the chart lists only grants and requests that exist, so no cell is missing. "Unavailable" (no service) and "Not permitted" (terms forbid the method) are read from the usage table, never as zero or blank.
- Both tables are labelled scroll regions with row headers.
- Changing the period announces the new totals through a polite status region; focus stays in the period field that was changed.
- No dialog or drawer: Escape has no effect; the period is two typed UTC date fields, not a calendar popup.

#### Narrow widths (390 / 320)

- 390: the chart shows the five grants and requests as horizontal bars with the value at the end of each; the two methods without a service stay as rows reading "Unavailable" in the usage table.
- 320: the chart is replaced by the exact table by default; usage rows become blocks.
- 200% zoom: tables scroll inside "Usage by grant" and "Results that used SNP-0031".
- No meaning is carried by colour alone.

#### Reuse

- /data — "Completed results that used DS-…", columns "Result", "Consumed", "Recorded permission at completion", "May a new calculation use this input today?"; caption "Each row shows the exact binding the result recorded." — The results table and its binding rule — Grant and method per result, and an explicit row for a browser-local run that used nothing
- /data static reference — "Provider usage · Harbor Credit Union (illustrative)" with chip "Demo records · no payments processed" and "Provider earnings — · Payments not implemented" — The honest scope labels — Usage counts only; the gross / fee / net money columns are not carried over (G07, held)
- B4 Analysis board chart with exact-values table — Chart with table alternative — Missing bars for methods with no service
- G02 RunIdentityBar: run ID, model version, assumptions version — Run identity — The dataset version and grant added to it
- G07-S10 "Adoption and coverage" and G07-S11 "Usage and revenue statement" (same canvas) — Their measures, period and Unavailable-not-zero wording — Two summary states reached from G03-S01, so the provider sees adoption and statement headlines for the same period

#### Notes

○ PROPOSED: the screen and the usage ledger; no usage ledger exists at eace4cf7, so "Usage unavailable" is the true live state for every dataset today. △ PROPOSED FIXTURE: all counts and times (22 = 20 + 2; 20 = 14 + 6 + 0, verified with node) and the binding of RUN-2291 / RUN-2292 to SNP-0031. Run results are the brief fixtures, unchanged. The chart is drawn per grant or request, so it has no missing values: the earlier per-method chart could not tell "Not permitted" from "Unavailable" in its exact table. Results are drawn as cards so states can redraw them: "Results need review" marks RUN-2291 and RUN-2292; "No use yet" redraws the tiles, chart and rows at 0; "Usage unavailable" and "Not shared" show no chart and no usage table. Original 44 Data Providers/data provider: owner-scoped usage with unavailable measurements labelled. Originals 46 and 48 (adoption reports, revenue) are designed on G07-S10 and G07-S11. The states "Adoption for this period" and "Usage and revenue statement" are the prototype landing points of the two G03-S01 actions of the same names; in the product those actions open G07-S10 and G07-S11 directly, and the states repeat only their headline facts for the same provider, version and period (20 = 14 + 6 + 0; grants used 2 of 3; every amount Unavailable).

### G03-S17 · Licensed market data

- **Route:** `/data/market-data (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #100 #85
- **Lede:** Not available: no licensed market data source is connected. Market coverage, symbols, previews, export and streams need a licence from a market-data vendor, and nothing here can be switched on until that decision is made.
- **Gated decision:** Licensed market data: coverage, symbols, previews, streams and export — Offering licensed market data is a commercial commitment with a market-data vendor. Sharing your own data inside your workspace under your own terms, and running models on datasets your project already holds, do not depend on it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G03-S17.held` | Held | Nothing here is available until the decision is made — Licensed market data is not offered. There is no coverage, price or symbol to show, and nothing here can start a stream or an export. | Back to your provider profile → `G03-S01` |
| `G03-S17.nodata` | No market data | Market data is unavailable — No licensed market data source is connected, so there is no asset-class coverage, symbol list, preview, stream or export to show. This is not an empty list: nothing has been licensed. | Open dataset inputs → `G03-S02` |
| `G03-S17.asked` | Why can I not export? | Exporting your own dataset is a different question — Time-limited export of a dataset you provide is one of the five sharing methods and depends on your own recorded terms. Exporting licensed market data depends on a vendor licence GeFi does not hold. | Compare what each method needs → `G03-S08` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Licensed market data | Prices or reference data owned by a vendor and supplied under a licence that limits display, storage and redistribution | text · none held |
| Latency / freshness | How old the newest value may be when shown; set by the licence tier | duration · undefined until a licence exists |
| Held | A function that is designed only as a decision: owner, prerequisite, options and interim behaviour. It has no working control | status · text · design rule |
| What it would need | The contract term or service without which the function cannot be offered to anyone | text · board decisions |

#### Keyboard and focus

- The held action "Start stream" is a disabled button described by the panel text; it is in the reading order and cannot be activated.
- The options are a plain list, not radio buttons: nothing can be chosen here.
- The elements table is a labelled scroll region.
- The only active controls are the links back to the provider journey.
- No dialog or drawer: Escape has no effect, and the disabled "Start stream" button is skipped by Tab but still read, with its reason, in browse mode.

#### Narrow widths (390 / 320)

- 390: the elements table becomes one block per element; the held panel is full width.
- 320: option text wraps; the disabled button is full width.
- 200% zoom: no sideways scrolling.
- Nothing below 12 px.

#### Reuse

- /data static reference — chip "Demo records · no payments processed"; "Provider earnings — · Payments not implemented" — The explicit not-implemented wording — A held-decision panel in place of any market-data control
- /data/connector-recovery and /data version rights (Original 40 decision: "versions, rights and synthetic connector recovery exist") — Connector recovery and version rights, reused on G03-S03 and G03-S02 — Nothing for market data itself
- G07-S13 "Data feeds and paid dataset access" and G05-S05.nodata "Market data is unavailable" (same canvas) — Their held wording: "Licensed market data" row and the no-source state — This page is the one held record for licensed market data; both point here with the label "Licensed market data (held)", and paid dataset access is held there, not here

#### Notes

○ PROPOSED: held decision only. Original 40 Developer/market-data: its "Decide on licensed market coverage, symbols, latency/freshness, sample/date preview and stream/export rights" is recorded here and in the board decisions; no coverage figures from the render are reproduced. This is the single primary held screen for licensed market data across the canvas, with one owner (GeFi commercial owner, with the data module owner). G07-S13 keeps feeds and paid dataset access and refers here for market data; G05-S05.nodata uses the same sentence as the "No market data" state here ("No licensed market data source is connected") and should link here as "Licensed market data (held)"; G05 decision 6 should name the same owner. Those boards are not edited from G03.

## Dependencies

- Provider write routes (#85; issue #100 comment 7573802254): at eace4cf7 register, policy and snapshot exist only as repository functions in apps/api/src/dataset-rights.ts, guarded by datasets:write and a current verified provider enrolment. POST routes for the three writes are needed before G03-S11 may leave "Draft review" and before any state on G03-S12 can be real. Until then "unregistered metadata draft · no records uploaded" is the accurate state.
- The three POST routes must return the repository errors as distinct codes: dataset_provider_permission_required, dataset_exists, policy_version_must_increase, snapshot_exists, snapshot_binding_mismatch, dataset_policy_integrity_failed, dataset_snapshot_integrity_failed and not_found. G03-S12 maps one state to each; HTTP status numbers are not defined yet and are not assumed here. The comment names the errors but not which write returns which: the "Write that refused" column on G03-S12 is this board's reading and must be confirmed in the #85 route contract.
- Dataset read route GET /v1/projects/:projectId/datasets/:datasetId? (the only HTTP route today, project-evidence-routes.ts) for the readback on G03-S14. The web app does not call it at eace4cf7; the readback comparison needs it wired with the caller session.
- A current-authorization read (the API admitUse decision: project grant, current policy version, server clock). No HTTP route exposes it, so every screen keeps "Current authorization: Not evaluated" exactly as /data does today.
- A sharing-grant contract (recipient, purpose, method, fields or derived outputs, start, expiry, revocation, receipt). No repository function for grants exists at eace4cf7; G03-S10, S11, S15 and the grant columns of S16 are proposed and need this contract from the data owner API (#85).
- A provider enrolment read (who is enrolled, by whom, since when, whether current) for G03-S01. approveProvider exists as a repository function only.
- Field-classification contract #1127 (open, design only): it defines status pending_review and nothing else. An approved classification state, its reviewers, write route and audit visibility are owner decisions; until an approved state exists, sensitive-field marking stays local and no screen shows "approved".
- Merged PR #1081 (sensitive-field marking in the /data metadata draft), merged PR #1119 (/data/connector-recovery synthetic fixture) and merged PR #1126 (focus stays on the version picker on /federations) supply the local marking, connector recovery and focus behaviour reused here; merged PR #1082 is the browser check that opens the /federations disclosure. The inline recovery pattern of merged PR #1095 is reused for transport failures on G03-S12.
- A connections read contract (connector identity, reachability, credential state, last check) for G03-S03; G01-S12 owns the Connections page route.
- An aggregate-output service and a usage-event ledger (per grant, per method, per period) for G03-S09 and G03-S16. Without them the measures read "Unavailable", never 0.
- For the two optional methods that are unavailable today: a query-only (clean-room) execution service, and an integration between GeFi runs and an FZKML proof relation with a verifier that returns a receipt. /evidence states today: "Not integrated with this GeFi run."

## Unresolved decisions

- Which sharing methods GeFi offers first, and in what order they are built: direct read inside the workspace, aggregate / derived outputs only, time-limited export, query-only (clean-room) access, FZKML proof-based sharing. Decided by the GeFi product owner with the data module owner (#100, #85). Blocks the availability tag on each card of G03-S07; the card content and the unavailable explanations do not depend on it.
- Who approves a provider enrolment and how long it stays current (approveProvider has no UI or policy). Decided by the GeFi product owner with the workspace owner role. Blocks the enrolled, pending and lapsed states on G03-S01 beyond fixtures.
- Field classification review (#1127 items 1 to 4): the category list, review statuses, who reviews, what the receipt contains, storage, and the write route and permission. Decided by the data owner (Session 02 contract owner). Blocks any "approved classification" state on G03-S05; the board shows local marking and pending_review only.
- Whether upload to GeFi storage is offered at all ("Upload permitted data · Planned" on /data). Decided by the GeFi product owner; needs durable storage and residency controls. Blocks the second card on G03-S03 and the time-limited export method.
- Smallest group that an aggregate output may describe (this board proposes: withhold any month with fewer than 10 invoices). Decided by the data owner with the provider. Blocks the suppression rule on G03-S09.
- What revocation does to results that already used a version: the recorded policy field existingArtifactAction decides per policy, but who performs the review and how the provider is told it is complete are undecided. Decided by the data module owner with governance (#104). Blocks the "review complete" line on G03-S15.
- Licensed market data (Original 40 Developer/market-data): decide on licensed market coverage, symbols, latency and freshness, sample and date preview, and stream and export rights. Owner: GeFi commercial owner, with the data module owner. Needs a vendor data licence contract. Primary held record: G03-S17 "Licensed market data" (/data/market-data); G07-S13 (row "Licensed market data") and G05-S05.nodata link to it with the label "Licensed market data (held)", and G05 decision 6 and G07 decision 9 should name this same owner. Paid dataset access and recurring feeds are a separate decision held on G07-S13. Nothing on this board depends on it.
- Whether provider earnings, licences and payouts are shown to providers (Originals 44 and 48). Held for G07; /data says "Payments not implemented". This board shows usage counts only and no money.
- Whether a browser-local run (LOCAL-RUN-88b1fd41) should ever create a usage record for the provider. Current design: it does not, because nothing leaves the browser. Decided by the modelling owner (#97) with the data owner.
- Provider overview measures (Original 44 Data Providers/data provider): which quality measure, if any, is shown per dataset version and who computes it; and how fresh a version must be before it is flagged. No quality or freshness service exists, so G03-S01 shows "Unavailable" for quality and only the "as of" date for freshness. Decided by the data module owner (#100, #85).
- Renewal: whether an expiring grant or expiring terms prompt the provider beforehand, and through which channel. This board shows expiry as a state (G03-S15.expired, G03-S06.inactive) with "draft a new grant" or "draft new terms as version 2" as the recovery; no reminder is designed. Decided by the data module owner (#100).
- Whether federated training (/federations, #102) is presented to providers as a way of sharing at all. Owner direction on #57: it stays an advanced operation and is not required by, or advertised on, any intake step; the only proof-related item in this journey is the one optional method card on G03-S07.

## Acceptance evidence

- Session with no provider enrolment opens the provider page: the heading reads "No provider profile for this workspace yet", the page names who can enrol you, keeps the workspace navigation, and offers "Prepare a local draft"; no dataset count of 0 is shown as a result (G03-S01.noprofile).
- /data with ?dataset=DS-0108@5: the selected version reads "Not usable for a new calculation" because the recorded terms expired 2026-12-01, while the completed result FR-112 stays listed with its binding (G03-S02.expired).
- /data/connector-recovery, version "SYN-ARCHIVE v1 · connector offline": the outcome reads "Connector offline", no re-authorise button is offered, and the text says the custodian must bring SYN-CN-B back online (G03-S03.offline).
- Metadata draft with name "Billing export" and 8 typed fields, then "Keep unregistered metadata draft": the status says the LOCAL-DATA draft is retained in this session, no records were uploaded, and "Submit to provider review · unavailable" stays disabled with its explanation (G03-S04.kept).
- Marking customer_id as Personal identifier and billing_email as Contact detail: the retained draft reads "Sensitive fields (local marking only)" with exactly those 2 of 8 fields, and no screen shows the word "approved" for a classification (G03-S05.local).
- SNP-0029 Bank statement (rights unknown) on the method screen: all five method cards show their own unavailable reason and no card offers "Choose" (G03-S07.norights).
- SNP-0031 Billing export on the method screen: exactly five method cards are present; each lists recipients, purpose, fields or derived outputs, location, retention / expiry, revocation, receipt and availability; the proof-based card is tagged "Optional" and is one card among five (G03-S07.eligible).
- Grant form with expiry 2027-07-15: the error summary says the expiry is after the recorded terms end on 2027-06-30 and nothing is saved; with 2027-03-31 the draft is saved in this browser and the summary reads 111 days (G03-S10).
- Review screen before any write route exists: the primary action reads "Submit for provider review · unavailable", is disabled, and the page says the draft is local and unsubmitted (G03-S11.local).
- Each of the 8 write errors on G03-S12 shows a different heading, names the write step that refused, keeps the typed draft, and offers a recovery that is not a blind retry.
- Readback for SNP-0031: the four identities returned by the dataset read (snapshot ID, snapshot SHA-256, schema SHA-256, recorded policy SHA-256) are compared with the acknowledged write and the result is "4 of 4 match"; with one difference the result is "3 of 4 match" and the version is not offered for use (G03-S14).
- Revoking GRT-0044: the review lists the affected results RUN-2291 and RUN-2292 before the commit point, and after the acknowledgement the grant reads "Revoked" with the receipt reference and time; a new calculation can no longer select the grant (G03-S15).
- Usage for 2 Dec to 10 Dec 2026: 14 + 6 + 0 = 20 permitted events, 2 refused, 22 recorded; the unused grant GRT-0046 reads 0, the two methods without a service read "Unavailable", and the export request row reads "Not permitted by the terms · 1 request refused" (G03-S16.recorded).
- Audit acceptance test for G03 (10 Dec 2026 audit): (1) a provider can revisit the saved version: from G03-S01 the row "Open version" for Billing export opens G03-S14 with SNP-0031 and the same four identities; (2) both parties can identify what was shared: on G03-S15 the table "What each party sees for GRT-0044" lists the same grant reference, dataset version, method, fields, purpose, dates and receipt for provider and recipient; (3) a denied or revoked attempt changes no access: G03-S15.refused, G03-S15.notowner and G03-S15.retry each state that no access changed and GRT-0044 stays active, and every refusal on G03-S12 states what was and was not written; (4) the page shows whether the service received the action: G03-S11.sending reads "waiting", G03-S11.unknown and G03-S12.timeout read "outcome unknown", and only G03-S12.ack and G03-S15.revoked show an acknowledgement reference and time.
- Grant dates: a start of 2027-06-31 or an end of 2027-02-30 is rejected as not a real date, and an end of 2027-07-01 is rejected as after the terms; the defaults 2026-12-10 and 2027-03-31 save (G03-S10). After a 4 of 4 readback, G03-S14.grantcommit shows the grant commit point and only its acknowledgement GRT-ACK-0044 makes GRT-0044 read "Active" on G03-S15.
- node check: 151,200 + 156,800 + 162,300 + 168,100 + 173,900 + 178,600 = 990,900; 198 + 204 + 211 + 219 + 224 + 228 = 1,284; 10 Dec 2026 to 31 Mar 2027 = 111 days; 10 Dec 2026 to 30 Jun 2027 = 202 days; 2 marked + 6 unmarked = 8 fields.
