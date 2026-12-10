# G06 · Regulator and reviewer workflow

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G06`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Governance · independent review). Held commercial functions appear only as decision panels.

**Issues:** #98 #104 #109 #112 #83 #85 #95 #96 #100 #101 #103 #108 #94 #1085

## Journey

1. Enter with your review role — `G06-S01`
2. Open the audit queue — `G06-S02`
3. Start and assign an audit — `G06-S03`
4. Inspect the model audit — `G06-S04`
5. Request and receive evidence — `G06-S06`
6. Triage the issue — `G06-S07`
7. Resolve and close independently — `G06-S08`
8. Check the standard version — `G06-S09`
9. Send a permitted message — `G06-S10`
10. Confirm in the activity record — `G06-S12`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G06-S01 | `/governance` | Reuse + new state | Governance | 7 |
| G06-S02 | `/governance/audits (proposed)` | New screen | Audit queue | 10 |
| G06-S03 | `/governance/audits/new (proposed)` | New screen | Start or assign an audit | 9 |
| G06-S04 | `/governance/audits/AUD-0061 (proposed) → reads /reviews/record (review ID entered in its form; no deep link exists)` | Reuse + new state | Model audit AUD-0061 · Cash-flow runway, downside run | 8 |
| G06-S05 | `/governance/audits/AUD-0062 (proposed) · reads /data/rights` | Reuse + new state | Dataset audit AUD-0062 · Bank statement | 7 |
| G06-S06 | `/governance/audits/AUD-0062/evidence (proposed)` | New screen | Evidence requests and replies | 13 |
| G06-S07 | `/governance/issues (proposed)` | New screen | Issues | 11 |
| G06-S08 | `/governance/issues/ISS-0032 (proposed) → /reviews/record “Act on this review”` | Reuse + new state | Resolve and close ISS-0032 | 9 |
| G06-S09 | `/governance#std → /governance/standards (proposed)` | Reuse + new state | Standards and policy catalogue | 7 |
| G06-S10 | `/governance/communications (proposed)` | New screen | Case communications | 10 |
| G06-S11 | `/admin (section “Current authorized access · read only”) → /governance/roles (proposed)` | Reuse + new state | Review roles and what each can do | 8 |
| G06-S12 | `/admin/activity` | Reuse + new state | Organization activity | 9 |
| G06-S13 | `/governance/analytics (proposed)` | New screen | Review workload and outcomes | 9 |
| G06-S14 | `/governance/external (proposed · held)` | Gated decision concept | External reviewer access and formal submissions | 4 |

### G06-S01 · Governance

- **Route:** `/governance`
- **Kind:** Reuse + new state
- **Issues:** #104 #112 #95 #83
- **Lede:** See which reviews you may work on, in which role and jurisdiction, and open the next one. Your role here is read from your access; choosing a page view never grants it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S01.internal` | Internal reviewer | You are reviewing as an internal reviewer — Tomás Weber · organization risk reviewer. You can view every audit in this organization and act on the audits assigned to you. You cannot review a result you authored. | Open the audit queue → `G06-S02` |
| `G06-S01.missing` | Profile missing | Reviewer profile unavailable — No reviewer profile is connected to your account, so no audit, evidence or history is shown. This is not an empty queue. The organization administrator connects the profile and an eligible review role. | See who can connect a profile → `G06-S11` |
| `G06-S01.external` | Authorized external reviewer | You are viewing as an authorized external reviewer — Elena Sorokina · Example Supervisory Office (fictional) · grant GRANT-EXT-07 · jurisdiction EU (example) · valid 1 Dec 2026 – 31 Jan 2027 (52 days left). You can read the 1 audit named in your grant. You cannot record, assign, close or message. | See what this role can do → `G06-S11` |
| `G06-S01.wrongorg` | Wrong organization | Wrong organization selected — The audit you followed belongs to another organization. Nothing from it is shown. Switching a page view does not grant access; check the organization with its administrator. | Open this organization’s queue → `G06-S02` |
| `G06-S01.denied` | No permission | Case access no longer permitted — Your current membership or review assignment does not permit access. The previous case, evidence and decision history have been removed from this view. The assignment owner must confirm an eligible independent reviewer. | Roles and permissions → `G06-S11` |
| `G06-S01.expired` | External grant expired | Your external access ended on 31 Jan 2027 — Grant GRANT-EXT-07 was valid from 1 Dec 2026 to 31 Jan 2027 and is no longer valid today, 1 Feb 2027. Expired is different from revoked: nobody withdrew it, it ran out. Nothing from AUD-0060 is shown and earlier downloads are not recalled by this page. A new grant needs the workspace owner and the held decision on external access. | Read the held decision → `G06-S14` |
| `G06-S01.offline` | Service unavailable | Case service unavailable — The service cannot confirm current evidence or rights, so no queue is shown and nothing earlier is reused. Do not rely on a prior decision until a retry succeeds. | Try again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Role | The review role the service returns for the signed-in person: Internal reviewer (member of the organization) or Authorized external reviewer (non-member holding a time-limited grant). Never chosen in the page. | text · source: access service (proposed grant record) |
| Jurisdictions in scope | The jurisdiction labels on the audits the role may read. A label is a routing field, not a legal determination. | list · proposed fixture labels |
| Audits you can open | Count of audits returned for the caller. 6 = 5 open + 1 closed. | integer · audit list contract (proposed) |
| Assigned to you | Audits whose assignee is the caller: AUD-0061 (open) and AUD-0058 (closed) = 2. | integer · assignment record (proposed) |
| Card counts | Audit queue: 5 open, 1 overdue (AUD-0060). Issues: 6 open, 1 not triaged (ISS-0034). Communications: 1 failed delivery (COM-0043). Each is the same figure as the tile on the screen the card opens. | integers · as of 10 Dec 2026 · proposed list contracts |
| Next due | Earliest due date among open audits that are not overdue: 15 Dec 2026 − 10 Dec 2026 = 5 days. | date + whole days · UTC dates |

#### Keyboard and focus

- Tab order: skip link, page heading, role summary tiles (read as a list), entry cards in reading order, state region.
- Each card is one link-button; Enter or Space opens it and focus lands on the next page heading.
- When access is lost the heading “Case access no longer permitted” receives focus and is announced as an alert; the earlier content is removed from the accessibility tree.
- “Try again” announces “Reading your access…” in a polite status region, then moves focus to the heading of the result.
- Back returns to this page with focus on the card that was used.
- The held card “Formal submission to an authority” has no button: its reason is plain text inside the card, read in order after the card rows, so it is never a disabled control in the tab order.

#### Narrow widths (390 / 320)

- 390: tiles stack 2 × 2, cards become one column, each card button is full width and 44 px high.
- 320: tiles stack in one column; the context bar wraps to three lines and never truncates the role or jurisdiction.
- 200% zoom: same as 390; no text below 12 px, no horizontal page scroll.

#### Reuse

- /governance · h1 “Governance”, buttons “Standards & policies” and “Open submitted review” — Page heading, the GOV-0019 case workspace, the selected-result guard that never swaps a chosen cash run for a sample case — A role, jurisdiction and count summary first, and four working entry cards in place of the disabled tabs “Queue 4 · Model audits · Dataset audits · Cases 1 · Standards · Correspondence”
- src/lib/m8/governance-case.ts · ACCESS_FAILURES — The four recovery texts “Reviewer profile unavailable”, “Wrong organization selected”, “Case access no longer permitted”, “Case service unavailable” and their recovery owners — An external-grant-expired state, and the rule that each state clears the earlier case from view
- B6Review board · BoundContextBar, RecoveryPanel — Context bar and recovery panel patterns — Role and jurisdiction added to the bound context

#### Notes

■ OBSERVED /governance at eace4cf7: tabs are disabled spans, the queue is an “Original static queue · no current authorization or live case status”. ◆ MERGED #581 case workspace and recovery examples (#104 closed). ○ PROPOSED role summary, entry cards, external state. △ PROPOSED FIXTURE all counts. Original 56 Regulators/regulator (overview with metrics, search, new audit, report issue, send communication): actions carried forward; its numbers are not. The six missing-profile captures (Original 47, 51, 52, 53, 55, 57) show only “not found” bodies: their navigation labels establish intent only; every screen here is designed from the current product.

### G06-S02 · Audit queue

- **Route:** `/governance/audits (proposed)`
- **Kind:** New screen
- **Issues:** #104 #98 #83 #112
- **Lede:** Every model audit and dataset audit you may read, with its exact subject, scope, reviewer and due date. Open one to continue, or start a new audit.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S02.loaded` | Loaded | 6 audits you can read — The list is what the service returned for your access. Audits you cannot read are not counted and not hinted at. | Start an audit → `G06-S03` |
| `G06-S02.empty` | Nothing assigned | No audits you can read — The service found no audits your current access allows. Audits may exist that you cannot see. This is different from an unavailable service. | Start an audit → `G06-S03` |
| `G06-S02.loading` | Reading | Reading the audit queue… — Nothing is shown until the service answers: no earlier list, no counts and no zeroes. Your search text is kept. | Read again |
| `G06-S02.overdue` | Overdue item | AUD-0060 is 6 days past its due date — Due 4 Dec 2026; today is 10 Dec 2026. Overdue is a display state: it blocks nothing and changes no decision. The assigner can extend the due date with a recorded reason. | Open communications → `G06-S10` |
| `G06-S02.stale` | Stale list | This list was read at 09:45 UTC — Another reviewer changed AUD-0062 after this list was read. Statuses shown may be out of date; nothing you do here uses the old values. | Refresh the list |
| `G06-S02.offline` | Unavailable | Audit queue unavailable — The audit service did not answer. No earlier list is shown in its place. | Try again |
| `G06-S02.denied` | Refused | Your role cannot read the audit queue — The server refused this role. This is an access refusal, not a missing record or an empty queue. | Roles and permissions → `G06-S11` |
| `G06-S02.assigned` | AUD-0063 | AUD-0063 · Billing export · assigned to Leila Haddad — Dataset audit of SNP-0031 Billing export for internal analysis, under POL-DATA-04 v2 · Switzerland (example). Rights are recorded for internal analysis. 3 of 4 required items received; due 22 Dec 2026, 12 days from today. You can read it; Leila Haddad acts on it. | Open the dataset audit in progress (AUD-0062) → `G06-S05` |
| `G06-S02.unassigned` | AUD-0064 | AUD-0064 has no reviewer yet — Model audit of the Credit Oracle published sample (EVAL-0440, synthetic calibration): wording in the public catalogue, under POL-MODEL-02 v1 · Internal policy only. Due 8 Jan 2027, 29 days from today. 0 of 9 required items received. Nothing can be recorded on it until a reviewer is assigned. | Assign a reviewer → `G06-S03` |
| `G06-S02.closed` | AUD-0058 | AUD-0058 closed with conditions on 2 Dec 2026 — Model audit of MDL-0012 v0.5 for research and paper use only, under POL-MODEL-02 v1. Reviewer Tomás Weber. Opened 26 Oct 2026, closed 2 Dec 2026 (37 days), on its due date. 11 of 12 required items were received; the decision applies to v0.5 and that use only. Its critical finding ISS-0029 was resolved on 29 Nov 2026. | See the resolved finding → `G06-S07` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Open | Audits whose status is not Closed: AUD-0060, 0061, 0062, 0063, 0064 = 5. | integer · audit list (proposed) |
| Overdue | Open audits with due date before today. Days overdue = today − due date in whole UTC days: 10 Dec − 4 Dec = 6. | integer + days · display only |
| Due within 7 days | Open, not overdue, due date − today between 0 and 7 inclusive: AUD-0062 (5) and AUD-0061 (7) = 2. | integer |
| Awaiting assignment | Open audits with no reviewer: AUD-0064 = 1. | integer |
| Subject · exact version | The model version with assumptions version and run, or the dataset version, that the audit is bound to. A later version is a different subject. | IDs as issued by the registry / dataset service |
| Scope under review | The intended use being examined. A decision applies to this use only. | text · entered when the audit is started |
| Standard · jurisdiction | The catalogue record and version the audit is assessed against, and the jurisdiction label used for routing. | ID + version · label |
| Evidence | Items received ÷ items required by the standard for this audit: dataset audit 4; model audit of one use 9 (AUD-0061, AUD-0064); model audit of a release 12 (AUD-0058: the 9 plus 3 release-gate items). Requested and missing items are not counted as received. | n / m · counts only, not a score |
| Closed | Audits whose status starts with Closed: AUD-0058 = 1. Open 5 + Closed 1 = 6 audits returned. | integer · audit list (proposed) |
| Type | Model audit (subject is a model version with its assumptions and run) or Dataset audit (subject is one dataset version). | enumeration · set when the audit is started |
| Reviewer | The assigned independent reviewer, never the author or data custodian of the subject. “Not assigned” means no assignment record exists. | person · assignment record (proposed) |
| Due | Due date set by the assigner, then whole UTC days from today: 15 Dec − 10 Dec = 5; 17 Dec − 10 Dec = 7; 22 Dec − 10 Dec = 12; 8 Jan 2027 − 10 Dec 2026 = 29. A closed audit shows its closed date and “closed on time” when closed on or before the due date. | date + whole days · UTC |
| Status | Awaiting assignment → Assigned → In review → Evidence requested → Closed (with or without conditions). “Finding open” is appended while any blocking finding is unresolved. | enumeration · service effective status |

#### Keyboard and focus

- Tab: search field, table region (focusable, arrow keys scroll it), then each row action in order, then “Start an audit”.
- Typing in search updates the count in a polite status region: “1 of 6 audits match “bank””. Escape clears the search and keeps focus in the field.
- When nothing matches, the table is replaced by “No items match …” with a “Clear filter” button next in the tab order; activating it restores all 6 rows and returns focus to the search field.
- Row action names include the audit: “Open AUD-0062”. Enter opens it; focus lands on the audit heading.
- Refresh announces “Audit queue updated” and returns focus to the table caption.
- Sorting is fixed (soonest due first, overdue on top) so no sort control is needed.

#### Narrow widths (390 / 320)

