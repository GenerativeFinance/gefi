# Prepared change: #1291 PR 2, archive the root claim sources and the August task queue

Status: **done on 26 December 2026** (Refs #1291). The sections below are the plan as prepared on 14 and
15 December 2026 and keep their old paths and line numbers.

- **Preconditions.** #1290 is closed. The owner answered #1254, #1255 part 3 and #1256 on 23 and 24 December.
  A Worker named `gefi` still exists in Cloudflare; see the last section of
  [ADR-0001](ADR-0001-canonical-platform.md).
- **Beyond the plan.** `trust/index.md` and `leaderboard.md` moved too, because they only rendered the moved
  data. The "Compliance posture" badges in the footer and on `/compliance/` and the penetration-test row in
  the price table were removed.
- **Not changed.** `dependency-security.yml` still builds the old site, and that build passes.

## Preconditions (re-checked 15 December 2026: still blocked)

Re-checked against `main` `49803a8932c1f57b92a8af2047cb36ede35c4fba` and live issue and PR
state on 15 December 2026 (see `doc-corrections-2026-12-15.md` section 3). **PR 2 is still
blocked.** The first unmet precondition is the #1290 claims lint (PR #1356, a draft, not
merged); the #1254, #1255 part 3 and #1256 decisions (rows 1254-3, 1254-4, 1255-3c and
1256-1 in `decisions.md`) and the owner's Cloudflare check are also unmet.

| Precondition | Source | State on 14 Dec 2026 | State on 15 Dec 2026 |
|---|---|---|---|
| #1290 claims lint merged (S11) | #1291 acceptance; S01 brief | #1290 open, `state:blocked` | **unmet**: #1290 open, `state:blocked`; PR #1356 is a draft (head `aca9c043`), stacked on open #1340 and #1341 |
| #676 and #789 (same `_models/` and model-page files) merged, or they rebase | #1291 acceptance | #676 merged 14 Dec 2026; #789 open | met: #789 merged 15 Dec 2026 09:42 UTC; it rewrote `_models/strategy-construction-engine.md` (re-read it at PR time) |
| #1254 answer or default (certification and regulated-activity wording) | #1291 dependencies | open; default from 29 Dec 2026 | **unmet**: rows 1254-3 and 1254-4 `open`, 0 comments; default from 29 Dec 2026 |
| #1255 part 3 answer or default (fate of the queue) | #1291 dependencies | open; default from 29 Dec 2026 | **unmet**: row 1255-3c `open`; default from 29 Dec 2026 |
| #1256 answer or default (ADR-0002 hosting; rollback authority for the Jekyll Worker) | #1291 dependencies | open; ADR-0002 drafted, `Proposed` | **unmet**: row 1256-1 `open`; ADR-0002 merged on 15 Dec 2026 (#1351) as `Proposed` only; default from 29 Dec 2026 |
| Owner confirms in Cloudflare whether a Worker named `gefi` (the root Jekyll Worker) exists | #1291 acceptance | not checked; needs Cloudflare access | **unmet**: no answer on #1291 (0 comments); needs the owner's Cloudflare access |
| #1291 PR 1 merged (decision register, doc corrections) | #1291 | PR open | met: #1349 merged 15 Dec 2026 10:59 UTC |
| #1159 (edits `dependency-security.yml`) and #971's CI order | #1291 hotspots | #1159 open | #1159 merged 14 Dec 2026; #971 (tracker) open, so the `dependency-security.yml` edit still goes through S02 |

## What the root `wrangler.jsonc` serves today

It defines a Worker `gefi` that serves the Jekyll build "for local preview" (root
`wrangler.jsonc` L1-L14). The canonical site is the Pages project defined by
`platform/wrangler.jsonc`. Whether a deployed Worker `gefi` still exists is unknown: the
owner checks in Cloudflare and records the answer on #1291 before PR 2 opens.

## Served status of the stale claim sources and task roots (15 December 2026)

"Built" means the root Jekyll configuration (`_config.yml`) would build the file into
`_site`; `_config.yml` L291-L324 excludes `tasks/`, `SESSION-HANDOFF.md`, `platform/`,
`infrastructure/` and others, but not `_data/`, `_models/`, `_includes/`, `legal/` or the
root pages. The only CI build is `dependency-security.yml` L206-L207 (`bundle exec jekyll
build`), which builds and uploads only the Ruby audit JSON, not `_site`. No workflow deploys
the root build. The canonical Pages project (`platform/wrangler.jsonc`) serves
`apps/web/.pages` and none of these files. Whether a deployed Worker `gefi` serves an older
root build is **unknown** until the owner checks Cloudflare.

