# G07 · Marketplace and provider value

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G07`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #106 #100 #85 #107 #110 #328 #96 #108 #109 #103 #97 #101 #71 #94 #17 #30 #994

## Journey

1. Find a model — `G07-S01`
2. Read evidence and licence facts — `G07-S02`
3. Compare versions — `G07-S03`
4. Find the developer — `G07-S04`
5. Read the profile — `G07-S05`
6. Set preferences — `G07-S06`
7. See suggestions — `G07-S07`
8. Request an entitlement — `G07-S08`
9. Follow the entitlement — `G07-S09`
10. Provider: adoption and coverage — `G07-S10`
11. Provider: statement — `G07-S11`
12. Held: licence terms — `G07-S12`
13. Held: feeds — `G07-S13`
14. Held: billing and payouts — `G07-S14`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G07-S01 | `/marketplace` | Reuse + new state | Demo model discovery | 7 |
| G07-S02 | `/marketplace?model=MDL-0007#marketplace-selection` | Reuse + new state | Model details | 11 |
| G07-S03 | `/marketplace/compare?model=MDL-0012&first=0.5&second=0.6` | Reuse | Compare marketplace versions | 6 |
| G07-S04 | `/marketplace/developers (proposed)` | New screen | Developers | 7 |
| G07-S05 | `/marketplace/developers/kenji-mori (proposed)` | New screen | Developer profile | 8 |
| G07-S06 | `/marketplace/preferences (proposed)` | New screen | Suggestion preferences | 7 |
| G07-S07 | `/marketplace?view=for-you (proposed)` | New screen | Suggested for you | 7 |
| G07-S08 | `/marketplace/entitlements/request?model=MDL-0007&version=1.3 (proposed)` | New screen | Request an entitlement | 9 |
| G07-S09 | `/marketplace/entitlements (proposed)` | New screen | Your entitlements | 12 |
| G07-S10 | `/data/adoption?dataset=DS-0131@1&from=2026-12-02&to=2026-12-10 (proposed)` | New screen | Adoption and coverage | 12 |
| G07-S11 | `/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=2026-12-02&to=2026-12-10 (proposed)` | New screen | Usage and revenue statement | 9 |
| G07-S12 | `/marketplace/licences (proposed · held)` | Gated decision concept | Licence terms and prices | 3 |
| G07-S13 | `/data/feeds (proposed · held)` | Gated decision concept | Data feeds and paid dataset access | 3 |
| G07-S14 | `/marketplace/billing (proposed · held)` | Gated decision concept | Billing, subscriptions and payouts | 4 |

### G07-S01 · Demo model discovery

- **Route:** `/marketplace`
- **Kind:** Reuse + new state
- **Issues:** #106 #328 #96
- **Lede:** One catalogue for everyone: investors, analysts and developers open the same page and find a model by the question it answers. You can search, filter, open a model, or move to developers, suggestions and your entitlements.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S01.results` | All results | 6 of 6 demo descriptors — 6 of 6 demo descriptors; no subscription or performance claims. Each result states its question, its task, domain and family, and either a result sample or “No result sample: runtime not connected”. | Open Atlas cash-flow & runway → `G07-S02` |
| `G07-S01.zero` | No matches | No matching descriptors — Nothing matches “esg”. Clear the search or loosen a filter. No data was fetched from a marketplace. The catalogue still holds six descriptors; only your search found none. | Clear search and filters |
| `G07-S01.filtered` | Filtered | 2 of 6 demo descriptors · 1 filter applied — Domain = Lending leaves SME loan amortisation and SME 12-month default classifier. The other filters now count within those two (for example Licence state: Expired entitlement 1 · No entitlement 1). The filter is in the page address, so Back from a model restores it. | Show all results |
| `G07-S01.outside` | Selection hidden | Selected outside these results: Atlas cash-flow & runway v1.3 — Your filter (domain = Lending) leaves 2 of 6 descriptors and excludes the model you had selected, so no action is offered for it in this list. | Return to the selected model → `G07-S02` |
| `G07-S01.withdrawn` | Withdrawn listing | MDL-0012 v0.5 is withdrawn in this demo — No new licence-use draft or trial can start. Existing records and evidence remain readable; the publisher must complete review and demo-publication again to reopen new uses. The model stays in the results so its evidence can still be read. | Open the withdrawn model → `G07-S02` |
| `G07-S01.unavailable` | Service unavailable | The catalogue could not be loaded — Your search words and filters are kept. No earlier list is shown as if it were current, and nothing is counted: the result count reads “Unavailable”, not 0. | Retry |
| `G07-S01.offline` | Offline | You are offline — The six demo descriptors are part of the page and stay readable. Anything that needs a service (a request, saved preferences, your entitlements) waits and says so. | Show the six descriptors |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Demo descriptor | One typed record per model in the demo workspace: ID, name, version, owner, project, model class, capability and review state | record · 6 in source · src/lib/m8/model-workspace.ts |
| N of 6 demo descriptors | Descriptors left after search and every chosen filter ÷ all descriptors | count · integer of integer · computed in the page |
| Filter count | For one option: descriptors matching it with every other filter applied; every descriptor has exactly one value per filter, so the options add up to the result count | count · integer · facetCounts in src/lib/m8/marketplace.ts |
| Runtime here | “Local fixture calculator” when the model can calculate in this browser; otherwise “Not connected” | status · text · capability field |
| Result sample | For a runnable model: the outcome of demo baseline RUN-2291 (cash stays positive over the 24-month horizon). For the others: “No result sample: runtime not connected” | text · RUN-2291 · MDL-0007 v1.3 · ASM-0007 v4 |
| Licence state | “Expired entitlement” when a fixture entitlement ended (ENT-DEMO-0012, 30 Nov 2026); otherwise “No entitlement”. It is not a price and not a permission to run | status · text · marketplace fixture |
| Price | No approved price exists for any version, so the page shows “Unavailable” | status · text · no source |
| Trending | Would need usage counts across workspaces. None are collected | status · “Unavailable” |
| Public catalogue | 92 public model records = 1 browser calculator + 1 published sample + 90 research specifications. A different source from the 6 workspace descriptors; the two are never added together | count · integer · /explore/models |
| Can run here / Runtime not connected | Descriptors whose runtime is the local fixture calculator (MDL-0007 = 1) and all the others (5); 1 + 5 = 6 | count · integer · capability field |
| Entitlements (tile) | Descriptors per licence state on the demo date 7 Dec 2026 before any trial is started: none 5 + expired 1 = 6. Once a trial is started the split on G07-S09 reads in force 1 + expired 1 + none 4 = 6 | count · integer · marketplace fixture |
| Question it answers | One plain-language sentence per descriptor saying what the model is built to answer | text · marketplace fixture |
| Task · domain · family | Three single-valued labels per descriptor; the same values the Task, Domain and Model family filters count | text · src/lib/m8/marketplace.ts |
| Ratings and popularity | Not collected in any workspace, so no ordering, tile or card on this page uses them | statement · no source |

#### Keyboard and focus

- Tab order: the four entry cards that have a button (Browse all, For you, Developers, Developer entry; the Trending card has no button and its “Unavailable” reason is read as text) → search field → model class and five filter selects → “Clear all filters” when shown → results table region → each “Open” action, named with its model (“Open Atlas cash-flow & runway v1.3”).
- Typing in search updates the list; the status line (“2 of 6 demo descriptors · 1 filter applied”) is announced politely, not on every keystroke but when typing pauses.
- Enter or Space on “Open” moves to the model; focus lands on the model heading. Back returns focus to the same “Open” action with search and filters restored from the address.
- “Clear catalogue search and filters” returns focus to the search field. The service-unavailable message is an alert; “Retry” keeps focus on itself until the list returns, then focus moves to the status line.
- No dialog or drawer on this screen; Escape does nothing.

#### Narrow widths (390 / 320)

- 390: entry cards stack in one column; filters collapse under one “Filter by” disclosure that is closed by default, so the first result is visible in the first viewport; each result becomes a card with its labels repeated.
- 320: summary tiles one per row; IDs such as MDL-0012 wrap and are never cut; “Open” buttons are full width and at least 44 px tall.
- 200% zoom: the results table and the filter-count ledger scroll sideways inside their own named regions; the page does not scroll sideways.
- Smallest text 12 px.

#### Reuse

- /marketplace · h1 “Demo model discovery” · src/components/m8/marketplace-discovery.tsx — Search (“Search demo catalogue”), model class and the five filters with counts, the result cards, the status line, “No matching descriptors”, “Selected outside these results” — The four ways in (Browse all, For you, Trending as unavailable, Developers) and the service-unavailable and offline states
- src/components/m8/listing-publication.tsx · “Publish a listing · LST-0031 · MDL-0012” — The version-bound publisher review and demo publication, including withdrawal — Nothing redrawn; the developer entry links to it and keeps its “simulation” label
- /marketplace · collapsed “Original static M8 reference example” — The states it names: needs preferences, no matches, recommendations failed, withdrawn version, provider error — Each named state becomes a real state on G07-S01, S06 and S07
- /explore/models (public catalogue, 92 records) — Unchanged — Only a link; this board adds no second discovery route
- Historic tabs of Original 18 / Original 34 (Browse All, Categories, For You, Trending, preferences empty state) and the entry prices of Original 17 — Browse All = this page; categories and subcategories = the task, domain and model-family filters (label mapping to be confirmed, see meta.decisions) — For You = G07-S07 ordered by the preferences on G07-S06; Trending = “Unavailable” (no measurement exists); preferences empty state = G07-S06.none and G07-S07.needs; entry prices not carried forward because none is sourced or approved

#### Notes

■ OBSERVED in source eace4cf7: route, heading, six descriptors, filters, counts and state wording. ○ PROPOSED: entry cards, For you, Developers, service-unavailable state. Original 18 Investor/model-marketplace and Original 34 Developer/ai-marketplace are the same rendered screen: one catalogue, no second route, developer publishing kept and labelled a simulation. Original 17 Investor/model-categories: counts come from one filtered set; no entry price or rating is reproduced.

### G07-S02 · Model details

- **Route:** `/marketplace?model=MDL-0007#marketplace-selection`
- **Kind:** Reuse + new state
- **Issues:** #106 #107 #328
- **Lede:** What this model answers, what evidence exists, what it cannot do, and three separate answers: may you use it, can it run here, and does it move any money. From here you can try the sample, compare versions or ask for an entitlement.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S02.none` | No entitlement | This demo session holds no entitlement for this version — No licence action yet. A demo trial charges nothing and grants research use only. The model could calculate here, but research use is “No” until an entitlement is in force. | Request an entitlement → `G07-S08` |
| `G07-S02.expired` | Expired | Demo record ENT-DEMO-0012 ended 30 Nov 2026 — MDL-0012 v0.5: expired. Demo record ENT-DEMO-0012 ended 30 Nov 2026. A draft does not renew it. An expired entitlement is a fact about access. It is not a price, and “Unavailable” for price is not an expiry. | Compare its versions → `G07-S03` |
| `G07-S02.draft` | Draft kept | Licence-use draft kept in browser memory — Licence-use draft for Atlas cash-flow & runway v1.3 kept in browser memory. No entitlement, charge, order or message was created. Keeping the same draft twice adds no duplicate. A full refresh resets drafts. | Continue to the request → `G07-S08` |
| `G07-S02.trial` | In force | Demo trial ENT-DEMO-0007-T1 · 7 Dec to 21 Dec 2026 — Demo trial ENT-DEMO-0007-T1 started for v1.3. It ends 21 Dec 2026. Nothing was charged. Research workspace: Yes, the sample calculation runs in the research workspace (Model Builder). Paper portfolio, live trading and capital are unchanged. | Follow this entitlement → `G07-S09` |
| `G07-S02.requested` | Requested | Requested: ENT-REQ-0007-01 is waiting for the publisher — Acknowledged 7 Dec 2026 10:02 UTC. Nothing is granted while the request waits: no entitlement, no research use and no dates. Price is still unavailable. | Follow the request → `G07-S09` |
| `G07-S02.norun` | Licensed, cannot run | Licensed, but nothing can run here — An entitlement can be in force while the runtime does not exist. Execution then reads: Licensed, but nothing can run here. DCF template runtime not connected. | Find the developer → `G07-S04` |
| `G07-S02.notconnected` | Runtime not connected | No runtime is connected for this model — This model has a question, a family and a registry record, but no runtime in this workspace, so there is no result sample and nothing can run here. No entitlement is held for it, and its price is unavailable. | Find the developer → `G07-S04` |
| `G07-S02.withdrawn` | Withdrawn | MDL-0012 v0.5 is withdrawn in this demo — No new licence-use draft or trial can start. Existing records and evidence remain readable; the publisher must complete review and demo-publication again to reopen new uses. | Back to the catalogue → `G07-S01` |
| `G07-S02.unavailable` | Licence facts unavailable | The licence facts for v1.3 could not be read — Entitlement and Execution are unavailable until the record can be read; nothing is unlocked or locked meanwhile. Capital is still USD 0 allocated. The question, evidence and limits stay readable. | Retry |
| `G07-S02.offline` | Offline | You are offline — The question, expected output, evidence and limits for v1.3 stay readable. Entitlement and Execution are unavailable while offline because the record cannot be checked. Capital is still USD 0 allocated. A request made now is kept as a browser draft and nothing is sent. | Keep a draft request → `G07-S08` |
| `G07-S02.stale` | Stale evidence | Stale evidence: EVAL-0440 evaluates v0.5, not v0.6 — An evaluation belongs to the exact version it measured. v0.6 of MDL-0012 has no evaluation of its own, so its listing does not repeat the v0.5 figure. | Compare v0.5 with v0.6 → `G07-S03` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Entitlement | A dated record that this workspace may use one model version. States: none, demo trial, paused, cancelled at period end, expired. “Active (paid)” cannot occur: no price is approved | status + dates · demo record · src/lib/m8/demo-licence.ts |
| Execution | Research use is allowed only when (entitlement is demo trial or cancelled at period end) AND (runtime = local fixture calculator) | Yes / No + reason · computed |
| Capital allocated | Always 0. A licence never moves or reserves money | USD · integer · fixed |
| PF-01 fixture cash | Cash of the paper account before any paper rebalance: 12,750.00 | USD · 2 decimals · paper fixture |
| Runway | Number of full months before month-end cash first goes below zero; “24+” when it never does inside Jan 2027 to Dec 2028 | months · integer or “24+” · MDL-0007 v1.3 |
| Dec 2028 closing cash | Month-end cash of the last month of the horizon for RUN-2291: +1,196,313 | USD · integer · signed · RUN-2291 · ASM-0007 v4 |
| Price | “Unavailable”: no approved price or term exists for this version; nothing can be charged | status · text |
| Research availability | “Local research sample available” or “Research runtime unavailable” | status · text · capability field |
| Question / Expected output | The question the model answers and the outputs a run returns, as recorded on the listing | text · marketplace fixture |
| Evidence available / Limitations | The two sentences recorded on the listing: what evidence exists for this exact version, and what the model cannot do | text · marketplace fixture |
| Evaluation record | The evaluation entry that names this exact model version and its runs (MDL-0007 v1.3 · RUN-2291 / RUN-2292) | record link · /evaluation#fin |
| Review state | The review state on the demo descriptor; for MDL-0007 v1.3 the source value is “Fixture: in review” | status · text · src/lib/m8/model-workspace.ts |
| Kind of result | One of: study, research specification, demo fixture run, browser-local run, authorized run. RUN-2291 on this page is a demo fixture run | status · text · run record |
| Requested | Shown only with the request ID (ENT-REQ-0007-01) and the UTC time the entitlement service acknowledged it; grants nothing | ID · UTC time (proposed) |
| Unavailable (licence facts) | The entitlement record could not be read. Different from “No” (read, none held) and from “Expired” (read, ended) | status · text |
| Model | Model name, model ID and exact version of the selected listing (for MDL-0012 also the listing ID LST-0031) | text · demo descriptor |
| Listing status | “Withdrawn in this demo · no new use” when the publisher withdrew the version; evidence stays readable | status · text · listing-publication fixture |
| Runtime here (not connected) | For MDL-0009, MDL-0010, MDL-0015 and MDL-0018: no runtime in this workspace, so no result sample and research availability “Research runtime unavailable” | status · text · capability field |
| Dates | Shown as D MMM YYYY (21 Dec 2026). Sentences quoted from source print the same date as “Dec 21, 2026” (dateText in src/lib/m8/demo-licence.ts); implementation should print one format | date · UTC calendar date |

#### Keyboard and focus

- Arriving from a result: focus lands on the model heading (it is focusable, tabindex −1, as in source).
- Tab order: evidence table (evaluation link, “Open profile”) → “Compare versions” when offered → licence actions → the three answer cards → “Try sample in Model Builder” → “Keep license-use draft”.
- After a licence action focus moves to the result line, which is a status region and reads “Done: …” or “Refused: …”.
- A disabled action keeps its place in reading order and is described by the reason next to it (for example the withdrawal sentence).
- Licence facts unavailable and offline are alerts: the Entitlement and Execution cards read “Unavailable” as text (no colour-only cue), and focus moves to “Retry” or “Keep a draft request”. When the facts return, “Licence facts for v1.3 updated” is announced politely and focus stays where it was.
- No dialog; Escape does nothing. Back returns to the result that opened this model.

#### Narrow widths (390 / 320)

- 390: the three answer cards stack in the order Entitlement, Execution, Capital; the evidence table becomes label-and-value pairs.
- 320: action buttons are full width, 44 px tall, one per row; long sentences wrap, nothing is truncated.
- 200% zoom: no sideways page scroll; the entitlement-states table scrolls inside its own region.
- Smallest text 12 px.

#### Reuse

- /marketplace#marketplace-selection · h2 “Atlas cash-flow & runway v1.3” under h1 “Demo model discovery” — Question, expected output, evidence, evaluation record link, limitations, research availability — Shown here as its own artboard; in the product it stays the selected section of the same page
- src/components/m8/demo-licence.tsx · “Licence facts” — Price “Unavailable”, the entitlement line, the three cards (1 · Entitlement, 2 · Execution, 3 · Capital) and “What each entitlement state means” — “Request an entitlement” as the step before a trial that someone else decides (G07-S08)
- “Keep license-use draft” and “Try sample in Model Builder” (/models/builder?model=MDL-0007) — Both actions and their receipts — The draft becomes the starting point of the request
- “Compare versions” (shown for MDL-0012 only, the one listing with several versions) — Link to /marketplace/compare with the filters kept — A link to the developer profile (G07-S05)

#### Notes

■ OBSERVED in source eace4cf7: every quoted sentence, the three-answer separation, ENT-DEMO-0012 and the trial ID format. ○ PROPOSED: the request step and the profile link. △ PROPOSED FIXTURE: none on this screen. Original 18 Investor/model-marketplace: details before any licence action; no rating, subscriber count or fee is reproduced. Artboard: drawn for MDL-0007 v1.3; the expired, withdrawn and stale states carry MDL-0012 tiles, cards and evidence; the “Runtime not connected” state is the shared frame for MDL-0009, MDL-0010, MDL-0015 and MDL-0018 (arriving from their rows the context bar names the exact model; opening that tab directly keeps the MDL-0007 context). The heading is the generic “Model details” so that one frame serves every model; the model name is the first tile.

### G07-S03 · Compare marketplace versions

- **Route:** `/marketplace/compare?model=MDL-0012&first=0.5&second=0.6`
- **Kind:** Reuse
- **Issues:** #106 #103
- **Lede:** Two versions of one listing, side by side: what each one was evaluated on, who reviewed it, where it can run and which data permission it relies on. Nothing here ranks one above the other.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S03.pair` | Two versions | v0.5 and v0.6 are shown side by side — These records describe demo versions. Evaluation numbers are fixture observations and provide no performance ranking. Price, approved terms and checkout are unavailable. Where v0.6 has no record, the cell says so in words. | Return to selected listing → `G07-S02` |
| `G07-S03.same` | Same version twice | Choose two different versions from this listing to compare. — Both selections are v0.5. Your choices are kept; no comparison is drawn for a version against itself. | Compare v0.5 with v0.6 |
| `G07-S03.expiredgrant` | Expired data grant | v0.4 relies on GR-0031, which expired on 30 Nov 2026 — On the demo date (7 Dec 2026) grant GR-0031 on DS-0112, under which v0.4 was trained, has ended. The evaluation of v0.4 stays readable; the expiry stops new publication of v0.4, not its past evidence. v0.5 and v0.6 both run under GR-0044 through 30 Jun 2027. | Back to v0.5 and v0.6 |
| `G07-S03.withdrawn` | Withdrawn version | Listing status: v0.5 is withdrawn in this demo — No new licence-use draft or trial can start on v0.5. Existing records and evidence remain readable, so the comparison still works. | Back to the catalogue → `G07-S01` |
| `G07-S03.oneversion` | Single version | This model has one version, so there is nothing to compare — Atlas cash-flow & runway has one registered version, v1.3. Versions can be compared only within a listing that has two or more; the model page says how many exist. | Open Atlas cash-flow & runway → `G07-S02` |
| `G07-S03.unavailable` | Service unavailable | The versions could not be loaded — Your two chosen versions are kept. No column is shown from an earlier visit as if it were current. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Evaluation | The evaluation record whose “evaluates” version equals this version. Otherwise the cell reads “No evaluation of vX. EVAL-… covers vY only.” | record ID + text · listing-publication fixture |
| AUC on a fixture split | A fixture observation of ranking quality between 0 and 1 for the named version on a demo split. Not a validated result; no ranking between versions is implied | number · 3 decimals · EVAL-0431 (v0.4), EVAL-0440 (v0.5) |
| Review | The review record that covers this exact version, its state and its conditions; approvals of earlier versions do not carry over | record ID + state · REV-0051, REV-0058 |
| Runtime | Label of the runtime and whether this workspace supports it | text · supported yes / no |
| Fixture data grant | Dataset, grant ID and the date through which the grant is recorded; “expired” when that date is before the demo date 7 Dec 2026 | ID + date (d Mon yyyy) · DS-0112, GR-0031, GR-0044 |
| Paper use | “Ineligible”: the listing has no connected runtime or signals for a paper portfolio | status · text |
| Listing | LST-0031, titled “SME default-risk scorer”, is the marketplace listing of model MDL-0012 “SME 12-month default classifier”. One listing, 3 registered versions (v0.4, v0.5, v0.6); v0.5 is the listed version | ID + title · src/lib/m8/listing-publication.ts |
| Registered | Calendar date the version was registered: v0.4 14 Sep 2026, v0.5 2 Nov 2026, v0.6 3 Dec 2026 | date · D MMM YYYY · listing-publication.ts |
| Supported use | The sentence the listing records for what the version may be used for; identical for v0.5 and v0.6 | text · listing-publication fixture |
| GR- and GRT- IDs | GR-0031 and GR-0044 are the listing’s fixture data permissions on DS-0112 (source). They are different records from the dataset grants GRT-0044 to GRT-0046 on DS-0131 SNP-0031 shown on G07-S10 | ID · two separate series |
| Price, terms, checkout | “Unavailable”: no approved price or term exists and no checkout is connected | status · text · source |

