# G01 · Access and navigation

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G01`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Atlas Runway Plan). Held commercial functions appear only as decision panels.

**Issues:** #61 #95 #96 #101 #328 #82 #100 #1143 #1140 #1111 #1095

## Journey

1. Public site — `G01-S01`
2. Try the demo result — `G01-S02`
3. No access yet: request it — `G01-S03`
4. Organization entry — `G01-S04`
5. Sign in through your organization — `G01-S05`
6. Choose an authorized project — `G01-S06`
7. Choose a model version — `G01-S07`
8. Open the selected run — `G01-S08`
9. Return later from Home — `G01-S09`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G01-S01 | `/` | Reuse + new state | See the financial outcome. And what drives it. | 4 |
| G01-S02 | `/explore/models/cash-flow-runway#try` | Reuse | Cash-flow runway | 4 |
| G01-S03 | `/contact?topic=access` | Reuse + new state | Request access or a call | 7 |
| G01-S04 | `/workspace/access` | Reuse + new state | Authorized workspace | 7 |
| G01-S05 | `/workspace/access/sign-in (proposed)` | New screen | Sign in through your organization | 8 |
| G01-S06 | `/workspace/access?project=PRJ-014` | Reuse + new state | Authorized workspace | 11 |
| G01-S07 | `/workspace/models?project=PRJ-014` | Reuse + new state | Authorized models | 10 |
| G01-S08 | `/workspace/models?project=PRJ-014&version=MDL-0007-v1.3&run=RUN-2291 (run parameter proposed)` | Reuse + new state | Cash-flow runway — RUN-2291 baseline | 9 |
| G01-S09 | `/home` | Reuse + new state | Home | 6 |
| G01-S10 | `/home (header search “Find a workspace page”, every workspace route)` | Reuse + new state | Find a workspace page | 5 |
| G01-S11 | `/evidence` | Reuse + new state | Scoped evidence inspection | 8 |
| G01-S12 | `/data/connections (proposed; replaces sidebar target /data#reg)` | New screen | Connections | 8 |
| G01-S13 | `/workspace/access (header shared by /workspace, /workspace/access, /workspace/models)` | Reuse + new state | Authorized workspace | 4 |
| G01-S14 | `/home at 390 px (drawer on every workspace and service page)` | Reuse + new state | Workspace navigation | 4 |
| G01-S15 | `/home (header label, “scope details” at 390 px, and the “Open a permitted project” card)` | Reuse + new state | Demo perspective: Model builder | 4 |
| G01-S16 | `/onboarding` | Reuse + new state | Workspace setup | 5 |

### G01-S01 · See the financial outcome. And what drives it.

- **Route:** `/`
- **Kind:** Reuse + new state
- **Issues:** #328 #95 #1140
- **Lede:** Model a financial outcome in your browser, look around the demo workspace, or use GeFi with your organization. Each way in says what it needs and what it keeps.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S01.firstvisit` | First visit | Nothing is stored for you yet — The page shows the three ways in. No result, project or session exists for this browser. | Try the runway example → `G01-S02` |
| `G01-S01.returned` | Returned visitor | Your organization session is still current — Your earlier sign-in is still valid, so you can open your workspace directly. This public page shows no private data. | Open your workspace → `G01-S06` |
| `G01-S01.expired` | Session ended | You are signed out — The earlier session has ended. Nothing from it is displayed. Sign in through your organization again, or request access. | Go to organization entry → `G01-S04` |
| `G01-S01.offline` | Offline | You are offline — Pages already loaded stay readable and the browser calculation still runs. Opening the workspace or sending the contact form needs a connection. | Try the runway example → `G01-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Signed out | No current browser session was reported by the access check (HTTP 401) | status · text · GET /api/workspace/access |
| In preparation | A resource listed under /resources#in-preparation and not yet published; a published guide must never carry this label. At eace4cf7 the home rows "Reading a scenario comparison" and "Calculated, forecast or generated? Telling outputs apart" carry it and link to /resources#in-preparation although both guides are published | label · text · (public)/page.tsx, RESOURCE_GUIDES (#1140) |
| Reading time | Minutes stated on the record: 6 for the method row on the home page, 6 and 7 from the guide records scenario-comparisons and calculated-forecast-generated | minutes · integer · home page row, lib/site/resource-guides.ts |
| Available now / Fictional records / Needs access / Contact form | Card labels. Available now: works with no account and no service. Fictional records: demo data only. Needs access: requires a current organization session. Contact form: opens /contact | label · text · this page |
| Kind (Method / Guide) | Resource type on the record: a method explains a calculation, a guide explains how to read a result | category · text · lib/site/resource-guides.ts |
| Session current | The access check answered HTTP 200 for this browser; shown only in the header, never with private data on a public page | status · text · GET /api/workspace/access |
| Reply time | Time GeFi commits to answer a contact request. Not published, so shown as "Not published yet", never as a number | text · /contact pending fact |

#### Keyboard and focus

- Tab order: skip link → logo → Models, Use cases, Privacy, Resources, Pricing → Request access → Try the runway example → hero actions → entry cards in reading order.
- Enter activates a link or button; each entry card has exactly one action, so there is one tab stop per card.
- After navigation focus moves to the destination h1 and the page title is announced.
- The returned-visitor header change is announced once by a polite status: "Session current. Open your workspace is available."
- At 390 px the site menu button "Menu" (aria-expanded) opens the header links with Enter or Space; Escape closes it and returns focus to "Menu".
- Offline is announced once by a polite status "You are offline"; focus does not move.

#### Narrow widths (390 / 320)

- 390: entry cards stack in one column in the order shown; header links collapse into the site menu; both header buttons stay full width and 44 px tall.
- 320: card label/value rows stack label above value; no horizontal page scroll.
- 200% zoom: same as 390 layout; the guide table scrolls inside its own labelled region.
- No text below 12 px.

#### Reuse

- / — (public)/page.tsx, h1 "See the financial outcome. And what drives it." — Hero, "Try the runway example", "Browse all models", "Open the demo workspace" sentence — Entry cards that name what each route needs and keeps; returned and signed-out header states
- site-header.tsx — Models, Use cases, Privacy, Resources, Pricing, "Request access", "Try the runway example" — All links and labels — "Sign in through your organization" beside "Request access" (links to /workspace/access)
- PR #1140 (open draft) — home guide rows from RESOURCE_GUIDES — The two guide rows take title, link /resources/guides/<slug> and reading time from the guide record — Nothing new: the table shows the repaired rows

#### Notes

