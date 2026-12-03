# Canonical GeFi web application

Every new product screen, marketing/content migration and design implementation
targets **`platform/apps/web`** (Next.js / React / TypeScript). See
[ADR-0001](../../docs/architecture/ADR-0001-canonical-platform.md) and the
[URL migration map](../../docs/architecture/legacy-route-map.csv). Legacy Jekyll
`app/` is not extended.

From `platform/`, install the locked workspace dependencies, then use:

```bash
pnpm --filter @gefi/web dev      # http://localhost:3000
pnpm --filter @gefi/web test     # fixture identity checks (node --test)
```

The control API is `platform/apps/api`; the loopback-only calculation reader uses
`NEXT_PUBLIC_API_BASE` (default localhost:8787). `pnpm --filter @gefi/web build`
packages this app. The workspace screens below use labelled demo fixtures.

## Route groups

| Group | Routes | Notes |
|---|---|---|
| `(public)` | `/`, `/workspace`, `/federation`, `/privacy` | `/workspace?calculation=<uuid>` validates a stored calculation from the local development API. /federation redirects to the M8 readiness screen. |
| `(workspace)` | `/home` … `/integration-review` | **M8 Claude Design programme** (issues #94–#112) inside one shared shell. |

## M8 workspace

| Issue | Route |
|---|---|
| #94 brief & IA | `/programme` |
| #95 shell, home, first use | `/home`, `/onboarding` |
| #96 tokens, states, fixtures | `/design-system`, `src/lib/m8/fixtures.ts` |
| #97 registry & Model Builder | `/models`, `/models/builder` |
| #98 AI-assisted review | `/reviews` |
| #99 Scenario Studio | `/scenarios` |
| #100 data workspace | `/data` |
| #102 federation | `/federations` |
| #101 capability matrix & evidence | `/evidence` |
| #103 evaluation & backtesting | `/evaluation` |
| #105 deployment & monitoring | `/deployments` |
| #106 marketplace | `/marketplace` |
| #107 portfolio & paper orders | `/portfolio` |
| #104 governance | `/governance` |
| #108 reports | `/reports` |
| #109 collaboration | `/collaboration` |
| #110 funding & bounties | `/funding` |
| #111 learning & docs | `/learn` |
| #112 admin + integration review | `/admin`, `/integration-review` |

**Truth rules.** Every M8 screen is a labelled prototype on one demo fixture graph (Northwind Analytics / Atlas Runway Plan).
The status strip under the top bar keeps four axes separate: data provenance, computation, verification, environment.
Nothing in this group performs authentication, persistence, proof verification, payments, messaging or live execution.
The demo-view selector changes layout only — it is not authorization.

**What is computed vs static.** `src/lib/m8/fixtures.ts` holds typed status unions, the ASM-0007 assumption set and a
deterministic cash-flow engine; the Model Builder run table is computed from it, and `fixtures.test.mjs` asserts the
figures printed elsewhere (runway 19 months, Dec 2028 cash $1,196,313, PF-01 $108,204.00, …). Other screens are static
markup ported from the design canvas and should be wired to typed adapters as backend contracts land.

Styles for the group live in `src/app/(workspace)/m8.css` and are scoped to `.app`.

The registry replaces the previous four-card `/models` stub as a demo prototype;
this is not completed migration of the 92-model catalogue or a durable workspace.
Existing route paths are preserved by the `(public)` and `(workspace)` groups;
parenthesized directory names do not appear in URLs. The original federation console URL redirects to /federations. `/models/startup-runway-tracker` and `/legal/privacy` remain staged.

Run `python3 scripts/validate-architecture.py` from `platform/` for inventory
coverage, or add `--http-base http://localhost:3000` for the existing representative
route probes. These checks do not certify authentication, financial quality,
production proof verification or complete feature migration.

## Session 05 integration audit and shared shell

The original M8 routes at `ba4af640` had 96 empty hash links, 29 buttons and
zero route-level service calls. [The retained baseline](docs/m8-baseline-audit.json)
is a static source inventory, not a passing interaction test. `/integration-review`
now describes actual service/fixture gaps instead of claiming the full journeys
were tested. Existing unconnected comp buttons/inputs/selects are disabled;
empty hash links are plain unavailable prototype labels.

Shared shell page search, clear/no-results recovery, route navigation, project
link, attention link, responsive navigation disclosure and skip link now work.
Search is local navigation search, not a remote object catalogue. The project and
perspective are descriptive demo context. Removed unsourced sidebar count badges.

[Design context](DESIGN.md) and [behavior/ownership contract](UX-CONTRACT.md) record
the existing visual identity and incremental migration boundaries. Public legacy
pages were outside the original scoped premium audit.

Run `pnpm --filter @gefi/web test:browser` against a built app on port 3215
(`WEB_TEST_URL` overrides it). It uses the repository's existing Playwright dev
dependency; install its browser or set `CHROMIUM_EXECUTABLE_PATH` to an installed
Chrome executable. Test output/screenshots go to `/tmp/gefi-s05-browser` by default.
This is a fresh headless profile and does not use a person's signed-in browser.

## Connected financial demo

Registry filters commit to `/models` URL parameters. Persisted source mode is an
explicit unavailable state, not a fixture fallback. Model selection keeps exact
IDs and shows unavailable/unknown resources distinctly.

The primary `/models/builder` → `/scenarios` → `/evaluation` → `/reviews` →
`/governance` → `/reports` path now uses one immutable local run selection.
Edit the six sourced inputs, calculate a bounded local snapshot, compare all 24
periods, inspect cited values, retain an unsubmitted decision draft and download
an actual local JSON report. A-03=0.03 produces LOCAL-RUN-1 with Dec 2028 closing
cash approximately USD -927,715 and 20 full months before first shortfall.
Old reference examples are collapsed and clearly separate from selection.

No server save occurs. Drafts/runs live in workspace memory; refresh resets them
and missing local run links fail explicitly. No LLM provider, recorded approval,
proof, permission or external delivery is implied. Exact tested source, artifacts,
commands and limitations: [financial validation](docs/session05-financial-validation.md).

`pnpm --filter @gefi/web test:financial-browser` targets port3216 by default;
`WEB_TEST_URL`, `WEB_TEST_EVIDENCE` and `CHROMIUM_EXECUTABLE_PATH` override its
server, output location and executable. It uses a fresh headless test profile.

Dataset/version navigation and metadata drafts now connect `/data` → `/federations`
→ `/evidence`. Compatibility is metadata-only, not a permission or execution grant.
Only DS-0102 passes the declared fixture checks, so the legacy three-participant
quorum cannot start. Proof-required arbitrary classifier training stays unsupported.
Envelope inspection distinguishes malformed, mismatched and verifier-unavailable;
it never trusts a pasted verified field. [Exact validation and gaps](docs/session05-data-validation.md).
`test:data-browser` targets port3217, with the same environment overrides as the
other browser suites. No server registration, upload, verifier or federation call occurs.

## Session 05 final interaction pass

The remaining modules now support local discovery, reviewed unsubmitted drafts,
whole-share paper rebalance proposals, task guides and read-only deployment/admin
previews. Home derives counts from typed fixtures/session records. The shared
shell keeps the named financial/ML project context through navigation; it never
claims an authenticated context switch. Old static comps remain collapsed
references. Consequential actions stay unavailable.

[Queue-by-queue coverage, exact tested revision, final results and open backend
contracts](docs/session05-final-review.md). Run `test:modules-browser` against port3218
by default, using the standard browser-suite environment overrides. These checks
supplement the financial, data and shared-shell browser suites. Full M8 acceptance,
authenticated persistence, actual AT/text-zoom and server integration remain open.