#### Keyboard and focus

- Tab order: “Return to selected listing” → First version → Second version → “Compare selected versions” → comparison table region → all-versions region.
- Enter in either select or on the button submits; the page address changes to the chosen pair and focus lands on the page heading.
- The “Choose two different versions…” line is a status region and is announced when the same version is chosen twice.
- “Return to selected listing” goes back to /marketplace with the earlier search and filters and focuses the selected model heading.
- The versions-could-not-be-loaded message is an alert; focus moves to “Retry”, and when the pair returns focus lands on the page heading and “Version 0.5 against version 0.6” is announced.
- No dialog or drawer on this screen; Escape does nothing. Back returns focus to the “Compare versions” action that opened the page.

#### Narrow widths (390 / 320)

- 390: the two version columns stack as two cards, Version 0.5 first, each repeating every fact label; the form selects are full width.
- 320: same stacking; the all-versions ledger scrolls sideways inside its named region.
- 200% zoom: the comparison stays readable as stacked cards; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /marketplace/compare · h1 “Compare marketplace versions” · src/components/m8/marketplace-version-comparison.tsx — The whole page: “Return to selected listing”, first and second version selects, “Compare selected versions”, the two version profiles — A “Registered” row taken from listing-publication.ts (the page itself does not print the registration date) and a proposed service-unavailable state; the other states are ones the page already produces
- src/lib/m8/listing-publication.ts — Versions 0.4, 0.5, 0.6 with their review, evaluation, runtime and data grant — The all-versions ledger, so a third version is visible without changing the pair
- G02 version and scenario comparison — The rule that a missing value is written in words — No change

#### Notes

■ OBSERVED in source eace4cf7: route, heading, the status line and every cell except the “Registered” row, whose dates are in listing-publication.ts but are not printed by the page. ○ PROPOSED: the Registered row, the all-versions ledger and the service-unavailable state. Original 23 Investor/recommended: searchable discovery and version comparison are reused; its ratings, subscriber counts and fees are not.

### G07-S04 · Developers

- **Route:** `/marketplace/developers (proposed)`
- **Kind:** New screen
- **Issues:** #106 #109 #328
- **Lede:** Find the people behind the models in this workspace by what they build. Each row shows what a developer owns and what evidence exists for it. There are no ratings, subscriber counts or badges.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S04.list` | Directory | 3 developers own the 6 demo descriptors — Ana Ribeiro 3, Priya Nair 2, Kenji Mori 1. The order is alphabetical by family name; nothing is ranked. A developer appears here only because a descriptor names them as owner and they have published a profile to the workspace. | Open Kenji Mori’s profile → `G07-S05` |
| `G07-S04.nomatch` | No match | No developer matches “esg” — Your words matched no name, task or model. The directory itself is not empty: 3 developers are listed. | Clear the search |
| `G07-S04.empty` | Nobody listed | No developer has published a profile yet — Members of this workspace own models, but none has published a profile. The models are still in the catalogue with their owner’s name; only the directory is empty. This is a real zero, not a failure to load. | Open the catalogue → `G07-S01` |
| `G07-S04.hidden` | Not published | 2 developers listed · 1 member who owns models has not published a profile — Publishing a profile is each member’s own choice. Ana Ribeiro (3 models) and Kenji Mori (1) are listed; one member who owns 2 models has not published a profile. Those 2 models stay in the catalogue with their owner named, so the six still add up: 3 + 1 listed here, 2 in the catalogue only. | Open the catalogue → `G07-S01` |
| `G07-S04.denied` | Not a member | This directory is for members of Northwind Analytics (demo) — The directory is workspace-only. A signed-out visitor or a member of another workspace sees this message and no names. There is no public directory. | Back to the catalogue → `G07-S01` |
| `G07-S04.unavailable` | Service unavailable | The directory could not be loaded — The count is unavailable, not 0, and no earlier list is shown as if it were current. Your search words are kept. | Retry |
| `G07-S04.offline` | Offline | You are offline: the directory cannot be checked — No names are shown from an earlier visit and the count is unavailable until you reconnect. The six demo descriptors in the catalogue are kept on the page and still name each owner. | Open the catalogue → `G07-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Developer | A workspace member named as owner on at least one demo descriptor, who has published a profile to the workspace | person · member record (proposed) + descriptor owner field |
| Demo descriptors | Count of descriptors whose owner is this person: Ana Ribeiro 3 + Priya Nair 2 + Kenji Mori 1 = 6 | count · integer · src/lib/m8/model-workspace.ts |
| With an evaluation record | Descriptors whose marketplace listing links an evaluation record: MDL-0007, MDL-0012, MDL-0015 = 3 of 6 | count · integer · marketplace fixture |
| Can run here | Descriptors whose runtime is the local fixture calculator: MDL-0007 = 1 of 6 | count · integer · capability field |
| Builds (tasks) | The distinct task values of the developer’s own descriptors | text list · derived |
| Identity check | “Not performed”: no verification service exists, so no mark is shown | status · text |
| Profile state | Published to the workspace · Not published · Draft (only its owner sees a draft). “Published” is shown only after the member-profile service acknowledges the publication and the profile reads back (acknowledgement shown on G07-S05) | status · member profile (proposed) |
| Projects | Projects of the developer’s own descriptors: PRJ-014 Atlas Runway Plan (MDL-0007, MDL-0009, MDL-0018), PRJ-011 SME Credit Pilot (MDL-0010, MDL-0012), PRJ-016 Synthetic Ledger Study (MDL-0015) | ID + name list · project field of each descriptor; names as in src/components/m8/shell.tsx |
| Developers listed | Members who own at least one descriptor and have published a profile to the workspace: 3. Read from the member-profile service; “Unavailable” when it does not answer | count · integer · member profile (proposed) |
| Ratings and subscribers | “Not collected”: no rating or subscription record exists in any workspace, so no figure, ordering or badge uses one | statement · no source |
| N of 3 developers | Developers left after the search ÷ developers listed. “Unavailable” when the directory cannot be read; 0 of 0 only when nobody has published | count · integer of integer |