- 390: each audit becomes a stacked card: ID and status first, then subject, scope, reviewer, due, evidence; the action is a full-width 44 px button.
- 320: same cards; long subject lines wrap, IDs never truncate.
- 200% zoom: the table stays a table inside the named scroll region “Audits you can read”; the first column stays visible.

#### Reuse

- /governance · table “Original static queue · no current authorization or live case status” (Item, Workflow, Outcome, Severity, Evidence, Blocks, Assignee · due) — The column intent and three rows: GOV-0019 / DS-0115 due Dec 4 2026 with 3 / 4 evidence, MDL-0012 v0.5 with 11 / 12, MDL-0007 v1.3 assigned to Tomás Weber — A service-backed list, exact subject versions, scope and standard columns, search, row actions and distinct empty / stale / unavailable / refused states
- /reviews/record · “Read a submitted review” — Opening one review by ID with current authorization — Arriving there from a row instead of pasting a UUID
- B6Review board · ScrollableLedger — Scrollable ledger with sticky first column — Due-date arithmetic and overdue label

#### Notes

■ OBSERVED static queue on /governance and its disabled tabs. ○ PROPOSED the route, list contract, counts, search and states. △ PROPOSED FIXTURE AUD-0058 to AUD-0064 and all dates. In this prototype AUD-0061 and AUD-0062 open their full audit layouts; AUD-0060, AUD-0063, AUD-0064 and AUD-0058 open a summary state on this screen (Overdue item, AUD-0063, AUD-0064, AUD-0058) with that audit in the context bar; in the product every row opens the same audit layout. Original 55 Regulators/model audits and Original 53 Regulators/data-audits are navigation-only captures (missing-profile body): they evidence that a model-audit list and a dataset-audit list were intended, nothing else. Original 56 Regulators/regulator: search and filters carried forward. Implementation child: the audit list read belongs under #83 (scoped reviews).

### G06-S03 · Start or assign an audit

- **Route:** `/governance/audits/new (proposed)`
- **Kind:** New screen
- **Issues:** #104 #83 #98 #109
- **Lede:** Bind an audit to one exact subject and use, choose the standard, an independent reviewer and a due date, then review before recording. Starting an audit needs the governance lead role. Nothing is recorded until the service confirms it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S03.draft` | Draft | Draft kept in this browser — This draft exists only in this tab. No audit, assignment or notice exists yet, and nobody else can see it. |  |
| `G06-S03.conflict` | Reviewer conflict | Ana Ribeiro authored RUN-2292 and cannot review it — Action refused · nothing was recorded. The author or data custodian of a subject cannot be its reviewer. The form refuses this choice, and the service checks authorship again when recording. Every other entry in the form is kept. | Back to the draft |
| `G06-S03.review` | Review before recording | Check what will be recorded — Recording creates audit AUD-0061 for MDL-0007 v1.3 · ASM-0007 v4 · RUN-2292, use “board report”, standard POL-MODEL-02 v1, reviewer Tomás Weber, due 17 Dec 2026. It needs your “assign audits” permission and this explicit action. It does not notify anyone by itself. | Record the audit |
| `G06-S03.pending` | Recording | Sending to the review service… — The request is in flight. Until the service answers, the audit is not shown as recorded and the queue is unchanged. | Check the outcome |
| `G06-S03.recorded` | Recorded | Audit AUD-0061 recorded — Action recorded. Service record AUD-0061 · event EVT-80a9c2 · 10 Dec 2026 09:41 UTC · recorded by Leila Haddad · reviewer Tomás Weber · due 17 Dec 2026. The reviewer has not been told: telling them is a separate permitted message with its own receipt. | Open AUD-0061 → `G06-S04` |
| `G06-S03.offline` | Offline | You are offline · the draft is kept — The review service cannot be reached from this device, so recording is not offered. This is not a refusal and nothing was recorded. The draft for MDL-0007 v1.3 · ASM-0007 v4 · RUN-2292 stays in this browser with every entry. | Try again |
| `G06-S03.unknown` | Outcome not confirmed | Outcome not confirmed — The service did not answer in time. The audit may or may not have been recorded. Recording again uses the same request identity, so it cannot create a second audit. | Repeat the same request |
| `G06-S03.refused` | No permission | Your role cannot assign audits — Action refused · nothing was recorded. Assigning needs the “assign audits” permission held by the governance lead. Your draft is kept in this browser. | Roles and permissions → `G06-S11` |
| `G06-S03.changed` | Subject changed | MDL-0007 moved to v1.4 while you were drafting — The draft is still bound to v1.3 · RUN-2292 and was not retargeted. An audit of v1.3 remains valid for v1.3 only. | Keep v1.3 and review |

#### Fields

| Field | Detail |
|---|---|
| type | Audit type · Choose model audit or dataset audit · Model audit · ^.+$ |
| subject | Subject and exact version · Start with an exact ID and version: a model version such as MDL-0007 v1.3 · RUN-2292, a dataset snapshot such as SNP-0029, or a dataset version such as DS-0115 v1 · MDL-0007 v1.3 · ASM-0007 v4 · RUN-2292 · ^(MDL-[0-9]{4} v[0-9]+[.][0-9]+\|SNP-[0-9]{4}\|DS-[0-9]{4} v[0-9]+)( .*)?$ |
| use | Use under review · Describe the use this audit decides on, at least 10 characters · Use of the downside runway result in a board report · ^[^ ].{9,}$ |
| std | Standard and version · Choose the catalogue record the audit is assessed against · POL-MODEL-02 v1 · ^.+$ |
| jur | Jurisdiction label · Choose a label; it routes the audit and is not a legal determination · Internal policy only · ^.+$ |
| rev | Reviewer · Choose Tomás Weber or Leila Haddad. Ana Ribeiro authored RUN-2292 and cannot review it · Tomás Weber · ^(Tomás Weber\|Leila Haddad)$ |
| due | Due date · Enter a date as 17 Dec 2026, from today 10 Dec 2026 to 31 Dec 2027 · 17 Dec 2026 · ^((1[0-9]\|2[0-9]\|3[01]) Dec 2026\|(([1-9]\|1[0-9]\|2[0-8]) (Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec)\|(29\|30) (Jan\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec)\|31 (Jan\|Mar\|May\|Jul\|Aug\|Oct\|Dec)) 2027)$ |
| why | Reason for the audit · Give the reason in at least 10 characters; it is shown to the reviewer and the author · Board report RPT-0013 will quote the downside result · ^[^ ].{9,}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Subject | The exact model version, assumptions version and run (or dataset version) the audit is bound to. MDL-0007 v1.3 · ASM-0007 v4 · RUN-2292 is one subject; v1.4 would be another. | IDs · registry and run records |
| Author of the subject | The person recorded as the author of the run or the custodian of the dataset: Ana Ribeiro for RUN-2292. Excluded from reviewing it. | person · authorship record |
| Use under review | The single intended use the decision will apply to, at least 10 characters. | text · entered here |
| Standard and version | One catalogue version in effect today: POL-MODEL-02 v1 or POL-DATA-04 v2. Draft versions cannot be chosen. | ID + version · standards catalogue |
| Jurisdiction label | Internal policy only, EU (example) or Switzerland (example). A routing label, not a legal determination. | enumeration · proposed fixture labels |
| Due date | A calendar date from today (10 Dec 2026) onward, written as day, three-letter month, year. Stored as a UTC date. | date · d Mon yyyy |
| Reason for the audit | Why the audit is started, at least 10 characters; shown to the reviewer and the author and kept in the audit history. | text · entered here |
| Eligible reviewers | Internal reviewers with the review role for the chosen standard, minus the author / custodian of the subject and anyone who declared a conflict. For RUN-2292: Tomás Weber, Leila Haddad = 2. | list · role and authorship records |
| Default due date | Today + default period for the audit type (model audit: 7 days, proposed): 10 Dec 2026 + 7 = 17 Dec 2026. | date · UTC · due-date policy is an open decision |
| Recorded | The service returned the audit ID and an event ID. Shown only with both. | state · review service response |
| Outcome not confirmed | No response or an unreadable response. Never shown as recorded or as failed. | state · same label as /reviews/record |
| Request identity | One idempotency key per reviewed draft, reused on retry so a repeat cannot create a second audit. | opaque key · proposed contract |

#### Keyboard and focus

- Tab order follows the form top to bottom; each select opens with Space or Alt+Down.
- Submitting with errors moves focus to the error summary (role alert), which links to each field; each field repeats its own error text.
- A valid submit moves focus to the heading “Check what will be recorded”.
- Choosing “Ana Ribeiro (author of RUN-2292)” and submitting marks the Reviewer field invalid (aria-invalid) and its message “Ana Ribeiro authored RUN-2292 and cannot review it” is read with the field; the other seven entries are untouched.
- “Record the audit” announces “Sending to the review service…” (status), then the outcome heading receives focus and is announced as status (recorded) or alert (refused, not confirmed).
- Escape does nothing destructive; leaving the page with an unsaved draft asks once and keeps the draft in this browser.

#### Narrow widths (390 / 320)

- 390: one field per row, labels above fields, the review summary becomes a definition list; both buttons are full width and 44 px.
- 320: date hint wraps under the field; nothing is truncated.
- 200% zoom: the error summary stays at the top of the form and does not cover fields.

#### Reuse

- src/components/m8/governance-review-actions.tsx · outcome labels “Action recorded”, “Action refused · nothing was recorded”, “Outcome not confirmed” and status “Sending to the review service…” — The three outcome labels and the busy status, word for word — An audit-creation form in front of them; the existing forms only act on an already submitted review
- /reviews · case state “Reviewer conflict — Kenji Mori authored v0.5 — Assign a different reviewer.” inside the collapsed prototype — The rule and wording that an author cannot review their own version — Enforced when the audit is assigned, with the form entries kept
- /reviews/cash · h1 “Authorized cash result review”, lede “request an independent review” — The rule that a requester asks for an independent review of a recorded result — Reviewer choice, due date, standard and jurisdiction
- /collaboration · invitation draft with review step — Draft → review → keep pattern, per-field errors, focus moves into the review section — Binding to an audit subject and a reviewer-conflict refusal
- B6Review board · CommitPointSummary, LocalDraftCard — Commit-point summary and local draft card — Authority needed (“assign audits”) stated at the commit point

#### Notes

■ OBSERVED no audit-creation control exists; /governance has a disabled “Record decision (demo record)”. ◆ MERGED outcome wording in governance-review-actions (#98). ○ PROPOSED the form, conflict rule on assignment and due date. △ PROPOSED FIXTURE AUD-0061, EVT-80a9c2. Original 56 Regulators/regulator shows a “new audit” entry; Original 55 and 53 are navigation-only and add no action design. Implementation child: audit creation, assignment and due date belong under #83.

### G06-S04 · Model audit AUD-0061 · Cash-flow runway, downside run

- **Route:** `/governance/audits/AUD-0061 (proposed) → reads /reviews/record (review ID entered in its form; no deep link exists)`
- **Kind:** Reuse + new state
- **Issues:** #98 #104 #83 #103
- **Lede:** The audited result in plain words, the evidence received so far and what is still needed. The assigned reviewer can request evidence, record a finding or record a decision; anyone else who can read the audit sees it without those controls.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S04.inreview` | In review | In review · 2 items outstanding — 7 of 9 required items are in. Item 5 has a request that is queued but not delivered; item 7 has no request yet. No decision can be recorded as approved while a required item is missing. | Request item 7 → `G06-S06` |
| `G06-S04.findings` | Finding open | Open blocking findings — ISS-0032 (the board report must name the scenario) is open and blocks approval. The finding owner records resolution; the author can record remediation. | Open ISS-0032 → `G06-S08` |
| `G06-S04.approved` | Decision recorded | Approved by the assigned reviewer · for the board report use only — Decision DEC-0061-1 · Tomás Weber · 16 Dec 2026 14:05 UTC · applies to MDL-0007 v1.3 · ASM-0007 v4 · RUN-2292 and to this use only. It is not a proof, a model evaluation or permission to share outside the organization. | Back to the audit queue → `G06-S02` |
| `G06-S04.stale` | Stale | Stale · a new review is required — ASM-0007 moved to v5 after the review was submitted. Decision DEC-0061-1 applies to the submitted revision only and stays visible as history; it is not a current approval. | Start an audit → `G06-S03` |
| `G06-S04.blocked` | Blocked | Blocked · required evidence unavailable or failed — The run artifact returned by the service does not match the submitted revision, so it is not shown. Nothing is inferred about the result. | Retry the read |
| `G06-S04.offline` | Service unavailable | Audit record could not be read — The review service did not answer for AUD-0061. The result, the checklist and the history are not shown from an earlier read, and no count is shown as zero. This is not a refusal: your assignment is unchanged. | Try again |
| `G06-S04.noaccess` | No access | Review record unavailable — Your current membership or review assignment does not permit access. The result, checklist and history are removed from this view. | Back to the queue → `G06-S02` |
| `G06-S04.reader` | Not assigned (view only) | You can read this audit but not act on it — Leila Haddad is an internal reviewer but is not assigned to AUD-0061. The record is readable; the finding, decision and request controls are not offered. | See who can act → `G06-S11` |

#### Chart → table

