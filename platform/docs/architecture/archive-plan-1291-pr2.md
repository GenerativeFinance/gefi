# Prepared change: #1291 PR 2, archive the root claim sources and the August task queue

Status: **prepared, not executed** (Refs #1291). Prepared 14 December 2026 against `main`
`7ea8ec5531817c3022e870ff180d952d09533ff6`. No file listed here has moved.

## Preconditions (all unmet on 14 December 2026)

| Precondition | Source | State on 14 Dec 2026 |
|---|---|---|
| #1290 claims lint merged (S11) | #1291 acceptance; S01 brief | #1290 open, `state:blocked` |
| #676 and #789 (same `_models/` and model-page files) merged, or they rebase | #1291 acceptance | #676 merged 14 Dec 2026; #789 open |
| #1254 answer or default (certification and regulated-activity wording) | #1291 dependencies | open; default from 29 Dec 2026 |
| #1255 part 3 answer or default (fate of the queue) | #1291 dependencies | open; default from 29 Dec 2026 |
| #1256 answer or default (ADR-0002 hosting; rollback authority for the Jekyll Worker) | #1291 dependencies | open; ADR-0002 drafted, `Proposed` |
| Owner confirms in Cloudflare whether a Worker named `gefi` (the root Jekyll Worker) exists | #1291 acceptance | not checked; needs Cloudflare access |
| #1291 PR 1 merged (decision register, doc corrections) | #1291 | PR open |
| #1159 (edits `dependency-security.yml`) and #971's CI order | #1291 hotspots | #1159 open |

## What the root `wrangler.jsonc` serves today

It defines a Worker `gefi` that serves the Jekyll build "for local preview" (root
`wrangler.jsonc` L1-L14). The canonical site is the Pages project defined by
`platform/wrangler.jsonc`. Whether a deployed Worker `gefi` still exists is unknown: the
owner checks in Cloudflare and records the answer on #1291 before PR 2 opens.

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
