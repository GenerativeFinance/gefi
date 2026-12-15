# Documentation corrections, 15 December 2026 (#1291 reconciliation pass)

Base: `main` at `49803a8932c1f57b92a8af2047cb36ede35c4fba` (15 December 2026, 13:46 UTC).
Live issue and PR state read between 15:10 and 15:30 UTC. This pass re-runs the two audits
of `doc-corrections-2026-12-14.md` against the merges since 14 December
(`git log 7ea8ec55..49803a89`), re-checks the sentences the 14 December handoff said to
re-check once the S04 runtime and identity PRs merged (`limitations.md`,
`canonical-authorization.md`, `infrastructure/cloudflare/AUTHENTICATION.md`, the
`runtime-config.ts` citations), and re-checks the preconditions of
#1291 PR 2. Docs only: no code, workflow, configuration or `infrastructure/cloudflare/` file
changes. Every changed sentence cites a file on `main`, an issue or a PR.

State of the S04 PRs on 15 December 2026: #1343 (#1271, durable staging mode and gate-record
production refusal) **merged** 10:56 UTC; #1332 (#1272, accepted issuers and MFA assurance from
configuration) **open, draft** (head `ac654c92`).

## 1. Statements changed

| # | File | Before | After | Basis |
|---|---|---|---|---|
| 1 | `platform/docs/cryptographic-assumptions.md` L9 | "the API refuses production start-up (`apps/api/src/runtime-config.ts` L50-L57)." | "the API refuses production start-up until a committed security gate review records `decision: go`, and none does (`apps/api/src/runtime-config.ts` L20, L113-L141)." | #1343: `runtime-config.ts` L20 (`PRODUCTION_GATE_RECORD = null`), L113-L141 (`productionGate`, `requireSupportedRuntime`); `docs/security/gate-reviews/` holds only its README |
| 2 | `platform/docs/architecture/ADR-0002-deployment-and-identity.md` L9 | "refusal (`apps/api/src/runtime-config.ts` L50-L57) stays" | "refusal (`apps/api/src/runtime-config.ts` L113-L141 on `49803a89`; L50-L57 when drafted) stays" | as row 1. Citation only; the ADR's status (`Proposed`) and content are unchanged |
| 3 | `platform/docs/generative/memo-gf-m77-residual.md` L85 | "S13, [#73] \| Open." | "S13; [#73] closed on 6 December 2026, so it no longer tracks this gap \| Open. No open issue for it is named here (not re-checked on 15 December 2026)." | #73 closed (completed) 2026-12-06; the file was added on 14 Dec 2026 (`1c3cd051`) |
| 4 | `platform/docs/generative/memo-gf-m77-residual.md` L86 | "S09, [#81] \| Open. `catalogue.v1.json` is not edited here." | "S09; [#81] closed on 7 December 2026, so it no longer tracks this gap \| Open. `catalogue.v1.json` is not edited here. No open issue for it is named here (not re-checked on 15 December 2026)." | #81 closed (completed) 2026-12-07 |
| 5 | `platform/evaluation/GFM73-ADMISSION-ROUTE.md` L22-L23 | "the GF-M admission-bundle move in open PR #1321 (#1262 PR 1), which any registration edit has to follow or go through." | "the GF-M admission-bundle move in PR #1321 (#1262 PR 1, merged on 15 December 2026 as `85ca8c6a`), which any registration edit follows." | PR #1321 merged 2026-12-15 09:49 UTC |
| 6 | `platform/evaluation/GFM73-ADMISSION-ROUTE.md` L72-L73 | "sequenced after or through S06's open #1321, which moves this admission bundle into `@gefi/schemas`." | "sequenced after S06's #1321, which moved this admission bundle into `@gefi/schemas` (merged on 15 December 2026, `85ca8c6a`; the registration list is still in `ci/gfm-experiment-admission.mts` L27 on `49803a89`)." | as row 5; `ci/gfm-experiment-admission.mts` L27 |
| 7 | `platform/docs/operations/image-pins.md` L81 | "the #971 order holds (#1159, then #970, then #1286)" | "the #971 order holds (#1159, merged on 14 December 2026; then #970, then #1286, both open on 15 December 2026)" | PR #1159 merged 2026-12-14 22:28 UTC; #970 and #1286 open |
| 8 | `platform/docs/architecture/archive-plan-1291-pr2.md` | Preconditions as of 14 Dec 2026 ("#789 open", "#1159 open", "PR open") | A 15 Dec 2026 column next to the 14 Dec one; a served-status table; four consumers the 14 Dec list missed | section 3 below |
| 9 | `platform/docs/design/workbench-brief.md` | Table column "State on 14 Dec 2026" with "**Proposed default, not decided**" in every row | Column "Register row" (1255-1a/b, 1255-1d, 1255-3a/b/c); status kept only in `decisions.md` | #1291 one register (section 4) |
| 10 | `platform/docs/architecture/decisions.md` | 14 Dec snapshot | 15 Dec snapshot: decider, default date, status and evidence key per row; 1255-2d "default applied, not decided" | `decisions.md` sections 1 and 6 |

