# #94 — route templates and the 3 December findings, against main `edd64744` (9 December 2026)

## Route templates

The 4 December coverage table ([#94 comment](https://github.com/GenerativeFinance/gefi/issues/94#issuecomment-7411988769), inventory at `5315326e`) listed **49** page templates: 12 public, 34 workspace and 3 service. Main `edd64744` has **81**. All 49 are still present. The 32 added since are mapped in `src/lib/m8/template-coverage.ts`, and 10 more proposed by open PRs are mapped there too, so those PRs stay covered when they merge.

**The coordinator's 17.** The 9 December coordinator note on #94 counted 66 templates at main `8ff9ab76` (18 public, 44 workspace, 4 service), which is the 49 plus 17. All 17 are still on `edd64744` and are mapped:

- `/resources/guides/[slug]` and three `/resources/methods/*` pages (accretion-dilution, credit-oracle, real-options-valuation) → #111
- `/use-cases` and `/use-cases/[slug]` → #328
- `/workspace/models` and `/models/[slug]/results` → #97
- `/evaluation/allowance-bridge`, `debt-maturities`, `evidence` and `recapitalization-reference` → #103
- `/evidence/operation` and `/reviews/operation` → #105
- `/reports/disclosure-lineage` and `/reports/scenario-narratives` → #108
- `/reviews/cash` → #98

The other 15 were added after `8ff9ab76`: `/resources/methods/portfolio-optimiser`, `/data/provider-proposals`, six `/evaluation/*` references, `/evidence/execution`, `/marketplace/compare`, three `/models/*` model pages, `/reports/documents` and `/reports/trade-document-evidence`. A unit test pins the 17.

Rule for an added template, in order:

1. **PR reference.** The introducing PR referenced a design module issue for that route (6 templates: `/data/provider-proposals` and `/data/connector-recovery` #100, `/evaluation/evidence` #103, `/evidence/operation` and `/reviews/operation` #105, `/marketplace/compare` #106).
2. **Nearest covered route.** Otherwise the template takes the issue of its nearest ancestor in the 4 December table (27 templates). The model or product issue that the introducing PR worked on is kept as `sourceIssue`.

| Design issue | 4 December | Added since | Open PRs |
|---|---:|---:|---:|
| #94 shared brief | 1 | 0 | 1 |
| #95 shell and onboarding | 3 | 0 | 0 |
| #96 design system | 1 | 0 | 0 |
| #97 registry and builder | 6 | 5 | 1 |
| #98 reviews | 1 | 1 | 0 |
| #99 scenarios | 2 | 0 | 0 |
| #100 data | 2 | 2 | 0 |
| #101 evidence | 2 | 1 | 0 |
| #102 federation | 2 | 0 | 0 |
| #103 evaluation | 4 | 10 | 6 |
| #104 governance | 2 | 0 | 1 |
| #105 operations | 2 | 2 | 0 |
| #106 marketplace | 1 | 1 | 0 |
| #107 portfolio | 1 | 0 | 0 |
| #108 reports | 2 | 4 | 0 |
| #109 collaboration | 1 | 0 | 0 |
| #110 funding | 1 | 0 | 0 |
| #111 learning and resources | 3 | 5 | 2 |
| #112 administration | 2 | 0 | 1 |
| #328 public pages | 10 | 2 | 1 |
| **Total** | **49** | **33** | **13** |

Every design, model and product issue number was read through the GitHub API on 9 December 2026. On 10 December, four templates proposed since then were added to the open-PR column. Each introducing PR references its design issue: `/data/connector-recovery` (#1119, #100), `/evaluation/model-classes` (#1112, #103), `/admin/activity` (#1109, #112), and the test-only `/programme/recovery-check` (#1095, #94). Each introducing PR was found from the commit that added the page file. `/data/connector-recovery` merged with #1119 on 10 December (`c97f38c7`), so it moved to the added column; rechecked on main `166f3392`.

`template-coverage.test.mjs` walks `src/app` and fails in four situations:

- a page file is unmapped;
- a file or route is listed twice;
- the 4 December counts change;
- a mapping breaks its own rule. This covers an owner that is not a design issue, a parent that is not an ancestor or not the nearest covered ancestor, and an owner that differs from the parent.

Each failure was confirmed by temporarily adding an unmapped page, a duplicate and a wrong parent.

The route-map decisions for legacy URLs (#328, PR #1035) are separate and are not changed here.

## The 17 findings of 3 December

The [3 December audit](https://github.com/GenerativeFinance/gefi/issues/94#issuecomment-7390268759) is compared here against source on `edd64744`. These are source readings: no hosted deployment was checked, and "addressed" means the named defect is fixed in source.

| Finding | State on main | Evidence | What remains |
|---|---|---|---|
| GF-P01 navigation changes the selected result | Partial | `lib/m8/contextual-navigation.ts` carries model/run/compare across the six financial routes. The sidebar uses `FinancialNavLink`, checked in `financial-browser-check.mjs` (#492, #816). | `/home`, `/data`, breadcrumbs and home actions still fall back to `RUN-2291` (`financial-journey.tsx`). There is no app-wide result identity. |
| GF-P02 navigation discards local work | Addressed in source | `WorkspaceProvider` is in the root `app/layout.tsx`, so it survives the workspace → services crossing (#492). | No automated round-trip check. A reload still clears runs, which is the stated boundary. |
| GF-P03 merged work missing from main | Addressed (ancestry) | All seven named API files exist. #331/#350 were re-landed, plus #514, #563 and #452. | The #359/#360/#362 merge commits are still not ancestors; their content was re-ported. |
| GF-P04 account and project entry | Open | Onboarding still says "Persisted project creation unavailable". There are no sign-in, account or settings routes. | Browser sign-in (#61, open), project creation and joining, switching, expiry. |
| GF-P05 navigation prioritises modules | Partial | Projects is distinct and Operations is secondary (#492, #612). | `lib/m8/navigation.ts` still has 21 destinations in 8 groups. Connections and Monitoring are still anchors (`/data#reg`, `/deployments#h-slo`). |
| GF-P06 discovery does not explain outcome | Partial | The public "What is this company worth?" card links to `/explore/models?job=valuations` (#435), checked in `public-links-browser-check.mjs`. | The workspace catalogue still lists 92 unavailable specifications with no specification/sample/runnable breakdown. |
| GF-P07 results split across mechanisms | Partial | `/reports` shares run/compare between the journey and the report builder (#1022). | The UUID reader, the cash-receipt reader and report reopening keep separate identities. There is no single result hub. |
| GF-P08 interpretation weaker than inspection | Partial | Comparison outcome, first shortfall and changed-assumption list (#495). | No connected chart in the journey. |
| GF-P09 privacy fragmented | Partial | A privacy and contents panel appears before authorized cash export (#448). | The dataset rights reader still leads with identities and digests. No summaries beside upload, run or share. |
| GF-P10 privacy placeholders | Addressed | No bracketed placeholders and no `/app` on `/privacy`. Unconfirmed facts point to `/legal#open-items` (#593), asserted by `trust-path-browser-check.mjs`. | Actual retention and recipient facts need the policy owner. |
| GF-P11 collaboration validation | Addressed | Separate invitation and task error state, with per-field task errors (#464). `collaboration-browser-check.mjs` asserts that the remediation field is invalid and the discussion field is not. | — |
| GF-P12 draft and local-file clearing | Partial | Invitations use date, time and timezone controls (#464). "Clear selected files" exists in version comparison (#324). | The cash-receipt reader never clears selected files. There is no unified draft lifecycle. |
| GF-P13 overlapping CSS primitives | Addressed in source | Primitives are scoped with `:where(.site)` and `:where(.app)`, and tokens sit on `.site`/`.app` (#645). | No shared component layer. No transition regression check. |
| GF-P14 route recovery treatment | Partial | `(workspace)/not-found.tsx` exists (#999). | No `error.tsx`, `global-error.tsx`, `loading.tsx` or root `not-found.tsx`. |
| GF-P15 readable report path | Largely addressed | The scenario report is bound to the selected run/compare. Print hides chrome and repeats headers (#1022, #951). | The default template is the fixture evidence report, and the journey download is still JSON only. |
| GF-P16 density | Open | Workspace body text is 14px, `.sm` is 12px and `.xs` is 11px. Controls are 32–36px. | Comfortable default density. Reference compositions are still on task routes. |
| GF-P17 decimal rates shown as percentages | Addressed | `formatAssumptionValue` renders 0.06 as "6% per month" in the frozen table, and the export carries `display`/`valueBasis` (#431). Covered by unit tests and `governance-review-browser-check.mjs`. | The text is "6%", not the "6.00%" the criterion names. There is no explicit zero or negative frozen-table test. |

Summary: 6 addressed (P02, P03, P10, P11, P13, P17; P02 and P13 in source only), 1 largely addressed (P15), 8 partial (P01, P05, P06, P07, P08, P09, P12, P14) and 2 open (P04, P16).

**Recheck on main `7a6ce559` (10 December).** No file under `platform/apps/web/src` changed between `edd64744` and `7a6ce559`. The 41 commits in between touch API, evaluation and evidence files and one federation readback check. Every state above therefore still holds. Two open PRs would change a state if merged:
- GF-P12: draft #1055 (`86ea8670`) clears a cash-receipt selection;
- GF-P14: draft #1095 (`eaf09a76`) adds the workspace `error.tsx` and `loading.tsx`.

Both stay Partial until they land.
