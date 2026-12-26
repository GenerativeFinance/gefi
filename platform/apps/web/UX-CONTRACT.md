# GeFi frontend behavior contract

Sources: programme #57, master brief #94 and #95/#96/#112 acceptance criteria;
`src/app/(workspace)` is the PR #215 implementation being incrementally connected.
`../../apps/api/src/index.ts`, shared schema contracts and the calculation package
are implementation evidence. Auth/persistence and model/run contracts remain owned
by Sessions 01/02/03. This file does not declare their production behavior.

Visual identity and runtime token ownership: [DESIGN.md](DESIGN.md).
English UI; en-US numeric formatting; explicit USD and Jan 2027–Dec 2028 fixture
periods. Target WCAG 2.2 AA; full conformance and assistive-tech review are not claimed.

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Navigation/search | components/m8/shell.tsx + lib/m8/navigation.ts | route definitions | desktop sidebar / in-flow disclosure | local search tests + browser |
| Breadcrumb | components/m8/shell.tsx | known ancestor map | link / plain current item | no placeholder links |
| Scrollbar | src/app/globals.css | runtime CSS tokens | geometry only | computed style + narrow viewport |
| Recovery | components/m8/state-panel.tsx | explicit capability state | info / warning / error | browser + lint |
| Select/Listbox | native select on existing prototypes | platform-owned popup | native; behavior still to be migrated | no custom popup contract |
| Form | no service mutation in migrated shell | future versioned API contract | unavailable actions remain disabled | no fake receipts |
| CRUD | current backend demo endpoints are not connected to M8 | authenticated durable service contracts required | no production mode until accepted | integration handoff |
| Toast | no toast mutations in migrated shell | inline feedback | inline status/errors only | status live region |

## Navigation and dataset state

Global page search is transient session UI, deliberately not URL-persisted: it
searches only the small navigation index, not private object IDs, model records or
API results. Empty query shows no popup; no results explains how to recover; clear
and Escape reset it, with clear restoring input focus. Local search has no network
requests or race. Result links go to real pages/anchors. No Cmd+K shortcut is claimed.

The narrow navigation is an in-flow disclosure using aria-expanded/controls; it
preserves normal Tab order and does not trap focus. The skip link targets focusable
workspace content. Navigation does not change tenant/project or grant a role.
Project context opens the demo project, and attention opens existing home items;
neither pretends to be an org switcher or live notification inbox.

Route document title policy: each workspace page exports `{page} — GeFi` metadata.
Breadcrumbs use an ordered list and real mapped ancestors; unmapped ancestors are
plain text. Tables use horizontal overflow where comparison requires columns.
Focused content must not be obscured by sticky actions. No fixed viewport height
may constrain a shared form/page to fit a table.
A form that opens another address of its own page shows what the page shows, also
after Back and Forward. A choice made after the form was sent stays, even when the
page of the earlier choice arrives later. `FieldsFollowPage` does both; a test
requires it in every such form.
When a page has just loaded, nothing takes the focus from a control the reader has
already reached. A page title may take the focus when its page opens; it is not a
control, so it shows no ring (`FocusHeading`, `focus-on-mount.tsx`).

The public runway journey starts at `/explore/models?job=forecast-cash` or
`/use-cases/forecast-cash-runway`. Its model page is
`/explore/models/cash-flow-runway`, with `#try` targeting the calculator
region. The legacy `/explore/models/startup-runway-tracker` URL permanently
redirects there, preserving the query and fragment. Keyboard activation of a
`#try` link focuses the region. Tab then reaches the first calculator input.
Coming back from the save step, by its link or by the browser's Back, shows the
calculation sent there again and focuses its result heading. Until a reload, Back
from any other page of the site does the same for the result its address names.
A result kept in this browser comes back as after a reload: focus does not move to it.

## State and resilience

[Baseline inventory](docs/m8-baseline-audit.json) records original false affordances
at the exact PR #215 base; it is not a current passing interaction test. The
integration-review route exposes service gaps. Most module controls still require
migration. Do not retrofit this contract to label static interactions as working.

Current migrated shell has no async mutation, deletion, secret, permission or
billing operation, so there is no fabricated busy/success/receipt. Disabled mobile
actions show unavailable text. Future forms must own validation (noValidate,
field-associated errors, first-error focus), preserve drafts on failures and prevent
duplicate submissions. A backend failure must never fall back to fixture success.

Route error / 403 behavior: framework 404/render errors remain an outstanding
migration item. Do not present a mock no-access state as actual authorization, or
convert 403 into empty data. Future service adapters must preserve unavailable,
offline, denied and stale/conflict states and never expose raw errors/secrets.

## Migration and verification

First slice: shared shell and truthful audit. Next: typed registry/Builder adapters,
then shared run selection for scenarios/evaluation/explanation/review. Preserve the
existing fixture IDs and historical implementation; retire placeholders per module.