Not changed, with reason:

- `infrastructure/cloudflare/AUTHENTICATION.md`: **not edited** (not this session's path). Re-read
  on 15 December 2026: no commit since `910f5fca` touches it or `workers/auth/src`, and no sentence
  is stale. L19 ("It reads no `amr` or `acr` value, so no multi-factor check exists") becomes stale
  only when #1332 merges; re-check it then. No patch is needed today.
- `platform/docs/limitations.md`: **not edited here.** Its L7 and L9 cite `readiness.ts` L50 and
  `runtime-config.ts` L50-L57, which #1343 moved, and it describes no staging mode. Draft PR #1441
  (S03, #1271, opened 15 Dec 2026 15:20 UTC, head `acecd76c`) rewrites exactly those sentences
  and adds a runtime-modes entry, so this pass leaves the file to it (one writer). Reviewed against
  `49803a89`: its facts hold. It leaves one stale citation, `apps/api/src/index.ts` "L124-L127"
  (now L125-L128, since #1343 added L90 `demo_mode_forbidden_in_staging`); a one-line patch on
  #1441's head is handed over (section 5).
- `platform/docs/canonical-authorization.md`: **not edited here** (authentication document; #1441
  and draft #1332 both edit it). #1441 corrects the L148-L151 "controlled Node composition"
  sentence, but not L215-L217, which still say the authenticated PostgreSQL entry "requires
  `GEFI_MODE=demo`" and "binds loopback"; since #1343 staging is also an entry and binds only
  `GEFI_BIND_HOST` (`runtime-config.ts` L100-L109). The replacement sentence is handed over as a
  patch (section 5).
- `platform/docs/commercial/workflow-test-protocol.md` L43 ("GF-M32 execution waits on open PR #777";
  #777 merged 15 Dec 2026 09:42 UTC) is already corrected in the S01 pilot slice's working tree, so it
  is not edited here; the register-row change for its section 1 is handed over as a patch.
- `platform/docs/operations/staging-execution-cards.md` L140 ("GF-M32 if #777 merged") is a
  condition, now true; accurate. `platform/services/quant-engine/EXECUTION-COMPLETION-POLICY-HANDOFF.md`
  L68 ("after S06's #1321") is a sequence, now satisfied; accurate.
- `platform/docs/security/platform-threat-model.md` L12 cites `runtime-config.ts` by a permalink
  pinned to `7ea8ec55`; accurate as written.

## 2. Audits re-run against `49803a89`

### EZKL statements

Command (as on 14 December): `git grep -n -I -i ezkl -- platform/docs platform/README.md platform/circuits infrastructure/cloudflare/AUTHENTICATION.md 'platform/evaluation/COPILOT-*.md'`.

Result on `49803a89`: 25 lines. 14 are in `doc-corrections-2026-12-14.md` itself (the log
quoting the corrected sentences) and 1 is in `session-handoffs/2026-12-14-s01.md` L48 (a dated
handoff naming the audit); both are historical. The other 10 are exactly the 10 matches the
14 December log lists, each still "corrected" or "accurate (wire enum)":
`platform/README.md:25`, `platform/circuits/README.md:4`, `limitations.md:7`,
`cryptographic-assumptions.md:6`, `protocol.md:104` and `:108`, `canonical-authorization.md:272`,
`verifier-v2-integration.md:61` and the two retained `memo-export-route-2026-12-08/*.json`
evidence files. On this branch the command returns 29: this log adds 4 quoting lines.

Wider check over every file added or modified in `7ea8ec55..49803a89` (468 files):
`git diff --name-only --diff-filter=AM 7ea8ec55 49803a89 | xargs git grep -n -I -i ezkl --`
finds only the files above. **No merge since 14 December introduced an EZKL statement.**

### References to closed #65, #81, #73 and #67

Command: `git grep -n -I -E "#(65|81|73|67)\b" -- platform/docs ':!platform/docs/architecture/doc-corrections-2026-12-14.md'`
(the 14 December log is excluded because it quotes the references it corrected).

| Revision | Matches |
|---|---|
| `7ea8ec55` (before PR 1) | 65 |
| `910f5fca` (PR 1 head) | 65 |
| `49803a89` (today) | 71 |
| this branch | 78: this log quotes 6; `decisions.md` evidence key E-D names #81 as the issue behind D-05 (traceability, not a pending gate) |

The 14 December log reported 61 and 60 with its own exclusions; the three counts above use one
command, so they are the comparable ones. Per-file comparison of `910f5fca` and `49803a89`: every
file has the same count except two new files.

| File:line | Reason |
|---|---|
| `platform/docs/architecture/acceptance-ledger-2026-12-14.md` L286, L288, L294, L301 | historical: the ledger's "closed: completed" table lists #65, #67, #73 and #81 with the labels they closed with; no pending-gate claim |
| `platform/docs/generative/memo-gf-m77-residual.md` L85, L86 | **corrected** (rows 3 and 4): named closed #73 and #81 as the trackers of open gaps |

### Other stale "open" references introduced since 14 December

Scan of the 61 Markdown files added or modified in `7ea8ec55..49803a89` (session handoffs,
retained evidence and the two dated S01 logs excluded) for "open PR #N", "#N … open" and
similar, each N checked live:

| Number | Live state | Where | Action |
|---|---|---|---|
| #1321 | merged 15 Dec 2026 | `GFM73-ADMISSION-ROUTE.md` L22, L72 | corrected (rows 5, 6) |
| #1159 | merged 14 Dec 2026 | `image-pins.md` L81; `archive-plan-1291-pr2.md` L17 | corrected (rows 7, 8) |
| #789 | merged 15 Dec 2026 | `archive-plan-1291-pr2.md` L11 | corrected (row 8) |
| #777 | merged 15 Dec 2026 | `workflow-test-protocol.md` L43; `staging-execution-cards.md` L140 | protocol: corrected in the pilot slice; cards: accurate |
| #1255, #1290, #129, #154, #159, #171 | open | various | accurate |

## 3. #1291 PR 2: preconditions and served status on 15 December 2026

**PR 2 stays blocked.** The exact unmet preconditions (full table in
`archive-plan-1291-pr2.md`):

1. #1290 claims lint not merged: PR #1356 is a draft (head `aca9c043`), stacked on open #1340 and
   #1341 (S11).
2. #1254 rows 1254-3 and 1254-4 `open` (0 comments; default from 29 Dec 2026).
3. #1255 part 3 row 1255-3c `open` (default from 29 Dec 2026).
4. #1256 row 1256-1 `open`; ADR-0002 merged on 15 Dec 2026 as `Proposed` only (default from
   29 Dec 2026).
5. The owner's Cloudflare check of a deployed Worker `gefi`: not recorded (#1291 has 0 comments).

Now met: #789 merged (15 Dec), #1349 (PR 1) merged (15 Dec), #1159 merged (14 Dec).

Served status (root `_config.yml` L291-L324 exclude list; no workflow deploys the root build;
`dependency-security.yml` L206-L207 builds it without uploading `_site`; the canonical Pages
project serves `platform/apps/web/.pages`):

| Path | Root Jekyll build | Canonical site |
|---|---|---|
| `_data/trust.yml`, `_data/leaderboard.json` | built; rendered by `trust/index.md` and `leaderboard.md` | not served |
| `_models/*.md` (93 files) | built (collection `models`, `/models/:slug/`) | not served |
| `_includes/app-trust.html` | built; included by `_layouts/app.html` L43 and `_layouts/app-solo.html` L34 | not served |
| `legal/dpa.md` | built (`/dpa/`) | not served |
| `tasks/`, root `SESSION-HANDOFF.md` | not built (`_config.yml` L321, L322) | not served |

Whether an older root build is still served by a deployed Worker `gefi` is **unknown**; only the
owner's Cloudflare check can say. The archive plan now also lists the four consumers the
14 December list missed (`trust/index.md`, `leaderboard.md`, `_layouts/app.html`,
`_layouts/app-solo.html`). `_layouts/model.html` is not touched by this pass or the plan.

## 4. A second decision table

Searched outside `decisions.md` with
`git grep -n -E "^\|.*(#125[4-8]|\bD-0[1-6]\b|125[4-8]-)"` and `git grep -n "DEC-0[1-6]"`, and on
PR #1350's branch (`work/gefi-2026-12-14/s01-cards`, head `ca2b63f4`):

| File | Finding | Action |
|---|---|---|
| `platform/docs/design/workbench-brief.md` L12-L19 | a decision table with its own status column | changed to cite register rows (row 9) |
| `platform/docs/commercial/workflow-test-protocol.md` L13-L19 | an input table with a "State on 14 Dec 2026" column (1255-2d "open") | patch handed over (section 5) |
| PR #1350 decision cards, `DEC-1254.md` to `DEC-1258.md` L3-L5 and `README.md` L3-L5 | a "Status on 14 Dec 2026" sentence in each | the S01 cards slice already rewrites DEC-1254 and DEC-1255 to cite `decisions.md`; a patch for the other four is handed over (section 5) |
| `ADR-0002-deployment-and-identity.md` | cites rows 1256-1 to 1256-9 and D-02 to D-04 | none: no second status |
| `decision-packets/1233-*.md`, `1234-*.md`; `GFM73-ADMISSION-ROUTE.md`; `CARRY-ACCRUAL-AND-MACRO-TIE-DECISION-PACKET.md` | owner decisions with options and no register row | indexed in `decisions.md` section 4 |
| `platform/security/release-gates.json` P1 rows | owner "S01 decision register (model-provider policy)" | named in row 1257-5 |
| `memo-gf-m77-residual.md`, `GFM61-TIMELINE-CONSUMER.md`, `staging-execution-cards.md`, `release-target-reconciliation.md`, `platform-threat-model.md`, quant-engine handoffs | name a decision issue as a blocker of their own work; no decision status | none |
| `acceptance-ledger-2026-12-14.md`, `session-handoffs/*.md` | dated snapshots | none: history |

## 5. Patches handed over (not committed here)

Each is a `git apply`-able patch given to the S01 coordinator with this change (not stored in
the repository), checked on 15 December 2026:

| Patch | Target | Owner | Applies to |
|---|---|---|---|
| `canonical-authorization-staging-mode.patch` | `platform/docs/canonical-authorization.md` L215-L217 | S03 (#1441) or S04 (#1332) | `main` `49803a89` and #1441 head `acecd76c` |
| `limitations-index-citation-on-1441.patch` | `platform/docs/limitations.md`, the demo-credential sentence on #1441 | S03 (#1441) | #1441 head `acecd76c` only |
| `workflow-test-protocol-register-rows.patch` | `platform/docs/commercial/workflow-test-protocol.md` section 1 | S01 pilot slice | `main` and the pilot slice's working tree |
| `decision-cards-point-to-register.patch` | PR #1350 cards | S01 cards slice | `ca2b63f4`; the DEC-1256, DEC-1257, DEC-1258 and README hunks also apply over the cards slice's working tree |

## 6. Checks run

- `platform/ci/tests/test_decision_register.py` (new, discovered by `python-ci-tests`): the closed
  status list, one row per #1254 to #1258 question (44), a decider, default date and defined
  evidence key on each, a default applied only on or after its date and with the #1250 entry
  cited, and no "answered" row while the evidence says the issue has no comment.
  `python -m unittest discover -s ci/tests -p test_decision_register.py`: 7/7 pass on this branch;
  44 failures against `main`'s `decisions.md` (no decider, evidence or default-date column on every
  row). Mutations: marking 1255-1a "default applied" fails the date rule (24 Dec 2026 is after
  15 Dec 2026); marking 1254-1 "answered" fails the no-comment rule.
- `python3 platform/scripts/validate-architecture.py` (Python 3.12.3 locally; CI pins 3.12.14) on
  `main` `49803a89` and on this branch: the same 3 failures on both (service ownership of
  `privacy-accountant`, root model coverage, `_models/research/tax-residency-classifier-research.md`),
  none new.
- No web or API source changed, so no web test was run.