#### Keyboard and focus

- Tab order: search field → directory table region → each row action, named with the person or model (“Open profile for Kenji Mori”, “Open MDL-0007 v1.3, Ana Ribeiro”) → the historic-elements ledger.
- The result count (“1 of 3 developers”) is announced politely when typing pauses.
- Enter or Space on “Open profile” moves to the profile; focus lands on its heading; Back returns focus to the same row action with the search kept.
- Arriving: focus lands on the heading “Developers”. “Clear the search” returns focus to the search field and “3 of 3 developers” is announced.
- The not-a-member, service-unavailable and offline messages are alerts; focus moves to their one action (“Back to the catalogue”, “Retry”, “Open the catalogue”). While offline the search field is disabled and described by “You are offline”. No dialog or drawer; Escape does nothing.

#### Narrow widths (390 / 320)

- 390: each developer becomes a card: name, projects, tasks, then three labelled counts and a full-width “Open profile”.
- 320: summary tiles one per row; model IDs wrap.
- 200% zoom: the table scrolls sideways inside “Developers in this workspace”; the page does not.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- src/lib/m8/model-workspace.ts · owner and project on each demo descriptor — The six descriptors and their owners — A directory grouped by owner
- /collaboration · “Projects and source-linked collaboration” — Project membership as the basis for who can be listed — A link from a member to what they build
- /marketplace search field and status line — Search pattern, polite count announcement, clear-search recovery — Search over names and tasks instead of models
- /home page search with synonyms (G01) — Alias matching — Aliases such as “classifier” → Kenji Mori
- Original 11 Investor/developers (search and filter by specialization, rating, subscribers, verification mark, models, public profile) — Discovery by specialization, the model list and a profile — Rating, subscribers and verification mark are left out (none is collected or verified; subscriptions are held on G07-S14); “public profile” becomes workspace-only until the directory decision

#### Notes

○ PROPOSED: the page and its route. △ PROPOSED FIXTURE: profile states; counts are derived from the six source descriptors. Signed-in tenant paths were not exercised. Original 11 Investor/developers: discovery by specialization and a profile are carried forward; its ratings, subscriber counts and verification marks are not reproduced. Implementation child: the member-profile read and publish service would be owned under #106 with membership from #109. Only Kenji Mori’s profile is drawn (G07-S05): Ana Ribeiro’s row opens her listed model MDL-0007 v1.3 and Priya Nair’s row has no action, so no row opens another person’s profile; their profiles use the same layout once drawn.

### G07-S05 · Developer profile

- **Route:** `/marketplace/developers/kenji-mori (proposed)`
- **Kind:** New screen
- **Issues:** #106 #109 #97
- **Lede:** A developer’s page: the models and versions they own, the evidence and review each version has, and how to reach the listing. You can open a model, compare versions, or go back to the directory.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S05.published` | Published | Published to the workspace · acknowledged PRF-ACK-0003, 4 Dec 2026 09:20 UTC — Members of Northwind Analytics (demo) can read this profile. Every count on it is derived from records: 3 versions, 2 with their own evaluation (v0.4, v0.5), 2 reviewed (v0.4, v0.5). The evaluation figures are fixture observations and rank nothing. | Open MDL-0012 v0.5 → `G07-S02` |
| `G07-S05.notfound` | No such developer | No developer profile exists at this address — Nothing is published at /marketplace/developers/kenji-morris. The person may not have published a profile, may have left the workspace, or the address may be mistyped. | Search the directory → `G07-S04` |
| `G07-S05.draft` | Your draft | Your profile is a draft in this browser tab — Your “About” text is kept in this tab only and nobody else can read it. No profile was published and no message was sent. | See the published view |
| `G07-S05.failed` | Publish failed | Your profile was not published — The profile service did not acknowledge the publication, so there is no acknowledgement ID. Your “About” text is still in this browser tab exactly as typed. Other members still see no profile for you. | Keep as a draft |
| `G07-S05.denied` | Not a member | Profiles are for members of Northwind Analytics (demo) — You are signed out or belong to another workspace, so no name, model list or profile line is shown. There is no public profile. | Back to the catalogue → `G07-S01` |
| `G07-S05.hidden` | Not published | This member has not published a profile — Opening the address of a member who chose not to publish shows this message and their name only if you already share a project with them. Their models stay in the catalogue with the owner named. | Open the catalogue → `G07-S01` |
| `G07-S05.left` | Membership ended | Kenji Mori left PRJ-011 on 9 Dec 2026 — The profile stays readable with the line “Membership of PRJ-011 ended on 9 Dec 2026”. Versions already published keep their evidence. New use of their listings follows the listing’s own state; the profile grants and removes nothing. | Back to the directory → `G07-S04` |
| `G07-S05.unavailable` | Service unavailable | The profile could not be loaded — No part of the profile is shown from an earlier visit. Retry opens the same person. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Versions | Registered versions of the models this person owns: v0.4, v0.5, v0.6 = 3 | count · integer · listing-publication fixture |
| Versions with their own evaluation | Versions whose evaluation record evaluates that exact version: v0.4 (EVAL-0431) and v0.5 (EVAL-0440) = 2 of 3 | count · integer of integer |
| Versions reviewed | Versions covered by a review record: v0.4 (REV-0051) and v0.5 (REV-0058) = 2 of 3 | count · integer of integer |
| New use | What a member can start today for that version: follows entitlement, withdrawal, runtime and data-grant state | status · text |
| Identity check | “Not performed”: nobody has verified who this member is beyond workspace membership | status · text |
| Visible to | “Workspace members only” until a decision on public profiles | status · text |
| Published | UTC time and acknowledgement ID returned by the member-profile service when the profile was published and read back | UTC time · PRF-ACK ID (proposed) |
| Member of / Owns | Projects where the person is a member (PRJ-011) and the models whose descriptor names them as owner (MDL-0012 = 1 model, 3 versions) | ID list + count · project membership + descriptor owner field |
| Listing (column) | “Listed version” = the version LST-0031 currently offers (v0.5); “earlier version” = registered before it (v0.4); “not publishable” = no review and no evaluation of that exact version (v0.6) | status · text · listing-publication fixture |
| Runtime | Label of the runtime of that version and whether this workspace supports it | text · listing-publication fixture |
| Membership ended | Date the person stopped being a member of the project; the profile stays readable and grants or removes nothing | date · D MMM YYYY · project membership (proposed) |

#### Keyboard and focus

- Focus lands on the page heading “Developer profile” on arrival; the person’s name is the first summary tile and is read next.
- Tab order: versions table region → “Open model” → “Compare versions” → profile-lines ledger → “Back to the directory”.
- In the draft state the “About” field announces remaining characters politely; leaving the page with unsaved text asks once, and Escape in that question returns focus to the field.
- Not found, not a member, publish failed and service unavailable are alerts; their first action receives focus after the heading.
- Publishing (owner only): Enter or Space on “Publish to the workspace”; on acknowledgement focus moves to the status line, which reads “Published to the workspace, PRF-ACK-0003, 4 Dec 2026 09:20 UTC”; on failure focus moves to “Retry” and the typed text is untouched.
- No drawer or modal dialog; Back returns focus to the “Open profile” action for this person in the directory.

#### Narrow widths (390 / 320)

- 390: summary tiles two per row; each version becomes a card, newest first, with the labels repeated.
- 320: tiles one per row; record IDs wrap; row actions full width and 44 px tall.
- 200% zoom: both ledgers scroll sideways inside their regions only.
- Smallest text 12 px.

#### Reuse

- src/lib/m8/listing-publication.ts · LISTING and VERSIONS — Versions 0.4, 0.5, 0.6 with review, evaluation, runtime and data grant — Grouped under their owner
- /marketplace selected model and /marketplace/compare — Destinations of the two row actions — No change
- src/components/m8/missing-workspace-object.tsx (missing object recovery) — Says what was looked for and offers a way on — Applied to a missing developer profile
- /collaboration project team — Membership and role — A read-only link from the profile to the project discussion

#### Notes

○ PROPOSED: the profile page and its route. △ PROPOSED FIXTURE: profile states, the member role and the publication acknowledgement PRF-ACK-0003 (no member-profile service exists; signed-in tenant paths were not exercised; the implementation child would be owned under #106 with #109); version facts are ■ OBSERVED in source. Original 11 Investor/developers: “public profile” becomes a workspace-only profile until the directory decision is made; no rating, subscriber count or verification mark is reproduced.

### G07-S06 · Suggestion preferences

- **Route:** `/marketplace/preferences (proposed)`
- **Kind:** New screen
- **Issues:** #106 #96
- **Lede:** Tell GeFi what you are working on and it will put matching models first. These four choices are the only things used, you can change or clear them at any time, and browsing works without them.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S06.none` | No preferences | No preferences set — This is the starting state for everyone. Suggestions are off and the catalogue is in ID order. Nothing about you is used to order anything. | Browse without preferences → `G07-S01` |
| `G07-S06.failed` | Save failed | Your preferences were not saved — The service did not acknowledge the save, so there is no record ID. Your four choices are still in the form and still apply in this tab. | Carry on in this tab |
| `G07-S06.local` | Kept in this tab | Kept in this browser tab only — “Runway planning”: task Cash forecasting, business area Company finance, any runtime, current project on. Three rules are active (R1, R2, R3). A full refresh clears them. No acknowledgement is shown because nothing was sent. | See suggestions → `G07-S07` |
| `G07-S06.saved` | Saved to account | Saved: PREF-0007 version 3, read back 7 Dec 2026 10:04 UTC — The record was returned and read back: the four choices saved equal the four you chose. The record belongs to you; a workspace owner cannot read it. | See suggestions → `G07-S07` |
| `G07-S06.conflict` | Changed elsewhere | These preferences were changed on another device — The saved record is now version 4; this form was opened on version 3. Both sets are shown side by side and nothing is overwritten until you choose. | Use the saved set |
| `G07-S06.cleared` | Turned off | Preferences cleared · suggestions are off — The four choices are back to “No preference”, “Any”, “Any runtime” and “No”, so no rule is active (0 of 3). Nothing was saved to your account, so there is no record to delete; the choices in this tab are forgotten. The catalogue returns to ID order. | Browse all models → `G07-S01` |
| `G07-S06.offline` | Offline | You are offline — Choices you make now are kept in this tab and applied to the six descriptors on the page. Saving to your account waits until you are back online. | Carry on in this tab |

#### Fields

| Field | Detail |
|---|---|
| pname | Name for this set · Enter a name of 2 to 40 characters that starts and ends with a letter or digit, for example “Runway planning”. · Runway planning · ^[A-Za-z0-9].{0,38}[A-Za-z0-9]$ |
| ptask | Task I am working on · Choose one task, or “No preference”. · Cash forecasting · ^.+$ |
| pdomain | Business area · Choose one business area, or “Any”. · Company finance · ^.+$ |
| prun | Runtime · Choose whether to hide models that cannot run here. · Any runtime · ^.+$ |
| pproj | Use my current project (PRJ-014) as a signal · Choose Yes or No. · Yes · ^(Yes\|No)$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Preference set | A name plus four choices: task, business area, runtime, use of the current project | record · browser tab, or PREF-ID + version when saved (proposed) |
| Rule | One yes / no test created by one choice (R1 task, R2 business area, R3 current project). A choice of “No preference”, “Any” or “No” creates no rule | boolean per model |
| Rules active | Number of rules created by the current choices: 0 to 3. With the defaults above: 3 | count · integer |
| Runtime choice | A filter, not a rule: “Only models that can run here” leaves models whose runtime is the local fixture calculator (1 of 6) | filter |
| Saved | Shown only after the service returns the record ID, version and time and the read-back equals what was sent | ID · version · UTC time (proposed) |
| Never used | Ratings, popularity, subscriber counts, price, the contents of your datasets, your results, other people’s behaviour | statement · design rule |
| Stored | “This browser tab only” until a preference service exists; then the record ID, version and read-back time | status · text |
| Name for this set | 2 to 40 characters, starting and ending with a letter or digit | text · form rule |
| Optional | “Yes”: with no preferences the catalogue is in ID order and every model can still be opened, compared and requested | statement · design rule |
| Used for suggestions | The four choices on this page (task, business area, runtime, current project); the name only labels the set | count · 4 · form |

#### Keyboard and focus

- Tab order: Name → Task → Business area → Runtime → Use my current project → “Keep these preferences” → the rule table region.
- Enter in a field or on the button submits. Invalid: focus moves to the error summary, which lists each field as a link; the field’s own message is tied to it. Valid: the saved line is a status region and is announced; focus stays on the button.
- Selects use the arrow keys; nothing changes the suggestions until the form is kept.
- Arriving: focus lands on the heading “Suggestion preferences”; the line “Nothing is kept until you choose Keep these preferences” is read before the first field.
- “Clear preferences” follows “Keep these preferences” in tab order once a set is kept. After clearing, “Preferences cleared, suggestions are off” is announced and focus moves to the Name field.
- Save failed is an alert and focus moves to “Retry the save”; the four choices keep their values.
- The changed-elsewhere choice is a two-button group, not a dialog; Escape does nothing.

#### Narrow widths (390 / 320)

- 390: one field per row, labels above fields, button full width and 44 px tall; the rule table becomes label-and-value cards.
- 320: same; option text wraps inside the select’s list.
- 200% zoom: the form stays one column; only the rule table scrolls sideways inside its region.
- Smallest text 12 px; error text 14 px.

#### Reuse

- /marketplace static reference · “Set preferences (optional)” (disabled) and state card “Needs preferences · Tell us your tasks for suggestions · Optional. Browsing works without it.” — The intent and the wording “optional” and “browsing works without it” — The real form, its four choices and the rule table
- src/lib/m8/marketplace.ts · task, domain and runtime values — The exact option lists (six tasks, two domains, two runtimes) — Used as preference options, so a preference can only name something that exists
- LocalDraftCard (prior boards) — Browser-only draft with a plain statement that nothing was sent — Applied to preferences
- G10 error summary and status announcement — Error summary with per-field messages — No change

#### Notes