Run web test, lint, typecheck and production build; use pinned workspace Node/pnpm.
Run the skill's strict static project audit, record findings honestly, and exercise
page search success/no-results/clear, real navigation, keyboard skip/focus and
narrow disclosure. Check 1440/1024/390 and 200% reflow. No static tool proves
screen-reader usability or backend persistence. Record tested SHA, exact commands
and observations in the PR and docs. Remaining prototype drift stays explicit.

## Connected financial demo (Session 05 second slice)

`lib/m8/model-workspace.ts` owns the typed frontend registry and bounded fixture
adapter. `readRegistry` returns an explicit unavailable result for persisted or
unknown source modes; it never falls back to demo rows. Registry committed search,
class, project and sort live in GET URL parameters; native selects deliberately
use the operating-system popup. Clear is immediate; Apply commits the filter URL.
The dataset is a bounded six-record fixture list, not an unbounded API table.

`WorkspaceProvider` owns in-memory drafts, immutable local run snapshots and
unsubmitted decision drafts across workspace navigation. Browser reload resets
these values; deep links to gone local runs show an error instead of a baseline
substitution. A browser beforeunload warning protects unsaved local work. No
localStorage, fake auth token, new service endpoint or server receipt is used.

`FinancialJourney` reuses those snapshots on Builder, Scenario Studio, Evaluation,
Reviews, Governance and Reports. Only input edits are available; formula editing
is unsupported. Fields own finite/bounded validation, first-error focus and clear
correction text. Changed values retain original baselines but mark the selected
run stale against the draft. User-defined input overrides carry an explicit local
source/owner. Equal snapshots are reused; repeated clicks cannot append duplicates.

Narrative is deterministic formatting of exact selected-run values, with source
links, not a configured LLM. Review decisions are unsubmitted session drafts bound
to one run, never authorization or final approval. JSON downloads create actual
local files with exact inputs, periods, citations, unrecorded-review/verification
labels and the unsubmitted draft when present. No server artifact persistence,
external delivery or permission grant is implied. Old M8 design examples remain
collapsed and labelled separately from current selection. Tables preserve column
readability through horizontal scroll rather than compressing text into letters.

## Dataset / evidence interaction slice

`data-workspace.ts` owns typed versioned metadata, bounded validation and scoped
structural inspection. `DataWorkbench` reuses those records across data/federation/
evidence routes. Local metadata drafts remain unregistered, unreviewed and not
connected; duplicates reuse the same record. Dates are explicit ISO UTC, including
event versus availability order. No raw records or credentials are requested.
Dataset switching resets inspection results instead of carrying evidence to another
context. Unknown/gone versions fail specifically; no substitution occurs.

Next Form owns GET navigation for registry filters and dataset selection so browser
memory survives ordinary in-app navigation. Applied filters are separate from
uncommitted search text. The prototype's schema/purpose checks do not replace an
accepted backend model manifest, policy decision or enrollment.

Only one of four dataset fixtures passes the declared metadata check; quorum stays
blocked. A matching envelope is still verifier-unavailable. Every supplied verified
field is untrusted; there is no real Verified path without an authenticated supported
receipt. Stale, rights, currency, schema and offline reasons remain separate. Old
progress/registration/evidence mocks are labelled collapsed reference examples.

## Remaining module drafts / final interaction pass

`module-workflows.ts` and `ModuleWorkbench` own the bounded UI previews for existing
fixture descriptors, paper proposals, invitation/task/funding drafts, guides and
operation/account inspection. `DraftField` owns simple unsubmitted text/email
fields with labels, correction text and first-invalid focus. Forms review a frozen
payload before retaining it; edits invalidate a preview and task source selection
cannot silently retarget it. Consequential backend actions remain disabled.

WorkspaceProvider deduplicates immutable browser-memory draft payloads by kind,
exact scope and fields. These are not database audit events or service receipts.
Reload warning and explicit reset boundaries apply. The paper proposal only uses
fixed PF-01 prices, declared fees and whole-share rounding; no orders/fills occur.
License-use drafts do not grant rights or charge anything. Invitation previews
send no email/token and cannot enroll participants or confer dataset rights.

Guides name supported fixture versions, link into the real demo and return to the
guide. Read markers remain local, not certification. Deployment/admin controls
inspect intended effects or independent account/identity/membership design states;
they do not authorize or apply changes. Raw project/role state remains controlled
by future accepted service contracts.

Home counts derive from typed MODELS/DATASETS and provider snapshots/drafts; no
unrelated dashboard numbers are presented as measured live activity. The shell's
read-only project context names the actual demo project for financial/ML routes
and links to its registry filter; cross-project discovery is labelled All demo
projects. The original component/state gallery is reference material; the primary
state preview clearly distinguishes zero/unknown/unavailable/not measured.