Month-end cash, last 9 months of the horizon, USD (USD, Month). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Runway | Number of full months before month-end cash first goes below zero; “24+” when it never does inside Jan 2027 – Dec 2028. RUN-2292: first negative month is month 20 (Aug 2028), so runway = 19 months. | months · integer · MDL-0007 v1.3 |
| Month-end cash | Previous month-end cash + revenue × gross margin − operating expenses. Revenue month t = 180,000 × (1 + growth)^(t−1); opex month t = 400,000 × 1.01^(t−1); margin 72%; opening cash 5,400,000. | USD · rounded to whole dollars · monthly · ASM-0007 v4 |
| First shortfall | First month whose month-end cash is below zero, with that month-end value: Aug 2028, −258,662. | month + USD |
| Dec 2028 closing cash | Month-end cash of the last period: −1,446,713 (RUN-2292); +1,196,313 (RUN-2291, context). | USD · signed |
| Evidence | Received 7 + Requested 1 + Missing 1 = 9 required items for a model audit under POL-MODEL-02 v1. A count, not a quality score. | n of m |
| Received | An evidence record with an ID and version is attached to the item. Received says nothing about whether the reviewer accepts it. | status · evidence record |
| Missing | No evidence record and no request record exist for the item. Missing is different from requested and from “none required”. | status |
| Supplied by | The person or service that attached the evidence record; “—” when nothing is attached. | person or service |
| Due | Audit due date and whole UTC days from today: 17 Dec 2026 − 10 Dec 2026 = 7 days. | date + whole days · UTC |
| Requested | A request record exists for the item. It says nothing about delivery: see the receipt on the request. | status |
| Decision | The recorded human decision of the assigned reviewer for this subject and use. AI or automated checks cannot record one. | Approve / Approve with conditions / Request changes / Reject · review service |

#### Keyboard and focus

- Tab: result tiles (list), chart, “Exact values table” toggle, checklist region, row actions, state actions.
- The chart is not focusable itself; its toggle is a button that expands the exact table and moves focus to the table caption.
- Row action names include the item: “Request it — item 7 Evaluation or reconciliation”.
- Recording a decision uses the existing form; on return the outcome region (label “Review action outcome”) receives focus.
- When the record becomes stale the heading “Stale · a new review is required” is announced as status on the next read, not mid-typing.

#### Narrow widths (390 / 320)

- 390: tiles 2 per row; the chart keeps its height and shows 9 bars per series with the exact table one tap away; the checklist becomes stacked cards with status first.
- 320: tiles one per row; chart labels shorten to “Aug 28”; the exact table scrolls inside its region.
- 200% zoom: checklist stays a table inside the scroll region “Evidence checklist for AUD-0061”.

#### Reuse

- /reviews/record · h1 “Read a submitted review”, sections “Current evidence and blockers”, “Findings · submitted artifact revision”, “Recorded decisions · original scope”, “Inspect submitted identities and evidence”, “Act on this review” — The whole authorized reader, its digest check, status labels (“Submitted · awaiting review”, “Approved by the assigned reviewers”, “Stale · a new review is required”, “Blocked · required evidence unavailable or failed”, “Open blocking findings”) and the forms “Record a finding” and “Record a decision” — A plain-language result first, a required-item checklist with per-item status, due date, and entry from the queue; the reader states it has no project, run or dataset version IDs — the audit record supplies them
- /reviews · h1 “Financial review packet” for the selected MDL-0007 v1.3 run — The exact-run packet and the 24-period table — Use for an authorized run inside an audit; the local packet stays an unsubmitted draft
- B4Analysis / B6Review boards · RunIdentityBar, RunwayResultCard — Run identity bar and result card — Audit ID, standard version and jurisdiction in the identity bar

#### Notes

■ OBSERVED /reviews/record reader and forms; the reader says project, run and dataset version IDs are not provided by the route. ■ OBSERVED 10 Dec audit: the same local run kept its values into review and report; here the audited subject is the authorized run RUN-2292, not the browser-local run. ◆ MERGED #840 / #860 reader actions; #941 (open verified review artifacts from selected findings) merged 9 Dec 2026 and is not relied on here. docs/session05-governance-reader.md: the route identifies organization, model version, artifact, manifest and dataset digests and does not provide project, run or individual dataset version IDs; production OAuth, durable storage and human screen-reader coverage were not exercised. ○ PROPOSED checklist, due date, queue entry. △ PROPOSED FIXTURE AUD-0061, EVD and DEC IDs. Monthly values computed from the stated inputs and verified. Original 55 Regulators/model audits is navigation-only: it supports the intent “audit one model”, no layout or action. Implementation child: checklist and due-date fields on the review record belong under #83; the result display stays with #98.

### G06-S05 · Dataset audit AUD-0062 · Bank statement

- **Route:** `/governance/audits/AUD-0062 (proposed) · reads /data/rights`
- **Kind:** Reuse + new state
- **Issues:** #104 #100 #101 #85 #83
- **Lede:** Check whether one dataset version may be used for one purpose. Unknown rights are never treated as permission: the audit closes only when the data owner has supplied the permitted use and the reviewer records a decision.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S05.requested` | Evidence requested | Waiting for the data owner — The permitted-use request reached Priya Nair (receipt RCP-0041-A). No reply yet; due 12 Dec 2026. Unknown rights are not treated as “no restriction” and not as “refused”. | Open request COM-0041 → `G06-S06` |
| `G06-S05.unknown` | Rights unknown | Rights unknown is not permission — SNP-0029 has no recorded permitted use. Unknown is different from zero permitted uses and different from a refusal. Runs that already used it keep their history; the audit blocks new use only after a recorded decision. | Open request COM-0041 → `G06-S06` |
| `G06-S05.replied` | Reply received | New evidence awaiting independent review — Priya Nair replied with EVD-0111 v1 “internal analysis and internal reporting”. Its presence is not an approval: the reviewer checks that the stated purpose is covered. | Record the decision: internal analysis only |
| `G06-S05.limited` | Closed with a limit | Use approved for internal analysis only — Action recorded · decision DEC-0062-1 · Leila Haddad · 12 Dec 2026 11:30 UTC · applies to SNP-0029 as recorded today, purpose “input to MDL-0007 runs for internal analysis”, under POL-DATA-04 v2. Any other purpose or a new dataset version needs a new audit. | Back to the audit queue → `G06-S02` |
| `G06-S05.stale` | Policy changed | Stale · reassess under POL-DATA-04 v3 — The policy version changed after the decision. The v2 decision is retained as history and is not a current permission. | Open standards → `G06-S09` |
| `G06-S05.unavailable` | Rights service unavailable | Rights for SNP-0029 could not be read — The dataset rights service did not answer. This is different from “rights unknown”: unknown means the owner recorded nothing, unavailable means the record could not be read at all. No permitted use is assumed either way, and the checklist is not shown from an earlier read. | Try again |
| `G06-S05.denied` | No access | Case access no longer permitted — You are not permitted to read this dataset audit. An external reviewer whose grant covers EU (example) does not see this Switzerland (example) audit at all. | Back to the queue → `G06-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Permitted use | The purposes a dataset version may be used for, as recorded by its owner with a source. Values: recorded (with purposes), unknown (nothing recorded), refused (owner recorded “not permitted”). | enumeration + text · dataset rights record |
| Evidence | Received 1 + Requested 1 + Missing 2 = 4 required items for a dataset audit under POL-DATA-04 v2. | n of m |
| Status (checklist) | Received = an evidence record is attached; Requested = a request record exists (delivery is shown on the request); Missing = neither exists. | enumeration |
| Due | Audit due date and whole UTC days from today: 15 Dec 2026 − 10 Dec 2026 = 5 days. The reply due date of a request (12 Dec 2026) is on or before it. | date + whole days · UTC |
| Rights on record | What the dataset rights record says for that version: recorded purposes, an agreement with its covered purposes, or unknown. | text · dataset rights record |
| Blocks · Would block | What the audit prevents once a decision restricts use (“Blocks”); before a decision the tile reads “Would block”. Before a decision it prevents nothing; it is shown so the owner sees what depends on the answer. | text |
| Purpose under review | The single use the audit decides on. A decision does not extend to other purposes. | text · set when the audit is started |
| Dataset version | The exact snapshot ID. SNP-0029 and SNP-0031 are different subjects with separate audits. | ID · dataset service |

#### Keyboard and focus

- Tab: tiles, checklist region, row action, the two “Other dataset audits” cards and their buttons, state actions.
- The checklist is a focusable scroll region with its caption as accessible name; each card button names its audit (“Open AUD-0063”).
- “Open the request” moves focus to the request heading on the evidence screen and Back returns to the same row.
- A reply arriving while the page is open is announced once in a polite status region: “Reply received for item 2”.

#### Narrow widths (390 / 320)

- 390: checklist rows become cards (item, status, evidence, owner, note); the second table becomes a short list.
- 320: the context bar wraps; the due date stays on its own line.
- 200% zoom: both tables keep their own scroll regions; no page-level horizontal scroll.

#### Reuse

- /data/rights · h1 “Dataset rights preview” — The browser rights preview for a chosen dataset version and purpose — An audit record around it: owner, reviewer, due date, required items and a recorded decision
- /governance · case workspace “Finding G-1 · dataset permission” with “Which use? / Which result? / What is missing? / Who acts next?” — The four questions, closure criteria wording and the rule that new evidence is not an approval (“its presence is not an independent approval”) — The same structure for a dataset in the Atlas project, bound to a queue item
- /data · h1 “Dataset inputs” — Exact dataset version selection — Link back from the audit to the version it concerns

#### Notes

■ OBSERVED /data/rights preview and the GOV-0019 dataset-purpose finding on /governance. ○ PROPOSED the audit record, checklist and states. △ PROPOSED FIXTURE AUD-0062, AUD-0063, EVD-0110, EVD-0111, DEC-0062-1. SNP-0029 “rights unknown” and SNP-0031 “rights recorded: internal analysis” are the shared fixtures. No data-sharing method is involved in an audit. Original 53 Regulators/data-audits is navigation-only: intent “audit a dataset”, no action design taken from it. Implementation child: the audit record belongs under #83; the permitted-use record it reads belongs under #85 with the #100 grant design.

### G06-S06 · Evidence requests and replies