○ PROPOSED: the page, its route and the rule model. △ PROPOSED FIXTURE: PREF-0007 and its read-back (no preference service exists; signed-in tenant paths were not exercised). ■ OBSERVED in source: the disabled “Set preferences (optional)” control and the “Needs preferences” card. Original 18 Investor/model-marketplace (preferences empty state) and Original 23 Investor/recommended: consent and preferences are explicit and user-controlled. Implementation child: the preference record service would be owned under #106. State order: “No preferences” (1440 frame) then “Save failed” (390 frame), the most important alternative.

### G07-S07 · Suggested for you

- **Route:** `/marketplace?view=for-you (proposed)`
- **Kind:** New screen
- **Issues:** #106 #328 #96
- **Lede:** The same six models, ordered by the preferences you set. Every suggestion says which of your choices it matched, and you can change or turn off those choices at any time.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S07.suggested` | Suggestions | 4 of 6 models match at least one of your 3 rules — Order: 3, 2, 2, 1 matched rules; the tie between MDL-0009 and MDL-0018 is broken by model ID. A suggestion is a sorting of the catalogue by your own choices. It is not advice, not a rating and not a statement that the model performs well. | Open the first suggestion → `G07-S02` |
| `G07-S07.needs` | Needs preferences | Tell us your tasks for suggestions — Optional. Browsing works without it. With no preference set there is nothing to match, so no model is suggested. Nothing is ordered by popularity instead. | Set preferences → `G07-S06` |
| `G07-S07.nomatch` | Nothing matches | No model matches your preferences — Your choices: task Credit risk scoring, business area Lending, current project off, “Only models that can run here”. The runtime choice leaves MDL-0007 only, and it matches neither active rule (its task is Cash forecasting, its business area Company finance). This is a real zero for your choices: 0 of 6 suggested. The catalogue still has six models. | Change preferences → `G07-S06` |
| `G07-S07.failed` | Suggestions failed | Couldn’t load suggestions — Browse still works. Your preferences are kept, and the six models are listed below in ID order, not ordered for you. No suggestion is shown from an earlier visit as if it were current. | Retry |
| `G07-S07.stale` | Preferences changed | These suggestions use an older version of your preferences — Your saved preferences are now version 4; this list was built from version 3. Nothing is reordered until you rebuild it. | Rebuild |
| `G07-S07.off` | Turned off | Suggestions are off — You cleared your preferences. Nothing is ordered for you and nothing about you is kept. | Browse all models → `G07-S01` |
| `G07-S07.offline` | Offline | You are offline: suggestions are worked out in this tab — Using the choices in this tab. The six models and your choices are already on the page, so the same order is worked out here: 4 of 6 suggested (3, 2, 2, 1 matched rules). Saved preferences cannot be checked for a newer version while offline. Requests and entitlements wait until you are back online. | Show the suggestions |

#### Chart → table

Rules matched by each model (out of 3 active rules) (rules matched, Model). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Rules matched | For one model: number of active rules whose test is true, 0 to 3. R1 + R2 + R3 as yes = 1, no = 0 | count · integer · computed from preferences and descriptors |
| Suggested | Models with rules matched ≥ 1, after the runtime filter: 4 of 6 | count · integer of integer |
| Order | Rules matched, highest first; ties by model ID ascending (MDL-0009 before MDL-0018) | rule · no weights |
| Rules matched in total | Sum over the six models: 3 + 2 + 2 + 1 + 0 + 0 = 8 = column sums 1 (R1) + 4 (R2) + 3 (R3) | count · integer · check |
| Not suggested | Models with 0 rules matched. They stay in Browse all; nothing is hidden from the catalogue | count · 2 of 6 |
| Trending | “Unavailable”: no cross-workspace usage is collected, so no ranking exists. Not zero | status · text |
| Why it is here | The plain-language list of the rules that matched, shown on every suggestion | text · generated from the rules |
| Rules active | Rules created by the current preferences, 0 to 3. Here 3: R1 task, R2 business area, R3 current project | count · integer · preferences |
| Uses ratings or popularity | “No”: the order uses only the three rules above. No rating, popularity, subscriber count or price exists to use | statement · design rule |
| N of 3 rules (card tag) | Rules matched by that model ÷ rules active: 3 of 3, 2 of 3, 2 of 3, 1 of 3 | count · integer of integer |

#### Keyboard and focus

- Arriving from preferences: focus lands on the heading “Suggested for you” and “4 of 6 models suggested” is announced once.
- Tab order: “Change preferences” → “Turn suggestions off” → each suggestion card’s “Open model” (named with the model) → the rule table region → the chart’s view group (“Chart”, “Exact values table”) → “Request an entitlement for MDL-0007 v1.3”.
- Each card’s “Why it is here” text is part of the card’s accessible description, so the reason is read with the action.
- The chart’s view group is two buttons with a pressed state; Enter or Space on “Exact values table” replaces the bars with the six exact values (3, 2, 2, 1, 0, 0) in the same place, and focus stays on the pressed button.
- Failure is an alert and focus moves to “Retry”; when suggestions return, the status line “4 of 6 models suggested” is announced and focus stays put. Going offline is announced politely (“Offline: using the choices in this tab”) and focus does not move, because the list stays the same.
- “Turn suggestions off” asks once in a small inline confirmation (two buttons, not a dialog); Escape cancels and returns focus to the button.

#### Narrow widths (390 / 320)

- 390: suggestion cards one per row in suggestion order; the rule table becomes one card per model with the three rules as labelled lines.
- 320: same; “Open model” full width and 44 px tall; the chart keeps one bar per model with its value printed beside it.
- 200% zoom: the rule table scrolls sideways inside its named region; the chart’s exact-values table is the fallback.
- Smallest text 12 px.

#### Reuse

- /marketplace result cards and “Open” to the selected model — Card content (name, ID, version, question, runtime sentence) and the selection behaviour — A “Why it is here” line and a “Did not match” line on each card
- /marketplace static reference · state cards “Needs preferences” and “Recommendations failed · Couldn’t load suggestions · Browse still works.” — Both state names and their wording — Real states with a fallback list and retained preferences
- src/lib/m8/marketplace.ts and model-workspace.ts — Task, domain, project and runtime of each descriptor — The three yes / no rules computed from them
- Chart with exact-values table (G10) — Bars on one scale plus the table toggle — No change

#### Notes

○ PROPOSED: the page, its route and the rule model. △ PROPOSED FIXTURE: the preference set; model facts are ■ OBSERVED in source. Original 18 Investor/model-marketplace (For You, Trending) and Original 23 Investor/recommended: suggestions are kept as an explainable, user-controlled ordering; subscriber counts, fees, ratings, returns and the subscription action are not reproduced.

### G07-S08 · Request an entitlement

- **Route:** `/marketplace/entitlements/request?model=MDL-0007&version=1.3 (proposed)`
- **Kind:** New screen
- **Issues:** #106 #107 #96
- **Lede:** Ask to use one model version in one project for one stated purpose. A request is not a licence: it grants nothing, charges nothing and moves no money until the publisher’s decision is recorded.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S08.start` | Not started | Nothing has been requested — Check what an entitlement would and would not grant before you fill in the form. Price is unavailable: no approved price or term exists for this version. | Back to the model → `G07-S02` |
| `G07-S08.refused` | Refused | Refused: this workspace already used a demo entitlement for MDL-0012 — This workspace already used a demo entitlement for MDL-0012 (ENT-DEMO-0012, ended 30 Nov 2026). A new trial is not offered; ask the publisher about terms. Your request stays as you wrote it and no entitlement changes. | Open Kenji Mori’s profile → `G07-S05` |
| `G07-S08.draft` | Draft in this tab | Request kept in this browser tab only — Intended use: Internal research (draft). Rights: unreviewed; no grant. Price: unavailable; no approved price. It has no request ID because it was not sent. No entitlement, charge, order or message was created. A full refresh clears it. | Send to the publisher |
| `G07-S08.requested` | Requested | Requested: ENT-REQ-0007-01, acknowledged 7 Dec 2026 10:02 UTC — The entitlement service acknowledged the request. Waiting for the publisher, Ana Ribeiro. Nothing is granted while it waits: Entitlement still reads “No”. | Follow the request → `G07-S09` |
| `G07-S08.duplicate` | Already requested | A request for MDL-0007 v1.3 in PRJ-014 is already waiting: ENT-REQ-0007-01 — Acknowledged 7 Dec 2026 10:02 UTC and not yet decided. A second request for the same version and project is not sent and no duplicate is kept; what you typed here stays in the form. | Follow the waiting request → `G07-S09` |
| `G07-S08.withdrawn` | Version withdrawn | MDL-0012 v0.5 is withdrawn in this demo — No new licence-use draft or trial can start. Existing records and evidence remain readable; the publisher must complete review and demo-publication again to reopen new uses. | Back to the catalogue → `G07-S01` |
| `G07-S08.denied` | Not allowed | You cannot request entitlements for PRJ-014 — Your role in this project is read-only. You can see what a request contains, but it cannot be kept or sent on your behalf. | Back to the model → `G07-S02` |
| `G07-S08.failed` | Not sent | The request was not sent — The entitlement service did not acknowledge it, so there is no request ID. Your four answers are kept exactly as typed. | Keep as a draft |
| `G07-S08.offline` | Offline | You are offline — You can fill in and keep the request in this tab. It is not queued for sending and nothing will be sent when you reconnect unless you choose to. | Keep as a draft |

#### Fields

| Field | Detail |
|---|---|
| ruse | Intended use · Choose one intended use. · Internal research · ^.+$ |
| rproj | Project · Choose the project that will use the model. · PRJ-014 Atlas Runway Plan · ^.+$ |
| rdays | Period in days · Enter a whole number of days from 1 to 14. A demo trial lasts at most 14 days. · 14 · ^([1-9]\|1[0-4])$ |
| rnote | Note to the publisher · Enter 10 to 280 characters, at least 3 of them not spaces, saying what you will use the model for. · Runway planning for the December board pack. · ^(?=.*\S.*\S.*\S).{10,280}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Entitlement request | One model version + one project + one intended use + a period, addressed to the publisher of that version | record · ENT-REQ ID when acknowledged (proposed) |
| Period in days | Whole days, 1 to 14. End date = start date + period | days · integer · TRIAL_DAYS = 14 in source |
| Requested | Shown only with the request ID and the acknowledgement time returned by the service | ID · UTC time (proposed) |
| Refused | The request cannot be made at all, with the reason (for example the demo-trial rule that names ENT-DEMO-0012). Nothing is sent and no existing entitlement changes. Different from “Declined”, which is the publisher’s recorded decision on a request that was sent (G07-S09) | status + text · source refusal sentence |
| Price | “Unavailable”: no approved price or term, so a request can never create a charge | status · text · source |
| Capital allocated | USD 0. A request and an entitlement never move or reserve money | USD · integer · fixed |
| Draft | Kept in browser memory only; the source wording is “No entitlement, charge, order or message was created.” | record · browser tab |
| Intended use | One of “Internal research” or “Internal research for a review or report”. Paper orders, live use and redistribution cannot be requested | choice · form |
| Project | The one project whose members would use the version. Only projects you can request for are offered (PRJ-014) | ID + name · project membership |
| Note to the publisher | 10 to 280 characters with at least 3 that are not spaces | text · form rule |
| Would grant / Would not grant | Research use of the exact version for the period; never paper orders, live trading or any money movement | statement · source licence facts |
| Decided by | The publisher of the model version: the owner named on its descriptor (Ana Ribeiro for MDL-0007 v1.3) | person · descriptor owner field (decision rule proposed) |
| Already requested | A request for the same version and project that is acknowledged and not yet decided. A second one is not sent | rule · entitlement service (proposed) |
| Sent so far | “Nothing” until the entitlement service acknowledges a request; then the request ID and UTC time (ENT-REQ-0007-01 · 7 Dec 2026 10:02 UTC). A kept draft does not change it | status · text or ID + UTC time |

#### Keyboard and focus

- Focus lands on the page heading; the model version and “Price: Unavailable” are read before the first field.
- Tab order: Intended use → Project → Period in days → Note to the publisher → “Keep this request” → the two ledgers.
- Invalid submit: focus moves to the error summary; each entry links to its field. Valid submit: the kept line is a status region; focus stays on the button.
- Refused, withdrawn, not allowed, already requested and not sent are alerts; focus moves to the alert’s action (for example “Follow the waiting request”). A disabled submit is described by the sentence that explains it.
- “Send to the publisher”: while waiting the button reads “Sending…” and cannot be pressed twice; on acknowledgement focus moves to the status line “Requested: ENT-REQ-0007-01, acknowledged 7 Dec 2026 10:02 UTC”.
- No dialog. Leaving with unsaved typing asks once inline; Escape returns focus to the field.

#### Narrow widths (390 / 320)

- 390: one field per row; the summary tiles stack two per row; both ledgers become label-and-value cards.
- 320: tiles one per row; the button is full width and 44 px tall; the note field grows with its text instead of scrolling.
- 200% zoom: one column throughout; ledgers scroll sideways inside their regions only.
- Smallest text 12 px; error text 14 px.

#### Reuse

- /marketplace · “Keep license-use draft” (src/components/m8/marketplace-discovery.tsx) — The browser-memory draft with intendedUse, rights and price fields, its duplicate check and its receipt sentence — A form that states project, period and purpose before the draft is kept
- src/components/m8/demo-licence.tsx · “Start 14-day demo trial” and its refusals — The 14-day period, the refusal that names ENT-DEMO-0012, the withdrawal sentence — A request that someone else decides, with requested, refused and not-sent states
- CommitPointSummary (prior boards) — A read-before-you-commit table of what is and is not included — Applied to an entitlement request
- G10 error summary — Error summary and per-field errors — No change

#### Notes

■ OBSERVED in source eace4cf7: the licence-use draft, its receipt sentence, the 14-day trial and both refusal sentences. ○ PROPOSED: the request form and a decision by the publisher. △ PROPOSED FIXTURE: ENT-REQ-0007-01 and its acknowledgement (no entitlement service exists; signed-in tenant paths were not exercised). Original 30 Investor/subs: a subscription action becomes a request that grants nothing by itself. The draft state is what source can do today (the “Keep license-use draft” record); sending needs an entitlement service, whose implementation child would be owned under #106 (entitlement) with #107 for any paper-portfolio scope.

### G07-S09 · Your entitlements