| Path | Claim | Root Jekyll build | Rendered by | Canonical site |
|---|---|---|---|---|
| `_data/trust.yml` | dated SOC 2 and ISO statuses, NDA reports, "aligned" rows | built (data) | `trust/index.md` (`/trust/`, L25, L50, L67) | not served |
| `_data/leaderboard.json` | 28 entries `verified: true` | built (data) | `leaderboard.md` (`/leaderboard/`) | not served |
| `_models/*.md` (93 tracked files, one in `_models/research/`) | prices, AUC figures, federated-lender counts | built (collection `models`, `output: true`, `/models/:slug/`, `_config.yml` L254-L256) | `_layouts/model.html` (not edited by this plan) | not served |
| `_includes/app-trust.html` | "SOC 2 Compliant" (L8), "99.9% SLA" (L20) | built (include) | `_layouts/app.html` L43, `_layouts/app-solo.html` L34 | not served |
| `legal/dpa.md` | offers a SOC 2 Type II report and an ISO 27001 certificate (L136) | built (`/dpa/`) | `layout: page` | not served |
| `_config.yml` L217, L242-L244 | "99.9%" uptime SLA; SOC 2 and two ISO standards "in progress" | site configuration | pricing and trust templates | not served |
| `tasks/` (queue, ledgers, reports, `prompt-library.json`) | trust strip, "Trusted by 10,000+ users" (`design-system-v2.md` L63-L70) | **not built** (`_config.yml` L321) | none; read by design prompts, and `prompt-library.json` by CI and tests | not served |
| `SESSION-HANDOFF.md` L48-L58 | describes `tasks/` as the build source | **not built** (`_config.yml` L322) | none | not served |

Consumers the 14 December list did not name, to update in PR 2: `trust/index.md` and
`leaderboard.md` (they render the two data files and would render empty lists once the
files move), and `_layouts/app.html` and `_layouts/app-solo.html` (they include
`app-trust.html`; a missing include fails the Jekyll build).

## Files to move (to `archive/2026-jekyll-claims/`, with a README "not served; claims unverified; do not cite")

| Path | Why | Count |
|---|---|---|
| `_data/trust.yml` | certification statuses and penetration-test reports with no record | 1 |
| `_data/leaderboard.json` | 28 entries `verified: true` | 1 |
| `_models/*.md` | prices, AUC figures, federated-lender counts (e.g. `credit-oracle.md` L9-L16) | 93 tracked files (`git ls-files _models | wc -l`) |
| `_includes/app-trust.html` | "SOC 2 Compliant" | 1 |
| `legal/dpa.md` | offers a SOC 2 report and an ISO certificate (L136) | 1 |

`_config.yml` lines to remove: L217 (99.9% uptime SLA) and L242-L244 (SOC 2 and two ISO
standards "in progress"); re-read the line numbers at PR time.

Not moved: `_data/app_nav.yml`, `_data/authors.yml`, `_data/feeds.yml` (no claim found);
re-check at PR time.

## Consumers to update in the same PR

| Consumer | What it reads | Change |
|---|---|---|
| `platform/scripts/validate-architecture.py` L62-L63, L69, L76 | `_models/*.md` against `legacy-route-map.csv` | Read the archived path, or drop the root-model coverage check with the owner's agreement. Note: on `main` this script already fails 3 checks (service ownership of `privacy-accountant`, root model coverage, `_models/research/tax-residency-classifier-research.md`). PR 2 must not hide those failures. |
| `platform/docs/architecture/legacy-route-map.csv` | `jekyll,_models/<slug>.md,…` rows | Point `source_path` at the archive path; keep the route mapping. |
| `.github/workflows/dependency-security.yml` L206-L207 | `bundle exec jekyll build` | Owned by the CI coordinator (S02); a bounded patch is handed over, after #1159. |
| `platform/ci/tests/test_public_privacy_copy.py`, `test_public_sample_counts.py` | Checked on 14 Dec 2026: neither reads a root Jekyll path | No change unless a moved file is added to them. |
| Root `SESSION-HANDOFF.md` L47-L51 | describes `tasks/prompt-library.json` and `BUILD-LEDGER.md` as the build source | Say the queue is archived and `prompt-library.json` is the model-identity source only. |
| ADR-0001 | deployment note | Append the ADR-0002 deployment state without rewriting the accepted decision. |

## The `tasks/` queue (per #1255 part 3, answer or default)

Move to `tasks/archive/2026-08-claude-design-queue/`: `BUILD-LEDGER.md`,
`UI-FOLLOWUP-LEDGER.md`, `design-canvas-manifest.md`, `design-system-v2.md`,
`gefi-code-prompts.md`, `gefi-design-prompts.md`, `reports/`.

**`tasks/prompt-library.json` stays in place**: it is the 92-model identity source. Its
consumers, which must keep passing unchanged:

- `platform/ci/run.py` L265 (`git ls-files … tasks/prompt-library.json`)
- `platform/scripts/validate-architecture.py` L95 (`meta`)
- `platform/ci/catalogue-source.json` L2 (`"source"`)
- `platform/apps/web/scripts/sync-catalogue.mjs`
- `platform/apps/web/scripts/catalogue-browser-check.mjs`
- `platform/packages/schemas/src/domain/models.test.ts`
- `platform/apps/web/docs/session05-catalogue.md` (documentation)

Its `designSystemPrefixApp` (L16) and prompt fields become archived content: the archive
README says so and states that no new prompt takes text from them, and points to the
model-detail brief comment on #328 as the replacement source. Model identities (ids, slugs,
names) are preserved byte-for-byte.

Other references to the moved queue files (update or mark historical): `_data/app_nav.yml`,
`api/README.md`, `assets/css/main.css`, `assets/js/app-demo-data.js`, and the cross-links
inside `tasks/` itself.

## Checks PR 2 must return

`python3 platform/scripts/validate-architecture.py` (no new failure beyond the 3 on `main`),
`python3 platform/ci/run.py python` (`python-ci-tests`), `pnpm --filter @gefi/schemas test`,
the #1290 claims lint, and `git ls-files` for every archived path, each at the PR head.