- **Route:** `/governance/audits/AUD-0062/evidence (proposed)`
- **Kind:** New screen
- **Issues:** #104 #98 #109 #83
- **Lede:** Ask the owner of a subject for one missing item, see whether the request actually reached them, and read the reply. A request is only shown as delivered when a receipt exists.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S06.draft` | Draft | Draft · not sent — COM-0045 exists only in this browser. Priya Nair has not been asked for item 4. |  |
| `G06-S06.failed` | Delivery failed | Not delivered · address rejected — COM-0043 to the Meridian Lending custodian failed on attempt 1 of 3 with code recipient_rejected at 9 Dec 2026 16:30 UTC. Nothing reached the recipient. Your text is kept unchanged. | Try again (attempt 2 of 3) |
| `G06-S06.review` | Review | Check before sending — To: Priya Nair (data owner, permitted for AUD-0062). About: item 4 Retention and expiry. Reply due 14 Dec 2026. Channel: in-app notice. Sending needs your reviewer assignment on AUD-0062 and this explicit action. | Send the request |
| `G06-S06.queued` | Queued | Recorded and queued · not sent yet — The request is recorded (COM-0045 · event EVT-80a2d1) and is waiting for the delivery channel. No receipt exists, so it is not shown as sent or delivered. | See a delivered request (COM-0041) |
| `G06-S06.delivered` | Delivered · acknowledged | COM-0041 delivered to Priya Nair — Receipt RCP-0041-A · channel in-app notice · delivered 10 Dec 2026 09:14 UTC · acknowledged by the recipient’s session 09:15 UTC. Delivered means the notice reached the account, not that it was read or answered. | Check for a reply |
| `G06-S06.replied` | Reply received | Priya Nair replied with EVD-0111 v1 — Reply recorded 11 Dec 2026 10:02 UTC with attachment EVD-0111 v1 (digest checked on open). The checklist item moves to “Received”. A reply is evidence to review, not a decision. | Back to the dataset audit → `G06-S05` |
| `G06-S06.overdue` | No reply by due date | No reply · due date passed — The request was delivered (receipt on file) and the reply due date has passed. Overdue changes nothing by itself. | Raise an issue → `G06-S07` |
| `G06-S06.unavailable` | Unavailable | Requests and receipts could not be read — The service did not answer, so delivery states are hidden rather than guessed: a request is not shown as delivered, failed or unanswered from an earlier read. Your draft COM-0045 is kept in this browser. | Try again |
| `G06-S06.notpermitted` | Recipient not permitted | This person cannot receive requests for this audit — Action refused · nothing was recorded. The recipient is not a member of the project and holds no grant for AUD-0062. Evidence requests cannot be used to disclose that an audit exists. | Roles and permissions → `G06-S11` |
| `G06-S06.withdrawn` | Withdrawn | Request withdrawn — Action recorded · event EVT-80e010 · 10 Dec 2026 11:05 UTC. COM-0045 was withdrawn by Leila Haddad before a reply. The record and its receipt stay in the history; the checklist item returns to “Missing”. | Back to the audit → `G06-S05` |
| `G06-S06.retrying` | Retry queued | COM-0043 · attempt 2 of 3 queued · not sent — The same request, with its text unchanged, is queued for a second attempt to the Meridian Lending custodian. No receipt exists, so it is not shown as sent or delivered, and no second request was created. |  |
| `G06-S06.queued61` | COM-0042 (AUD-0061) | COM-0042 is queued · not sent — Request for item 5 “Sources for each input” on AUD-0061, to Ana Ribeiro (author). Recorded as event EVT-80b310 on 10 Dec 2026 09:58 UTC and waiting for the delivery channel. No receipt exists, so Ana Ribeiro has not been shown it and no reply can exist yet. | Back to the model audit → `G06-S04` |
| `G06-S06.request61` | Item 7 (AUD-0061) | No request yet for item 7 on AUD-0061 — Item 7 “Evaluation or reconciliation” is missing and nobody has been asked for it. The permitted recipient is Ana Ribeiro, author of RUN-2292. A reply is due on or before the audit due date, 17 Dec 2026. |  |

#### Fields

| Field | Detail |
|---|---|
| item | Item requested · Choose the checklist item you are asking for · AUD-0062 · 4 Retention and expiry · ^AUD-006[12] · [0-9] .+$ |
| to | Recipient · Choose the person permitted for that audit: the data owner for AUD-0062, the author for AUD-0061 · Priya Nair — data owner (AUD-0062) · ^.+ [(]AUD-006[12][)]$ |
| ask | What you need · Say what you need in at least 20 characters, without pasting evidence · Please record how long SNP-0029 may be kept and when access ends. · ^[^ ].{19,}$ |
| due | Reply due · Enter a date as 14 Dec 2026, from today 10 Dec 2026 to the audit due date (15 Dec 2026 for AUD-0062, 17 Dec 2026 for AUD-0061) · 14 Dec 2026 · ^1[0-7] Dec 2026$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Draft | Text held in this browser only. No record, no recipient notice. | state · local |
| Queued · not sent | The service stored the request and an event ID; the delivery channel has not confirmed anything. | state · needs request record |
| Delivered · acknowledged | The delivery channel returned a receipt: receipt ID, channel, delivered time and the recipient-side acknowledgement time. The only state that may use the words delivered or sent. | state · needs delivery receipt |
| Delivery failed | The channel returned a failure code. Attempts are counted 1 to 3 (proposed limit); after 3 the request stays failed until edited. | state + code + attempt n of 3 |
| Reply due · COM-0041 reply due | A date on or before the audit due date. The tile names the request it belongs to. Days left = reply due − today: 12 Dec − 10 Dec = 2. | date + whole days · UTC |
| Requests on this audit | Requests whose audit is AUD-0062: COM-0041 and COM-0045 = 2 = delivered 1 + draft 1 + queued 0. The ledger below also lists COM-0042 (AUD-0061, queued) and COM-0043 (AUD-0060, failed), which are not counted in these tiles. | integer |
| Replies received | Reply records for requests on AUD-0062: 0. Zero here means delivered and not yet answered; “—” in the Reply column means no reply can exist yet because nothing was delivered. | integer |
| Asked on | The time the service recorded the request (UTC). “—” for a draft or a queued request that has no recorded send time. | d Mon yyyy hh:mm UTC |
| Withdrawn | A request cancelled by its sender before a reply. The request and any receipt stay in the history; the checklist item returns to Missing. | state · event ID + UTC time |
| Reply | A record from the recipient with an evidence ID, version and digest. It changes the checklist item to Received and never records a decision. | record · evidence service (proposed) |

#### Keyboard and focus

- Tab: ledger region (arrow keys scroll it), the two row actions “See delivery detail — COM-0042” and “See the failure — COM-0043”, then Item requested, Recipient, What you need, Reply due, “Review this request”, then the state panel action.
- Invalid submit: focus moves to the error summary; each link jumps to its field.
- “Send the request” announces “Recording the request…” then “Recorded and queued · not sent yet” as status; a receipt arriving later is announced once as “Delivered to Priya Nair”.
- A failure is announced as an alert and focus moves to the failure heading; “Try again” keeps the text and returns focus to the status line.
- Withdraw asks for confirmation in an inline panel (not a modal); Escape cancels and returns focus to the Withdraw button.

#### Narrow widths (390 / 320)

- 390: ledger rows become cards with the delivery line directly under the request ID; the form is one column; buttons 44 px.
- 320: timestamps wrap onto their own line; receipt IDs never truncate.
- 200% zoom: ledger stays a table inside the scroll region “Evidence requests across your audits”.

#### Reuse

- /governance · “Missing evidence — Consent record not supplied” with the disabled label “Request from custodian” (title “Prototype only — this interaction is not connected”) — The intent and the wording of the missing-evidence state — A working request with recipient check, review step, queue, receipt, failure, reply and withdrawal
- src/components/m8/governance-case-workspace.tsx · “Supply new permission evidence · simulated”, “Remediation submitted” timeline entry — The rule that only the author / custodian supplies evidence and cannot approve it — A reply bound to the request that asked for it
- /collaboration · source-bound remediation drafts (session-local) — Draft kept in the browser, per-field errors, review before keeping — Delivery receipt and failure states
- B8Collab board · LocalDraftCard, CommitPointSummary — Draft card and commit-point summary — Receipt line under every non-draft message

#### Notes

■ OBSERVED only a disabled “Request from custodian” label exists; the sample case states that no external correspondence occurs. ○ PROPOSED request, receipt, reply and withdrawal records. △ PROPOSED FIXTURE COM-0041 to COM-0045, RCP-0041-A, EVD-0111. Nothing in this prototype sends a message. Original 52 Regulators/compliance-issues and Original 53 Regulators/data-audits are navigation-only; the evidence exchange is designed from the current governance case, not from them. Implementation child: request / reply records belong under #83; no issue owns a delivery receipt service yet (open decision on message channels). Prototype limits: arriving from AUD-0061 opens its own states (“COM-0042 (AUD-0061)”, “Item 7 (AUD-0061)”) with AUD-0061 tiles and context, but the form keeps its AUD-0062 item 4 defaults because the engine cannot prefill a form per state; the engine also checks one field at a time, so it cannot refuse an AUD-0061 item paired with the AUD-0062 recipient or a reply date after the chosen audit’s due date (16–17 Dec for AUD-0062). The product refuses both mismatches, as the form hint says.

### G06-S07 · Issues

- **Route:** `/governance/issues (proposed)`
- **Kind:** New screen
- **Issues:** #104 #98 #112 #83
- **Lede:** Findings raised inside audits, each with a source, severity, owner, due date and closure criteria. Triage a new one, or follow an open one to closure.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S07.untriaged` | Not triaged | ISS-0034 has no severity, owner or due date — Reported 10 Dec 2026 by Tomás Weber. Until triaged it blocks nothing and nobody is responsible for it. “Not set” is not “Low” and not “no issue”. |  |
| `G06-S07.refused` | Refused | Action refused · nothing was recorded — The author of the subject cannot set the severity of a finding on their own work. Ana Ribeiro can record remediation only. | What an author can do → `G06-S11` |
| `G06-S07.triaged` | Triaged | ISS-0034 triaged · Medium · owner Ana Ribeiro · due 17 Dec 2026 — Action recorded · event EVT-80c7e9 · 10 Dec 2026 10:12 UTC · by Tomás Weber. The owner has not been told by this action; telling them is a permitted message with its own receipt. | Open communications → `G06-S10` |
| `G06-S07.suggestion` | AI suggestion only | A suggestion is not an issue — AI-assisted review is simulated: no review provider is configured. Items marked “AI suggestion” are samples; they are not evidence and cannot open, triage or close anything until a person confirms them. | Triage as an issue |
| `G06-S07.critical` | Unresolved critical | Approval blocked — A blocking finding requires a recorded resolution before approval. No open issue is Critical today. ISS-0032 is marked as blocking, so AUD-0061 cannot be approved while it is open; ISS-0034 blocks nothing until its triage is recorded. | Go to resolution → `G06-S08` |
| `G06-S07.conflict` | Changed by someone else | Leila Haddad triaged ISS-0034 a minute ago — Your entries were not recorded over hers. The latest state is shown: High · owner Priya Nair. |  |
| `G06-S07.unavailable` | Unavailable | Issues unavailable — The issue list did not load. No earlier list is shown and no count is shown as zero; “0 open” would be a statement, and none can be made. Entries in the triage form for ISS-0034 are kept in this browser. | Try again |
| `G06-S07.empty` | No issues | No issues you can view — The service found no issues your access allows. This is not a statement that nothing is wrong: audits without findings still need a decision. | Open the audit queue → `G06-S02` |
| `G06-S07.release` | ISS-0030 | ISS-0030 blocks the research release of DS-0115 v1 — Finding G-1 on AUD-0060: the data agreement does not cover model training. Deterministic check · High · owner Noor (custodian) · due today, 10 Dec 2026. A request for consent-scope evidence (COM-0043) failed delivery on attempt 1 of 3, so nothing has reached the custodian yet. | See the failed request → `G06-S10` |
| `G06-S07.overdueissue` | ISS-0021 | ISS-0021 is 10 days past its due date — Unsupported claim F-3 in listing draft LST-0031 · Medium · owner Kenji Mori · due 30 Nov 2026. It is not part of an audit, so it blocks no audit decision. Overdue is shown, not enforced. | Open communications → `G06-S10` |
| `G06-S07.closed` | ISS-0029 | ISS-0029 resolved on 29 Nov 2026 — Target leakage F-1 on AUD-0058 · MDL-0012 v0.5 · Critical · found by a test result on 28 Nov 2026 and resolved the next day (1 day). The resolution applies to v0.5 only and stays in the history. | Open AUD-0058 → `G06-S02` |

#### Fields

| Field | Detail |
|---|---|
| sev | Severity · Choose a severity · Medium · ^.+$ |
| owner | Owner (who remediates) · Choose the person who will fix it; not the reviewer who raised it · Ana Ribeiro · ^.+$ |
| due | Due date · Enter a date as 17 Dec 2026, from today 10 Dec 2026 to the audit due date 17 Dec 2026 · 17 Dec 2026 · ^1[0-7] Dec 2026$ |
| close | Closure criteria · Say what must be true to close, at least 20 characters · A reconciliation of all 24 periods is attached and matches RUN-2292. · ^[^ ].{19,}$ |
| blocks | Does it block approval? · Choose yes or no · Yes — blocks approval of AUD-0061 · ^.+$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Open | Issues not Closed: ISS-0021, 0030, 0031, 0032, 0033, 0034 = 6. Closed: ISS-0029 = 1. Total 7. | integer |
| Severity | Critical, High, Medium, Low, Info, or Not set. Counts today: Critical 1 (closed), High 2, Medium 2, Low 1, Not set 1 = 7. Set by a person at triage. | enumeration · no automatic scoring |
| Source | How the finding arose: Deterministic check, Test result, Human comment, or AI suggestion (simulated, confirmed by a named person). | enumeration · same four sources as the /reviews prototype |
| Not triaged | Issues with no severity, owner and due date recorded: ISS-0034 = 1. Counted inside Open. | integer |
| Open at Critical | Open issues whose severity is Critical: 0. The one Critical issue (ISS-0029) is closed. | integer |
| Closed | Issues with a recorded resolution that is still current: ISS-0029 = 1. | integer |
| Due | Date set at triage, on or before the audit due date, with whole UTC days from today: 15 Dec − 10 Dec = 5; 17 Dec − 10 Dec = 7; 10 Dec = due today. “Not set” before triage; “—” once closed. | date + whole days · UTC |
| Status | Reported · not triaged → Open (with a qualifier such as evidence requested) → Remediation submitted → Closed · resolved, or back to Open when changes are requested or the issue is reopened. | enumeration · service effective status |
| Owner | The person responsible for remediation. Never the same person who will independently close it. | person · project membership |
| Overdue | Open, due date before today. ISS-0021: 10 Dec − 30 Nov = 10 days. “Due today” is not overdue. | days · display only |
| Closure criteria | The written condition that the closing reviewer checks. Required at triage. | text |
| Resolution time | Closed date − opened date in whole days. ISS-0029: 29 Nov − 28 Nov = 1 day. | days |
| Blocks approval | When yes, the audit cannot be approved while the issue is open. Critical issues always block. | yes / no |

#### Keyboard and focus

- Tab: search, table region, row actions, then Severity, Owner, Due date, Closure criteria, “Does it block approval?”, “Record triage for ISS-0034”, then the state action.
- A search with no match replaces the table with “No items match …” and a “Clear filter” button; the triage form stays in place below it.
- Row action names carry the issue ID. “Triage” on ISS-0034 moves focus to the triage form heading on this page.
- Error summary receives focus on invalid submit; on success the heading “ISS-0034 triaged …” receives focus and is announced as status.
- A conflict is announced as an alert; the form keeps the entered values and focus moves to the conflict heading.

#### Narrow widths (390 / 320)

- 390: issues become cards with severity and status chips first (text labels, not colour alone); the form is one column.
- 320: finding text wraps to as many lines as needed; due line stays whole.
- 200% zoom: table scrolls inside “Issues you can read”; the triage form follows it in normal flow.

#### Reuse