- **Route:** `/marketplace/entitlements (proposed)`
- **Kind:** New screen
- **Issues:** #106 #107 #96
- **Lede:** Every model version this workspace may use, or once could, with its dates and what you can do with it today. An entitlement answers “may we use it”. It does not say the model can run, and it never moves money.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S09.active` | In force | Demo trial ENT-DEMO-0007-T1 is in force until 21 Dec 2026 — Demo trial ENT-DEMO-0007-T1 started for v1.3. It ends 21 Dec 2026. Nothing was charged. May this workspace use v1.3? Yes, until 21 Dec 2026. Research workspace: Yes. Paper portfolio: No. Live trading: No. Capital: USD 0 allocated. | Pause |
| `G07-S09.none` | None | This workspace holds no entitlement — No entitlement is in force: 5 models have none and 1 has expired. This is a real answer from the record, not a failure to load, and it is not a price. | Request for MDL-0007 v1.3 → `G07-S08` |
| `G07-S09.requested` | Requested | ENT-REQ-0007-01 is waiting for the publisher — Acknowledged 7 Dec 2026 10:02 UTC. Nothing is granted yet: the request has no dates, and research use stays “No”. | Check for a decision |
| `G07-S09.declined` | Request declined | Declined: the publisher did not grant ENT-REQ-0007-01 — Decision ENT-DEC-0007-01 recorded 7 Dec 2026 10:20 UTC by Ana Ribeiro with the reason “Use the sample in Model Builder until the December review closes.” No entitlement was created, so there are no dates, research use stays “No” and nothing was charged. The request stays listed as “Declined” with that decision ID. | Make a new request → `G07-S08` |
| `G07-S09.denied` | Read only | You can read these entitlements but not change them — Your role in PRJ-014 is read-only. Every state and date is shown as for any member, and Pause, Cancel at period end and Undo cancel are disabled with the reason “Only the project owner (Ana Ribeiro) can change an entitlement”. Nothing was changed and nothing is queued. | Open the model → `G07-S02` |
| `G07-S09.conflict` | Changed by someone else | ENT-DEMO-0007-T1 was already paused by another member — You pressed Pause at 10 Dec 2026 09:16 UTC, but the record had changed: Ana Ribeiro paused it at 09:15 UTC (ENT-ACK-0007-02). Your Pause was not applied a second time. The page now shows the current record: paused, end date still 21 Dec 2026. | Show the current record |
| `G07-S09.paused` | Paused | Paused on 10 Dec 2026 · acknowledged ENT-ACK-0007-02, 09:15 UTC · the end date stays 21 Dec 2026 — Paused. Research use stops until you resume; the end date stays 21 Dec 2026. May this workspace use v1.3? Not while paused. Pausing does not extend the period: 2 paused days leave 12 usable days out of 14. | Resume |
| `G07-S09.cancelling` | Cancelled at period end | Cancelled at period end · acknowledged ENT-ACK-0007-05, 7 Dec 2026 10:45 UTC · use continues until 21 Dec 2026 — Cancelled at period end; the service acknowledged it as ENT-ACK-0007-05 at 10:45 UTC. Research use continues until 21 Dec 2026, then stops. Because no paid period exists, nothing is refunded and nothing is charged. You can keep the trial (undo cancel) before the end date. | Undo cancel |
| `G07-S09.expired` | Expired | ENT-DEMO-0007-T1 has expired — On 21 Dec 2026 ENT-DEMO-0007-T1 reached its end date and expired; results already made are kept. A second demo trial for v1.3 is not offered; ask the publisher about terms. | Find the publisher → `G07-S04` |
| `G07-S09.revoked` | Revoked | Revoked on 15 Dec 2026: the publisher withdrew MDL-0007 v1.3 — ENT-DEMO-0007-T1 was ended by the publisher, Ana Ribeiro, on 15 Dec 2026 11:30 UTC (revocation ENT-REV-0007-01), 6 days before its end date of 21 Dec 2026. Research use reads “No” from that time. Evidence and results already made remain readable. Nothing was charged, so nothing is refunded. | Back to the catalogue → `G07-S01` |
| `G07-S09.unavailable` | Service unavailable | Your entitlements could not be read — Every state and date is unavailable until the record can be read. Nothing reads “No entitlement” and nothing is unlocked or locked meanwhile. | Retry |
| `G07-S09.offline` | Offline | You are offline — As read 7 Dec 2026 10:20 UTC; may have changed. ENT-DEMO-0007-T1 still shows its end date of 21 Dec 2026, but days left are unavailable while offline. Pause, resume and cancel are off while offline; none is queued. | Open the catalogue → `G07-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| In force | State is demo trial or cancelled at period end, and the demo date is before the end date. The trial expires when the end date is reached, so a trial from 7 Dec to 21 Dec 2026 is in force on the 14 days 7 Dec to 20 Dec | status · derived · reach_end in src/lib/m8/demo-licence.ts |
| End date | Start date + 14 days: 7 Dec 2026 + 14 = 21 Dec 2026. Pausing never moves it | date · D MMM YYYY · addDays in src/lib/m8/demo-licence.ts |
| Days left | End date − demo date in whole days: 21 Dec − 7 Dec = 14; for an ended record 0, with “ended N days earlier” (7 Dec − 30 Nov = 7) | days · integer |
| Usable days | Days from start to end − days paused, where days paused = resume date − pause date: (21 Dec − 7 Dec) − (12 Dec − 10 Dec) = 14 − 2 = 12 | days · integer · timeline |
| Split of the six models | In force 1 + paused 0 + expired 1 + none 4 = 6 once the trial has started. Before it starts (the “None” state, and the catalogue tile on G07-S01) the same six read none 5 + expired 1 = 6 | count · integer · check |
| Research use today | Yes only when the entitlement is in force AND the runtime is the local fixture calculator | Yes / No + reason |
| Charged | Always nothing: no approved price or term exists, and no payment provider is connected | statement · source |
| Demo date | The fixed calendar date of the demo, 7 Dec 2026; it advances only with “Simulate reaching the end date” | date · DEMO_TODAY in source |
| Start | Date the entitlement began. “Not recorded” for ENT-DEMO-0012: the source fixture holds only its end date, so no start is invented | date · D MMM YYYY or “Not recorded” |
| Paused | Research use is off from the pause until resume; the end date does not move. Count of entitlements in that state on the demo date: 0 | status + count · integer |
| Expired | The end date has been reached. No use; results already made are kept. Count on the demo date: 1 (ENT-DEMO-0012) | status + count · integer |
| Revoked | Ended before the end date by the publisher, with who, UTC time and revocation ID. Days cut short = end date − revocation date: 21 Dec − 15 Dec = 6. Shown only if the owner decides that withdrawal ends entitlements in force; until then withdrawal only stops new use | status · ENT-REV ID (proposed) |
| Paper and live use | Always “No” in this demo: no model here produces orders for the paper portfolio and live execution is not implemented | Yes / No + reason · source |
| Acknowledgement | The ID and UTC time the entitlement service returns for a request (ENT-REQ), a decision (ENT-DEC) or a change (ENT-ACK). A timeline line is written only with it | ID · HH:MM UTC (proposed) |
| Declined | The publisher’s decision on a request was “not granted”, recorded with decision ID, UTC time, who decided and the reason. No entitlement is created; the request stays listed | status · ENT-DEC ID (proposed) |
| Read only | A member whose project role cannot change entitlements sees every state and date; the change actions are disabled with the reason | permission · project role (proposed) |
| Changed by someone else | The record changed between reading it and acting on it. The second change is not applied; the current record is shown with the acknowledgement of the change that won | status · record version check (proposed) |
| In force (tile) / Paused / Expired / No entitlement | Counts on the demo date 7 Dec 2026 once the trial has started: 1 + 0 + 1 + 4 = 6 models | count · integer · check |
| Tiles per state | None, requested, declined: 0 in force + 1 expired + 5 none = 6 (a requested or declined model still has none). Paused on 10 Dec: 0 + 1 paused + 1 expired + 4 = 6, days left 21 Dec − 10 Dec = 11. Revoked on 15 Dec: 0 + 1 revoked + 1 expired + 4 = 6, ENT-DEMO-0012 ended 15 days earlier. Expired on 21 Dec: 0 + 2 expired + 4 = 6, ENT-DEMO-0012 ended 21 days earlier | count · integer · check |
| Days left on the demo date | End date − the demo date named in the context bar (7 Dec 2026 unless a state moves it); “Unavailable while offline” when it cannot be checked | days · integer |

#### Keyboard and focus

- Arriving from a request or a model: focus lands on the heading “Your entitlements”; the row named in the context bar (ENT-DEMO-0007-T1) is marked as the current row.
- Tab order: entitlements table region → each “Open model” (named with the model) → licence actions for the entitlement in force (Pause, Cancel at period end) → the timeline region → the state-meanings region.
- After Pause, Resume, Cancel or Undo cancel, focus moves to the result line, a status region that reads “Done: …” or “Refused: …”, as in source.
- Each action button is named with its entitlement (“Pause ENT-DEMO-0007-T1”). Disabled actions while offline are described by “You are offline”.
- Service unavailable is an alert and focus moves to “Retry”. Declined, read only and changed-by-someone-else are alerts too: focus moves to their action (“Make a new request”, “Open the model”, “Show the current record”) and the alert text names the decision or acknowledgement ID.
- When a pause conflicts, focus moves from Pause to the alert; after “Show the current record” focus lands on the state cell of ENT-DEMO-0007-T1, which now reads “Paused”. No dialog; Escape does nothing.

#### Narrow widths (390 / 320)

- 390: each entitlement becomes a card: model, state, dates, days left, the three answers; models with no entitlement collapse into one line “4 models: no entitlement” that expands.
- 320: summary tiles one per row; action buttons full width and 44 px tall.
- 200% zoom: the three ledgers scroll sideways inside their named regions; the page does not.
- Smallest text 12 px.

#### Reuse

- src/components/m8/demo-licence.tsx · “Licence facts” with Pause, Resume, “Cancel at period end”, “Keep the trial (undo cancel)”, “Simulate reaching the end date” — Every action, its result sentence and the three separate answers — One page that lists all versions together instead of one panel per selected model
- “What each entitlement state means” (same component) — The five rows and their wording, including “Active (paid) · Not available” — Two proposed rows: Requested and Revoked
- src/lib/m8/marketplace.ts · entitlement on each listing — ENT-DEMO-0012, ended 30 Nov 2026 (printed by source as “Nov 30, 2026”); the other five none — A dated timeline per entitlement
- ScrollableLedger (prior boards) — Named scroll region with row actions — No change

#### Notes

■ OBSERVED in source eace4cf7: the states, their sentences, the 14-day arithmetic, ENT-DEMO-0012 and the trial ID format. ○ PROPOSED: the all-versions page, Requested and Revoked. △ PROPOSED FIXTURE: the dated pause and resume, the request acknowledgement, the publisher decision ENT-DEC-0007-01, the revocation ENT-REV-0007-01 (shown only if the owner decides that withdrawal ends entitlements in force) and the acknowledgements ENT-ACK-0007-02 / -03 / -04 with their times (signed-in tenant paths were not exercised; in source the trial starts in browser memory with no request and no acknowledgement). The timeline looks ahead from the demo date 7 Dec 2026 to show pause, resume and expiry. Implementation child: the entitlement service would be owned under #106. ENT-DEC-0007-01 appears in the granted timeline and in the declined state on purpose: they are two alternative outcomes of the one decision record on request ENT-REQ-0007-01, never both. Original 30 Investor/subs: active, trial and paused are kept as access states; monthly and annual spend, next billing and performance are not reproduced and stay held on G07-S14.

### G07-S10 · Adoption and coverage

- **Route:** `/data/adoption?dataset=DS-0131@1&from=2026-12-02&to=2026-12-10 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85 #101 #108
- **Lede:** For one dataset version and one period: who used your data, how often, through which grant, and how much of the period the data covers. A count of 0, a value that is unavailable and a value that is missing are shown differently and never mixed.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S10.recorded` | Recorded | 20 permitted uses of SNP-0031 are recorded for 2 Dec to 10 Dec 2026 — Two of three active grants were used (14 + 6), one was not (0). Two requests were refused and are counted separately from uses. Two runs of MDL-0007 v1.3, RUN-2291 and RUN-2292, are bound to this exact version. The browser-local run LOCAL-RUN-88b1fd41 read nothing from the dataset and is not counted. | Open the statement → `G07-S11` |
| `G07-S10.missing` | A day is missing | At least 17 permitted uses · 1 day missing (7 Dec 2026) — The usage ledger returned eight of the nine days. The total is at least 17 (20 − 3 for the missing day); 7 Dec has no bar and reads “missing” in the exact values, and shares that need the full total are unavailable until the day is recovered. Missing is not zero. | Reload the missing day |
| `G07-S10.zero` | Zero | No use was recorded on 5 and 6 Dec 2026 — Period 5 Dec to 6 Dec 2026: the usage ledger answered and holds 0 permitted uses for all three grants. This is a real zero. The one event on 5 Dec is the refused request REQ-0051, which is not a use. | Show 2 Dec to 10 Dec |
| `G07-S10.record` | Usage record | Usage record USE-0131-0020 · 10 Dec 2026 13:40 UTC — One permitted use, opened from its line in recent activity: a direct read of Billing export SNP-0031 under grant GRT-0044 by Ana Ribeiro (PRJ-014) for runway planning with MDL-0007 v1.3. Six of eight fields were read; customer_id and billing_email stay withheld. Nothing was copied. You can open this record because you act for provider PRV-0007; the recipient sees the same record with the same reference. | Back to the period |
| `G07-S10.notshared` | Not shared | Bank statement SNP-0029 has never been shared — Its rights are unknown, so no grant can exist and no use can be counted. Its usage is “Not shared”, not 0: zero would mean people could have used it and did not. | Back to the recorded dataset |
| `G07-S10.revoked` | Grant revoked | GRT-0046 revoked 10 Dec 2026 14:05 UTC · its record stays in the period — Priya Nair revoked Mei Tanaka’s grant GRT-0046; the revocation was acknowledged as GRT-REV-0046 at 14:05 UTC. From that time no use can be made under it. GRT-0046 stays in this period as “Revoked · 0 uses”, so the period still adds up: 14 + 6 + 0 = 20. Two grants are active now; 2 of the 3 grants active during the period were used. Uses already recorded under any grant are never removed. | Back to the period |
| `G07-S10.unavailable` | Unavailable | Usage cannot be shown: the usage ledger did not answer — Every usage count is unavailable until the ledger answers. No number from an earlier visit is shown as current. Grants and coverage come from other records and are still shown. | Retry |
| `G07-S10.stale` | Today not complete | Today is not complete: counted up to 10 Dec 2026 13:40 UTC — The last day of an open period can still grow, so today is counted “so far” and the period total is “to date”. | Refresh |
| `G07-S10.noprovider` | No provider profile | You are not acting for a data provider — Adoption is shown to the people who share data as a provider. No provider profile is linked to you in Northwind Analytics (demo), so there is no dataset to show. This is not an error and it is not zero use. | Back to the catalogue → `G07-S01` |
| `G07-S10.denied` | Not your dataset | You may not see adoption for DS-0131 — Only members acting for provider PRV-0007 may read usage of its datasets. Recipients of a grant can see their own use, not everyone’s. | Back to the catalogue → `G07-S01` |
| `G07-S10.report` | Report hand-off | Report builder: this dataset version and period are pinned — The report builder opens with DS-0131 Billing export, SNP-0031 and 2 Dec to 10 Dec 2026 (UTC) pinned as its source, and carries the same definitions as this page. Nothing is sent or scheduled from here; the builder produces a local file that names its source and period. | Back to adoption |
| `G07-S10.offline` | Offline | You are offline — 20 permitted uses, as read 10 Dec 2026 13:40 UTC. Today’s count may have grown since then, so it is not shown as current. The period and dataset cannot be changed, and usage records cannot be opened, while offline. | Try again |

