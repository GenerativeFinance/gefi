# Brief reconciliation: #94 and #328 against `main`, 15 December 2026

Refs #94, #328, #1250. Checked against `main` at `49803a8932c1f57b92a8af2047cb36ede35c4fba`
(15 Dec 2026 13:46 UTC). Sources read: the #94 body (4 Dec current brief, 3 Dec direction,
30 Nov acceptance and prompt) and its newest comment (the 14 Dec workbench brief,
[issuecomment-7687552838](https://github.com/GenerativeFinance/gefi/issues/94#issuecomment-7687552838),
repository copy `platform/docs/design/workbench-brief.md`); the #328 body and its newest
comments (9 Dec reconciliation, 14 Dec CMT-08 and CMT-15). Public-page strings come from the
#1288 report-only sweep posted on #1250
([issuecomment-7738881707](https://github.com/GenerativeFinance/gefi/issues/1250#issuecomment-7738881707)),
run on PR #1340 at `72a682bf` against main `49803a89`.

This file records state. It closes no criterion, changes no issue body, and decides nothing.
No owner answer exists on #1254 to #1258 (0 comments each on 15 Dec). Words proposed by #1255
part 3 are marked **proposed, not decided** wherever they appear.

## How to read the tables

- **Implements**: the file, route or test on `main` that does the thing, or "none".
- **Measured state**: evidence that was executed, with its date. "Unit tests" means
  `node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/*.test.mjs src/lib/site/*.test.mjs`
  run from `platform/apps/web` on `49803a89` on 15 Dec 2026: 979 passed, 0 failed (local Node 22.23.5;
  CI pins Node 24, so this is not the hosted result). Browser checks listed in
  `platform/ci/browser/inventory.json` were **not run** here; that file records
  `last_true_pass: null` for the public ones named below. "none" means nothing executed shows it.
- **Owner**: the issue that owns the remaining work.

## A. #94 shared product brief

| # | Promise or claim | What `main` implements | Measured state | Limitation | Owner |
|---|---|---|---|---|---|
| A1 | Lead with financial model results and understandable privacy; the two specialist-infrastructure names are not the public narrative (3 Dec direction) | Landing `src/app/(public)/page.tsx` leads with the runway result; neither specialist-infrastructure name appears in the landing, header or footer (grep on `49803a89`) | Unit test "no catalogue summary presents a specialist benchmark, a present-tense execution word, or a present-tense timing word as current capability" (`catalogue-claims.test.mjs`) passes. Sweep: 13 specialist-benchmark matches, all in `model-leads.json` (L13, L28, L31, L52, L59, L77, L87) and `resources/methods/portfolio-optimiser/page.tsx` L54, each stating the benchmark is unavailable | Catalogue summaries still name those benchmarks, as negatives | #328, #1290 |
| A2 | Map every major historical workflow into one information architecture | `src/lib/m8/template-coverage.ts`: 49 templates (12 public, 34 workspace, 3 service), each mapped to one design issue | Unit test "the 4 December table is intact: 49 templates…" passes | A route map, not an information architecture; no exported #94 workbench map | #94 (board export by a person running Claude Design) |
| A3 | Keep deterministic, predictive, generative and grounded-narrative classes distinct | `ModelClass` type in `src/lib/m8/fixtures.ts` L37; catalogue `family` field | none beyond type checking | No test asserts that a page keeps the classes apart | #96 |
| A4 | One shell, one design system, one typed fixture graph in `platform/apps/web` | One fixture graph (`fixtures.ts`: Northwind Analytics (demo), PRJ-014, MDL-0007, RUN-2291, RUN-2292); public tokens scoped to `.site` in `(public)/site.css` L1-L5, separate from the workspace sheet | Unit tests on fixtures pass | Two token sheets, not one source | #96 (open) |
| A5 | First connected journey: assumptions → graph → run → scenario → cited explanation → review | `src/components/m8/financial-journey.tsx`, used by the workspace evaluation, governance and reviews pages | Unit tests for runway checks and comparison pass ("worked runway comparison delta is scenario minus baseline", "each check is evaluated and fails on a broken run") | Client-side simulated runs; the explanation is template text bound to run values, not a connected narrative provider | #97, #103 |
| A6 | Separate provenance, computation, verification, financial environment and review; a separate, bounded specialist example | `fixtures.ts` L26-L36 (`Verification`, `DataProvenance`, `ComputeMode`, `FinancialEnvironment`); `src/lib/m8/capability-truth.ts` L69-L72 bounds the specialist example EX-01 | `capability-truth.test.mjs` passes | /programme capability snapshot is hand-written until #1288 derives it from source (PR #1340, open) | #1288 |
| A7 | Flows at 1440, 1024 and 390 px; keyboard; visible focus; chart and table alternatives | Browser scripts `reflow-browser-check.mjs`, `zoom-focus-browser-check.mjs`, `contrast-browser-check.mjs` | Retained record `apps/web/docs/evidence/s03-public-cascade-2026-12-07/` (12 public templates × 4 widths, 7 Dec). Inventory `last_true_pass: null` for all three scripts | No current-revision browser run; nightly owner unassigned (#1230) | #94, #1230 |
| A8 | One success path and one failure path; say what was tested | Runway validation `src/lib/site/runway-inputs.ts`; refusals in `runway-zero-boundary.test.mjs` | Unit tests "invalid, missing and out-of-range public values cannot produce a run" and "a real one-cent deficit stays a breach" pass | Unit level only on this revision | #94 |
| A9 | Demo, planned and unsupported capability visibly scoped; no fabricated verification, compliance, payment, present-tense execution or receipts | Availability labels from `src/lib/site/inventory.ts`; 20 pending facts in `src/lib/site/pending-facts.ts` (6 privacy on /privacy, 6 privacy on /legal, 6 commercial on /pricing, 2 contact) | `pending-facts.test.mjs` and `inventory.test.mjs` pass | `/privacy` on `main` still shows three compliance-framework chips with an "In progress" label and "Self-assessed alignment" for two regulations (`(public)/privacy/page.tsx` L132-L137), with no engagement record. The sweep's `certifications.ts` rows ("Not certified") are on PR #1340, not on `main` | #1288 (PR #1340 open), #1254 question 4 |
| A10 | Workbench brief: G01 to G10 boards are exported specs; G11 boards export to `docs/design/g11-workbench/` | `docs/design/g01-g10/` (10 boards); `docs/design/g11-workbench/data/northwind-vc.inputs.json` and `northwind-vc.json` (fictional Northwind Series A, generated by pinned GF-M32 and GF-M38, #1317 merged 15 Dec) | `evaluation/tests/test_northwind_vc_fixture.py` proves regeneration (not run here) | No G11 board file yet (`g11-status.md`, `g11-model-detail.md` absent); the 14 Dec workbench brief's "g11-workbench does not exist" is now out of date for `data/` only | #1259, #1260, #1261 |
| A11 | Workbench brief: a board never shows a field before it exists on `main`; run manifest lacks cutoff, seed, split, baseline and reproduction command | `packages/schemas/src/domain/manifests.ts` | none | Those items stay "Not recorded" on any board | #1262, #1278 |
| A12 | Workbench brief must-not-show list (compliance badges, service commitments, counts, present-tense execution wording, prices, release-stage labels, specialist-infrastructure wording, colour-only status) | `catalogue-claims.test.mjs` checks specialist-benchmark, present-tense execution, present-tense timing, and alternative-data wording only | Sweep tokens on served public files: `soc` 1, `iso` 2, certification rows 3 (all on PR #1340's `certifications.ts`), service-commitment rows 1 (`commodity-flow-coverage.tsx` L41, a negative statement), execution-word rows 16, timing-word rows 3, verification-word rows 6, `production` 15, `ga` 0, `latency-ms` 0 | No lint over the full list; hand check required until #1290 merges (PR #1356, draft) | #1290 |

## B. #328 public redesign

| # | Promise or claim (#328 criterion or scope) | What `main` implements | Measured state | Limitation | Owner |
|---|---|---|---|---|---|
| B1 | Criterion 1: positioning on results and privacy, owner's exclusions applied | As A1 | As A1 | As A1 | #328 |
| B2 | Criterion 2: hero shows an interpretable output with truthful labels | `(public)/page.tsx` L40 ("Sample data"), L46 (chart with table), L60 ("Runs in your browser on fictional sample data"); sweep L83-L85 strings (the opening-cash sample, the base-case runway sample, the downside runway sample) | Unit tests "the three sample runs give the published results" and "no page hard-codes the check count or the hero results" pass | Values are fictional and computed in the browser; `landing-result-browser-check.mjs` `last_true_pass: null` | #328 |
| B3 | Criterion 3: one coherent sample from assumptions to result, comparison, explanation and privacy | `src/lib/site/runway-example.ts`; `(public)/explore/models/cash-flow-runway/page.tsx` L32-L55 (sweep: the downside-minus-baseline sample and the month-nineteen runway sample); landing link to `/privacy` (L108) | Unit tests "public three-percent input binds the result, explanation and export once" and "the public use-case comparison changes only monthly growth" pass | Privacy panel is generic to browser runs; 12 privacy facts pending | #328, #1288 |
| B4 | Criterion 4: CTA labels match destinations; no simulated submission success | Landing CTAs "Try the runway example" → `/explore/models/cash-flow-runway#try`, "Request access" → `/contact?topic=access` (L59, L134); `contact/actions.ts` L27-L48 returns `unavailable` without `CONTACT_WEBHOOK_URL`, `delivered` only on a 2xx; `/sign-in` renders Google sign-in only when enabled | `public-links.test.mjs` passes ("every internal public link opens a defined page") | No delivered contact request observed on a deployed site; endpoint configuration not verified | #328; release and deploy |
| B5 | Criterion 5: no page overflow at 320 and 390 px; mobile navigation, focus, Escape, selection semantics | `reflow-browser-check.mjs`; catalogue live count `explore/models/page.tsx` L103 (`aria-live="polite"`) | Retained 7 Dec record only (12 of today's 23 public `page.tsx` files) | No run on this revision; inventory `last_true_pass: null` | #328, #1230 |
| B6 | Criterion 6: shared tokens extend #96; no second shell | `.site` tokens in `(public)/site.css` L3-L5 copy the workspace navy and purple values | none | Two sheets with duplicated values | #96 |
| B7 | Criterion 7: contrast, focus, touch targets, chart alternatives checked | `contrast-browser-check.mjs`; tables beside charts on landing and runway pages | Retained 7 Dec record: 176 text pairs at 4.5:1 or better on the runway form, controls at least 44 px | Predates newer templates; not re-run | #328 |
| B8 | Criterion 8: availability, execution, evaluation and privacy states distinct | `explore/models/[slug]/page.tsx` L65 ("Not runnable"), L67 (evaluation chip), availability from `inventory.ts` | `inventory.test.mjs` passes ("public inventory keeps all 92 definitions with one availability each", "the only runnable entry is the cash-flow & runway calculation") | Evaluation chip branches by slug and falls back to "Not evaluated" (L67); GF-M32 shows "Not evaluated" although its study passed and project execution merged in #777 (15 Dec); the evidence register `docs/financial/model-evidence-register.json` (#1277, closed) is not read by any web source | #1280, #1289 (PR #1341 open), #1259 |
| B9 | Criterion 9: model metrics carry unit, period, source, baseline and limits | Credit Oracle method page `resources/methods/credit-oracle/page.tsx`; specifications show no accuracy figure | `credit-oracle-evidence.test.mjs` passes (3 tests) | Only one sample model has metrics | #328, #1280 |
| B10 | Criterion 10: privacy statements workflow-specific and reconciled with policy and implementation | `/privacy` panels per data activity; 12 privacy pending facts | `pending-facts.test.mjs` passes | Certification rows unbacked on `main` (A9); legal entity and policies pending (#1254) | #1288, #1254 |
| B11 | Criterion 11: pricing explains the approved cost structure; consistent plan names | `(public)/pricing/page.tsx`: the no-account plan label (L24), and billing, usage and enterprise terms as pending facts (L19, L29, L35, L43; #943 merged 9 Dec) | `pending-facts.test.mjs` passes | No approved price exists; #1255 part 2 default is private prices, no trials | #1255 part 2 |
| B12 | Criterion 12: production metadata and essential links checked against the deployed site | `src/lib/site/public-metadata.ts`; `public-links.test.mjs` | Unit tests "public and social identities use the production origin" and "every catalogue identity has a supported canonical path" pass | No readback from gefi.io at a named revision; `public-links-browser-check.mjs` `last_true_pass: null` | #328; release and deploy |
| B13 | Criterion 13: public-to-product redirect map and integration dependencies documented | `next.config.ts` L11-L13 (3 redirects); `docs/architecture/legacy-route-map.csv` (415 rows: 354 staged, 43 existing-partial, 18 retired; #1035 merged 10 Dec) | none | No row targets `/explore/models` | #328 |
| B14 | Criterion 14: handoff separates completed verification from proposed tests | Per-slice evidence READMEs under `apps/web/docs/evidence/s03-*` | none | No consolidated public-site handoff on `main`; this file is a reconciliation, not that handoff | #328 |
| B15 | GF-UX-06: counts derived from one inventory; 92 research definitions not marketed as executable | `inventory.ts` L79-L80 (1 run, 1 sample, 90 specification); landing FAQ L125 ("One, the runway model… one more sample result and 90 research specifications") | Unit test "facet counts are derived from the same filtered list" passes | GF-M32 has a project route since #777 but no public runnable entry (correctly not counted) | #328, #1294 |
| B16 | CMT-08 (14 Dec, proposed): bound the five AI-drafting leads (GF-M76 to GF-M80) to "Research specification for…" | none: `model-leads.json` still reads, e.g., "Drafts investment-committee and credit memos from a deal file" (`ic-credit-memo-generator`), "Chat surface over your portfolio… every numeric claim carries a run id" (`gefi-copilot`) | `catalogue-claims.test.mjs` does not check drafting wording; the sweep's token list has no drafting token | Present-tense drafting claims are served while no language model is connected (`apps/api/src/generative/service.ts` returns `model_provider_unavailable`) | #328 (owner accepts the wording), #1290 |
| B17 | CMT-15 (14 Dec, blocked): model detail field-to-source table and evidence states | Generic detail page as B8; Northwind Series A fixture exists for the GF-M32 worked example (A10) | none | Board `g11-model-detail.md` not exported; #1259 not exported; register not wired (B8) | #328, #1259, #1280 |
| B18 | GF-UX-08: trust and DPA statements conflict on certification | Legacy Jekyll trust sources stay at the root (`_data/trust.yml`), outside `platform/` | none | Archive plan prepared, not executed (`docs/architecture/archive-plan-1291-pr2.md`) | #1291, #1288 |

## C. Words proposed by #1255 part 3 (proposed, not decided)

| Proposed item | Default | Where it appears on `main` | State on 15 Dec 2026 |
|---|---|---|---|
| Role words "analyst", "reviewer", "owner" | Proposed default | `workbench-brief.md`; `docs/commercial/workflow-test-protocol.md` section 2 uses "analyst" and "reviewer" as session roles | **Proposed, not decided.** Default date 29 Dec 2026; no answer on #1255 |
| Result-origin words "First-party run", "Reported", "Synthetic fixture", "Demo" | Proposed default | `workbench-brief.md` only; no served page uses them; the Series A fixture labels itself "Fictional fixture" | **Proposed, not decided** |
| What closes a design issue: exported board plus field-to-source table | Proposed default | `workbench-brief.md` | **Proposed, not decided** |
| Archive the August queue, Drive design PDFs and legacy model fields | Proposed default | `archive-plan-1291-pr2.md` (blocked) | **Proposed, not decided** |
| Display labels for model status (#1289 closed list) | Proposed default (#1255 part 1, 24 Dec) | PR #1341 (open); not on `main` | **Proposed, not decided** |

No board, page or record may use these words as approved. On or after each default date, #1250
records the answer, or "default applied, not decided" with the date, and this table is updated.

## D. Summary of gaps that only an owner, operator or person can close

| Gap | Who | Issue |
|---|---|---|
| Certification rows on `/privacy` | Merge of PR #1340 after review; owner with counsel for wording | #1288, #1254 question 4 |
| Browser evidence at 320, 390, 1024, 1440 px on the current revision | Owner of the nightly URL batches | #1230, #328, #94 |
| Deployed contact delivery and gefi.io metadata readback | Release and deploy | #328 |
| AI-drafting lead wording (CMT-08) | Repository owner accepts, changes or declines | #328 |
| Evidence on the public model page | Implementation after #1289 and #1259 | #1280 |
| Exported G11 boards and the #94 workbench map | A person running Claude Design | #94, #1259 to #1261 |
| #1255 part 3 words | Repository owner, by 29 Dec 2026 | #1255 |