- /reviews · collapsed “M8 review prototype · separate fixture”, table “Findings” (#, Finding, Source, Severity, Ref, Owner · status) with sources “AI suggestion”, “Deterministic check”, “Human comment”, “Test result” — The finding columns, the four source types, F-1 and F-3, and the statement “AI-assisted review is simulated … cannot approve anything” — A cross-audit list with due dates, triage form, closure criteria and conflict / refusal states
- /reviews/record · form “Record a finding” (Severity, “Finding reason”) — The service-backed finding form for one review — Owner, due date and closure criteria fields (not in the current contract)
- /admin · AdminCasework queues with version conflict (“changed … a minute ago. Review the latest state before continuing.”) — The stale-write refusal pattern and its wording — Applied to issue triage
- /reviews · case state “Unresolved critical — Approval blocked — A blocking finding requires a recorded resolution before approval.” inside the collapsed prototype — State wording — Rule: critical or marked-blocking issues block approval

#### Notes

■ OBSERVED finding table and review states inside the collapsed prototype on /reviews; “Record a finding” on /reviews/record. ○ PROPOSED the issue list, triage fields and states. In this prototype ISS-0031 to ISS-0034 open their worked example; ISS-0030, ISS-0021 and ISS-0029 open a summary state on this screen with that issue in the context bar. The triage form stays on the frame in every state because the engine cannot hide a form per state; in the product it is shown only while an untriaged issue is selected (it is absent in “No issues” and “Unavailable”). △ PROPOSED FIXTURE ISS-0029 to ISS-0034 (ISS-0021, F-1, F-3 and G-1 reuse identifiers from the static examples). Original 52 Regulators/compliance-issues is navigation-only: it evidences an intended issues list and nothing about its content. Implementation child: issue list, owner, due date and closure criteria fields belong under #83.

### G06-S08 · Resolve and close ISS-0032

- **Route:** `/governance/issues/ISS-0032 (proposed) → /reviews/record “Act on this review”`
- **Kind:** Reuse + new state
- **Issues:** #104 #98 #83
- **Lede:** The owner records what was fixed; a different person, the finding owner, checks it against the closure criteria and closes it. Every step is kept in the history.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S08.submitted` | Remediation submitted | New evidence awaiting independent review — Ana Ribeiro supplied EVD-0104 v1. Its presence is not an approval. Only the finding owner can resolve the issue. | Record resolution |
| `G06-S08.selfclose` | Self-closure refused | Action refused · nothing was recorded — Ana Ribeiro authored the subject and supplied the remediation, so she cannot resolve the finding. Remediation is recorded by the review requester. Only the finding owner can resolve it. | Open communications → `G06-S10` |
| `G06-S08.recording` | Recording | Sending to the review service… — The resolution for ISS-0032 against EVD-0104 v1 is in flight. Until the service answers, the issue is shown as open with remediation submitted, and the history has no new row. | Check the outcome |
| `G06-S08.closed` | Closed · confirmed | ISS-0032 resolved and closed — Action recorded · resolution RES-0032-1 · Tomás Weber · 11 Dec 2026 09:05 UTC · reason “EVD-0104 v1 names the scenario and the Aug 2028 shortfall”. Applies to RUN-2292 and this report draft only. The audit itself still needs its decision. | Back to the model audit → `G06-S04` |
| `G06-S08.changes` | Changes requested | Not accepted · changes requested — Tomás Weber recorded: “The shortfall month is named but the value −258,662 is missing.” The issue stays open with the same owner and due date. The earlier remediation stays in the history. | See the latest remediation |
| `G06-S08.stale` | Stale | Artifact changed after review — RPT-0013 was edited after EVD-0104 v1 was checked. The resolution applies to the checked revision only; the closure needs re-confirmation. | Reopen the issue |
| `G06-S08.reopened` | Reopened | ISS-0032 reopened — Action recorded · event EVT-82c410 · 14 Dec 2026 08:40 UTC. Reopened by Tomás Weber with reason “report revision changed section 2”. The earlier resolution RES-0032-1 stays visible and is marked superseded. | See the latest remediation |
| `G06-S08.failed` | Write failed | Outcome not confirmed — The service did not confirm the resolution. The issue is shown as still open. Repeating uses the same request identity and cannot record two resolutions. | Repeat the same request |
| `G06-S08.denied` | No access | Case access no longer permitted — Your assignment to AUD-0061 ended. The issue, its evidence and history are removed from this view. | Open the audit queue → `G06-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Owner | Person who remediates (Ana Ribeiro). Can record remediation; cannot resolve. | person |
| Finding owner | The assigned reviewer who raised the finding (Tomás Weber). The only person who can resolve it. | person · same rule as /reviews/record |
| Closure criteria | The condition written at triage that the finding owner checks the remediation against. For ISS-0032: the RPT-0013 draft states “downside, 2% growth” and “first shortfall Aug 2028”. | text · triage record |
| Who acts next | Derived from the latest history step: after “Remediation submitted” it is the finding owner; after “Changes requested” or “Reopened” it is the owner. | person · derived |
| When (UTC) | Time the service recorded the step; “—” for a step that has not happened. | d Mon yyyy hh:mm UTC |
| Record | The event ID the service returned for the step; “—” when no record exists yet. | EVT ID · review service |
| Remediation | A record by the owner with an evidence ID and version. Does not change the status to closed. | record |
| Resolution | A record by the finding owner with a reason, bound to the evidence version checked. Closes the issue for that revision. | record · RES ID + UTC time |
| Stale | The checked artifact changed after the resolution. The resolution is kept as history and is no longer current. | derived status · service |
| Reopened | A new open period on the same issue with a reason; earlier records are retained and marked superseded. | status |
| Audit decision | Separate from issue closure. Closing every blocking issue allows a decision; it does not record one. | record · /reviews/record “Record a decision” |

#### Keyboard and focus

- Tab: summary tiles, history region, then the action for the current step.
- The acting control names the actor it needs; when the signed-in person is not that actor the control is absent and a sentence explains who acts next (no disabled mystery button).
- After recording, focus moves to the outcome heading; “Action recorded” is status, “Action refused · nothing was recorded” and “Outcome not confirmed” are alerts.
- The history is an ordered list inside a focusable region; new entries are appended and announced once.

#### Narrow widths (390 / 320)

- 390: history rows become a vertical timeline (time, step, by, detail, record).
- 320: closure criteria wraps fully above the action; the action button is full width, 44 px.
- 200% zoom: history keeps its scroll region; no content is hidden behind the action.

#### Reuse

- src/components/m8/governance-review-actions.tsx · “Open blocking finding”, “Reason for this remediation or resolution”, “Remediation is recorded by the review requester. Only the finding owner can resolve it.”, “Record a decision” — The remediation and resolution forms, the separation rule and its exact sentence, and the three outcome labels — Closure criteria shown beside the evidence, a changes-requested step and a reopened state
- /governance · case workspace: “Supply new permission evidence · simulated” → “Resolve finding and approve research scope · simulated”, “Case timeline · earlier decisions retained”, case states “Stale evidence — Artifact changed after review”, “Reopened” — The author → independent reviewer sequence, retained timeline and the stale and reopened state names — The same sequence against a service record for an Atlas project issue
- /reviews/record · “Recorded decisions · original scope” — Decision history that stays visible when stale — Linked from the issue once all blocking issues are closed

#### Notes

■ OBSERVED remediation / resolution forms and the separation sentence on /reviews/record; the simulated case sequence on /governance. ◆ MERGED #840, #860 (#98) and #581 (#104). ○ PROPOSED closure criteria display, changes requested, reopen. △ PROPOSED FIXTURE ISS-0032 history, EVD-0104, RES-0032-1. Original 52 Regulators/compliance-issues is navigation-only; durable resolution with denied, stale, failed and confirmed states is designed here from the current reader. Implementation child: changes-requested and reopen records belong under #83.

### G06-S09 · Standards and policy catalogue

- **Route:** `/governance#std → /governance/standards (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #104 #83 #108
- **Lede:** Each record with its type, version, effective dates, what it applies to, the evidence it requires and its owner. See which version an audit is bound to and what happens when a version changes.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S09.current` | In effect | POL-DATA-04 v2 is in effect since 1 Sep 2026 — Three open audits are assessed against it. In effect means the catalogue lists it as the operative version; it is not a statement that anything complies. | Open AUD-0062 → `G06-S05` |
| `G06-S09.superseded` | New version in effect | POL-DATA-04 v3 took effect · 3 audits are stale — AUD-0060, AUD-0062 and AUD-0063 were assessed under v2. Their earlier decisions are retained but are not current permissions; each needs reassessment under v3 (renewed purpose attestation). | Open AUD-0062 → `G06-S05` |
| `G06-S09.draft` | Draft version | POL-DATA-04 v3 is a draft — A draft has no effective date and binds nothing. Audits cannot be started against it. A draft mentioned in a note (POL-MODEL-02 “v2 draft”) is not evidence that an operative policy was replaced. | Open AUD-0062 (bound to v2) → `G06-S05` |
| `G06-S09.mapping` | Applicability under review | External regulation · mapping draft — Whether Regulation (EU) 2016/679 Art. 6 applies to a given dataset needs qualified legal review. Until an owner records applicability, no audit can be bound to it and no screen shows a result against it. | See the policies in effect |
| `G06-S09.unowned` | No owner | Catalogue owners are not recorded — 0 of 5 version records have an owner. A policy or data custodian must supply ownership and validated applicability before actual use. Without an owner nobody can publish a new version. | Roles and permissions → `G06-S11` |
| `G06-S09.nocert` | No certification | No certification or “compliant” badge is shown — A badge would need a certification record with issuer and scope. None exists, and no guidance record is connected either. | Open the audit queue → `G06-S02` |
| `G06-S09.unavailable` | Unavailable | Catalogue unavailable — The catalogue could not be read. Audits keep the version they were bound to; no version is assumed. | Try again |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Type | Internal policy, External regulation, Contract, or Guidance. They are different things: an internal policy is not law and not a certification. | enumeration |
| Version | The version label of the record. A version is immutable once in effect. | label |
| Effective from – to | First and last day the version is the operative one. “Open” = no end date. “Not recorded” = the catalogue has no date; it is not treated as “always”. | dates · catalogue owner |
| In effect today | Versions the catalogue marks operative on 10 Dec 2026 with no end date and no later version in effect: POL-DATA-04 v2 (from 1 Sep 2026) and POL-MODEL-02 v1 = 2. POL-MODEL-02 v1 has no recorded start date; that gap is shown as “Not recorded” and is not read as “always in effect”. The external regulation is listed but not counted because its applicability is unresolved. | integer |
| Standards | Distinct records regardless of version: POL-DATA-04, POL-MODEL-02, EU GDPR Art. 6 = 3. | integer |
| Version records | Rows in the catalogue: POL-DATA-04 v1, v2, v3 + POL-MODEL-02 v1 + EU GDPR 2016 = 5. | integer |
| Applies to | The subjects or uses the version covers, as written by the catalogue owner. | text · catalogue |
| Required evidence | The checklist an audit under this version must complete: POL-DATA-04 v2 = 4 items; POL-MODEL-02 v1 = 9 items for an audit of one use, 12 for a release audit. “Not recorded” means the catalogue lists none; it is not zero items. | list + count · catalogue |
| Status | Draft · not in effect, In effect, Superseded by a named version, or Mapping draft (external regulation whose applicability is not confirmed). | enumeration · catalogue |
| Bound to | The version an audit was started under. 3 audits on POL-DATA-04 v2 + 2 on POL-MODEL-02 v1 = 5 open audits. | ID + version · audit record |
| Stale | An audit or decision whose bound version is no longer in effect. The decision is retained as history. | derived status |
| Owner recorded | Version records with a named owner ÷ all version records: 0 of 5. | n of m |
| Requirement due | One clause, one subject, one owner, one date. There is no organization-wide status. | row · derived from open audits |

#### Keyboard and focus

- Tab: tiles, catalogue region, binding region, requirements region, state actions.
- Each table is a focusable scroll region named by its caption.
- Version rows of one standard are grouped; the record name is a row header so a screen reader announces “POL-DATA-04, v3, Draft · not in effect”.
- A version change is announced on the next read as status: “POL-DATA-04 v3 is in effect; 3 audits are stale”.

#### Narrow widths (390 / 320)

- 390: each version becomes a card titled “POL-DATA-04 · v2” with status first; the binding table becomes a list grouped by version.
- 320: effective dates wrap on their own line.
- 200% zoom: three independent scroll regions; headings stay visible above each.

#### Reuse

- /governance · section “Standards & policy catalogue” with chip “Content not legally validated · draft examples”, table caption “Original draft references · applicability and source mapping are unvalidated” (Record, Type, Version · effective, Applies to, Required evidence, Status) — The record types shown (Internal policy, External regulation, Contractual) and the sentence “No guidance record is connected either”, POL-DATA-04 v2 · Sep 1, 2026, EU GDPR 2016 · May 25 2018 “Mapping draft”, POL-MODEL-02 v1, and the sentences “No certification or “compliant” badge is shown unless a certification record with issuer and scope exists. None does.” and “Catalogue owners — Not recorded” — Separate rows per version with effective from / to, an owner column, audit binding, the stale-on-new-version rule and a requirements-due table
- src/lib/m8/governance-case.ts · “Policy changed … Earlier decision retained, but not a current permission.” (policy v2 → v3) — The stale-on-policy-change behaviour and wording — Applied to every audit bound to the changed version
- /reviews/record · “Current policy SHA-256” beside the submitted policy identity — Current versus submitted policy identity on a review — Human-readable version labels beside the digests

#### Notes

■ OBSERVED the catalogue on /governance, its “not legally validated” chip, owners not recorded, and the policy v2 → v3 simulation. The AGR-FED-03 row of the static catalogue is left out: it belongs to data sharing (G03), not to reviewer workflow. ○ PROPOSED per-version rows, binding, requirements due. △ PROPOSED FIXTURE POL-DATA-04 v1 and v3 rows, the stale example, the four-item required-evidence list for POL-DATA-04 v2 (the static row reads “Agreement, notice, consent sample”) and the POL-MODEL-02 v1 row (the static row reads “v1 · superseded by v2 draft · All deployments · Superseded”; the page itself says that mention is not evidence that an operative policy was replaced, so the design keeps v1 in effect). Historic marketing footers are not evidence and are not reproduced. Original 57 Regulators/standards is navigation-only: intent “a standards page”; the versioned applicability view is designed from the current catalogue. Original 09 Investor/compliance: jurisdiction, requirement, owner and due date are carried as the requirements table; its report counts and statuses are not. Implementation child: a versioned catalogue record has no owning service issue; it would be raised against #83 once ownership is decided.

### G06-S10 · Case communications

- **Route:** `/governance/communications (proposed)`
- **Kind:** New screen
- **Issues:** #104 #109 #83 #112
- **Lede:** Messages about one audit to one permitted recipient, each with its delivery receipt. A message is called sent only when a receipt exists; otherwise you see exactly where it stopped and what you can do.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S10.draft` | Draft | Draft · not sent — Nothing has left this browser. No record, no notice, no audit event. |  |
| `G06-S10.failed` | Delivery failed | Not delivered · COM-0043 — The channel reported recipient_rejected on attempt 1 of 3 (9 Dec 2026 16:30 UTC). Nothing reached the Meridian Lending custodian. The message text is unchanged and no second copy was created. | Try again (attempt 2 of 3) |
| `G06-S10.review` | Commit point | Check before sending — To Ana Ribeiro (author, permitted for AUD-0061) · kind “Notice of assignment or triage” · channel in-app notice. Sending needs your reviewer assignment on AUD-0061 and this explicit action. The message will be stored with AUD-0061 and cannot be edited afterwards. | Send the message |
| `G06-S10.queued` | Queued | Recorded and queued · not sent yet — Stored as COM-0046 · event EVT-80d555. Waiting for the in-app channel. Until a receipt arrives this page does not say sent, delivered or received. | Check for a receipt |
| `G06-S10.acknowledged` | Delivered · acknowledged | Delivered to Ana Ribeiro — Receipt RCP-0046-A · in-app notice · delivered 10 Dec 2026 10:15 UTC · acknowledged 10:16 UTC · audit event EVT-80d560. This confirms delivery to the account. It does not confirm that the message was read, agreed or acted on. | See the governance lead’s activity record → `G06-S12` |
| `G06-S10.exhausted` | Attempts used | Not delivered after 3 attempts — COM-0043 failed 3 of 3 attempts. It stays “Delivery failed” and will not retry by itself. The audit shows the item as still missing. | Raise an issue → `G06-S07` |
| `G06-S10.notpermitted` | Not permitted | Action refused · nothing was recorded — COM-0044: Elena Sorokina holds a grant for AUD-0060 only. A message about AUD-0062 would disclose an audit outside her grant and jurisdiction label, so it was refused before recording. | Outside a grant: what is shown → `G06-S11` |
| `G06-S10.nochannel` | Channel not configured | Email delivery not configured — Notices stay in-app. External recipients without a workspace account cannot be reached from here today; the message stays a draft and nothing is recorded as sent. | Read the held decision → `G06-S14` |
| `G06-S10.offline` | Unavailable | Communications unavailable — Receipts could not be read. Delivery states are hidden rather than guessed; your drafts are kept in this browser. | Try again |
| `G06-S10.retrying` | Retry queued | COM-0043 · attempt 2 of 3 queued · not sent — The same message, text unchanged, is queued for a second attempt. No receipt exists, so it is not shown as sent or delivered and no second copy was created. |  |

#### Fields

| Field | Detail |
|---|---|
| audit | About audit · Choose the audit this message belongs to · AUD-0061 · ^.+$ |
| to | Recipient · Choose a person permitted for that audit · Ana Ribeiro — author · ^.+$ |
| kind | Kind · Choose the kind of message · Notice of assignment or triage · ^.+$ |
| body | Message · Write at least 20 characters; do not paste evidence here, attach it to the audit · ISS-0034 was triaged: Medium, due 17 Dec 2026. Please attach the reconciliation. · ^[^ ].{19,}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Messages | Records returned for your access: COM-0041 to COM-0045 = 5 = delivered 1 + queued 1 + failed 1 + refused 1 + draft 1. After “Send the message”: 6 (COM-0046 added) = delivered 1 + queued 2 + failed 1 + refused 1 + draft 1, then delivered 2 + queued 1 once its receipt arrives. While COM-0043 is retried: 5 = delivered 1 + queued 2 + failed 0 + refused 1 + draft 1. | integer |
| Permission used | The rule that allows this sender to message this recipient about this audit: same-organization evidence request, custodian named in a data agreement, or an external grant that names the audit. | text · access service |
| Delivered · acknowledged | A receipt exists with receipt ID, channel, delivered time and recipient-side acknowledgement time. The only state that may be described as sent. | state · delivery receipt |
| Queued · not sent | Recorded with an event ID; no receipt. | state |
| Delivery failed | Failure code from the channel plus attempt n of 3. No automatic retry after the third. | state · code · attempts |
| Refused · not permitted | Rejected before recording because no permission covers recipient and audit. Leaves no trace visible to the recipient. | state |
| Receipt | RCP-<message>-<letter>: channel, delivered time (UTC), acknowledgement time (UTC). Retention period is an open decision. | record · delivery service (proposed) |
| Draft | Text held in this browser only: COM-0045. No record, no event ID, nothing the recipient can see. | state · local |
| Kind | Evidence request, Notice of assignment or triage, or Reminder. The kind decides which permission is checked. | enumeration |
| Record | The event ID the service returned when it stored the message; “—” for a draft and for a refused message, because neither was stored. | EVT ID · review service |
| Read / agreed | Not measured. No screen claims a message was read. | not available |

#### Keyboard and focus

- Tab: tiles, ledger region (arrow keys scroll it), row actions “Continue the draft — COM-0045” and “Open the request — COM-0041”, then About audit, Recipient, Kind, Message, “Review this message”, then the state action.
- Invalid submit: the status line reads “Fix the highlighted fields. Nothing was saved.” and each invalid field is marked aria-invalid with its own message; focus stays on the submit button so the summary is read first.
- The delivery state is text in its own cell, never colour or icon alone; failure rows carry “Delivery failed” as the first words of the cell.
- “Send the message” → status “Recording the message…”, then focus to the heading “Recorded and queued · not sent yet”. A later receipt is announced once as “Delivered to Ana Ribeiro”.
- Failure is an alert; “Try again” keeps focus on the status line and announces the attempt number.
- Escape in the inline withdraw confirmation cancels and returns focus to Withdraw.

#### Narrow widths (390 / 320)

- 390: ledger becomes cards ordered: delivery state, message ID and audit, recipient, receipt or failure, record; compose form one column.
- 320: receipt line wraps into three short lines (ID, delivered, acknowledged).
- 200% zoom: ledger keeps its scroll region; the commit-point panel is in normal flow, not sticky.

#### Reuse

- /governance · disabled tab “Correspondence” (title “Prototype only — this interaction is not connected”) and the case note “No legal sign-off, actual permission grant, external correspondence or deployment occurs.” — The intent only, and the honest statement that nothing is sent today — The whole message record, permission check, receipt and failure design
- /admin · admin states “Missing integration — Email delivery not configured — Notices stay in-app.” and the suspend review “Notice: In-app message (simulated); email not sent” — The channel truth and its wording — A per-message delivery state that depends on a receipt
- /reports · “Delivery and scheduling are previews until a messaging service exists.” — Same boundary for report delivery (G08) — Shared receipt pattern so G06 and G08 show delivery the same way
- /collaboration · h1 “Projects and source-linked collaboration”, unsubmitted invitation and discussion drafts — Session-local drafts with review before keeping — Recipient permission check bound to an audit
- B8Collab board · CommitPointSummary — Commit-point summary — “Authority needed” and “what will be stored” lines

#### Notes

■ OBSERVED “Correspondence” is a disabled tab; email delivery is stated as not configured; reports state delivery is a preview. ○ PROPOSED message record, permission check, receipt and retry. △ PROPOSED FIXTURE COM-0041 to COM-0046 and RCP IDs. This prototype sends nothing. Original 51 Regulators/communications is navigation-only (“not found” body): it evidences an intended correspondence page and no action design; case, recipient, permission, draft, delivery failure, retry, acknowledgement and audit ID are all designed here. Original 56 Regulators/regulator “send communication” entry carried forward. Implementation child: the message record belongs under #83; the delivery receipt service has no owning issue yet and is shared with report delivery (#108). Prototype limit: the form checks one field at a time, so it cannot tie the recipient to the chosen audit; the service refuses a mismatch, as the form hint says.

### G06-S11 · Review roles and what each can do

- **Route:** `/admin (section “Current authorized access · read only”) → /governance/roles (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #112 #104 #83 #95
- **Lede:** Compare an internal reviewer with an authorized external reviewer: what each can see, what each can change, and how jurisdiction and assignment limit both. This page explains access; it does not grant it.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S11.internal` | Internal · assigned | You can view all audits and act on yours — Tomás Weber is a member of the organization with the review role and is assigned to AUD-0061. Change actions are offered there and only there. | Open the model audit → `G06-S04` |
| `G06-S11.external` | External · in grant | Authorized external reviewer · view only — Elena Sorokina sees AUD-0060 and the evidence items the grant names, under jurisdiction label EU (example), until 31 Jan 2027. No change action is offered. Whether an external reviewer may record an observation is an open decision. | Read the held decision → `G06-S14` |
| `G06-S11.unassigned` | Internal · not assigned | You can read but not act — On AUD-0062 you are a reader. The controls for findings, decisions and requests are absent, with one sentence saying who is assigned (Leila Haddad). | Open the dataset audit → `G06-S05` |
| `G06-S11.outside` | External · outside jurisdiction | Audits outside your grant are not listed — AUD-0062 and AUD-0063 carry the label Switzerland (example) and are not named in GRANT-EXT-07. They do not appear, are not counted and cannot be searched for. A direct link shows “Review record unavailable” with no detail. | Back to governance → `G06-S01` |
| `G06-S11.author` | Author or custodian | You can supply evidence, not decide — Ana Ribeiro authored RUN-2292. She sees AUD-0061, can supply evidence and remediation and reply to requests. She cannot triage, resolve or decide on her own work. | Open evidence requests → `G06-S06` |
| `G06-S11.revoked` | Grant revoked | External access was revoked on 12 Dec 2026 — GRANT-EXT-07 was revoked by Ana Ribeiro. Nothing from AUD-0060 is shown from the next request on. This page cannot recall what was already seen or downloaded. | Back to governance → `G06-S01` |
| `G06-S11.unavailable` | Unavailable | Your role could not be read — The access service did not answer. No role is assumed: the page does not fall back to an earlier role or to “no access”. The role table describes roles in general and says nothing about yours until the read succeeds. | Try again |
| `G06-S11.generic` | Generic refusal | Access refused · cause not stated — The service refused access without saying whether the profile, the organization, the assignment or the jurisdiction is the cause. No cause is guessed here. Nothing from the audit is shown. | Back to governance → `G06-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Internal reviewer | A member of the organization holding the review role. May read all audits in the organization; may change only audits assigned to them. | role · organization membership + assignment |
| Authorized external reviewer | A non-member holding a time-limited grant naming specific audits, a jurisdiction label and evidence items. View only as designed. | role · grant record (proposed) |
| Jurisdiction label | A routing label on audits and grants. A grant shows an audit only when the audit is named in the grant and carries the grant’s label. Not a legal determination. | label |
| Governance lead | A member of the organization holding an organization role the server admits to the activity feed plus the “assign audits” permission: Leila Haddad. May start, assign and extend audits and triage; when also assigned as reviewer (AUD-0060, AUD-0062, AUD-0063) she acts there as an assigned internal reviewer. | role · organization role + permission |
| Author or data custodian | The person recorded as author of a run or custodian of a dataset: Ana Ribeiro for RUN-2292, Priya Nair for SNP-0029. May supply evidence and remediation; may never triage, resolve or decide on that subject. | role · derived per subject |
| Internal reviewers | Members holding the review role: Tomás Weber and Leila Haddad = 2. | integer |
| External grants | Grant records for non-members: GRANT-EXT-07 = 1 (demo example). | integer · grant record (proposed) |
| Actions listed | Rows in the matrix: 3 View + 7 Change = 10. | integer |
| Valid | First and last UTC day of a grant. Expired = the last day has passed; revoked = withdrawn earlier by the granter. Both show nothing from the audit. | date range |
| View | Reading without creating any record other than an access event. | permission kind |
| Change | Any action that creates a record: assignment, request, finding, resolution, decision, message. | permission kind |
| Not listed | The audit is absent for this caller: not counted, not searchable, no detail on direct link. | visibility |
| Actions an external reviewer can change | Count of “Change” rows with Yes in either external column: 0 of 10 actions (7 change rows, all No). | n of m |
| Days left | Grant end − today: 31 Jan 2027 − 10 Dec 2026 = 52 days. | whole days · UTC |
| As the server allows | GET /v1/audit decides per role; at eace4cf7 the allowlist excludes the reviewer and support roles (403 permission_denied), and draft #1085 scopes events by subject without changing that gate. The page shows what is returned. | server-decided |
| No today · reviewer role refused | The server answers 403 permission_denied to the reviewer role on the activity feed. Whether reviewers get a feed scoped to their audits is an open decision; each audit keeps its own history. | server-decided · open decision |

#### Keyboard and focus

- Tab: tiles, the grant card and its button “View as this external reviewer”, matrix region, state actions.
- The matrix has row headers (action) and column headers (role); a screen reader announces “Record the audit decision, External reviewer · audit in grant, No”.
- Cells are text (“Yes”, “No”, “Not listed”), not icons.
- The matrix scroll region is focusable; arrow keys scroll it; the first two columns stay visible.

#### Narrow widths (390 / 320)

- 390: a role picker (native select, 44 px) above the matrix shows one role column at a time beside Action and Kind.
- 320: same, with the action text wrapping; the grant becomes a definition list.
- 200% zoom: the one-role layout is used; no horizontal page scroll.

#### Reuse

- /admin · h1 “Administration and effective access”, section “Current authorized access · read only”, sentence “Available administrative actions: none. Role assignment, suspension, deletion, credentials and notices require their own authorized service interfaces.” — The effective-access reader and the statement that this page grants nothing — A review-role matrix that separates view from change and internal from external
- /governance · “Act in the sample case” with sample actors “author / custodian”, “independent assigned reviewer”, “independent release authority” and “Switching the sample actor demonstrates separation of duties. It does not sign in as another person.” — Separation of duties between author and reviewer — Assignment, governance lead and external columns
- /reviews/record · refusal “Your current membership or review assignment does not permit access.” and “Review record unavailable” — Refusal wording — Use for audits outside a grant with no extra detail
- src/lib/m8/governance-case.ts · “The live reader may receive a generic denied response without enough information to diagnose its cause.” — The generic-refusal honesty rule — A dedicated generic state

#### Notes

■ OBSERVED /admin states that no administrative action is available; the review reader refuses by membership or assignment; a viewer reading a review receives 403 review_scope_required (#112 probe). External reviewer access is named in #83 scope and was NOT exercised. ○ PROPOSED the matrix, grant record and jurisdiction rule. △ PROPOSED FIXTURE GRANT-EXT-07 and Elena Sorokina (fictional person and authority). Signed-in tenant paths need additional validation. The six missing-profile captures give no role design; Original 56 Regulators/regulator shows a supervisory overview scoped to “permitted entities”, which this matrix makes explicit. Implementation child: the grant record and role gate belong under #83 with the #112 administration reader.

### G06-S12 · Organization activity

- **Route:** `/admin/activity`
- **Kind:** Reuse + new state
- **Issues:** #112 #83 #104 #109
- **Lede:** Events your current access allows, as the service returns them, oldest first. Follow an event to the audit it belongs to when you are allowed to read that audit.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S12.loaded` | Loaded | 10 events you can view — Shown exactly as returned, oldest first. The server returns at most the 100 newest events your access allows; older events cannot be paged here, so this is not the complete history. | Open the audit queue → `G06-S02` |
| `G06-S12.role` | Role refused (403) | Your role cannot read the activity feed — The server refused this role. This is an access refusal, not a missing record or an empty feed. (HTTP 403 · permission_denied) The reviewer and support roles receive this answer today, so an assigned reviewer confirms a recorded action in the history of the audit itself. | Open the audit queue → `G06-S02` |
| `G06-S12.loading` | Reading | Reading activity… — Nothing earlier is shown while reading. Leaving the tab clears the list; returning reads again before anything is displayed. | Read again |
| `G06-S12.empty` | Empty | No activity you can view — The server found no events your current access allows. Events may exist that you cannot see. To see activity here, an audit you can read must have at least one recorded action. | Open the audit queue → `G06-S02` |
| `G06-S12.signin` | Sign in (401) | Sign in to read activity — The request carried no valid credential. Nothing about this organization’s activity was returned. (HTTP 401 · unauthorized) | Back to governance → `G06-S01` |
| `G06-S12.notmember` | Not a member (403) | You are not a member of this organization — Activity is only available to members. This is an access refusal, not a missing record. (HTTP 403 · membership_required) An external reviewer sees this state: their grant covers a named audit, not the organization feed. | See what your role can do → `G06-S11` |
| `G06-S12.unavailable` | Unavailable | Activity unavailable — The activity service did not answer. Try again; no earlier or other-role activity is shown meanwhile. (HTTP 503) | Try again |
| `G06-S12.filters` | Filters not available | Activity cannot be filtered yet — This list holds at most the 100 newest events you can view and cannot be filtered by severity or scope. A filter over only these events could hide older matching events, so none is offered. | Open issues → `G06-S07` |
| `G06-S12.confirmed` | After your actions | 14 events you can view · your triage and message are recorded — Read again at 10:20 UTC. The four newest events are the triage of ISS-0034 (EVT-80c7e9) and message COM-0046: queued (EVT-80d555), delivered with receipt RCP-0046-A (EVT-80d560) and acknowledged by Ana Ribeiro. Shown exactly as returned, oldest first. | Open the audit queue → `G06-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Events you can view | Number of items in the response. Read at 10:05 UTC: 10 (1 on 9 Dec 2026 + 9 on 10 Dec 2026). Read again at 10:20 UTC (state “After your actions”): 14 = 10 + the triage of ISS-0034 + 3 events for COM-0046. Never described as all history. | integer · GET /v1/audit |
| Limit | The server returns at most the 100 newest events the caller may read; filtering happens before the limit. | integer · contract in draft #1085 |
| When (UTC) | createdAt exactly as returned. | ISO 8601 UTC |
| Event | kind as returned by the server, shown with a plain-language label when one is known; unknown kinds are shown as returned. | text |
| Subject | subjectType · subjectId as returned. | text + ID |
| Actor | actorId, or “System” when null. | ID or System |
| Case | The audit an event belongs to, when the event carries a case reference and the caller can read that audit. Read at 10:05: 9 of 10 (AUD-0060 1, AUD-0062 2, AUD-0061 6). Read at 10:20: 13 of 14 (AUD-0061 10). In both, 1 event (project access checked) has none. Needs a case reference in the event payload (open decision). | audit ID or “No case” |
| Sample versus service events | Rows on this design are proposed fixtures. In the product the table shows service events only; sample history from the demo pages never appears here. | provenance |

#### Keyboard and focus

- Tab: heading, status line, table region, “Open case” actions in row order, “Back to administration”.
- Status changes (“Reading activity…”, “10 events you can view.”) are announced in the existing polite live region; refusals and unavailable use role alert.
- “Try again” moves focus to the heading “Organization activity you can view” when the read finishes (existing behaviour).
- “Open case” is named with its audit: “Open case AUD-0061, Finding opened”. Back returns to the same row.

#### Narrow widths (390 / 320)

- 390: each event becomes a card: time, event (as heading), subject, actor, case action (44 px).
- 320: ISO timestamps wrap after the date; IDs never truncate.
- 200% zoom: the table keeps its focusable scroll region.

#### Reuse

- /admin/activity · h1 “Organization activity”, lede “Events your current access allows, as the owner API returns them. Nothing is hidden or added in the browser.”, h2 “Organization activity you can view”, table caption “Activity events returned for your access, oldest first” (When (UTC), Event, Subject, Actor), link “Back to administration” — The whole reader: no client-side filtering, clear on tab leave, re-read on return, focus to the heading after “Try again” — A fifth column “Case” with an “Open case” action, and a more useful empty state that says what would make events appear
- src/lib/m8/audit-activity.ts · titles “Sign in to read activity”, “You are not a member of this organization”, “Your role cannot read the activity feed”, “Activity unavailable”, and “No activity you can view.” — All five texts word for word, with their HTTP status and error code — The explanation of what an external reviewer sees, and the no-filter state
- B6Review board · ScrollableLedger — Ledger pattern — Row action naming

#### Notes

■ OBSERVED the reader, its six states and its wording at eace4cf7; #112 comments: server-side scoping of GET /v1/audit is in draft #1085, not merged. ○ PROPOSED the Case column, event-to-case navigation and the empty-state sentence. △ PROPOSED FIXTURE all event rows and labels. The default read (10:05 UTC) comes before the triage of ISS-0034 and message COM-0046, matching the issues list and communications as first shown; the state “After your actions” is the 10:20 read reached from the delivered message (real event kinds come from the service). ■ OBSERVED in the #112 thread: the GET allowlist refuses the reviewer and support roles (403 permission_denied) and draft #1085 leaves that gate unchanged, so the loaded example is shown for a governance lead holding an admitted organization role and the reviewer sees the refusal state; whether reviewers get a scoped feed is listed in the open decisions. Filters: GET /v1/audit takes no query parameters and the reader must not filter in the browser. Original 49 Regulators/activity shows real design cues: a chronological feed with organization, date and severity. The chronology and case navigation are carried forward; its sample events and severities are not, and severity filtering waits for a contract. Implementation child: a case reference in each event and any filter belong to the GET /v1/audit contract in #83 / draft #1085; the reader change belongs under #112.

### G06-S13 · Review workload and outcomes

- **Route:** `/governance/analytics (proposed)`
- **Kind:** New screen
- **Issues:** #104 #112 #96 #83
- **Lede:** Counts of audits and issues in a chosen window, each with its definition and denominator. Open the records behind anything that needs attention. No compliance score or rating is shown.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S13.loaded` | Loaded | Figures for 1 Sep – 10 Dec 2026 — Every figure counts only audits and issues you can read. Another role may see different totals. | Show 1 Jun – 31 Aug 2026 |
| `G06-S13.nodata` | No data in period | No audits in this period — For 1 Jun – 31 Aug 2026 no audit you can read was opened or closed. Completion and overdue share are shown as “No audits in this period”, not as 0%, because the denominator is zero. | Show Sep – Dec 2026 |
| `G06-S13.thin` | Insufficient history | Median resolution time is not shown yet — Only 1 audit was closed in the window (AUD-0058: opened 26 Oct 2026, closed 2 Dec 2026, 37 days). A median needs at least 5 closed audits. The single observation is listed, not summarized. | Open AUD-0058 → `G06-S02` |
| `G06-S13.partial` | Scoped view | You are seeing part of the organization — A reviewer who can read only some audits sees totals for those audits. The page says “audits you can read” in every label and never shows an organization-wide figure to a scoped role. | Roles and permissions → `G06-S11` |
| `G06-S13.unavailable` | Unavailable | Figures unavailable — The aggregate could not be computed because the audit list did not load. No earlier figures are reused and nothing is shown as zero. | Try again |
| `G06-S13.denied` | Refused | Your role cannot read review analytics — An authorized external reviewer has no access to workload figures. This is a refusal, not an empty result. | Back to governance → `G06-S01` |
| `G06-S13.export` | Export saved | Figures saved to this device — File review-figures-2026-09-01-to-2026-12-10-draft.csv was created in this browser from the figures on this page. Its first line reads “Audits you can read · window 1 Sep – 10 Dec 2026 · Draft · not filed”. It holds the six tiles, the audits and issues table and the definition of each figure. Nothing was sent or filed, and another role may see different totals. | Back to the figures |
| `G06-S13.exportdenied` | Export refused | Your role cannot export review figures — An authorized external reviewer cannot download workload figures. No file was created. Your grant covers reading the audits named in it only. | Back to governance → `G06-S01` |
| `G06-S13.exportnodata` | Nothing to export | No figures to export for 1 Jun – 31 Aug 2026 — No audit you can read was opened or closed in this window, so no file is created. An empty file would look like a statement that there were zero audits. | Show Sep – Dec 2026 |

#### Chart → table

Audits opened and closed per month (audits, Month (Dec to 10 Dec 2026)). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Window | Audits are counted by opened date and by closed date inside 1 Sep 2026 – 10 Dec 2026 inclusive, UTC dates. | date range · chosen by the user |
| Audits opened | Audits with opened date in the window: Oct 1 (AUD-0058), Nov 1 (AUD-0060), Dec 4 (AUD-0061, 0062, 0063, 0064) = 6. | integer |
| Audits closed | Audits with closed date in the window: AUD-0058 on 2 Dec 2026 = 1. | integer |
| Completion | Closed in window ÷ opened in window × 100 = 1 ÷ 6 = 16.7%. Shown with numerator and denominator; “No audits in this period” when the denominator is 0. A workload measure, not an outcome or compliance measure. | % · 1 decimal |
| Open and overdue | Open audits with due date before today ÷ open audits × 100 = 1 ÷ 5 = 20.0%. | % · 1 decimal · as of today |
| Median resolution time | Median of (closed date − opened date) in whole days over audits closed in the window. Shown only with ≥ 5 observations (proposed). AUD-0058: 26 Oct → 2 Dec 2026 = 37 days. | days |
| Open issues at Critical | Open issues with severity Critical ÷ open issues: 0 of 6. The one Critical issue (ISS-0029) is closed. | n of m |
| Open | Audits: opened in the window and not closed by 10 Dec 2026: Opened 6 − Closed 1 = 5 (model 3 − 1 = 2, dataset 3 − 0 = 3). Issues: Total − Closed, all dates: 7 − 1 = 6. | integer · per row |
| Total (audits and issues table) | Audits rows: audits opened in the window (all 6 audits you can read were opened in it). Issues rows: every issue you can read, of any date (7). Each group of rows sums to its “all” row: severity 1 + 2 + 2 + 1 + 1 = 7; category 2 + 0 + 0 + 1 + 1 + 2 + 1 = 7. | integer |
| Open and overdue (audits and issues table) | Open records whose due date is before 10 Dec 2026. Audits: AUD-0060 (dataset, due 4 Dec). Issues: ISS-0021 (Medium, Disclosure, due 30 Nov). ISS-0030 is due today and is not overdue. | integer · as of today |
| Issues by severity | All 7 issues you can read, by severity at triage: Critical 0 open + 1 closed, High 2, Medium 2, Low 1, Not set 1; open 6 + closed 1 = 7. Not limited to the window. | integers · as of 10 Dec 2026 |
| Issues by category | All 7 issues you can read, by the category recorded at triage (proposed taxonomy: Privacy and data rights = permitted use, consent and disclosure of personal or confidential data; Security = access control, credentials, exposure of systems; Bias and fairness = unequal treatment of groups by a model or dataset; Data quality = missing, unreconciled or unsourced inputs; Model method = leakage, specification or validation faults; Disclosure = claims and reports that misstate a result). ISS-0030, ISS-0031 Privacy; ISS-0033 Data quality; ISS-0029 Model method (closed); ISS-0021, ISS-0032 Disclosure; ISS-0034 Not set (not triaged). Open 2 + 0 + 0 + 1 + 0 + 2 + 1 = 6, closed 1, total 7. A zero row means no issue you can read carries that category; it is not a statement that no such risk exists. Not limited to the window. | integers · as of 10 Dec 2026 · proposed classification, owner undecided |
| Export these figures | A CSV file created in the browser from the figures currently shown: first line the label “Audits you can read · window <start> – <end> · Draft · not filed”, then the six tiles with numerator and denominator, the audits and issues table and one definition line per figure. Refused for external reviewers; not offered when the window has no audits. Not evidence of filing. | file · local · UTF-8 CSV |
| What needs attention | Four items taken from single rows, each naming its source list, date and affected record: AUD-0060 overdue 6 days, ISS-0034 not triaged, COM-0043 failed on attempt 1 of 3, AUD-0064 not assigned. No trend or forecast. | rows · audit queue, issues, communications |
| Assessment outcome | Not aggregated. Approved, approved with conditions, changes requested and rejected stay on each audit; completion, outcome and release eligibility are three different things. | not shown as a rate |

#### Keyboard and focus

- Tab: window control, tiles (read as a list), chart toggle “Exact values table”, the four attention cards (each opens the named record), table regions, “Export these figures”. In the product a tile can also open the rows it counts; on this board drill-down is through the cards.
- Changing the window announces “Figures updated for <window>” in a polite status region and keeps focus on the control.
- Each tile is read with numerator and denominator: “Completion 16.7 percent, 1 of 6”. Each card action names its record: “Open AUD-0060”.
- The chart has a text alternative (the note) and the exact table; bars are not individually focusable.
- “Export these figures” is a button after the tables; on success it announces “Figures saved to this device · draft, not filed” and focus moves to the state heading; a refusal or “nothing to export” is announced as a status and focus moves to its heading.

#### Narrow widths (390 / 320)

- 390: tiles 2 per row; the chart shows 4 month groups at full width; insight cards stack; tables scroll in their regions; “Export these figures” is a full-width 44 px button below the tables.
- 320: tiles one per row with numerator and denominator on a second line.
- 200% zoom: the chart is replaced by its exact table by default; nothing below 12 px.

#### Reuse

- /governance · static queue and case states — The audit and issue records being counted — Aggregates with stated denominators and drill-down
- /admin · collapsed reference note “Trade counts and revenue aren’t shown per user — they don’t apply to most roles.” — The rule of not showing figures that do not apply to a role — “Audits you can read” wording on every figure
- B4Analysis board · chart with exact-values table; G04 “Insufficient history” state — Chart-to-table access and the insufficient-history pattern — Applied to review workload

#### Notes

○ PROPOSED everything on this screen; no aggregate exists at eace4cf7. △ PROPOSED FIXTURE all counts, derived from the six audits and seven issues on this board and verified. Original 50 Regulators/analytics shows real design cues (trend, categories, issue distribution, completion rate, resolution time, critical issues): the measures are carried forward with definitions, denominators, a window, drill-down and a no-data state; its values are not. Original 54 Regulators/insights (recommendations): redesigned as four evidence-linked items with source, period, affected entity and next permitted action; no trend or resource claim is inferred from a mockup. The original issue distribution by category is carried forward as the “Issues by draft category” rows under a proposed taxonomy whose owner is an open decision. Window choice: the product offers a date-range control; this board shows the two windows as states (“Loaded” for 1 Sep – 10 Dec 2026 and “No data in period” for 1 Jun – 31 Aug 2026), switched by the state button, because a form here always lands on one fixed state. Original 56 Regulators/regulator “export”: carried forward as a scoped local export with a role refusal and a no-data state; the format is an open decision. Implementation child: the aggregate read belongs under #83 once the audit list exists; shared chart and state components under #96. The issue counts by severity and by draft category are rows of the one audits and issues table, so “Unavailable”, “Refused”, “Export refused” and the no-data states show no figures at all.

### G06-S14 · External reviewer access and formal submissions

- **Route:** `/governance/external (proposed · held)`
- **Kind:** Gated decision concept
- **Issues:** #83 #104 #112 #109
- **Lede:** Two things are not part of the product today: giving a real supervisory authority access to audits, and filing anything with one. This page shows the decision that is needed and what you can do meanwhile.
- **Gated decision:** Grant external access or file with an authority — Granting a person outside the organization access to audit evidence, or submitting an audit pack to a supervisory authority, has legal effect and discloses private data. The product has no agreement, no verified authority identity, no filing format and no delivery receipt for either. Nothing here grants access, sends or files.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G06-S14.held` | Held | Held until the owner decides — No option is chosen. Granting external access or filing stays unavailable until the owner decides. | Back to governance → `G06-S01` |
| `G06-S14.local` | Local pack only | Audit pack saved to this device — File audit-pack-AUD-0061-draft.json was created in this browser from the audit you can read. It is labelled “Draft · not filed · not acknowledged by any authority”. Nothing was sent and no record of a submission exists. | Back to the model audit → `G06-S04` |
| `G06-S14.norecord` | No agreement | No agreement with an authority is recorded — “None recorded” means the product holds no agreement. It does not mean the organization has none, and it is not a compliance finding. | Roles and permissions → `G06-S11` |
| `G06-S14.denied` | Not your decision | You cannot request external access from here — Reviewers cannot grant or request access for people outside the organization. The workspace owner and the commercial owner decide. | Open the audit queue → `G06-S02` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Agreement with an authority | A signed document naming the authority, the jurisdiction, the audits or categories covered and the permitted evidence. None recorded. | record · legal / compliance |
| External grant | A time-limited, audit-named, view-only access record for a non-member. Unavailable is not zero: there is no grant service to count from. | record · proposed |
| Formal submission | Delivery of an audit pack to an authority with an acknowledgement receipt from the authority. Not a product function. | held |
| Audit pack | A local JSON file of one audit: subject IDs and versions, checklist, findings, decisions, receipts. Created in the browser; labelled draft; not evidence of filing. | file · local |
| None recorded | The product holds no such record. Different from “Unavailable” (there is no service to ask) and from zero (a service answered with a count of 0). | vocabulary |
| Filed / submitted | Words reserved for a state backed by an authority’s acknowledgement. Never shown today. | reserved |

#### Keyboard and focus

- Tab: summary tiles, held panel (heading, text, options list, disabled action with its reason announced via aria-describedby), options table, state actions.
- The held action is a real button with aria-disabled and a visible reason; Enter on it moves focus to the reason, it never opens a dialog.
- “Download a local audit pack” (state “Local pack only”) announces “Audit pack saved to this device · draft, not filed”.
- Back returns to the Roles screen row that linked here.

#### Narrow widths (390 / 320)

- 390: options become a numbered list; the options table becomes four cards.
- 320: the held reason wraps under the disabled button; button stays 44 px high.
- 200% zoom: single column; nothing clipped.

#### Reuse

- /reports · local JSON download with “Preview JSON export” — The local, labelled export pattern — An audit-scoped pack with a “Draft · not filed” label
- /reviews/cash · “download only the approved bytes … An earlier approval grants no continuing access.” — The rule that a download rechecks current access — Applied to the audit pack
- /governance · “No certification or “compliant” badge is shown unless a certification record with issuer and scope exists.” — The no-badge rule — Extended to “filed” and “submitted”
- B7Market / G04 boards · held decision panel — Held-panel layout with owner, prerequisite and options — Regulatory variant

#### Notes

■ OBSERVED external regulatory operations were NOT exercised in the 10 Dec audit; /governance states that no legal sign-off or external correspondence occurs. ○ PROPOSED the held concept and its options. Nothing here grants, sends or files. The regulator captures (Original 49 to 57) describe a regulator-side product; whether GeFi serves an authority directly is this decision, not an inherited requirement. The historic footer badges are unverified marketing and are not reproduced. Implementation child: none until the owner decision; it would be raised against #83.

## Dependencies

- The scoped review service in #83 (open): review requests, findings, remediation, decisions and immutable actor / time / reason history tied to an exact model version, artifact and dataset digests. /reviews/record already reads one submitted review through GET /v1/governance/reviews/:id and offers finding, decision and release forms; this board adds the queue, assignment, due date and evidence exchange around it.
- A list contract for audits: there is no service route that lists reviews for a caller. The queue (G06-S02) needs one that returns only the audits the caller may read, with subject, exact version, scope, standard version, jurisdiction, assignee, due date and effective status. Until it exists the queue is a proposed fixture.
- An assignment and due-date record: who assigned, who is assigned, when it is due, and the rule that the author or data custodian of the subject cannot be its reviewer. /reviews/record already enforces assigned-reviewer and requester separation for one review; due dates are not in that contract.
- An evidence request record: audit, item requested, recipient, permission used, due date, reply with attached evidence ID and digest, and withdrawal. Nothing like it exists at eace4cf7; /governance shows only a disabled “Request from custodian” label.
- A message delivery service with a per-message receipt (channel, delivered time, acknowledgement ID or failure code). /admin states “Email delivery not configured … Notices stay in-app” and /reports states “Delivery and scheduling are previews until a messaging service exists”. Until a receipt exists no message on this board is ever labelled sent.
- A versioned standards record: identifier, type (internal policy, external regulation, contract, guidance), version, effective from / to, applies to, required evidence, owner and source document. The catalogue on /governance is draft illustration with owners “Not recorded”.
- A role and grant model that separates internal reviewer from authorized external reviewer, carries a jurisdiction and an expiry, and separates view from mutation. GET /v1/audit visibility (#1085, draft) and the 403 review_scope_required refusal are the only server behaviours observed; external roles were not exercised.
- The activity feed contract from #112 / #1085: GET /v1/audit takes no query parameters, returns at most the 100 newest events the caller may read, oldest first, and refuses the reviewer and support roles with 403 permission_denied (route role gate, unchanged by #1085). Severity or scope filters and an event-to-case link need a contract change; the reader must not filter in the browser.
- Audits read model results and dataset rights where they already live (/reviews, /reviews/record, /data/rights). Nothing on this board requires, advertises or routes through FZKML or federation.

## Unresolved decisions

- External reviewer authority (owner: GeFi product owner with legal / compliance). Decide whether an authorized external reviewer is view-only or may also record an observation or request evidence, who may grant the role, and how the authority and person are verified. Blocks G06-S11 external columns and G06-S14. Until decided the external role is designed as view-only on named audits and nothing is granted.
- Formal submissions to a real supervisory authority (owner: GeFi commercial owner with legal / compliance). Needs an agreement with the authority, a filing format and a regulatory position. Blocks G06-S14. Until decided the product offers a local, labelled audit pack download only and never states that anything was filed.
- Jurisdiction model (owner: legal / compliance). Decide the list of jurisdictions, whether a jurisdiction belongs to the subject, the organization or the standard, and who confirms applicability. The designs use the labels “EU (example)”, “Switzerland (example)” and “Internal policy only” as proposed fixtures; legal applicability requires qualified review.
- Standards ownership and supersession (owner: policy owner / data custodian named by the organization). Decide who owns each catalogue record and whether a newly effective version makes open audits stale automatically (designed: yes, with the earlier decision retained) or only on reassessment.
- Compliance library (Original 09 Investor/compliance): decide whether a requirement library with jurisdiction, requirement, owner and next due date is a product surface. This board designs it as the “Requirements due” table inside standards (G06-S09) with no blanket status; a separate library route is undecided.
- Due-date policy (owner: governance lead). Decide default due periods per audit type, who may extend a due date and whether an extension needs a reason. Designed: the assigner sets and may extend with a recorded reason; “overdue” is display only and blocks nothing.
- Message channels (owner: GeFi product owner). Decide whether case messages go by in-app notice only or also by email, the retry limit (designed: 3 attempts) and how long a receipt is retained. Email stays “not configured” until a delivery service is accepted.
- Activity filters and case links (owner: API owner for #83 / #1085). Decide whether GET /v1/audit gains severity and subject filters and a case reference in each event. Until decided G06-S12 shows the feed unfiltered and offers “Open case” only for events whose subject is an audit the caller can read.
- Supervisor analytics threshold (owner: governance lead with finance methodology owner). Confirm the minimum of 5 closed audits before a median resolution time is shown and the default window (designed: 1 Sep 2026 to today).
- Activity feed for the reviewer role (owner: API owner for #83 / #1085 with the #112 owner). Today GET /v1/audit answers 403 permission_denied to the reviewer role, so an internal reviewer cannot confirm a recorded action in /admin/activity. Decide whether reviewers get the feed scoped to audits they are assigned to, or keep using each audit’s own history. Until decided G06-S12 is shown for a governance lead holding an admitted organization role, and the reviewer sees “Your role cannot read the activity feed”.
- Issue categories (owner: governance lead with the policy owner; Original 50 Regulators/analytics “issue distribution”). The category list is not defined in any service. Designed as a proposed taxonomy of Privacy and data rights, Security, Bias and fairness, Data quality, Model method, Disclosure, recorded by a person at triage, with “Not set” until then. Decide the list, whether one issue may carry more than one category, and whether the triage form (G06-S07) gains a required category field. Until decided G06-S13 shows these counts as rows labelled “Issues by draft category”.
- Analytics export (owner: governance lead with the GeFi product owner; Original 56 Regulators/regulator “export”). Designed on G06-S13 as a local CSV of the figures on screen, labelled “audits you can read · window · Draft · not filed”, refused for external reviewers and unavailable when the window has no audits. Decide the file format (CSV only, or also PDF), whether an export is recorded in the activity feed, and whether any role may export organization-wide figures.
- Scheduled reviews (Original 56 Regulators/regulator “scheduled reviews”): decide whether recurring audits are created automatically. Not designed; each audit on this board is started by a person.

## Acceptance evidence

- Audit acceptance test for G06: an authorized reviewer opens a specific case (AUD-0061 from the queue), identifies its scope (“Use of the downside runway result in a board report”) and cited standard (POL-MODEL-02 v1 · Internal policy only), records an outcome (decision DEC-0061-1 or resolution RES-0032-1 shown as “Action recorded”) or sees a refusal (“Action refused · nothing was recorded”), and can retrieve the dated receipt (decision / resolution ID with actor and UTC time in the audit history; delivery receipt RCP-0041-A for a message).
- Open /governance with an internal reviewer profile → the page states role “Internal reviewer”, the jurisdictions in scope, four working entry cards and one held card (formal submission, no action); with a missing profile it shows “Reviewer profile unavailable” with the organization administrator as recovery owner, never a blank “not found” page.
- Queue with the six proposed audits on 10 Dec 2026 → tiles read Open 5, Overdue 1, Awaiting assignment 1, Due within 7 days 2, Closed 1; AUD-0060 shows “Overdue · 6 days”; searching “bank” returns AUD-0062 only.
- Start audit with assignee Ana Ribeiro on MDL-0007 v1.3 → refused with “Ana Ribeiro authored RUN-2292 and cannot review it”; nothing is recorded; the form keeps every entry.
- AUD-0061 → evidence checklist shows 7 received + 1 requested + 1 missing = 9; the result reads “Runway 19 months, first shortfall Aug 2028 (−258,662), Dec 2028 closing cash −1,446,713” with MDL-0007 v1.3, ASM-0007 v4 and RUN-2292 visible.
- Evidence request COM-0041 → shows “Delivered · acknowledged” only together with receipt RCP-0041-A; switch the same request to “Delivery failed” → no sent wording appears, the failure code and “Try again (attempt 2 of 3)” appear, and the draft text is retained.
- Resolution attempted by the author of the subject (Ana Ribeiro closing ISS-0032) → “Action refused · nothing was recorded”; closure by Tomás Weber → “Action recorded” with decision ID and the earlier history retained.
- Standards: POL-DATA-04 v3 becomes effective → AUD-0062 shows “Stale · reassess under POL-DATA-04 v3” and its v2 decision history stays visible.
- Communications ledger → 5 messages = 1 acknowledged + 1 queued + 1 failed + 1 refused + 1 draft; only COM-0041 carries a delivered time.
- Permission matrix → for the external reviewer every mutation cell reads “No”, AUD-0062 (Switzerland example) is not listed for an EU (example) grant, and an expired grant shows nothing from the audit.
- /admin/activity → loaded, empty, 401, 403 membership_required, 403 permission_denied and unavailable are six different texts; no client-side filter control is present; a caller with the reviewer role gets “Your role cannot read the activity feed” (403 permission_denied), never an empty list.
- Analytics for 1 Sep – 10 Dec 2026 → opened 6 (Oct 1, Nov 1, Dec 4), closed 1, completion 16.7%, overdue 1 of 5 open (20.0%), median resolution “Insufficient history — 1 closed audit”; an empty window reads “No audits in this period”, not 0%.
- Every screen at 390 px and 320 px: no horizontal page scroll, tables scroll inside their named region, all targets at least 44 px. Screen reader and signed-in tenant paths were not validated and are listed as open.