#### Chart → table

Permitted uses per day, 2 Dec to 10 Dec 2026 (UTC) (permitted uses, Day). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Permitted use | One read (direct read) or one output request (aggregate) made under an active grant, with a UTC time inside the period | count · integer · usage ledger (proposed, G03) |
| Usage record | One permitted use with its ID, UTC time, dataset version, grant and acknowledgement, method, recipient, purpose and fields. Readable by members acting for the provider and by the recipient for their own use | record · USE-ID (proposed) · usage ledger |
| Permitted uses in the period | Sum over grants: 14 (GRT-0044) + 6 (GRT-0045) + 0 (GRT-0046) = 20 = sum of the nine daily totals 3 + 4 + 2 + 0 + 0 + 3 + 2 + 3 + 3 | count · integer |
| Grants used | Grants with at least 1 permitted use in the period ÷ grants active at any time in the period: 2 ÷ 3 = 66.7% | ratio · percent, 1 decimal |
| Share of permitted uses | Grant’s permitted uses ÷ 20: 14 ÷ 20 = 70.0%, 6 ÷ 20 = 30.0%, 0 ÷ 20 = 0.0%; shares add up to 100.0% | percent · 1 decimal |
| Refused requests | Requests answered “refused” in the period: REQ-0051 and REQ-0052 = 2. Never counted as uses | count · integer · grant contract (proposed) |
| Coverage in the version | Service months present in SNP-0031 ÷ months of its own stated period (Jun to Nov 2026): 6 ÷ 6 = 100.0% | percent · 1 decimal · snapshot |
| Coverage of a chosen window | Service months present ÷ months in the window you choose: Dec 2025 to Nov 2026 gives 6 ÷ 12 = 50.0% | percent · 1 decimal |
| Invoices | Issued invoices per service month: 198 + 204 + 211 + 219 + 224 + 228 = 1,284 | count · integer · SNP-0031 |
| 0 (zero) | The ledger or the snapshot answered and holds none | count · shown as 0 |
| Unavailable | The source did not answer, or the measurement does not exist (quality checks, earnings). No number is known | status · text |
| Missing | The record should exist for that day or month and is absent. Shown as “Missing”, never as 0; totals become “at least” | status · text |
| Not shared | No grant can exist, so use is not measurable. Not zero | status · text · DS-0129 |
| Period | Dates in UTC, both inclusive; cannot start before 2 Dec 2026, when SNP-0031 was registered | date range · D MMM YYYY |
| Active grants | Grants on this version that are acknowledged, not revoked, and whose access dates include the as-of time: GRT-0044, GRT-0045, GRT-0046 = 3; 1 of them (GRT-0046) has 0 uses | count · integer · grant records (G03-S15) |
| Results that used this version | Completed runs whose recorded input is this exact snapshot: RUN-2291 and RUN-2292 = 2. Browser-local runs read nothing and are not counted | count · integer + run IDs · run records |
| Rights recorded | The permitted use on the version’s policy (POL-0131 v1: internal analysis). “Unknown” when no policy is recorded | text · rights record (#85) |
| Quality checks | “Unavailable · none recorded for this version”: no quality measurement exists, so no score is shown | status · text |
| Last use (UTC) | Time of the latest permitted use under that grant; “No use yet” when the count is 0 | D MMM YYYY HH:MM · UTC · usage ledger |
| Earnings | “Unavailable · payments not implemented”. No amount, never 0.00 | status · text · /data |
| As of | UTC time of the latest ledger answer used for the figures: 10 Dec 2026 13:40 | D MMM YYYY HH:MM · UTC |
| At least N | Sum of the days that were returned when one or more days are missing: 20 − 3 (7 Dec) = 17. For a period ending 9 Dec the complete total is also 17 (20 − 3 on 10 Dec) | count · integer · lower bound |
| Reads as | One word per dataset row or grant line: “Recorded” (ledger answered), “Used” (≥ 1 permitted use), “Zero · the ledger answered” (0 uses), “Revoked” (ended with a revocation ID; uses before it still count), “Not shared” (no grant can exist), “Not a version” (a local draft) | status · text |
| Used by | Projects, model versions and completed runs whose recorded input is this dataset version: PRJ-014 · MDL-0007 v1.3 · RUN-2291, RUN-2292 | ID list · run records |
| Grants used (after a revocation) | Grants with ≥ 1 permitted use ÷ grants that were active at any time in the period: still 2 ÷ 3 when GRT-0046 is revoked on 10 Dec; Active grants (at the as-of time) then reads 2 | ratio · count of count |
| GRT- and GR- IDs | GRT-0044 to GRT-0046 are grants on DS-0131 SNP-0031 (designed on G03). They are different records from the model listing’s data permissions GR-0031 and GR-0044 on G07-S03 | ID · two separate series |

#### Keyboard and focus

- Arriving: focus lands on the heading “Adoption and coverage”; the provider, dataset version and period in the context bar are read with it.
- Tab order: dataset select → period from → period to → “Apply” → the three grant cards → datasets table region → “Open statement” → coverage region → activity region (each “Open record”) → the chart’s view group (“Chart”, “Exact values table”) → “Generate report”.
- Changing the period and pressing “Apply” (or Enter in a date field) updates the figures; the status line “20 permitted uses, 2 Dec to 10 Dec 2026” is announced politely and focus stays on “Apply”.
- Each line in the recent-activity region has an “Open record” action named with its time and grant (“Open record, 10 Dec 2026 13:40, GRT-0044”); Enter or Space opens the usage record and focus lands on its heading; Back returns focus to the same line.
- The chart has a two-button view group, “Chart” and “Exact values table” (each with a pressed state); Enter or Space switches view and focus stays on the pressed button. In the exact values table a missing day (the “A day is missing” state, 7 Dec) reads “— missing”, never “0”; Bank statement SNP-0029 is not a series because it is not shared, and the datasets table says so in words.
- A period that starts before 2 Dec 2026 or ends before it starts is refused in place: the message “Choose dates from 2 Dec 2026, with the end on or after the start” is tied to the date field and focus returns to it.
- A grant revoked while the page is open is announced politely (“GRT-0046 revoked 14:05 UTC; 20 permitted uses unchanged”) and focus does not move; the by-grant line keeps its place with “Revoked”.
- Unavailable, no provider profile and not-your-dataset are alerts; focus moves to the first action. While offline the date fields and “Apply” are disabled and described by “You are offline”. No dialog; Escape does nothing.

#### Narrow widths (390 / 320)

- 390: summary tiles two per row; the three grant cards stack one per row; each dataset becomes a card; the coverage and activity ledgers become cards with repeated labels; the chart shows one day per row with its two values printed.
- 320: tiles one per row; date fields stack; “Apply” full width and 44 px tall; grant and run IDs wrap.
- 200% zoom: ledgers scroll sideways inside their named regions; the exact-values table is the chart’s fallback.
- Smallest text 12 px.

#### Reuse

- /data · h1 “Dataset inputs” · tile “Provider earnings — · Payments not implemented · illustrative records below” — The statement that earnings are not shown because payments are not implemented — An adoption and coverage view with a named period and dataset
- src/components/m8/dataset-version-overview.tsx · “Completed results that used (dataset)” — Binding results to an exact dataset version — The same binding counted per period for the provider
- G03-S15 and G03-S16 (grants and usage; same canvas) — Grants GRT-0044, GRT-0045, GRT-0046, requests REQ-0051 and REQ-0052, the 22 recorded events — Daily series, shares, coverage and the distinct zero / unavailable / missing / not-shared states
- /reports builder with a pinned source (G08) — Report generation from a pinned source — Only a hand-off: “Generate report” opens the builder with this dataset version and period pinned
- YourDataHerePanel and ScopeChoiceExport (prior boards) — Scope line and export of exactly what is on screen — No change

#### Notes

○ PROPOSED: the page and its route. △ PROPOSED FIXTURE: PRV-0007, the grants, the daily series, the coverage window, usage record USE-0131-0020 and the binding of RUN-2291 / RUN-2292 to SNP-0031, consistent with G03 (in source RUN-2291 and RUN-2292 are demo fixture runs; signed-in tenant paths were not exercised). Implementation child: the usage ledger and the per-record read would be owned under #100 with the write contract in #85 and scoped evidence in #101; the report hand-off is #108. ■ OBSERVED in source: “Payments not implemented”. Original 46 Data Providers/insights: adoption drill-down with provenance, definitions and a date range; its market-impact claims are not reproduced. Original 44 Data Providers/data provider: datasets, consumers, usage and recent activity kept, quality labelled unavailable, its revenue and quality figures not reproduced. Original 47 Data Providers/portfolio evidences navigation intent only: the “No provider profile” state is its recovery.

### G07-S11 · Usage and revenue statement

- **Route:** `/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=2026-12-02&to=2026-12-10 (proposed)`
- **Kind:** New screen
- **Issues:** #100 #85 #106 #71
- **Lede:** One statement for one named period and dataset: what was used, under which agreement, what that is worth, and what has been paid. Today usage is counted and every amount is unavailable, because no price or agreement exists and payments are not implemented.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S11.unavailable` | Amounts unavailable | Usage is recorded; amounts are unavailable — 20 permitted uses are counted for the period. No commercial agreement or approved price exists for DS-0131 and no payout service is connected, so Rate, Accrued and Paid read “Unavailable” with the reason on every line. They do not read 0.00: zero would claim that a rate was applied and gave nothing. | What must be decided first → `G07-S14` |
| `G07-S11.noledger` | Usage unavailable | The statement cannot be shown: the usage ledger did not answer — Usage is unavailable on every line, not 0 and not missing: nothing is known about the period until the ledger answers. Rate, Accrued and Paid stay unavailable. The dataset, the period and the three grant lines are kept, no figure from an earlier visit is shown as current, and export is off. | Retry |
| `G07-S11.zero` | Zero | A real zero: 0 uses under an agreement is 0.00 — Shown in the illustration for GRT-0046: an agreement with a rate exists, the usage ledger answered, and it holds 0 permitted uses, so gross, fee and net are each 0.00. A whole period can be zero in the same way (5 Dec to 6 Dec 2026: 0 uses on all three lines). Zero needs a rate and an answer; without either the word is “Unavailable”. | Back to today’s statement |
| `G07-S11.accrued` | Accrued | Accrued, not paid: 8.00 USD net in the illustration — Gross 10.00 (20 uses × 0.50) less the 20% fee 2.00 gives 8.00 net accrued. Paid is 0.00 because, in the illustration, a payout service answered and reports no payout for the period; outstanding is 8.00. Accrued is not money received, and the period is open and not final. | Back to today’s statement |
| `G07-S11.paid` | Paid | “Paid” is held until a payout receipt exists — A line can be marked paid only with the payout receipt it rests on: receipt ID, amount, currency, time and the payout provider’s name. No payout provider is connected and whether GeFi pays providers at all is undecided, so no line is marked paid and nothing here requests a payout. | Open the held decision → `G07-S14` |
| `G07-S11.missing` | Incomplete | Statement incomplete: usage for 7 Dec 2026 is missing — The usage ledger returned eight of nine days. The statement shows “at least 17 permitted uses”, marks the period “Incomplete · 1 day missing” and, where a rate exists, shows amounts as “at least” with the same mark. It is not closed and not exported as final until the day is recovered. | Open adoption → `G07-S10` |
| `G07-S11.nostatement` | No statement | No statement exists for Nov 2026 — DS-0131 was registered on 2 Dec 2026, so nothing could be used in November. There is no statement for the period. It is not a statement of 0.00 and not an error. | Show Dec 2026 to date |
| `G07-S11.denied` | Not allowed | You may not read statements for provider PRV-0007 — Statements are for the data owner and the people the provider names for finance. Grant recipients and other workspace members see this message and no figures. | Back to the catalogue → `G07-S01` |
| `G07-S11.offline` | Offline | You are offline — Usage only · not final, as read 10 Dec 2026 13:40 UTC. Export is off while offline so that no file is produced from figures that cannot be confirmed. | Try again |

#### Chart → table

Illustration only: net accrued per line at 0.50 USD per use and a 20% fee (USD, Statement line). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Statement | All lines for one provider, one dataset version and one period, with a state (open, incomplete, final) and an as-of time | record · proposed |
| Usage in period | Permitted uses per grant inside the period: 14 + 6 + 0 = 20 | count · integer · usage ledger (proposed, G03) |
| Rate | The approved price per unit in the commercial agreement. None exists, so “Unavailable”. The illustration uses 0.50 USD per permitted use | USD per use · 2 decimals · agreement (none) |
| Gross | Permitted uses × rate: 14 × 0.50 = 7.00; 6 × 0.50 = 3.00; 0 × 0.50 = 0.00; total 10.00 | USD · 2 decimals · illustration |
| Platform fee | Gross × 20%: 1.40 + 0.60 + 0.00 = 2.00. The 20% is the illustrative figure on /data, not an approved term | USD · 2 decimals · shown negative |
| Net accrued | Gross − platform fee: 5.60 + 2.40 + 0.00 = 8.00 | USD · 2 decimals |
| Paid | Sum of payout receipts for the line in the period. Today “Unavailable · payouts not implemented”. In the illustration 0.00: a payout service answered and reports none | USD · 2 decimals · payout receipts (none) |
| Outstanding | Net accrued − paid: 8.00 − 0.00 = 8.00 | USD · 2 decimals |
| Open / final | Open while the period can still receive usage; final only after the period has closed and no day is missing | status · text |
| Reconciliation | Recorded events − refused requests = permitted uses = sum of statement lines: 22 − 2 = 20 = 14 + 6 + 0; difference 0. A missing day makes the check read “Incomplete” | count · integer · check |
| Unavailable vs 0.00 | “Unavailable” when the rate, agreement or service does not exist; 0.00 only when a rate exists and the answered usage is 0 | rule |
| Basis | The rights policy and the commercial agreement the line rests on. Today POL-0131 v1 (internal analysis) and no commercial agreement | text · rights record + agreement (none) |
| Accrued (USD) | Net accrued for the line when an agreement with a rate exists; otherwise “Unavailable”. Never blank and never 0.00 without a rate | USD · 2 decimals or status text |
| Status (line) | “Usage recorded · not priced”, “Active grant · unused”, “Not shared”; with an agreement: accrued, or paid with its receipt | status · text |
| Statement state | “Usage only · not final” = usage counted, no amounts, period still open. Others: incomplete (a day missing), final (closed, nothing missing), no statement (nothing could be used) | status · text |
| Usage unavailable | The usage ledger did not answer for the period, so no count is known. Different from 0 (answered, none), from “Missing” (a day absent) and from “No statement” | status · text |
| Recorded events | Every ledger entry in the period: 20 permitted uses + 2 refused requests = 22 | count · integer · usage ledger (G03-S16) |

#### Keyboard and focus

- Tab order: provider and dataset select → period from → period to → “Apply” → statement table region → illustration region → periods region → words region → reconciliation region → the chart’s view group (“Chart”, “Exact values table”; two buttons with a pressed state, focus stays on the pressed one) → “Export this statement”.
- Each amount cell that reads “Unavailable” carries its reason as text in the cell, so it is read in full; nothing relies on colour or a tooltip.
- Changing the period and pressing “Apply” announces the new statement politely, for example “Statement for 2 Dec to 10 Dec 2026: open, usage only, amounts unavailable” or “Statement for Nov 2026: no statement”; focus stays on “Apply”.
- Arriving from adoption: focus lands on the heading “Usage and revenue statement”; the same dataset version and period are kept.
- Not allowed and usage-unavailable are alerts; after “Retry” succeeds focus moves to the statement table caption. “Export this statement” is disabled and described by its reason when the statement is incomplete or you are offline.
- No dialog; Escape does nothing.

#### Narrow widths (390 / 320)

- 390: each statement line becomes a card with the eight labels repeated; the Total card is last and visually separated; summary tiles two per row.
- 320: tiles one per row; amounts stay right-aligned inside their cards; IDs wrap.
- 200% zoom: the five ledgers scroll sideways inside their named regions; the page does not.
- Smallest text 12 px; amounts use tabular figures.

#### Reuse

- /data · section “Provider usage · Harbor Credit Union (illustrative)” with the chip “Demo records · no payments processed” — The table shape: Period, Type, Attributed to, Gross, Platform fee 20%, Net, Status, and a total row whose columns add up (2,300.00 − 460.00 = 1,840.00) — A named dataset version and period, a Rate and a Paid column, and “Unavailable” in place of amounts that no agreement supports
- /data · tile “Provider earnings — · Payments not implemented” — The dash and the sentence — The same honesty per line. The source footer “Paid: $0.00” should read “Paid: unavailable”, because no payout service exists to report a zero
- /data · status chip “Pending · payouts planned” — The idea that accrued is not paid — Distinct words: unavailable, zero, accrued, paid, missing
- G07-S10 adoption (this board) and G03-S16 usage — The same 20 permitted uses for the same period — Amount columns only
- ScopeChoiceExport (prior boards) — Export of exactly the period and dataset on screen, with its state in the file name — Export disabled while offline or incomplete

#### Notes

■ OBSERVED in source eace4cf7: the illustrative provider-usage table on /data, its 20% fee, “Payments not implemented”, “Pending · payouts planned” and “Paid: $0.00”. ○ PROPOSED: the statement page and the five words. △ PROPOSED FIXTURE: lines, periods, the reconciliation and the 0.50 USD illustration (signed-in tenant paths were not exercised; no price is approved). “Paid” (G07-S11.paid) is held on G07-S14. Implementation child: the statement read would be owned under #100 (usage) and #106 (commercial terms); #71 is the issue anchor the coordinator maps to the historic revenue screen. Original 48 Data Providers/revenue: per-dataset usage for a period with zero, accrued, paid and unavailable kept apart; its totals are not reproduced. Original 44 Data Providers/data provider: illustrative usage is separated from confirmed earnings.

### G07-S12 · Licence terms and prices

- **Route:** `/marketplace/licences (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #106 #107 #110
- **Lede:** A paid or term-bound licence for a model version does not exist in GeFi. This page explains what is held, who decides, and what you can do in the meantime. No control here creates a licence or a charge.
- **Gated decision:** Paid and term-bound model licences — Selling or granting a licence is a commercial and legal commitment. Discovery, evidence, comparison, the demo trial and the entitlement request work without it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S12.held` | Held | No licence can be bought or granted here — Buying or being granted a licence is not available. There is no price to accept and no terms to agree to. | Your entitlements → `G07-S09` |
| `G07-S12.asked` | Why no price? | “Unavailable” is not “free” and not “0.00” — No price has been approved for any version, so none can be shown. 0.00 would be a price, and “free” would need terms that say so; neither exists. | Open a model → `G07-S02` |
| `G07-S12.funding` | Not funding | A licence is not sponsorship, a bounty or an investment — Licensing a model version is separate from funding its development and from allocating money to a strategy. None of the three implies another, and a licence allocates USD 0. | Open a model → `G07-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Licence | Written permission to use a model version for a stated purpose and term. None is approved; a demo trial is a simulation of one | document · none approved |
| Price | An approved amount per unit and period. None exists; shown as “Unavailable” | status · text |
| Active (paid) | An entitlement backed by a charge. “Not available: no price or term has been approved, and no payment provider is connected.” | status · source wording |
| Capital allocated | USD 0 for every licence state | USD · integer · fixed |
| Status here | “Held” = waits for the decision in the panel below; “Not offered” = outside the product; “Available as a simulation” = works today with no price and no charge | status · text |

#### Keyboard and focus

- Focus lands on the page heading. Tab order: elements table region → the HELD panel (read as a group named “Held decision”) → the disabled action → state actions.
- On arrival the heading “Licence terms and prices” is announced with the chip “Held · owner decision”; nothing else is announced because nothing changes on this page.
- The held action “Accept terms and start a paid licence” is a disabled button described by “Held: needs an owner decision”; it stays in reading order and cannot be activated by keyboard, pointer or touch.
- State actions (“Your entitlements”, “Open a model”) move to that screen and focus lands on its heading.
- No dialog; Escape does nothing. Back returns focus to the link that opened this page (“Why there is no price” on the request, “Why “Active (paid)” is not available” on entitlements).

#### Narrow widths (390 / 320)

- 390: the elements table becomes cards; the HELD panel is one column: decision, owner, needs, until, options, then the disabled action full width.
- 320: same; option letters stay on the same line as the start of their text.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- src/components/m8/demo-licence.tsx · “Price · Unavailable · No approved price or term exists for this version. Nothing can be charged.” — The price line and the “Active (paid) · Not available” row — The decision, its owner, its prerequisites and the options
- /marketplace static reference · “Licences are demo records. No price has been approved, and no payments, invoices or refunds are processed.” — The statement — Nothing; quoted as the current position
- /portfolio · “distinguish strategy and license scope” — The separation of licence from strategy allocation — No change

#### Notes

■ OBSERVED in source eace4cf7: every quoted sentence. ▲ HELD: all elements above. Original 30 Investor/subs and Original 23 Investor/recommended: the subscription action is not carried forward as a working control. Original 17 Investor/model-categories: entry prices are not shown because none is sourced. The “Not funding” state keeps licences apart from development funding (#110) and from strategy allocation (#107).

### G07-S13 · Data feeds and paid dataset access

- **Route:** `/data/feeds (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #100 #85 #106
- **Lede:** Offering a dataset to other workspaces as a recurring feed, or charging for access to it, is not part of GeFi today. This page says what is held and who decides. Sharing your own data inside your workspace does not wait for it.
- **Gated decision:** Dataset feeds, subscriptions and paid access across workspaces — A feed commits a provider to deliver data on a schedule to people outside their workspace, usually for money. That needs agreements GeFi does not have. Adoption figures and usage statements describe sharing inside the workspace only.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S13.held` | Held | No feed can be started here — Starting a feed is not available. No coverage, symbol list, subscriber count or price is displayed, because none exists. | Open adoption → `G07-S10` |
| `G07-S13.asked` | Is a grant a feed? | A grant inside your workspace is not a feed — A grant lets named people in your workspace use one exact version until a date. A feed would deliver new versions on a schedule to other workspaces. The first exists (three grants on SNP-0031); the second is held. | Open adoption → `G07-S10` |
| `G07-S13.subscribers` | Subscriber count | Subscribers: unavailable, not 0 — No dataset subscription exists in GeFi, so there is nothing to count and the figure is “Unavailable”. Showing 0 would suggest a feed that exists and has no takers. | Open the statement → `G07-S11` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Feed | Recurring delivery of new dataset versions to recipients outside the provider’s workspace | concept · not offered |
| Dataset subscription | An entitlement to receive a feed for a term. None exists | concept · not offered |
| Subscribers | “Unavailable”: nothing to count | status · text |
| Grant | Permission for named recipients inside the workspace to use one exact version until a date (designed on G03) | record · GRT-ID |
| Status here | “Held” = waits for the decision in the panel below; “Available on the data pages” = works today inside the workspace | status · text |

#### Keyboard and focus

- Focus lands on the page heading. Tab order: elements table region → the HELD panel (a group named “Held decision”) → the disabled action → state actions.
- On arrival the heading “Data feeds and paid dataset access” is announced with the chip “Held · owner decision” and the bound dataset DS-0131 from the context bar.
- The held action “Start a feed for DS-0131” is a disabled button described by “Held: needs an owner decision and a data licence”; it cannot be activated by keyboard, pointer or touch.
- State actions (“Open adoption”, “Open the statement”) keep provider PRV-0007 and DS-0131 SNP-0031; focus lands on the destination heading.
- No dialog; Escape does nothing. Back returns focus to the action on adoption or the statement that linked here.

#### Narrow widths (390 / 320)

- 390: elements become cards; the HELD panel is one column with the disabled action full width at the end.
- 320: same; long prerequisite text wraps, nothing is truncated.
- 200% zoom: one column; no sideways page scroll.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /data · “Upload permitted data · Planned” and “Connect data in place · Not connected” — The honest labels on what is not connected — The decision for cross-workspace feeds
- G03-S17 “Licensed market data and paid access” (same canvas) — The held decision for licensed market data — The provider-side view: listing, recurring delivery, subscriptions
- /data · “Access grants” and the grant design on G03 — Grants inside the workspace — No change; shown as what exists

#### Notes

■ OBSERVED in source eace4cf7: the “Planned” and “Not connected” labels on /data. ▲ HELD: every feed element. Original 40 Developer/market-data: coverage, sample symbols, stream and export are not designed as working controls. Original 44 Data Providers/data provider: its overview lists subscriptions beside a dataset count of 0; the subscription count and revenue are not reproduced and the “Subscriber count” state reads “Unavailable”. The licensed-market-data element is the same held decision as G03-S17; billing is G07-S14; sharing inside the workspace is designed on G03.

### G07-S14 · Billing, subscriptions and payouts

- **Route:** `/marketplace/billing (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #106 #107 #110 #100 #17 #30 #994
- **Lede:** GeFi does not charge anyone and does not pay anyone. This page says what is held, who decides, and how access would be affected if billing ever existed. No control here adds a payment method, starts a subscription or requests a payout.
- **Gated decision:** Charging customers and paying providers — Billing and payouts move real money and create legal, tax and support obligations. The marketplace, the demo trial, entitlement requests, adoption and usage statements all work without them.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G07-S14.held` | Held | Nothing can be charged or paid here — Charging and payouts are not available. There is no balance to pay out: accrued amounts are “Unavailable” because no agreement or price exists. | Open the statement → `G07-S11` |
| `G07-S14.access` | Effect on access | What a failed payment would do to access is undecided — Today nothing can fail, because nothing is charged. The demo trial shows the only rule that exists: an entitlement ends on its end date and results already made are kept. Whether a failed renewal pauses or ends access is part of this decision and is not assumed. | Your entitlements → `G07-S09` |
| `G07-S14.expiredquote` | Expired quote | A price that has expired can never be charged — This rule will apply to any future priced step: an expired quote stays visible as “Expired · not usable”, the charge control stays absent, a fresh quote replaces it only after the service answers, and a refused request leaves the selection unchanged. No such quote exists today. | Back to licence terms → `G07-S12` |
| `G07-S14.paid` | Paid needs a receipt | “Paid” is never shown without the receipt it is based on — A payout line would show receipt ID, amount, currency, time and provider. A charge line would show the same for the customer. Without that receipt the word is “Accrued” or “Unavailable”. No charge or payout has ever been made, so no receipt exists. | Open the statement → `G07-S11` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Charge | Money taken from a customer by a payment provider, with a receipt. None exists | concept · not offered |
| Payout | Money sent to a provider by a payout provider, with a receipt. None exists | concept · not offered |
| Paid | Shown only with a receipt ID, amount, currency and time. Otherwise “Unavailable” | rule |
| Platform fee | A share of gross kept by GeFi under an approved agreement. The 20% on /data is illustrative only | percent · none approved |
| Expired quote | A quoted price past its validity time. Never chargeable; must be replaced by a fresh answer | rule · from #994 study |
| Effect on access | What a billing event would do to an entitlement. “Undecided” where the owner has not ruled; “None” where the element cannot change access | rule · part of the held decision |
| Status here | “Held” = waits for the decision in the panel below; the one rule that is already fixed is that an expired quote is never chargeable | status · text |

#### Keyboard and focus

- Focus lands on the page heading. Tab order: elements table region → the HELD panel (a group named “Held decision”) → the disabled action → state actions.
- On arrival the heading “Billing, subscriptions and payouts” is announced with the chip “Held · owner decision”.
- The held action “Request a payout” is a disabled button described by “Held: needs an owner decision and a payment provider contract”; it cannot be activated by keyboard, pointer or touch.
- State actions (“Open the statement”, “Your entitlements”, “Back to licence terms”) move to that screen and focus lands on its heading; the statement keeps PRV-0007, DS-0131 and 2 Dec to 10 Dec 2026.
- No dialog; Escape does nothing. Back returns to the statement or entitlement that linked here.

#### Narrow widths (390 / 320)

- 390: the elements table becomes cards with repeated labels; the HELD panel is one column with the disabled action full width at the end.
- 320: same; issue numbers and long prerequisites wrap.
- 200% zoom: one column; the elements table scrolls sideways inside its named region only.
- Tap targets 44 px; smallest text 12 px.

#### Reuse

- /data · “Payments not implemented” and “Demo records · no payments processed” — Both statements — The decision, its owner, prerequisites and options
- src/components/m8/demo-licence.tsx · “A demo record. No payment, invoice or refund exists.” and the /marketplace static reference “No paid period exists, so there is nothing to cancel” — The wording that nothing is charged — The table of undecided effects on access
- src/components/m8/payment-quote-states.tsx (payment-routing model study, merged) and open pull request #994 — The pattern: retained expired and unavailable quotes are shown and never executable — Applied as a rule to any future price quote; no billing component is built from it
- G04 and G09 held decisions (same canvas) — The HELD panel pattern — No change
- #17 (closed pull request, historical work in progress): a payment-methods screen and a billing API stub that kept payment methods in memory only — Nothing as a feature — The lesson that a stub must never look like a billing system; every billing element here is held
- #30 (closed pull request): a “View” button on a My Subscriptions page that opened a generic model route instead of the model’s own page — The rule that a subscription or entitlement row opens the exact model version it names — Applied on G07-S09, where each row’s “Open model” carries the exact version
- Original 30 Investor/subs and Original 48 Data Providers/revenue — Access states (active, trial, paused) on G07-S09; usage for a period on G07-S11 — Spend, next billing, revenue totals, downloads, subscription totals and payout are held here and not reproduced

#### Notes

■ OBSERVED in source eace4cf7: every quoted sentence and the merged payment-quote states of the model study. ○ Open pull request #994 is not merged; its recovery pattern (expired quote never executable; pending, refused and replaced states) is the source of the “Expired quote” rule and is cited as a rule only. #17 and #30 are closed historical pull requests; they inform this decision and are not requirements. ▲ HELD: every element. NOT exercised in the audit: payouts, tenant write paths. Original 30 Investor/subs and Original 48 Data Providers/revenue: spend, next billing, revenue totals and payout are not reproduced.

## Dependencies

- The existing marketplace at source eace4cf7 (#106): /marketplace (heading “Demo model discovery”, six demo descriptors, five independent filters plus model class, selection kept in the page address), the “Licence facts” panel with its three separate answers (entitlement, execution, capital) and /marketplace/compare (“Compare marketplace versions”). Every model-side screen on this board starts from those components and keeps their wording and counts.
- A member profile contract for the developer directory: who may publish a profile, which fields are public to the workspace, and a read that returns the profile with the member’s current project membership. Until it exists G07-S04 and G07-S05 are proposed fixtures derived only from the owner field of the six demo descriptors.
- A preference record for suggestions: owner, the four choices on G07-S06, a version number, saved time and a readback. Today the page has only a disabled “Set preferences (optional)” control and a static “Needs preferences” card; nothing is stored.
- An entitlement service for model versions (#106, #107): request, decision by the publisher, start and end dates, pause, resume, cancel at period end, expiry, revocation on withdrawal, each with an acknowledgement ID and time. Until it exists the only record is the browser-memory demo trial (ENT-DEMO-0007-T1 format) and the fixture expired record ENT-DEMO-0012.
- The usage ledger and grant contract designed in G03 (#100 provider write contract, #85 snapshots and rights): permitted uses and refusals per grant with a UTC time, bound to an exact snapshot (SNP-0031). Adoption and statements on this board read that ledger and add no new write.
- A commercial agreement per dataset or model version (rate, unit, fee, currency, period, parties) and an approved price. None exists: /data says “Payments not implemented” and the licence panel says “No approved price or term exists for this version. Nothing can be charged.” Until both exist every amount on G07-S11 reads “Unavailable”, never 0.00.
- A payout or billing provider with receipts. None is connected. “Paid” can only be shown with a receipt ID, amount, currency and time returned by that provider (G07-S14).
- Marketplace, entitlement, adoption and statement pages do not depend on any data-sharing method. Nothing on this board requires, advertises or routes through FZKML or federation; sharing methods are chosen only in the sharing decision on G03.
- Signed-in tenant paths and screen-reader speech were not exercised in the 10 Dec 2026 audit. Every authenticated state here is a proposed fixture and needs that validation before it is called done.

## Unresolved decisions

- Developer directory (Original 11 Investor/developers): decide if a searchable creator directory belongs in the product, and if it is workspace-only or public. Owner: GeFi product owner with the workspace owner role. Blocks G07-S04 and G07-S05 beyond the workspace-only fixture. Until decided the directory lists workspace members who own a demo descriptor and is visible to workspace members only.
- Who can publish a profile, and what a verification mark verifies. Owner: GeFi product owner with trust and safety. No verification service exists, so this board shows “Identity check: not performed” and no badge. Blocks any badge on G07-S04 and G07-S05.
- Persisted preferences and consent for suggestions (Originals 18 and 23): confirm the four signals on G07-S06 (task, business area, runtime, current project), that nothing else is used, where the record is stored and how long. Owner: GeFi product owner with the privacy owner. Blocks the “Saved to your account” state; the browser-only state does not depend on it.
- Trending: decide whether GeFi ever collects cross-workspace usage or popularity counts. Owner: GeFi product owner with the privacy owner. Until decided “Trending” reads “Unavailable” and suggestions use no popularity, rating or subscriber count.
- Returns evidence on suggestions (Original 23): no return, performance figure or ranking is shown on a suggestion. Deciding whether any evaluated figure may appear on a card, and with which period, version and source, belongs to the evaluation owner (#103). Blocks nothing on this board.
- Historic category and subcategory labels (Original 17 Investor/model-categories): confirm that they map onto the existing task, domain and model-family filters, and who owns the mapping table. Owner: catalogue owner (#328). Counts always come from the same filtered set; no entry price is shown because none is sourced.
- Who decides an entitlement request and what a request must state (intended use, project, period). This board proposes: the publisher of the model version decides; a request names one version, one project and one intended use. Owner: GeFi product owner with the commercial owner. Blocks the requested, refused and active-by-decision states on G07-S08 and G07-S09.
- Licence terms and prices (held, G07-S12). Owner: GeFi commercial owner with legal. Needs approved licence terms per version and, for a priced licence, a billing contract. Blocks “Active (paid)”, renewal and any price on a card.
- Data feeds and paid dataset access across workspaces (held, G07-S13; Original 40 Developer/market-data, Original 44 Data Providers/data provider): decide on licensed market coverage, symbols, latency and freshness, sample and date preview, and stream and export rights. Owner: GeFi commercial owner with the data module owner. Needs a data licence contract and provider agreements.
- Billing, subscriptions and provider payouts (held, G07-S14; Originals 30 and 48): decide whether GeFi charges or pays anyone at all, the platform fee, the payout schedule, tax handling, and the effect of a failed or expired payment on access. Owner: GeFi commercial owner with finance and legal. Needs a payment provider contract. Blocks every amount in the “Paid” column of G07-S11.
- Statement period and close: confirm calendar months in UTC, when a period closes, and whether an open period may be shown “to date”. Owner: data module owner with finance. Blocks the “final” label on G07-S11; the open-period state does not depend on it.
- The platform fee. /data shows an illustrative “Platform fee 20%”. It is not an approved term. Owner: GeFi commercial owner. The illustrative table on G07-S11 uses it only to prove that gross, fee and net add up.
- Usage metering: who operates the usage ledger, how a provider is told that a day of metering is missing, and who may open a single usage record (this board proposes: members acting for the provider, and the recipient for their own use). Owner: data module owner (#100) with the rights and snapshot service owner (#85); scoped evidence follows #101. Blocks G07-S10.record and the “missing” states on G07-S10 and G07-S11 beyond the fixture.
- Board rendering limit (design owner, no product decision needed): the extra read-only ledgers (the “tables” blocks) are not scoped by state, so they stay visible under every state of their screen: the filter-count ledger on G07-S01, the all-versions ledger on G07-S03, the two commit-point ledgers on G07-S08 (they describe MDL-0007 v1.3 also under the MDL-0012 refused and withdrawn states), the coverage and recent-activity ledgers on G07-S10 (also under denied and no-provider) and the illustration, periods, words and reconciliation ledgers on G07-S11 (also under denied and no-statement). Every tile, card, main table and chart is state-scoped. In the product, denied, no-provider, unavailable and no-statement states show no ledger; the implementation follows the state text, not the artboard.
- Effect of withdrawing a version on entitlements already in force: end them (revoked) or let them run to their end date. Owner: GeFi product owner with the marketplace module owner (#106). Blocks G07-S09.revoked; until decided withdrawal only stops new use, as in source.

## Acceptance evidence

- G07-S01: with no filter the status line reads “6 of 6 demo descriptors”; choosing Domain = Lending gives 2 of 6 and “1 filter applied”; every filter’s counts add up to the result count (class 3 + 1 + 1 + 1 = 6; domain 4 + 2 = 6; runtime 1 + 5 = 6; licence state 5 + 1 = 6).
- G07-S01: the investor entry and the developer entry open the same route /marketplace; there is no second discovery route. “Trending” reads “Unavailable”, never 0.
- G07-S02: for MDL-0007 v1.3 with no entitlement the three answers read Entitlement “No”, Execution “Research workspace: No. No entitlement for this version.” and Capital “USD 0 allocated”; Price reads “Unavailable”.
- G07-S03: comparing v0.5 with v0.6 of MDL-0012 shows “No evaluation of v0.6. EVAL-0440 covers v0.5 only.” and “No review covers this version.”; choosing the same version twice shows “Choose two different versions from this listing to compare.”
- G07-S04: the directory lists 3 developers whose descriptor counts add up to 6 (3 + 2 + 1); no rating, subscriber count or badge appears anywhere; searching “classifier” finds Kenji Mori only (1 of 3 developers); searching “credit” finds Ana Ribeiro (through her project PRJ-011 SME Credit Pilot) and Kenji Mori (2 of 3).
- G07-S06 and G07-S07: with task = Cash forecasting, business area = Company finance and current project on, the matched rules per descriptor are 3, 2, 2, 1, 0, 0 (total 8); 4 of 6 are suggested, each card names the rules that matched; with preferences off the page shows Browse all in ID order.
- G07-S07: when suggestions fail to load, the alert says so and the six descriptors are still listed.
- G07-S08: an invalid request shows an error summary and a per-field message and nothing is kept; a valid one shows “kept in this browser tab only” and no acknowledgement ID. A request for MDL-0012 is refused with the source sentence that names ENT-DEMO-0012.
- Audit acceptance test for G07, first sentence (“An entitlement shows the exact model version and allowed use”): every row of G07-S09 names the entitlement ID, the exact model version (ENT-DEMO-0007-T1 → MDL-0007 v1.3; ENT-DEMO-0012 → MDL-0012 v0.5) and the allowed use in two columns (“Research use today”, “Paper and live use”); G07-S09.active reads research Yes, paper No, live No, capital USD 0; G07-S08 states version, project, purpose and period before a request is kept.
- Audit acceptance test for G07, second sentence (“A provider can distinguish zero activity from missing metering and drill into an authorized usage record”): G07-S10.zero shows 0 for 5 and 6 Dec 2026 because the ledger answered; G07-S10.missing shows “Missing” for 7 Dec and the total “at least 17 · 1 day missing”; G07-S10.unavailable shows no count at all; G07-S10.record opens usage record USE-0131-0020 with its time, grant GRT-0044, snapshot SNP-0031, recipient, purpose and fields; G07-S10.denied shows no figure and no record to someone who does not act for PRV-0007.
- G07-S09: ENT-DEMO-0007-T1 runs 7 Dec to 21 Dec 2026 (14 days); pausing on 10 Dec and resuming on 12 Dec leaves the end date at 21 Dec and gives 12 usable days; on the demo date the six descriptors split 1 in force + 1 expired + 4 none.
- G07-S10: for DS-0131 SNP-0031, 2 Dec to 10 Dec 2026, the daily bars add up to 20 permitted uses (14 direct read + 6 aggregate); 5 and 6 Dec show 0 as real zeros; DS-0129 shows no bars and “Not shared”; with 7 Dec missing the total reads “at least 17 · 1 day missing”.
- G07-S09 and G07-S10 failure and conflict paths: G07-S09.declined shows decision ENT-DEC-0007-01 with its time and reason and no dates; G07-S09.denied disables Pause and Cancel with the owner’s name as the reason; G07-S09.conflict applies no second pause and shows ENT-ACK-0007-02; G07-S10.revoked keeps GRT-0046 as “Revoked · 0 uses” and the total at 20 (14 + 6 + 0).
- G07-S10: coverage reads 6 of 6 months inside the version (100.0%) and 6 of 12 months for the window Dec 2025 to Nov 2026 (50.0%), with the six earlier months labelled “Missing”, not 0.
- G07-S11: every amount for the period reads “Unavailable” with its reason; the illustrative table adds up (gross 7.00 + 3.00 + 0.00 = 10.00; fee 2.00; net 8.00; paid 0.00; outstanding 8.00) and GRT-0046 shows 0.00 as a real zero.
- G07-S11: the reconciliation ledger reads usage ledger 22 events = 20 permitted uses + 2 refused requests; statement lines 14 + 6 + 0 = 20; difference 0; refused requests appear on no statement line.
- No success without its receipt: G07-S05.published, G07-S06.saved, G07-S08.requested and every dated line of the G07-S09 timeline show an acknowledgement ID and UTC time; G07-S08.draft and G07-S06.local show none and say nothing was sent; no state on the board reads “paid”, “charged” or “refunded”.
- Data-sharing boundary: searching every screen, state and table of this board for “FZKML” or “federat” finds nothing; the only mentions are in the board notes (the dependency sentence that says no screen requires it, and this acceptance line).
- G07-S12, S13, S14: each held action is rendered disabled inside a HELD panel with the decision, owner, prerequisite and options; no price, charge, payout or stream control works.
- Every screen: keyboard order as listed, focus lands on the page heading after navigation, a status or alert is announced on change, and the layout holds at 390 px, 320 px and 200% zoom as noted. Screen-reader speech and signed-in tenant paths still need validation.