■ OBSERVED 10 Dec 2026: homepage marks two published guides "in preparation" (source rows link to /resources#in-preparation). ◆ OPEN DRAFT PR #1140 repairs the rows; the table shows the repaired state. ■ SOURCE: "Open the demo workspace" is a sentence link at the foot of the page; contact response time is an unpublished pending fact, so no reply time is promised. ○ PROPOSED: entry cards and organization sign-in link. △ PROPOSED FIXTURE: returned-visitor header.

### G01-S02 · Cash-flow runway

- **Route:** `/explore/models/cash-flow-runway#try`
- **Kind:** Reuse
- **Issues:** #328 #95 #96
- **Lede:** Enter your assumptions and see how many months of cash you have. The calculation runs in your browser; the result is not saved and is not a project result.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S02.local` | Browser-local result | This result exists only in this tab — Run LOCAL-RUN-88b1fd41 was calculated here from the inputs you typed. It was not sent anywhere. Keeping work in an account needs access (keeping it in this browser is G02-S05). | I want to keep work like this → `G01-S03` |
| `G01-S02.reloaded` | After reload | The earlier result is gone — Reloading cleared the browser-local run. The form shows the default inputs again; no number from the earlier run is displayed. | Calculate with 3% growth |
| `G01-S02.invalid` | Input refused | Enter a monthly rate above −100% and at most 100%. For 2% type 2. — Nothing was calculated. The earlier result stays on screen, marked as belonging to the earlier inputs. | Back to the result |
| `G01-S02.offline` | Offline | The calculation still works offline — This calculation runs in your browser and needs no service. Links to other pages need a connection. | Show the result |

#### Chart → table

Month-end cash in 2028, custom 3% growth (USD, Month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Month-end cash | Previous month-end cash + revenue × gross margin − operating costs, for each month Jan 2027 – Dec 2028; opening cash 5,400,000 | USD · whole dollars, minus sign for negative · MDL-0007 v1.3, ASM-0007 v4 |
| Revenue | 180,000 in Jan 2027, then × (1 + growth) each month; growth is 3% here | USD per month · input A-03 overridden |
| Operating costs | 400,000 in Jan 2027, then × 1.01 each month | USD per month · ASM-0007 v4 |
| Gross margin | 72% of revenue | percent · ASM-0007 v4 |
| Runway | Number of full months before month-end cash first goes below zero; "24+" when it never does inside the horizon. Sep 2028 is month 21, so 20 full months | months · integer or "24+" |
| Compared with the 6% baseline | Dec 2028 closing cash of this run − Dec 2028 closing cash of RUN-2291: −927,715 − 1,196,313 = −2,124,028 | USD · signed |
| LOCAL-RUN-88b1fd41 | Identifier of a run calculated in this browser tab; never a saved project run | identifier · text · browser |
| First month below zero | First month whose month-end cash is below zero, with that month-end cash: Sep 2028, −179,205. "None" when cash never goes below zero inside Jan 2027 – Dec 2028 | month + USD · whole dollars, − for negative · run output |
| Dec 2028 closing cash | Month-end cash of the last month of the horizon (month 24): −927,715 for this run | USD · whole dollars, − for negative · run output |
| Chart period | The 12 month-ends Jan – Dec 2028 (months 13 – 24 of the 24-month horizon); 2027 values are in the product’s full table | month · USD · same series as the tiles |
| Input refused | Monthly growth must be above −100% and at most 100%; outside that range nothing is calculated | rule · percent per month · runway-try.tsx input A-03 |

#### Keyboard and focus

- Tab order: inputs in form order → Calculate → result summary → "Exact values table" toggle → onward actions.
- Enter in any input runs Calculate; focus moves to the result heading and a polite status announces "Runway 20 months, first shortfall September 2028".
- The exact values toggle is a button with aria-expanded; the table that opens is a labelled scroll region reachable by Tab.
- An invalid input moves focus to the error summary; each error links to its field.

#### Narrow widths (390 / 320)

- 390: inputs one per row, result tiles two per row, chart full width with its table toggle below.
- 320: result tiles one per row; the exact values table scrolls sideways inside its named region "Month-end cash values".
- 200% zoom: as 390.
- Buttons 44 px tall; axis labels 12 px minimum.

#### Reuse

- /explore/models/cash-flow-runway — public calculator (B1Public RunwayResultCard, RunIdentityBar) — Calculator, result card, exact values table, "nothing leaves your browser" statement — Nothing redrawn; G02 owns the result design
- /workspace — h1 "Model workspace", "Open Atlas demo builder" — Calculation lookup and the demo builder link — A clear onward action to request access when the user wants to keep work

#### Notes

■ OBSERVED 10 Dec 2026: the 3% run carries 20 months, Sep 2028 and −927,715 through review and report in the workspace demo; an invalid gross margin focused the field and explained the valid range. ■ SOURCE: the refused-input sentence is the real A-03 message in runway-try.tsx; status "Calculated in this tab · not saved" is the real status text. Values on this screen recomputed with node from ASM-0007 v4. ○ PROPOSED: onward access action only.

### G01-S03 · Request access or a call

- **Route:** `/contact?topic=access`
- **Kind:** Reuse + new state
- **Issues:** #328 #95
- **Lede:** For people whose organization does not use GeFi yet, or who have no membership. Sending this form asks GeFi to reply; it does not create an account, book a call or grant access.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S03.draft` | Draft complete | Ready to send — not sent — All required fields are filled. The entries are held in this page only and are lost on reload. | Send request |
| `G01-S03.unavailable` | Not connected | The contact form isn’t connected yet, so your request wasn’t forwarded. — GeFi’s web server received it but could not pass it to the contact service. Your text is still here. Keep a copy and try again later. | Back to draft |
| `G01-S03.sending` | Sending | Sending… — The send button is busy and cannot be pressed twice. No outcome is known yet, so none is shown. | Continue |
| `G01-S03.ack` | Accepted | Request accepted by the contact service. — Reference CT-0412. This does not book a meeting or confirm a reply time. No access was granted. | Back to public home → `G01-S01` |
| `G01-S03.failed` | Not accepted | Your request wasn’t accepted. — The contact service may still have received it, so trying again can send it twice. Your text is still in the form. | Try again |
| `G01-S03.offline` | Offline | You are offline — The form cannot send without a connection. Your entries stay in the page. | Back to draft |
| `G01-S03.empty` | Not started | Nothing has been sent — The form is empty or incomplete. Nothing leaves your browser until you choose Send request. | Try the runway example → `G01-S02` |

#### Fields

| Field | Detail |
|---|---|
| topic | What do you need? · Choose one topic · Access to save work and use my own data · ^.+$ |
| name | Name · Enter your name. · Priya Nair · ^.*\S.*$ |
| email | Work email · Enter an email like name@company.com. · priya.nair@northwind.example · ^[^@\s]+@[^@\s]+\.[^@\s]+$ |
| org | Organisation (optional) · You can leave this empty · Northwind Analytics (demo) · ^.*$ |
| msg | What would you like to do with GeFi? · A sentence is enough. Please don’t include confidential figures. · Keep runway scenarios for our board review. · ^[\s\S]*$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Accepted | The configured contact endpoint answered 2xx (status "delivered"); a reference is shown only when the answer contains one. Required before any "accepted" wording | status + optional reference text (max 64 characters) · contact/actions.ts |
| Not connected | No contact endpoint is configured (status "unavailable"): the web server received the entries and forwarded nothing | status · text · contact/actions.ts |
| Not accepted | The endpoint answered with an error, timed out after 10 seconds or could not be reached (status "failed"); receipt is unknown, so a retry can duplicate | status · text · contact/actions.ts |
| Required fields | Name and a valid work email; organisation and message are optional | rule · text · contact-form.tsx |
| Topic | One of the four choices on the real form: access, demo call, suggest a model, privacy question | choice · text · contact-form.tsx |
| Reference | Identifier returned by the contact service with a 2xx answer; CT-0412 is an invented example, shown only in the Accepted state | identifier · text, max 64 characters · contact service answer |
| Draft | Entries held in this page only: not stored, not sent, lost on reload | status · text · browser |
| Response time | Not published; shown as "Not published yet", never as a number of days | text · /contact pending fact |
| Sending | The request is in flight; the outcome is unknown until the contact service answers or 10 seconds pass | status · text · contact/actions.ts |

#### Keyboard and focus

- Tab order: topic choices (arrow keys move within the group) → Name → Work email → Organisation → message → processing link → send button.
- Enter on the send button submits; with errors, focus moves to the error summary (role alert) and each error links to its field.
- While sending, the button has aria-busy and is not activatable; the result heading receives focus when the outcome arrives.
- The outcome region is role status (polite) and receives focus when an accepted, not accepted or not connected outcome arrives (existing behaviour).

#### Narrow widths (390 / 320)

- 390: single column; topic choices are full-width rows 44 px tall; "What happens next" moves below the form.
- 320: labels above fields; the next-steps table becomes stacked label/value rows.
- 200% zoom: as 390; error summary stays above the first field.
- Hint and error text 12 px minimum.

#### Reuse

- /contact — h1 "Request access or a call", contact-form.tsx (legend "What do you need?", Name, Work email, Organisation (optional), "What would you like to do with GeFi?", button "Send request") — All fields, the four topics, the processing notice, the three "What happens next" items, and the six existing states idle / invalid / sending / delivered ("Request accepted by the contact service.") / failed ("Your request wasn’t accepted.") / unavailable ("The contact form isn’t connected yet…") with their real wording — An explicit draft state, an offline state, and step 4 that leads to organization entry
- B1Public LocalDraftCard — Draft-in-this-browser wording — Applied to the contact form

#### Notes

■ SOURCE: the real form, its four topics and its accepted / not accepted / not connected messages exist at eace4cf7 and are quoted. ■ OBSERVED 10 Dec 2026: Contact was read but not submitted. ○ PROPOSED: draft and offline states, step 4. △ PROPOSED FIXTURE: reference CT-0412 (no delivery was exercised); the ID is a plain reference and the fixture label is carried by the state chip "△ Proposed fixture". Response time and a direct contact address are unpublished pending facts. Implementation child for delivery acknowledgement: #328. Board limit: the form and the "What happens next" list stay visible in every state because this engine cannot scope a form or an extra table to a state; in the product the form is read-only while sending and replaced by the outcome after Accepted.

### G01-S04 · Authorized workspace

- **Route:** `/workspace/access`
- **Kind:** Reuse + new state
- **Issues:** #95 #61 #1095
- **Lede:** Sign in through your organization to open your projects. If you are not a member yet, request access; to look around, open the demo workspace.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S04.signedout` | Signed out | A current browser session is required — Sign in through your organization and check again. Nothing private is shown on this page until the check succeeds. | Sign in through your organization → `G01-S05` |
| `G01-S04.nomember` | No membership | This session does not have workspace access — You are signed in, but your organization has not given you a GeFi workspace membership. Ask your organization administrator to confirm your GeFi profile and workspace membership, then check access again. | Request access → `G01-S03` |
| `G01-S04.checking` | Checking | Checking workspace access… — The page is asking the access service who you are. No project is shown while the answer is pending. | Demo: show a returned member |
| `G01-S04.returned` | Returned member | Welcome back — your session is current — The access service answered with your organization and 2 projects. Your last project link (PRJ-014) is still granted, so it is offered first. | Continue to PRJ-014 → `G01-S06` |
| `G01-S04.expired` | Session expired | Your session has ended — You were signed in earlier. For your protection nothing from that session is shown. The project link in the address (PRJ-014) is kept so you return to the same place. | Sign in through your organization → `G01-S05` |
| `G01-S04.offline` | Offline | You are offline — Access cannot be checked without a connection. The page keeps your project link and shows no cached private record. | Check access again |
| `G01-S04.unavailable` | Service unavailable | The workspace access service is unavailable — The service did not answer. This is not a refusal: nothing was decided about your access and nothing was changed. | Check access again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Signed out | Access check answered HTTP 401: no current browser session | status · text · GET /api/workspace/access |
| No membership | Access check answered HTTP 403: a session exists but has no workspace access | status · text · GET /api/workspace/access |
| Service unavailable | Any other failed answer or no answer; never shown as a refusal | status · text · GET /api/workspace/access |
| Offline | The browser reports no network connection; no request was made | status · text · browser |
| Session current | Access check answered 200 with user, organization, roles and project IDs | status · text · GET /api/workspace/access |
| Projects returned | Count of project IDs in the access answer; 2 in the proposed fixture (PRJ-014, PRJ-011). Shown only when the check succeeded | count · integer · access answer |
| Session expired | Access check answers HTTP 401 after an earlier successful answer in this browser | status · text · GET /api/workspace/access |
| Checking | A request to the access check is in flight; nothing private is shown | status · text · browser |
| Public catalogue | 92 model records = 1 browser calculator + 1 published sample + 90 research specifications | count · integer · public catalogue |

#### Keyboard and focus

- Tab order: skip link → header navigation → page h1 → "Check access again" → entry actions in card order → "Browse the public model catalogue".
- The status line is role status and is referenced by aria-describedby on "Check access again" and on the project picker.
- After "Check access again": focus stays on the button; if a project was lost and projects exist, focus moves to the project picker (existing behaviour).
- "Sign in through your organization" is a link (it navigates); it announces that you will leave the page.
- Escape has no effect on this page: there is no overlay.

#### Narrow widths (390 / 320)

- 390: entry cards stack; "Check access again" sits under the h2 at full width, 44 px tall; identifiers wrap (break-all).
- 320: card rows stack label over value; status text wraps without clipping.
- 200% zoom: as 390; verified layout is proposed, not yet measured for the new cards.
- Navigation collapses to the drawer of G01-S14.

#### Reuse

- /workspace/access — h1 "Authorized workspace", WorkspaceAccessPanel h2 "Project access", button "Check access again", link "Browse the public model catalogue" — Status line (role status), the four real messages (checking, signed out, denied, unavailable), recheck on tab visibility — An entry action, a provisioning route, separate expired and offline states, and the stable header of G01-S13
- service-recovery.ts (merged #1095) — "Your session has ended", "You are offline", "The service is unavailable" — Headings and retry-in-place behaviour — Applied to the access page, which uses its own messages today
- B3Workspace RecoveryPanel, BoundContextBar — Recovery layout and context bar — Project link retained across sign-in

#### Notes

■ OBSERVED 10 Dec 2026: page asks for organization sign-in but offers no entry action, drops workspace navigation, header shows "M8 workspace". ◆ MERGED #1095: inline recovery states. ○ PROPOSED: entry cards, expired/offline split. △ PROPOSED FIXTURE: returned member (signed-in tenant paths were not exercised and need validation).

### G01-S05 · Sign in through your organization

- **Route:** `/workspace/access/sign-in (proposed)`
- **Kind:** New screen
- **Issues:** #61 #95
- **Lede:** GeFi does not keep passwords. Enter your work e-mail to find your organization’s sign-in page; after signing in there you come back to the page you asked for. Organization sign-in is not connected yet, so this page explains the steps and signs nobody in.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S05.idle` | Start | Enter your work e-mail to find your organization — Nothing has been checked yet. | Request access instead → `G01-S03` |
| `G01-S05.outage` | Sign-in unavailable | Organization sign-in is unavailable right now — The sign-in service did not answer. GeFi does not fall back to a demo user or a guest session: you stay signed out until sign-in works. | Open the demo workspace → `G01-S09` |
| `G01-S05.found` | Organization found | Northwind Analytics (demo) uses organization sign-in — Continue takes you to your organization’s sign-in page; nothing is sent before you choose it. Your organization decides whether you are signed in. GeFi then receives only that you are signed in, your organization and the projects granted to you. | Continue to your organization |
| `G01-S05.redirect` | At your organization | Waiting for your organization’s sign-in — You are on your organization’s page. GeFi shows nothing private until your organization answers. If you close that page, you are still signed out. | Demo: show the return after sign-in |
| `G01-S05.back` | Returned, signed in | You are signed in — access checked again — Your organization confirmed the sign-in and the access service answered: organization Northwind Analytics (demo), 2 projects. You are returned to the project link you asked for. | Continue to project access → `G01-S06` |
| `G01-S05.unknown` | Organization not found | No organization is set up for this e-mail address — GeFi has no sign-in page registered for this address. This is not a refusal of you personally: the organization is not provisioned. | Request access → `G01-S03` |
| `G01-S05.refused` | Sign-in refused | Your organization did not sign you in — Your organization’s sign-in page refused or you cancelled. GeFi received no identity, so you remain signed out. GeFi cannot see the reason. | Try again |
| `G01-S05.offline` | Offline | You are offline — Sign-in needs a connection. Your e-mail stays in the field; nothing was sent. | Back to start |

#### Fields

| Field | Detail |
|---|---|
| email | Work email · Enter the work e-mail your organization gave you, like name@company.example · ana.ribeiro@northwind.example · ^[^@\s]+@[^@\s]+\.[^@\s]+$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Organization found | The e-mail domain matches one organization with a registered sign-in page | status · text · identity service (#61, not connected) |
| Return address | The workspace address you asked for before sign-in, limited to GeFi paths; here /workspace/access?project=PRJ-014 | address · path + query · browser |
| Sign-in unavailable | Identity provider outage (the Cloudflare adapter answers 503 auth_unavailable); must stay explicit and never fall back to a demo user | status · text · issue #61 acceptance |
| Commit point | The one action after which data leaves GeFi’s page: Continue sends your browser to your organization | definition · text · B6 CommitPointSummary |
| Work email | Must contain one @ with text on both sides and a dot in the domain; only the domain is used to find the organization | text · e-mail address · this form |
| Organization not found | No organization with a registered sign-in page matches the e-mail domain; not a refusal of the person | status · text · identity service (#61, not connected) |
| Sign-in refused | The organization’s identity provider returned no identity (refused or cancelled); GeFi receives no reason | status · text · identity provider |
| Projects returned | Number of project IDs in the access answer after return: PRJ-014 and PRJ-011 = 2 | count · integer · access answer |

#### Keyboard and focus

- Tab order: Work email → Find my organization → state action → "Request access instead".
- Enter in the field submits; an invalid address moves focus to the error summary (role alert) with a link to the field.
- On "Organization found" focus moves to the state heading; the commit-point text is read before the Continue button.
- On return from the organization, focus is placed on the h1 of the returned page and a polite status announces "Signed in. Access checked."
- Escape does nothing here; Cancel is a visible link back to /workspace/access.

#### Narrow widths (390 / 320)

- 390: single column; the field and button are full width, 44 px tall.
- 320: the return address wraps (break-all) and is never truncated.
- 200% zoom: as 390; no content is hidden behind the fixed header.
- Hint text 12 px minimum.

#### Reuse

- /onboarding — reference tile "Sign in / account screens: Authentication isn’t implemented. The demo opens with a fixed session; no credentials are collected." — The honest "not implemented" statement — A designed hand-off with commit point, return address and five failure states
- /onboarding — tile "Context restored: Restored after sign-in redirect: project, model, open tab and environment (Paper)." — The idea of restored context — Exact return address rule
- B6Review CommitPointSummary — Commit-point layout: authority, what is sent, explicit action — Applied to identity hand-off

#### Notes

○ PROPOSED screen: no sign-in exists at eace4cf7 and the audit exercised signed-out paths only. △ PROPOSED FIXTURE for every signed-in state. Depends on #61; "no fallback to a demo user" is an acceptance criterion of #61. Board limit: the e-mail field stays visible in every state because this engine cannot scope a form to a state; in the product it is hidden from "At your organization" onwards.

### G01-S06 · Authorized workspace

- **Route:** `/workspace/access?project=PRJ-014`
- **Kind:** Reuse + new state
- **Issues:** #95 #61
- **Lede:** These are the projects your organization has granted you. Choose one; the address keeps your choice, and every page checks your access again before showing anything.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S06.ready` | Project active | Active project PRJ-014 — This link preserves your choice; every page checks your access again. Next supported actions: inspect project model versions, inspect authorized cash runs. | Inspect project model versions → `G01-S07` |
| `G01-S06.revoked` | Grant removed | Your previous project is no longer available in this session — PRJ-014 was in your address, but the latest check did not return it. The next-step links were removed and nothing from PRJ-014 is shown. Choose an authorized project below. If you still need the previous project, ask its owner to confirm your access. | Choose another project |
| `G01-S06.choose` | Choose a project | Choose an authorized project — You are signed in and have 2 projects, but the address names none. No project is assumed for you. | Choose PRJ-014 |
| `G01-S06.checking` | Checking | Checking workspace access… — The page is asking which projects this session can open. The project named in the address (PRJ-014) is kept, but no project, role or next step is shown until the answer arrives. | Demo: show the answer |
| `G01-S06.noprojects` | No projects | This session has no authorized projects — You are a member of the organization, but no project has been granted to you. Ask the project owner to grant you access, then check access again. There is no project to choose yet. | Open the demo workspace → `G01-S09` |
| `G01-S06.invalid` | Bad link | The project link is invalid or ambiguous — The address names no valid project or names more than one. A link is a hint, never a grant, so nothing was opened. | Choose a project |
| `G01-S06.switch` | Unsaved edits | Discard unsaved assumptions? — The Atlas Runway Plan demo has unsaved assumption edits in this tab. Choose "Discard assumptions and switch" to open PRJ-011 without them, or "Keep assumptions" to stay in PRJ-014 and keep editing. | Keep assumptions |
| `G01-S06.switched` | PRJ-011 active | Active project PRJ-011 — This link preserves your choice; every page checks your access again. Unsaved Atlas Runway Plan assumptions were discarded only because you chose to discard them. | Switch back to PRJ-014 |
| `G01-S06.expired` | Session expired | Your session has ended — The check answered that you are signed out. The project list is cleared at once; the address keeps PRJ-014 for your return. | Sign in through your organization → `G01-S05` |
| `G01-S06.unavailable` | Service unavailable | The workspace access service is unavailable — The service did not answer, so your projects are unknown: not zero, and not refused. The address keeps PRJ-014; no project, role or next step is shown. | Check access again |
| `G01-S06.offline` | Offline | You are offline — The list above was true at 14:05 UTC and cannot be rechecked now, so the next-step links are disabled rather than shown as current. | Check access again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Active project | The single project ID in the address, shown only when the current access answer also contains it and the user and organization are unchanged since it was chosen | identifier · text · address + GET /api/workspace/access |
| Projects you can open | Number of project IDs in the current access answer: PRJ-014 and PRJ-011 = 2 | count · integer · access answer |
| Your workspace role | The roles array exactly as returned. It does not specify a project role, a permission list or authority to change access | text · list · access answer |
| Name | Project display name. The access answer returns IDs only; names need an approved display-name field. Until then the real page shows the ID alone | text · proposed owner-API field |
| Access last checked | Time the last successful access answer arrived | date-time · UTC, minute precision · browser clock |
| Grant removed | A project that was in the address but is absent from the current answer (selectionLost in the existing code) | status · text · access answer |
| Your access | "Granted" when the project ID is in the current access answer, with the time of that answer | status + time · UTC, minute precision · access answer |
| Checking | A request to the access check is in flight; no project, role or next step is shown | status · text · browser |
| No projects | The access answer succeeded with an empty project list: none granted. Not a failure and not shown as a count of 0 results | status · text · access answer |
| Service unavailable | Any failed answer other than 401 or 403, or no answer: projects are unknown, never shown as 0 | status · text · GET /api/workspace/access |
| Bad link | The address names no valid project ID or more than one | status · text · workspace-project-link.ts |
| None selected / None granted | None selected: the session has granted projects but the address names no valid, still-granted one. None granted: the access answer has an empty project list. Neither is a count of zero results | status · text · address + access answer |
| Not rechecked | Offline: values are from the last successful answer (14:05 UTC) and are shown with that time; next-step actions are unavailable until a new answer arrives | status + time · UTC · browser |
| Projects you can open after removal | Grant removed: the 14:07 UTC answer returns PRJ-011 only, so 2 − 1 = 1 | count · integer · access answer (△ proposed fixture) |

#### Keyboard and focus

- Tab order: "Check access again" → status text → next-action links → Project picker → project table rows (each row action is a named button, e.g. "Open models for PRJ-014").
- Choosing in the picker with focus on it returns focus to the picker after the check (existing behaviour).
- The discard dialog is a native dialog: focus moves to "Keep assumptions", Tab is trapped inside, Escape equals "Keep assumptions", and focus returns to the picker.
- When a grant is removed and projects remain, focus moves from "Check access again" to the picker; the status line announces the loss.
- While checking, "Check access again" has aria-busy and the status line (role status) reads "Checking workspace access…". An unavailable or offline answer is a role alert; focus stays on "Check access again".
- The table is a labelled scroll region reachable by Tab.

#### Narrow widths (390 / 320)

- 390: summary tiles two per row; the project table scrolls inside the region "Projects returned for this session"; the picker is full width.
- 320: tiles one per row; identifiers break anywhere; dialog width is 11/12 of the screen as in the real page.
- 200% zoom: draft PR #1143 reports a local native 200% zoom check of the existing access page; the 10 Dec audit ran no 200% zoom sweep, so both the page and the added table still need that validation.
- Row actions are 44 px tall.

#### Reuse

- /workspace/access — WorkspaceAccessPanel: "Project" select, "Active project … This link preserves your choice; every page checks your access again.", h3 "Next supported actions", links "Inspect project model versions", "Inspect authorized cash runs" — All real messages, the picker, the next-action links, the "Discard unsaved assumptions?" dialog with "Keep assumptions" / "Discard assumptions and switch" — A project table with names and per-row actions beside the select; separate expired and offline states; checked-at time
- workspace-project-link.ts — "A URL is a navigation hint, never an access grant" — Link rules unchanged — None
- B3Workspace BoundContextBar — Context bar — Checked-at time in the bar

#### Notes

■ OBSERVED in source: every quoted message, the picker and the discard dialog exist at eace4cf7. ○ PROPOSED: project table, names, checked-at time. △ PROPOSED FIXTURE: all values (signed-in tenant paths were not exercised by the 10 Dec audit and need validation). Implementation child for display names, checked-at time and distinct causes: #95, with identity under #61.

### G01-S07 · Authorized models

- **Route:** `/workspace/models?project=PRJ-014`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #82
- **Lede:** The model versions stored in the project you chose. Pick a version to see its runs; the address keeps project and version, so reloading reopens the same thing after your access is checked again.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S07.ok` | Loaded | 2 model versions in PRJ-014 — Read from the project’s model registry after your access was checked. | Open MDL-0007 v1.3 → `G01-S08` |
| `G01-S07.denied` | Not permitted | This session is not permitted to read models in this project — You are signed in and can open the project, but reading its models was refused. Nothing is shown. | Review workspace access → `G01-S06` |
| `G01-S07.loading` | Loading | Checking workspace access… — Access is checked first, then the registry is read. No version is shown until both answers arrive. | Demo: show the loaded list |
| `G01-S07.empty` | No versions | This project has no model versions yet — The registry answered and the list is empty. This is a real zero, not a failure. | Open the demo workspace → `G01-S09` |
| `G01-S07.notfound` | Not found | Not found in this project — It may never have existed here, or this session no longer has it. The page does not say which, so that a missing grant cannot be used to confirm that something exists. | Show the list |
| `G01-S07.badid` | Invalid link | That identifier is not valid — Choose a project and version from the lists instead. | Show the list |
| `G01-S07.unavailable` | Unavailable | The model registry is unavailable right now — Nothing was changed; try again. Your project and version stay in the address. | Try again |
| `G01-S07.malformed` | Unverifiable answer | The model registry answered with data this page cannot verify, so nothing is shown — The answer did not match the expected shape. Showing part of it could mislead, so the list stays empty. | Try again |
| `G01-S07.expired` | Session expired | A current browser session is required — Sign in through your organization and try again. The list was cleared. | Sign in through your organization → `G01-S05` |
| `G01-S07.offline` | Offline | You are offline — The registry cannot be read. No cached version list is shown as current. | Try again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Model versions in this project | Number of rows returned by the project registry: v1.3 and v1.2 = 2 | count · integer · project model registry (owner API) |
| Latest version | The version the registry marks current | identifier · MDL id + version · registry |
| Runs you can open | Count of runs the cash-run reader returns for that version; "Unavailable" when the list was not loaded, which is different from 0 | count or text · cash-run reader |
| Superseded | An older version kept so earlier results can be reproduced; it is never overwritten | status · text · registry |
| Assumptions | Assumption set and version the model version was last run with | identifier · ASM id + version · registry |
| Project | The project ID in the address, confirmed by the access check, with its display name | identifier + text · address + access answer |
| Status (Current / Superseded) | Current: the version the registry marks latest. Superseded: an older version kept unchanged | category · text · registry |
| Not permitted / Not found / Invalid link | Registry answers 403 / 404 / an identifier that fails the format check. Only 403 is an access decision | status · text · project-model-registry.ts FAILURE_MESSAGES |
| No versions | The registry answered with an empty list: a real zero, different from unavailable (no answer) and from not permitted | status · text · registry |

#### Keyboard and focus

- Tab order: project control → "Model versions · PRJ-014" heading (focusable target) → table rows → row action buttons named with the version → recovery links.
- After a project or version change, focus moves to the matching heading (existing: versionsHeading / versionHeading refs).
- Problems render as role alert and receive focus (existing Problem component); "Try again" keeps focus on itself.
- Back returns to project access with focus on the h1.

#### Narrow widths (390 / 320)

- 390: the versions table scrolls inside "Model versions · PRJ-014"; summary tiles two per row.
- 320: tiles one per row; identifiers break (break-all) as in the real headings.
- 200% zoom: as 390.
- Row actions 44 px tall; status chips wrap instead of widening the page (as fixed in PR #1111).

#### Reuse

- /workspace/models — h1 "Authorized models", h2 "Project", "Model versions · {projectId}", "Version {versionId}", ProjectModelRegistry — URL-held project and version, abort of stale reads, all six FAILURE_MESSAGES quoted in the states, "Try again" only for unavailable and malformed, links "Review workspace access" and "Browse the public model catalogue" — A names/status table, a distinct empty state, an offline state, and a row action that opens the selected run
- B3Workspace ScrollableLedger — Ledger region — Used for the versions table

#### Notes

■ OBSERVED in source: headings and all failure messages at eace4cf7. ○ PROPOSED: table columns, empty and offline states. △ PROPOSED FIXTURE: both rows (v1.2 / ASM-0007 v3 are invented for the design; signed-in paths need validation). Registry design #97 is closed; the retained model/run read belongs to #82.

### G01-S08 · Cash-flow runway — RUN-2291 baseline

- **Route:** `/workspace/models?project=PRJ-014&version=MDL-0007-v1.3&run=RUN-2291 (run parameter proposed)`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #82 #101
- **Lede:** One named run of one model version in one project. The result is stated in words first, and where it came from travels with it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S08.authoritative` | Authorized run | RUN-2291 read from project PRJ-014 — Read after your access was checked at 14:06 UTC. The run, model version, assumptions and dataset version are exactly those named in the context bar. | Go to workspace home → `G01-S09` |
| `G01-S08.revoked` | Access removed | Access to this was refused — Your grant for PRJ-014 was removed after you opened the run. The numbers were cleared from the page; nothing was exported or changed. | Check project access → `G01-S06` |
| `G01-S08.local` | Browser-local run | LOCAL-RUN-88b1fd41 is not a project run — The 3% run was calculated in this tab. It is shown beside the project runs for comparison but is never listed as a project result, and its address cannot be reopened after reload. | Show the authorized run |
| `G01-S08.loading` | Loading | Loading RUN-2291… — Your access to PRJ-014 is checked first, then the run is read. No figure is shown while either answer is pending, and a late answer for a run you have left is ignored. | Demo: show the loaded run |
| `G01-S08.stale` | Newer version exists | This changed while loading — The service reported a newer version than the one requested. RUN-2291 on MDL-0007 v1.3 is still shown and labelled as the version you asked for. | Back to model versions → `G01-S07` |
| `G01-S08.missing` | Run not found | Not found in this project — RUN-2291 may never have existed in PRJ-014, or this session no longer has it. No number is shown, and none is shown as zero. | Back to model versions → `G01-S07` |
| `G01-S08.expired` | Session expired | Your session has ended — The result was cleared. The address keeps project, version and run so you return to the same place after sign-in. | Sign in through your organization → `G01-S05` |
| `G01-S08.unavailable` | Unavailable | The run could not be read right now — The service did not answer. RUN-2291 is neither missing nor refused: nothing is known, so no figure is shown and none is shown as zero. The address keeps project, version and run. | Try again |
| `G01-S08.offline` | Offline | You are offline — The run was loaded at 14:06 UTC and is now marked "not rechecked". It stays readable in this tab; access-dependent actions are disabled until you are online. | Show the authorized run |

#### Chart → table

Month-end cash in 2028: baseline and downside (USD, Month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Runway | Number of full months before month-end cash first goes below zero inside Jan 2027 – Dec 2028; "24+" when it never does | months · integer or "24+" · MDL-0007 v1.3 |
| Dec 2028 closing cash | Month-end cash of the last month of the horizon | USD · whole dollars, explicit + or − sign · run output |
| Month-end cash | Previous month-end cash + revenue × 72% − operating costs; opening cash 5,400,000; revenue 180,000 growing at the run’s rate; costs 400,000 growing 1% a month | USD · monthly · ASM-0007 v4 |
| First negative month | First month whose month-end cash is below zero; RUN-2292: Aug 2028, −258,662 (recomputed from ASM-0007 v4 with 2% growth) | month + USD · run output |
| Difference 3% − baseline | −927,715 − 1,196,313 = −2,124,028 | USD · signed |
| Difference 3% − downside | +518,997, computed from unrounded closing cash and then rounded; the two rounded closing figures differ by 518,998 | USD · signed · rounding stated |
| Kind | Authorized project run (stored in a project, read after an access check) or browser-local (calculated in this tab, never stored) | category · text |
| Privacy scope | Who can read the run: project-private means members granted PRJ-014 only | category · text · project grant |
| Dataset version | SNP-0031 Billing export, rights recorded: internal analysis. SNP-0029 Bank statement has unknown rights and is not used by this run | identifier · text · data module |
| First month below zero | Same as First negative month; "None inside Jan 2027 – Dec 2028" when month-end cash never goes below zero (RUN-2291) | month · text · run output |
| Downside RUN-2292 | Runway and Dec 2028 closing cash of RUN-2292 (2% growth): 19 months, −1,446,713 USD | months + USD · run output |
| Growth | Monthly revenue growth rate of the run: 6% (RUN-2291), 2% (RUN-2292), 3% (LOCAL-RUN-88b1fd41) | percent per month · run input |
| Kept where | Where the run is stored: a project (kept, access-checked) or this browser tab only (lost on reload) | category · text |
| Chart period | The 12 month-ends Jan – Dec 2028 for RUN-2291 and RUN-2292 on one shared scale; the last bars equal the Dec 2028 closing cash in the tiles and table | month · USD · run output |
| Loading / Unavailable | Loading: answers pending, no figure shown. Unavailable: no answer, so nothing is known; never shown as zero or as not found | status · text · cash-run reader |

#### Keyboard and focus

- Tab order: context bar → summary tiles (read as a list) → chart "Exact values table" toggle → runs table region → state action → onward actions.
- The chart is described by its one-sentence reading; the toggle is a button with aria-expanded and the table it opens is keyboard scrollable.
- When access is removed, focus moves to the alert heading and the cleared result is announced once.
- Loading is announced by a polite status "Loading RUN-2291"; when the run arrives focus stays where it was and the status reads "RUN-2291 loaded". "Try again" keeps focus on itself and announces the outcome.
- There is no drawer or dialog on this screen, so Escape does nothing.
- Back returns to the versions list with focus on "Model versions · PRJ-014".

#### Narrow widths (390 / 320)

- 390: tiles two per row; chart full width; the runs table scrolls inside "Runs for MDL-0007 v1.3".
- 320: tiles one per row; the context bar wraps onto several lines, never truncating an identifier.
- 200% zoom: as 390; the exact values table scrolls inside its region.
- Nothing below 12 px; sign and words carry meaning, not colour alone.

#### Reuse

- /workspace/models — h2 "Version {versionId}", RunwayRunPanel, capability activations — Version detail and the run panel — A run parameter in the address and a words-first summary; states for stale, removed access and offline
- /reviews/cash — h1 "Authorized cash result review" — The authorized cash-run reader reached from "Inspect authorized cash runs" — Named as the review entry for this run
- B4Analysis RunIdentityBar, RunwayResultCard — Identity bar and result card — Local run shown beside project runs with a different kind label
- service-recovery.ts (merged #1095) — "This changed while loading", "Access to this was refused" — Headings and wording — Bound to the run context

#### Notes

■ OBSERVED 10 Dec 2026 (demo): the 3% local run keeps 20 months / Sep 2028 / −927,715 into review and report. Chart values recomputed with node. ○ PROPOSED: run parameter and states. △ PROPOSED FIXTURE: authorized read of RUN-2291 (not exercised; signed-in tenant paths need validation). Original 21 Investor/profile: its decision asks for a path from a selected result to the evidence and for project identity to be verified on return; answered here by the evidence action that carries PRJ-014 · MDL-0007 v1.3 · RUN-2291 and by the access re-check before the run is shown. Implementation child for the retained run link: #82.

### G01-S09 · Home

- **Route:** `/home`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #1143
- **Lede:** Start with your next task: resume the run you made in this tab, or open a project your organization has granted you. Demo records and permitted projects are kept apart.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S09.returning` | Returning, local run | Resume analysis — A run made in this browser tab can be resumed. Kept in this browser tab only. It is lost on reload and is not a saved project result. | Resume this run → `G01-S02` |
| `G01-S09.reloaded` | After reload | Your local run was cleared by the reload — LOCAL-RUN-88b1fd41 existed only in the previous page load and cannot be resumed. Start again from the local sample. | Open the local sample → `G01-S02` |
| `G01-S09.first` | First use | Start with the local sample — No analysis has been run in this browser tab yet. The sample runs the Atlas cash-flow model on demo assumptions in your browser; nothing is sent or saved. | Open the local sample → `G01-S02` |
| `G01-S09.member` | Returning member | Continue in PRJ-014 — RUN-2291 — Your session is current and your last project is PRJ-014. Your access is checked again when you open the run. Local work in this tab is still listed below. | Open RUN-2291 → `G01-S08` |
| `G01-S09.expired` | Session expired | You are signed out — the demo still works — Nothing from the earlier session is shown. Local demo work in this tab is kept; check project access to sign in again. | Check project access → `G01-S04` |
| `G01-S09.offline` | Offline | You are offline — Pages of the demo already loaded keep working and local runs stay in this tab. Project access cannot be checked. | Resume this run → `G01-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Resume analysis | Shown when at least one run with origin "local session" exists in this tab; the most recent one is offered | rule · text · workspace-overview.tsx |
| Result (resume card) | Runway, first negative month and Dec 2028 closing cash of the run named on the card; for LOCAL-RUN-88b1fd41: 20 months, Sep 2028, −927,715 USD | summary · text + USD · run output |
| Unavailable here | A service view that has not been loaded; never displayed as 0 | status · text |
| Demo perspective | A fixed label per page that changes emphasis only; it is not a role, a sign-in or a permission | label · text · shell.tsx |
| Session-only | Work kept in this browser tab’s memory; lost on reload and never sent | status · text · browser |
| Returning member | A current session (HTTP 200) plus a remembered project link; the last authorized run is offered and re-checked on open | rule · text · access answer + address |

#### Keyboard and focus

- Tab order: skip link → header (logo, project context, search, notifications) → sidebar → breadcrumb → h1 → Start-here cards in order → run snapshots list.
- Each card has one primary action; Enter activates it and focus moves to the destination h1.
- The unavailable card has no button; its explanation is plain text in the reading order, not a disabled control.
- A beforeunload warning appears only when local work exists (existing behaviour).

#### Narrow widths (390 / 320)

- 390: cards stack; the resume card comes first; the sidebar becomes the drawer of G01-S14; observed: /home fits 390 px with no horizontal page overflow.
- 320: card rows stack label over value; long run IDs wrap.
- 200% zoom: as 390.
- Primary actions full width and 44 px tall.

#### Reuse

- /home — h1 "Home", WorkspaceOverview: h2 "Resume analysis" / "Start with the local sample", h2 "Open a permitted project", h2 "Attention and current access", "Available run snapshots" — Task-first layout, resume rule, the "unavailable service views, not zero counts" sentence, "Check project access" — A result line on the resume card; a returning-member state; an explicit after-reload state; the corrected role sentence
- PR #1143 (open) — replaces "the demo view selector above does not grant access" — The replacement sentence quoted on the card — Nothing new; see G01-S15
- B3Workspace LocalDraftCard — Local-only wording — Applied to the resume card

#### Notes

■ OBSERVED 10 Dec 2026: /home fits 390 px; it calls a static role label a selector. ◆ OPEN DRAFT PR #1143 corrects the sentence. ○ PROPOSED: result line, after-reload state. △ PROPOSED FIXTURE: returning member. Prototype link: "Resume this run" opens G01-S02, the only screen on this board that shows LOCAL-RUN-88b1fd41 (same 20 months / Sep 2028 / −927,715). The real target is G02-S09 (G02 board, "Atlas cash-flow & runway", /models/builder?model=MDL-0007&source=demo&run=LOCAL-RUN-88b1fd41), the run result screen G02 owns; a cross-board link cannot be drawn in this engine.

### G01-S10 · Find a workspace page

- **Route:** `/home (header search “Find a workspace page”, every workspace route)`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #100
- **Lede:** Find a workspace page by its name or by an everyday word for it, such as provider, supplier, vendor or data owner. This search covers pages only, never private model or run records.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S10.matched` | Matches | 3 pages found for "provider" — Provider proposals is listed first because the word is in its name. Dataset rights and Connector recovery match by an everyday word and say so. | Clear search |
| `G01-S10.nomatch` | No match | No matching pages. Try models, data or reviews. — Nothing matched a page name, its address or an everyday word for it. This search never looks inside private records, so "no match" says nothing about your data. | Clear search |
| `G01-S10.idle` | Empty field | Type to find a page — Search finds workspace pages, not private model or run records. | List all pages |
| `G01-S10.all` | All pages | 28 workspace pages — Every page you can reach from the workspace, with its section and address. Pages marked "Search" are not in the sidebar. | Clear search |
| `G01-S10.offline` | Offline | Page search works offline — The list of pages is part of the page itself. Opening a page that is not yet loaded needs a connection. | Open workspace home → `G01-S09` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Match rule | Every word typed must appear, ignoring case, in the page label, its address or its synonym list (at eace4cf7: label and address only) | rule · text · lib/m8/navigation.ts searchDestinations |
| Prototype filter | This board’s filter matches the typed phrase as one piece of text; the product rule above matches word by word | note · text · design board |
| Pages found | Count of rows that satisfy the match rule; announced as "N pages found" | count · integer · role status |
| Synonym list | Fixed words kept beside each destination; provider, supplier, vendor and data owner all belong to /data/provider-proposals | list · text · proposed field on NAV items |
| Synonym results (acceptance) | provider → Provider proposals, Dataset rights, Connector recovery (3 pages found); supplier → Provider proposals, Connector recovery (2); vendor → Provider proposals, Connector recovery (2); data owner → Provider proposals, Dataset rights (2); zzz → "No matching pages. Try models, data or reviews." Before the repair (observed 10 Dec 2026) the first four returned no match | test · text · this table’s synonym lists |
| Pages listed | 21 sidebar destinations + 7 nested pages added = 28 | count · integer · this table |
| Shown in | "Sidebar and search": a sidebar destination at eace4cf7. "Search": a real page at eace4cf7 that is not a sidebar destination, so it cannot be found today; this design adds it to search only | category · text · NAV + proposed search list |
| Section | The navigation group the page belongs to (8 groups, as in the sidebar) | category · text · lib/m8/navigation.ts |
| (matches: word) | Shown after a page name when it matched by a synonym, not by its name or address; part of the link’s accessible name | text · search result |
| Repaired targets | Connections: sidebar target changes from /data#reg to /data/connections (G01-S12). Evidence & privacy: the direct address /evidence must open the page (G01-S11). Neither repair changes the label | design record · text |

#### Keyboard and focus

- Tab reaches the search field after the project context link; typing opens the results panel below it.
- Results are a list of links: Tab moves through them in order; Enter opens one and clears the field.
- Escape with text in the field clears it and returns focus to the field (existing); a second Escape does nothing.
- The count is announced by role status after each change; the "matches: provider" hint is part of the link’s accessible name.
- Moving focus out of the search area closes the panel (existing blur rule).

#### Narrow widths (390 / 320)

- 390: the field takes the full header row under the logo; the results panel is full width and scrolls inside itself.
- 320: result rows show the label on one line and the address below; each row is 44 px tall.
- 200% zoom: as 390; the panel never covers the field.
- This board’s table scrolls sideways inside "Workspace pages".

#### Reuse

- shell.tsx — search input "Find a workspace page", results section "Page search results", status "{n} pages found" / "No matching pages. Try models, data or reviews.", help "Local page search · demo workspace" — Field, clear button, Escape-to-clear, blur-to-close, role status count, all copy — Synonym field, 7 nested pages, "matches: word" hint on synonym hits
- lib/m8/navigation.ts — NAV (21 destinations) and searchDestinations — Word-by-word AND rule — Rule extended to the synonym list; Connections href /data#reg → /data/connections; "Federations" labelled "Federation readiness · historical study"
- /data — "Inspect provider proposal fixture" link to /data/provider-proposals, h1 "Provider proposal review fixture" — The destination page — Reachability from search (G03 designs the page itself)

#### Notes

■ OBSERVED 10 Dec 2026: searching "provider" returned "No matching pages. Try models, data or reviews." although /data/provider-proposals exists; supplier, vendor and data owner were not typed in the audit and fail by the same source rule. ■ SOURCE: searchDestinations matches label + href only. ○ PROPOSED: synonyms, 7 nested pages ("Search" in the Shown in column), the Connections target /data/connections (route proposed; G01-S12) and the repaired /evidence direct open (G01-S11); the sidebar entry "Federations" is relabelled "Federation readiness · historical study" per the owner direction (decision recorded in meta). The 1440 frame shows the "provider" result; type in the field above to test the others. Provider proposals itself is designed on G03 (#100) and has no screen on this board, so its row has no Open action; search synonyms are an implementation child of #95.

### G01-S11 · Scoped evidence inspection

- **Route:** `/evidence`
- **Kind:** Reuse + new state
- **Issues:** #101 #95 #1095
- **Lede:** Inspect exact version metadata and capability boundaries. This workspace is a labelled local demo.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S11.repaired` | Opened from a link | Evidence & privacy — You opened this page from its address or a shared link. It is the same page the sidebar opens: Evidence & privacy is marked as the current page. | Back to Home → `G01-S09` |
| `G01-S11.missing` | Not found | Workspace page not found — No workspace page exists at this address (/evidence/unknown). This is not an access decision: nothing was refused, saved or changed. | Return to Home → `G01-S09` |
| `G01-S11.reload` | After reload | Evidence & privacy — The page reloaded at the same address. Anything you selected that is held in the address, such as ?dataset=, is kept; nothing else from before the reload is shown. | Back to Home → `G01-S09` |
| `G01-S11.menu` | From the menu | Evidence & privacy — Opened from "Evidence & privacy" in the workspace navigation. The page changed without reloading, so work kept in this tab is still there. | Back to Home → `G01-S09` |
| `G01-S11.fromrun` | From a selected run | Evidence & privacy for RUN-2291 — You arrived from run RUN-2291. The context bar keeps that run, its model version and its project, so you can return to exactly the same result. | Back to the selected run → `G01-S08` |
| `G01-S11.loading` | Loading | Loading Evidence & privacy… — The workspace header and navigation stay in place while the page content loads. Nothing from an earlier visit is shown as current. | Demo: show the loaded page |
| `G01-S11.failed` | Did not load | This page did not load — This is not a missing page and not an access decision. Retry loads the page again without leaving it; navigation and work held in this tab stay available. | Retry |
| `G01-S11.offline` | Offline | You are offline — This page needs a connection. Nothing from an earlier visit is shown as current. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Direct open | A full document request for the address with no earlier page in the tab (typed address, bookmark, shared link). Required: status 200, h1 "Scoped evidence inspection", sidebar item marked current; focus at the top, first Tab is the skip link. Observed 10 Dec 2026: 404 | test case · HTTP status + h1 · state G01-S11.repaired |
| Reload | A full document request for the address made from the page itself. Required: status 200, same page, ?dataset= kept. Not separately verified by the audit | test case · HTTP status + h1 · state G01-S11.reload |
| In-app navigation | Sidebar "Evidence & privacy" activated from /home: page changes without a full document request; local demo work kept; focus moves to main and the title is announced. Link present; opening not separately verified by the audit | test case · h1 + focus · state G01-S11.menu |
| Scoped recovery | Arriving from a selected run: the context bar keeps project, model version and run, and "Back to the selected run" returns to the same run after a new access check | test case · context bar + return · state G01-S11.fromrun |
| Sub-pages | /evidence/proof-profile, /evidence/experiment and /evidence/execution must pass direct, reload and in-app cases; /evidence/operation has no inbound link in source, so direct and reload only | test scope · text · (workspace)/evidence/** |
| Status 200 | The server answered that the page exists; 404 means it answered "not found" | HTTP status · integer · server |
| Marked current | The sidebar link carries aria-current="page" and the visible selected style | attribute · text · shell.tsx |
| Opened from | Where each evidence page is linked from in source; "Its address or a shared link" when no other page links to it | text · source links |

#### Keyboard and focus

- Direct open and reload: focus starts at the top; the first Tab stop is "Skip to workspace content", which moves focus into main.
- In-app navigation: focus moves to main content and the new page title is announced; the sidebar link shows aria-current="page".
- Not-found and did-not-load states move focus to their h1 (tabIndex −1) so the explanation is read first.
- While the page content loads, the shell stays interactive and a polite status reads "Loading Evidence & privacy"; focus is not moved until the content arrives.
- Retry keeps focus on the heading after each failed attempt and updates a polite status with the attempt count.
- Arriving from a run: "Back to the selected run" is the first control after the h1; activating it moves focus to the run’s h1.

#### Narrow widths (390 / 320)

- 390: the evidence pages table scrolls inside "Evidence pages"; the sidebar is the drawer of G01-S14 with "Evidence & privacy" marked current.
- 320: recovery links stack full width, 44 px tall.
- 200% zoom: as 390.
- The real page’s own tables already sit in focusable scroll regions.

#### Reuse

- /evidence — (workspace)/evidence/page.tsx, title "Evidence & privacy — GeFi", h1 "Scoped evidence inspection", buttons "Open recorded proof capability", "Inspect experiment evidence" — The whole page as built, including its closed reference example (not repeated here) — A routing fix so the direct address and reload return the page; a scoped return to a selected run
- Sub-pages: h1 "Proof capability", "Experiment evidence inspection", "Paper execution evidence", "Selected operation evidence" — Headings and lede sentences quoted in the table — Nothing; listed so the routing check covers them
- (workspace)/not-found.tsx + MissingWorkspaceObject — "Workspace page not found", "Return to Home", "Browse the model registry", "Check current project access" — Not-found page inside the shell, focus on the heading — Used only for addresses that truly do not exist
- (workspace)/error.tsx (merged #1095) — "This page did not load", "You are offline" — Retry in place, attempt count in a polite status — Named as the failure state for /evidence
- B2Trust / B5Data evidence boards — Evidence content design — Not redrawn here

#### Notes

■ OBSERVED 10 Dec 2026: direct browser open of /evidence returned 404 despite the sidebar link and an existing Next page (the defect this screen repairs; shown in no held frame). Reload and in-app navigation were not verified separately; the audit asks for external open, reload, menu navigation and scoped recovery to be tested independently, so each is its own state (repaired = direct open, reload, menu, fromrun) and its own row in Exact definitions. ■ SOURCE: h1, lede and sub-page headings are the real pages’; /evidence/operation has no inbound link in source. The page’s closed "Original static M8 reference example" (capability matrix, evidence record) is reused unchanged and not drawn on this board. Implementation child for the routing fix: #101 with #95; cause of the 404 still to be found. ◆ MERGED #1095: error boundary and loading states. △ PROPOSED FIXTURE: arrival from RUN-2291.

### G01-S12 · Connections

- **Route:** `/data/connections (proposed; replaces sidebar target /data#reg)`
- **Kind:** New screen
- **Issues:** #95 #96 #100
- **Lede:** Every data connection in this workspace, its health and what you can do next. Datasets provided as file snapshots need no connection.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S12.list` | Connections listed | 4 connections · 2 healthy · 2 need attention — Demo records. Live connection status is not connected yet, so the health shown here is not a current reading. | CN-07 details |
| `G01-S12.unavailable` | Service unavailable | The connection list is unavailable — The service did not answer. This is different from "no connections": the count is unknown, so none is shown. | Retry |
| `G01-S12.loading` | Loading | Loading connections… — Connection health is being read. No count and no health is shown until the answer arrives; the dataset table below does not depend on it. | Demo: show the list |
| `G01-S12.empty` | No connections | No connections yet — This workspace has no connection. Datasets that are file snapshots do not need one. | Show the list |
| `G01-S12.expired` | Credential expired | CN-07 credential expired — Ask the custodian to re-authorise. Nothing is shown from cache. Runs that need DS-0108 wait; other datasets are unaffected. | Show the list |
| `G01-S12.unreachable` | Connection offline | CN-11 (Meridian) unreachable — Last success 30 Nov, 09:12. Runs using DS-0115 are paused. It stays in the list with its last known time. | Show the list |
| `G01-S12.denied` | Not permitted | You cannot see connections in this project — Connection details in this project are limited to its data custodians. Dataset names and rights stay visible on the Datasets page. | Check project access → `G01-S06` |
| `G01-S12.offline` | Offline | You are offline — Connection health cannot be read. The last list is not shown as current. | Retry |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Connections listed | Number of connection records in the list: CN-04, CN-07, the unnumbered Lakeside connection and CN-11 = 4 | count · integer · connections read (proposed contract; demo records today) |
| Healthy | Connections the record marks healthy: CN-04 and the Lakeside connection = 2 | count · integer |
| Need attention | Connections that are stale, expired or offline: CN-07 and CN-11 = 2; Healthy + Need attention = 2 + 2 = 4 | count · integer |
| Stale | The newest data received is older than the dataset’s expected update interval; the example states 52 hours | status + hours · integer |
| Last successful check | Time of the latest check that succeeded, in the time zone stated by the source record | date-time · as recorded |
| Live status | Whether health comes from a running service. "Unavailable (not connected)" today: the values are illustrative | status · text |
| None: file snapshot | The dataset version was provided as a file; no connection exists or is needed. Not a zero count and not a fault | status · text · data module |
| Where it runs | Local: the connector runs in the data owner’s environment. Hosted: it runs on GeFi’s side. "Not recorded" when the record does not say | category · text · connection record |
| Used by dataset | Dataset name, ID and version that reads through the connection | identifier · text · data module |
| Offline | The latest check failed; the row keeps the time of the last successful check | status + date-time · connection record |
| Rights recorded | Permitted use recorded for the dataset version: "Internal analysis" for SNP-0031; "Unknown" for SNP-0029 means none is recorded | category · text · /data/rights |
| Unavailable vs none | Unavailable: the service did not answer, the count is unknown and no number is shown. No connections: the service answered with an empty list (0) | status · text |

#### Keyboard and focus

- Sidebar "Connections" is a normal link; on arrival focus moves to main and the page title "Connections" is announced.
- Tab order: h1 → summary tiles → "Connections" table region (focusable, arrow keys scroll) → the recovery walkthrough link in the CN-07 row (the other "Next step" cells are plain text) → dataset table region → state action → onward actions.
- Loading is announced by a polite status "Loading connections"; when the list arrives the status reads "4 connections, 2 need attention" and focus does not move. "The connection list is unavailable" is a role alert and receives focus.
- Escape has no effect: the page has no overlay or disclosure.
- No disclosure has to be opened to reach any connection row.
- If the address still arrives as /data#reg (old bookmarks), the Datasets page opens the reference disclosure, scrolls to "Register a dataset" and moves focus to that heading.
- Retry keeps focus on itself and announces the outcome through role status.

#### Narrow widths (390 / 320)

- 390: tiles two per row; the connections table scrolls inside the region "Connections"; observed fault applied at 390 px as well as desktop.
- 320: tiles one per row; the "Next step" cell wraps inside the table region and the CN-07 walkthrough link keeps a 44 px tap height.
- 200% zoom: as 390.
- Health is written in words, not shown by colour alone.

#### Reuse

- /data — h1 "Dataset inputs"; inside the closed "Original static M8 reference example" disclosure: h2 "Data", disabled "Connections 2", table "Datasets" with a Connection column, section id="reg" "Register a dataset · step 1 of 4: where does the data stay?", data states "Connection offline — CN-11 (Meridian) unreachable", "Credential expired — CN-07 token expired" — The connection records, health wording and the two failure tiles, lifted out of the closed disclosure — A page of its own with a visible list, a real h1 and per-row next step; the sidebar "Connections" target changes from /data#reg to this page
- /data/connector-recovery — h1 "Connector recovery fixture" — The recovery walkthrough, linked from CN-07 — Nothing: linked, not redrawn (G03 owns it)
- /data/rights — h1 "Dataset rights preview" — Where unknown rights are resolved — Linked from the SNP-0029 row
- B5Data ScrollableLedger, RecoveryPanel — Ledger and recovery layouts — Applied to connections

#### Notes

■ OBSERVED 10 Dec 2026: "Connections" leads to /data#reg, a registration example inside a closed details element, on desktop and 390 px. ■ SOURCE: navigation.ts key "conn" href "/data#reg". ○ PROPOSED: this page and the old-bookmark fallback. Records are the reference example’s: its dataset table shows four connection cells (CN-04 local healthy, CN-07 hosted stale 52 h, an unnumbered local healthy connection for DS-0111, and DS-0115 offline, named CN-11 in the example’s own failure tile), while its disabled button reads "Connections 2"; the count here is derived from the rows and nothing is added that the example does not state. The connector capability list in the example is not carried over. Implementation child for a connections read: #100 (registration/write contract #85). The PRJ-014 dataset table stays in every state on purpose: it does not depend on connection health.

### G01-S13 · Authorized workspace

- **Route:** `/workspace/access (header shared by /workspace, /workspace/access, /workspace/models)`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #61
- **Lede:** Authorized service page · project, model, run and review identities below come from the owner API. The demo perspective and navigation context above grant no access.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S13.signedout` | Signed out | You are signed out — The workspace navigation and page search stay available. Pages that need a session say so in their own content. | Sign in through your organization → `G01-S05` |
| `G01-S13.signedin` | Signed in | Signed in as Ana Ribeiro — Project Northwind Analytics (demo) / Atlas Runway Plan is selected. The navigation context grants no access: each page checks your access again. | See project access → `G01-S06` |
| `G01-S13.expired` | Session expired | Your session has ended — You are signed out and no project is selected. The navigation and page search still work. | Sign in through your organization → `G01-S05` |
| `G01-S13.offline` | Offline | You are offline — Your session cannot be checked while offline, so it is not shown as current. | Check access again → `G01-S04` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Service pages | The three pages under the (services) layout that read the owner API: /workspace, /workspace/access, /workspace/models | list · text · src/app/(services) |
| GeFi (logo) | Link to /home, accessible name "Workspace home" | link · text · shell.tsx |
| Project | The project chosen in the address and confirmed by the access check; "No project selected" otherwise. In the demo it is the demo project and says "(demo)" | text · header |
| You | Display name when the owner API supplies an approved one; otherwise the user ID exactly as returned; "Signed out" on HTTP 401; "Offline" is added when the browser reports no connection | text · access answer |
| Navigation groups | 8 groups holding 21 destinations, as in lib/m8/navigation.ts: 2 + 2 + 3 + 1 + 1 + 3 + 6 + 3 = 21 | count · integer · NAV |
| Current page | "Projects" is marked current (aria-current="page") on all three service pages | attribute · text · shell.tsx |

#### Keyboard and focus

- Tab order is identical on every workspace and service page: skip link → logo → project context → search → notifications → identity → sidebar → breadcrumb → page content.
- "Skip to workspace content" is the first stop and moves focus into main.
- The sidebar item for the current page has aria-current="page" ("Projects" on all three service pages).
- The identity text is not a control; it is read as "Signed out" or the name.
- A session change or going offline updates the header once through a polite status; focus does not move.

#### Narrow widths (390 / 320)

- 390: header shows logo, project context (wraps to a second line) and search; the sidebar becomes the "Workspace navigation" drawer (G01-S14).
- 320: the logo may shrink and wrap (PR #1111 fixes the 68 px overflow at 400% zoom); search takes a full row.
- 200% zoom: same as 390; nothing is clipped.
- All header controls 44 px tall on touch layouts.

#### Reuse

- components/nav.tsx, used by (services)/layout.tsx — at eace4cf7 (observed 10 Dec 2026) a six-link bar: Home, "M8 workspace", Models, "Calculation lookup", "Federation readiness", Privacy; no project context, no search, no identity, no sidebar, no link to Datasets or Reviews — Nothing kept in the header; every destination stays reachable — Replaced by the workspace shell header on the three service pages
- Item by item, today → designed: Logo "GeFi" → / becomes "GeFi" → /home ("Workspace home"); "M8 workspace" → /home is removed and the words appear nowhere; Project context none → "No project selected" / project name; Search none → "Find a workspace page"; Navigation 6 links → the 8-group sidebar; "Calculation lookup" → /workspace moves to search and Projects (page keeps h1 "Model workspace"); "Federation readiness" leaves the header and is one entry "Federation readiness · historical study" in the collapsed "Advanced operations" group, linked from no access, project, model or run page; Privacy moves to the footer line "Leave the demo for the public site" and the public Privacy page; Identity none → "Signed out" / name or user ID — Design record — Every change listed here is visible in this screen’s tiles and navigation table
- components/m8/shell.tsx — Shell with serviceScope: logo "Demo workspace home", project context link, "Find a workspace page", "Workspace navigation", scope line "Authorized service page · project, model, run and review identities below come from the owner API. The demo perspective and navigation context above grant no access." — The whole shell, already written for service scope; the scope line is the lede here — Use on the three service pages; signed-out wording for project and identity
- navigation.ts — "Projects" → /workspace/access — Sidebar entry that already points at the access page — Marked current on the three service pages

#### Notes

■ OBSERVED 10 Dec 2026: /workspace/access drops workspace navigation and shows "M8 workspace" (the item-by-item comparison is in the reuse record, not in the held frame). ■ SOURCE: nav.tsx and (services)/layout.tsx. ○ PROPOSED: shared shell with serviceScope; the tiles show the header items and the table shows the navigation as users see them. "Federation readiness" leaves the header and its sidebar entry is labelled a historical study per the owner direction of 10 Dec (decision in meta). △ PROPOSED FIXTURE: signed-in header. Open decision: shell reuse versus a separate header with the same content. Implementation child: #95 (shell) with #96 (shared components).

### G01-S14 · Workspace navigation

- **Route:** `/home at 390 px (drawer on every workspace and service page)`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #1111
- **Lede:** All workspace pages, grouped. Choose a page, or close the navigation to return to where you were.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S14.open` | Open | Workspace navigation — 21 pages in 8 groups. Home is the current page. The page behind stays where it was until you close the navigation or choose a page. | Close navigation |
| `G01-S14.advanced` | Advanced group open | Advanced operations — Three more pages: Federation readiness · historical study, Deployments and Monitoring. The group opens by itself only when one of its pages is current. | Close navigation |
| `G01-S14.closed` | Closed | Navigation closed — You are back on Home where you left it. Open "Workspace navigation" at the top of the page to see all pages again. | Open navigation |
| `G01-S14.reduced` | Reduced motion | Workspace navigation — With "reduce motion" on, the navigation appears and disappears without sliding. Everything else works the same. | Close navigation |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Destinations | 2 + 2 + 3 + 1 + 1 + 3 + 6 + 3 = 21 links in 8 groups; 18 visible with "Advanced operations" collapsed (21 − 3) | count · integer · lib/m8/navigation.ts NAV |
| Shown | Open: the group’s links are listed. Collapsed: "Advanced operations" is a disclosure that holds 3 links. Expanded: the disclosure is open | status · text · shell.tsx details |
| Focus trap | While the drawer is open, Tab and Shift+Tab move only among controls inside it | behaviour · WAI-ARIA dialog (modal) pattern |
| Focus return | On close, focus goes to the control that opened the drawer; after choosing a link, to the new page’s main content | behaviour |
| Inert | Content behind the drawer cannot be focused, clicked or read by assistive technology while it is open | behaviour · inert attribute or native dialog |
| Breakpoint | The width below which the sidebar is replaced by the button; taken from the existing stylesheet, not changed here | px · m8.css |
| Behaviour today (eace4cf7) | The button expands the navigation in the page. Escape closes it and returns focus to the button, but focus is not moved into the navigation on open and Tab continues into the page behind | design record · shell.tsx |

#### Keyboard and focus

- Step 1 — Enter or Space (or tap) on "Workspace navigation": the drawer opens over the page and the page behind becomes inert; announced: button expanded, "Workspace navigation, dialog".
- Step 2 — focus moves to "Close navigation"; the current page link is next; announced "Close navigation, button".
- Step 3 — Tab and Shift+Tab cycle inside the drawer only (close button → links → last link → close button); they never reach the page behind; the current page reads "current page".
- Step 4 — Enter on a link navigates, closes the drawer and moves focus to the new page’s main content; the title is announced.
- Step 5 — Escape (from anywhere inside, including inside "Advanced operations"), the close button or a tap outside closes the drawer and returns focus to "Workspace navigation"; announced: button collapsed.
- Step 6 — rotating or widening past the breakpoint while open turns the drawer into the normal sidebar, removes the inert state and keeps focus on the same link.
- Screen-reader validation of this pattern is still required; it has not been tested.

#### Narrow widths (390 / 320)

- 390: drawer is 86% of the width, full height, scrolls inside itself; every link is 44 px tall.
- 320: drawer is full width; the close button stays pinned at the top.
- 200% zoom on desktop (640 CSS px): the same drawer appears; verified layout pending PR #1111’s check.
- Group headings 12 px minimum; link text 14 px.

#### Reuse

- shell.tsx — button "Workspace navigation" (aria-expanded, aria-controls), nav aria-label "Workspace navigation", Escape closes and focuses the button, details "Advanced operations" — Button, labels, group order, Escape and focus return — Move focus in on open, trap Tab, make the page behind inert, add a close button and tap-outside
- navigation.ts NAV — All 21 destinations and 8 groups in order — "Connections" target changes (G01-S12); "Federations" is relabelled "Federation readiness · historical study" (owner direction; decision in meta)
- PR #1111 (open) — zoom, focus-order and long-label checks on 23 workspace routes — Tab-walk assertions: skip link first, document order, visible focus, not obscured — A drawer open/close walk added to the same check

#### Notes

■ OBSERVED 10 Dec 2026: /home and /explore/models fit 390 px with no horizontal overflow; at 390 × 844 Home exposes a collapsed navigation button and the menu opened correctly. ■ SOURCE: current toggle behaviour in shell.tsx (focus not moved in, Tab escapes; see Exact definitions). ◆ OPEN DRAFT PR #1111: zoom and focus-order checks. ○ PROPOSED: modal drawer with trap and return (step-by-step focus walk in Keyboard and focus). Screen reader paths, physical devices and a 200% zoom sweep were not verified and need additional validation. Implementation child: #96.

### G01-S15 · Demo perspective: Model builder

- **Route:** `/home (header label, “scope details” at 390 px, and the “Open a permitted project” card)`
- **Kind:** Reuse + new state
- **Issues:** #95 #1143
- **Lede:** A demo perspective only changes page emphasis; it does not sign you in or grant access. Your workspace role comes from your organization and is shown exactly as returned.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S15.demo` | Demo perspective | Demo perspective: Model builder — A fixed label for this page. It changes which parts of the page are emphasised. It is not a role, it cannot be changed here, and it grants nothing. | Back to Home → `G01-S09` |
| `G01-S15.unknown` | Role unavailable | Role not available — The access service did not answer, so no workspace role is shown. The demo perspective is not used in its place. | Check access again → `G01-S04` |
| `G01-S15.session` | Signed-in role | Your workspace role: Owner — Read from the access answer for this session. This does not specify a project role, a permission list or authority to change access; each page checks what you may do. | See project access → `G01-S06` |
| `G01-S15.several` | Several roles | Your workspace roles: Owner, Reviewer — All returned roles are listed in the order returned. There is no active role to pick. | See project access → `G01-S06` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Demo perspective | One of the fixed labels a demo page passes to the shell (default "Model builder"; "Risk reviewer" on /evidence, "Data custodian" on /data); descriptive only | label · text · shell.tsx role prop, (workspace)/evidence and /data page.tsx |
| Workspace role | Each entry of the roles array in the access answer, shown as returned; "Not signed in" without a session, "Not available" when the access service did not answer | text · list · GET /api/workspace/access |
| Demo persona | The fictional person the demo is told from: Ana Ribeiro, workspace owner | label · text · fixture |
| Signed in as | Display name when an approved one is returned; otherwise the user ID as returned | text · access answer |
| Selector | A control that changes a value. None exists for role or view; the word is removed from all copy | term · text |
| Wording record | Home card today: "…the demo view selector above does not grant access." → "A demo perspective, such as “Model builder”, only changes page emphasis; it does not sign you in or grant access." (no selector exists; the label is fixed per page). Header 1440 px: "Demo perspective: Model builder" unchanged. Header 390 px: hidden today (hide-sm) → the same sentence inside "scope details". Avatar "AR" with no accessible name → image named "Demo persona: Ana Ribeiro". /workspace/access "Returned workspace roles" → "Your workspace role: Owner (as returned)" + the limitation sentence. No dropdown, switch or menu for role anywhere until a real role change exists | design record · text |

#### Keyboard and focus

- The demo perspective label is static text: it is not in the tab order and is read in sequence by a screen reader.
- The avatar is exposed as an image named "Demo persona: Ana Ribeiro"; it is not focusable.
- At 390 px "scope details" is a disclosure (summary element): Enter or Space opens it; the sentence is inside.
- Nothing on this screen has a hover-only explanation; the tooltip text is repeated in visible copy on Home.

#### Narrow widths (390 / 320)

- 390: the header label is hidden; the same sentence is in "scope details" directly under the header.
- 320: tiles one per row; the perspectives table scrolls inside its named region; in the product the sentence wraps normally.
- 200% zoom: as 390.
- No text below 12 px.

#### Reuse

- workspace-overview.tsx — h2 "Open a permitted project", sentence "…the demo view selector above does not grant access." (observed 10 Dec 2026: the page has no such selector, and on phones the label is hidden) — The card and its action "Check project access" — The corrected sentence (PR #1143, open)
- shell.tsx — "Demo perspective: {role}", title "Demo page perspective; it does not sign you in or grant access", avatar "AR" — Label text and tooltip — Named demo persona; the sentence available at 390 px
- /onboarding — "Your demo view is Model builder. It only changes layout emphasis; it does not sign you in or grant permissions." — The matching explanation — Same wording family across Home, header and onboarding
- workspace-access-panel.tsx — "Returned workspace roles", "These workspace roles and project IDs do not specify a project role, permission list or authority to change access." — The honest limitation sentence — Plain label "Your workspace role"

#### Notes

■ OBSERVED 10 Dec 2026: /home calls a static role label a selector (wording record in Exact definitions). ◆ OPEN DRAFT PR #1143: corrected sentence and named demo persona (not merged). ○ PROPOSED: signed-in wording and the sentence at 390 px. △ PROPOSED FIXTURE: returned roles "Member", "Reviewer".

### G01-S16 · Workspace setup

- **Route:** `/onboarding`
- **Kind:** Reuse + new state
- **Issues:** #95 #96 #61 #1095
- **Lede:** Every way access can be missing, what it means and what to do next.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G01-S16.reference` | All situations | Each access problem has its own message and next step — Thirteen situations, each with its own message and next step. "No organization" appears once organization sign-in is available. "Invitation expired" and "Missing profile" are shown as "No membership" until the access service reports them. | Organization entry → `G01-S04` |
| `G01-S16.unavailable` | Persisted setup unavailable | Persisted project creation unavailable — Creating an organization or project is not available yet. Opening the Atlas demo does not create a real project or grant access. | Open the demo workspace → `G01-S09` |
| `G01-S16.undistinguished` | Cause not returned | The service does not say why — For now the access answer cannot tell "missing profile" or "invitation expired" from "no membership". Until it can, the page shows the no-membership message and does not guess a cause. | See the no-membership message → `G01-S04` |
| `G01-S16.restored` | Context restored | Back to Atlas Runway Plan — Authorized models — After sign-in you are returned to the address you asked for: project PRJ-014, model version MDL-0007 v1.3. Access was checked again before anything was shown. | Open authorized models → `G01-S07` |
| `G01-S16.offline` | Offline | You are offline — This reference page is static and stays readable. The linked pages need a connection for their checks. | Show the reference |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| States listed | 13 rows; 10 distinguishable with current answers, 1 (no organization) needs organization sign-in (#61), 2 (invitation expired, missing profile) need new owner-API answers: 10 + 1 + 2 = 13 | count · integer · this table |
| Caused by | The exact service answer or browser condition that selects the state; a state is never inferred from a guess | rule · text |
| Access decision | Only 401 and 403 answers are access decisions. Not found, unavailable, offline and page-missing are explicitly not | definition · text · missing-workspace-object.tsx wording |
| Return address | The GeFi address requested before sign-in, restored afterwards and re-checked | address · path + query |

#### Keyboard and focus

- The table is a labelled, focusable scroll region; row actions are buttons named with the state, for example "Open: No membership"; the two rows that wait on the service (Invitation expired, Missing profile) have no button and are read as plain text.
- Tab order follows rows top to bottom; Enter opens the linked screen and focus moves to its h1.
- Back returns here with focus on the h1.
- Each linked state uses role alert for refusals and failures and role status for pending or informational messages.

#### Narrow widths (390 / 320)

- 390: the table scrolls inside "Access states and their recoveries"; the first column stays readable without being pinned.
- 320: in the product each state is a stacked tile (as on the real onboarding page), not a table row.
- 200% zoom: as 390.
- Row actions 44 px tall.

#### Reuse

- /onboarding — h1 "Workspace setup", StatePanel "Persisted project creation unavailable", section "Context and access states — each has its own recovery" with tiles Missing profile, No organization, Project not found, No access, Invitation expired, Service unavailable, Context restored, "Sign in / account screens" — All eight tiles and their wording as the starting set — Each state bound to the answer that causes it and to the page where it appears; five further states from the real access and registry readers
- /home — details "First-use route map and recovery guidance": "The current grant API does not return these distinct causes, so no diagnosis is inferred." — The honest limitation — Made a visible state ("Cause not returned")
- workspace-access-panel.tsx, project-model-registry.ts FAILURE_MESSAGES, service-recovery.ts (merged #1095), missing-object.ts — Every quoted sentence — One table that shows them side by side
- B3Workspace RecoveryPanel — Recovery layout — Used for each state

#### Notes

■ SOURCE: all quoted messages exist at eace4cf7. ◆ MERGED #1095: session-ended, offline and unavailable recovery. ○ PROPOSED: binding of states to answers; two states wait on owner-API answers. △ PROPOSED FIXTURE: context restored. Signed-in tenant paths need additional validation. Original 47 Data Providers/portfolio (a navigation-only capture showing "Data Provider Not Found" and Go Back) evidences intent only: its decision asks for recovery when no provider identity or access exists, answered by the separate No membership, Missing profile and No projects granted rows instead of one generic not-found (the provider collection itself is G03). Original 21 Investor/profile asks that project identity be verified on return: the Context restored state. Implementation child for distinct causes: #95 with #61.

## Dependencies

- Identity provider integration (#61): the organization sign-in hand-off on G01-S05 needs a verified identity provider behind the fail-closed gate; until then the entry action explains the hand-off and never signs anyone in.
- GET /api/workspace/access (exists at eace4cf7): returns userId, organizationId, roles and projectIds only. Approved display names for people, organizations and projects need a new owner-API field; until then identifiers are shown as returned.
- The access API answers 401, 403 or a ready body with zero projects. Separate causes for missing profile, no organization, expired invitation and revoked grant (G01-S06, G01-S16) need distinct response codes from the owner API; without them the design shows the general message and does not guess.
- Project model registry and cash-run readers (/workspace/models, /reviews/cash; #82) for the model version and run lists on G01-S07 and G01-S08. A run parameter on /workspace/models is proposed, not present at eace4cf7.
- Contact delivery service for /contact: a delivery acknowledgement with a reference is required before any "received" state may be shown (G01-S03).
- Merged PR #1095 (workspace loading, error boundary, inline 401/403/409/429/503 recovery) supplies the offline and unavailable patterns reused on every workspace screen here.
- Draft PR #1143 (demo-perspective wording and named demo persona), draft PR #1140 (home links the two published guides) and draft PR #1111 (real 200% and 400% zoom, focus-order and long-label checks) carry three of the repairs shown here; all three are open drafts, not merged. The board assumes their wording; their checks ran on local builds only.
- A hosting/routing fix for /evidence: the Next page exists, so the direct-open 404 is a deployment or routing fault whose cause was not established by the audit. Implementation child under #101 (route owner) with the shell owner #95.
- Implementation children when the design is accepted but the service action is unavailable: organization sign-in under #61; project, display-name and distinct-cause access answers under #95; retained run link (run parameter) under #82; contact delivery acknowledgement under #328; connections read under #100; search synonyms, service-page shell and drawer focus under #95 / #96.
- Connections list (G01-S12) needs a connections read contract from the data owner API (#100); until it exists the page shows the labelled demo records and says the live list is unavailable.

## Unresolved decisions

- Which organization sign-in methods GeFi supports first (single sign-on found by work e-mail as drawn, the provider direction recorded in #61 comments, or also an invitation e-mail link). Decided by the GeFi product owner with engineering (#61). Blocks G01-S05 beyond the explanatory state.
- Whether the service pages (/workspace, /workspace/access, /workspace/models) move inside the shared workspace shell or keep a separate header with the same navigation. Decided by the web workspace owner (#95). Blocks the final markup of G01-S13; the visible result is the same either way.
- Where "Connections" lives: a new /data/connections page (proposed here) or an always-open section of /data. Decided by the data module owner (#100). Blocks the route string on G01-S12 only.
- Whether workspace search may also list nested pages (provider proposals, dataset rights, connector recovery) or only the sidebar destinations. Decided by the web workspace owner (#95). Blocks the 7 added rows on G01-S10; the synonym rule does not depend on it.
- Whether a returned run link may carry a browser-local run ID across reload. Current behaviour: local runs are lost on reload. Decided by the modelling owner (#97); G02 owns the result design.
- Who receives an access request made from "No membership" (organization administrator or project owner) and through which channel. Decided by the GeFi product owner; until decided the screen names the person to ask and sends nothing.
- Whether /federations stays in workspace navigation. Owner direction (10 Dec): federation is only one optional data-sharing method (G03) or a labelled historical study. Shown here: removed from the service header and labelled "Federation readiness · historical study" inside the collapsed "Advanced operations" group; alternative: leave navigation entirely and be reached only from the sharing-method choice in G03. Decided by the GeFi product owner. Blocks one label on G01-S10, G01-S13 and G01-S14; no access, model, run or report screen depends on it.
- Whether a browser-local calculation may be carried from the public site or demo into an authorized project, and with what explicit confirmation. Not designed here: local runs stay in the tab (G01-S02, G01-S08.local). Decided by the modelling owner (#82, #97); G02 owns the result design.
- Personal profile and settings, a persisted attention list and a notification inbox are absent from the page tree and are not designed on this board; Home shows them as unavailable, never as zero (G01-S09). Decided by the web workspace owner (#95) once the owner API can supply them.
- Sidebar "Monitoring" opens a fixture section (/deployments#h-slo), the same kind of anchor fault as Connections. Whether it gets its own page or a functional label is decided by the deployments owner (#105) in G05; this board leaves the target unchanged.
- Response time and a direct contact address for access requests are unpublished facts on /contact. Decided by the GeFi product owner; until published G01-S03 promises no reply time.
- Verification still owed (not a design choice): quoted source strings were spot-checked only (21 navigation destinations, CN-04 / CN-07 / CN-11 strings in data/page.tsx, the /evidence and sub-page headings, the demo perspective labels); the remaining quoted headings and messages must be re-checked against eace4cf7 by the web workspace owner (#95) before implementation children are opened. Screen-reader behaviour, 200% zoom and every signed-in tenant path on this board are specified but untested (#96, #1111). Blocks acceptance sign-off, not the layout.
- Cross-board link: "Resume this run" on Home (G01-S09) belongs on G02-S09 "Atlas cash-flow & runway" (/models/builder?…&run=LOCAL-RUN-88b1fd41), the run result screen G02 owns; this board can only link within itself, so the prototype opens G01-S02, which shows the same LOCAL-RUN-88b1fd41 result. Canvas owner to link the boards when cross-board links exist; nothing else is blocked.

## Acceptance evidence

- Signed-out visitor on / at 1440 and 390 px: "Try the runway example", "Open the demo workspace" and "Request access" are each one activation away, and neither published guide row says "In preparation" (G01-S01).
- Public calculator at 3% growth: the result reads 20 months runway, first shortfall Sep 2028 (−179,205), Dec 2028 closing cash −927,715, labelled "Calculated in this tab · not saved" (G01-S02).
- /workspace/access with no session (401): the page shows an entry action "Sign in through your organization", keeps the workspace navigation, and the words "M8 workspace" appear nowhere in the header (G01-S04, G01-S13).
- /workspace/access with a session and project PRJ-014 granted: the status reads "Active project PRJ-014", and "Inspect project model versions" opens /workspace/models?project=PRJ-014 (G01-S06 → G01-S07).
- Session with access but zero projects: the project picker is disabled, the message says there are no authorized projects and names who to ask; no project count of 0 is shown as a result (G01-S06.noprojects).
- Grant for PRJ-014 removed while the page is open, then "Check access again": the next-action links disappear, the message says the previous project is no longer available, focus moves to the project picker (G01-S06.revoked).
- Browser offline on any workspace screen: the heading reads "You are offline", the typed context stays on the page, Retry stays on the page, and no cached private record is shown as current (S04, S06, S07, S08 offline states).
- Audit acceptance test for G01: (a) an entitled user returns to the intended project — after sign-in the address /workspace/access?project=PRJ-014 (or the run address) is restored and re-checked (G01-S05.back, G01-S06.ready, G01-S16.restored); (b) a signed-out or revoked user receives the correct next step — 401 shows "Sign in through your organization", 403 shows the administrator sentence and "Request access", a removed grant shows "Choose another project" (G01-S04.signedout, G01-S04.nomember, G01-S06.revoked, G01-S08.revoked); (c) a copied link and mobile keyboard activation reach the same visible heading — /evidence typed in a new tab and "Evidence & privacy" activated with Enter from the 390 px drawer both show the h1 "Scoped evidence inspection" (G01-S11, G01-S14).
- /evidence opened three ways, tested separately: a typed address and a reload each return status 200; the sidebar link from /home changes the page without a full document request. All three show the h1 "Scoped evidence inspection" with the sidebar item marked current (G01-S11).
- Sidebar "Connections" opens a page whose h1 is "Connections" with the connection list (4 rows in the demo records: 2 healthy, 2 need attention) visible without opening any disclosure, at 1440 and 390 px (G01-S12).
- Contact form: with no contact service configured the form shows "The contact form isn’t connected yet, so your request wasn’t forwarded." and keeps the entries; "Request accepted by the contact service." appears only with a 2xx answer, with its reference when one is returned (G01-S03).
- No screen on this board other than the labelled "Federation readiness · historical study" navigation entry mentions federation or FZKML, and no access, project, model or run state requires it (G01-S10, G01-S13, G01-S14).
- Typing provider, supplier, vendor or data owner in "Find a workspace page" each lists "Provider proposals — /data/provider-proposals"; the status line announces the count (G01-S10).
- At 390 px: activating "Workspace navigation" opens the drawer, focus moves to its first control ("Close navigation", followed by the links), Tab stays inside it, Escape closes it and returns focus to the button (G01-S14).
- On /home no sentence mentions a "selector"; the header reads "Demo perspective: Model builder" at 1440 px and the same sentence is reachable at 390 px inside "scope details" (G01-S15).
- node check: runway model with opening cash 5,400,000, revenue 180,000, margin 72%, opex 400,000 growing 1% reproduces +1,196,313 (6%), −927,715 (3%) and −1,446,713 (2%).
