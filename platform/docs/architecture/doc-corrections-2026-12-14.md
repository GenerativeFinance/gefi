# Documentation corrections, 14 December 2026 (#1291 PR 1)

Base: `main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`. Every changed sentence cites a file on
`main` or an issue. No runtime behaviour changes; the only code edits are one comment
(`ai-tools`) and one display string (`/evidence`). Session order on the hotspots kept by
#1250: this factual cleanup (S01), then S04's runtime and identity changes (#1271, #1272),
then an S01 reconciliation pass.

## 1. Statements changed

| # | File | Before | After | Basis |
|---|---|---|---|---|
| 1 | `platform/docs/limitations.md` | (no date line) | "Last checked against `main` on 14 December 2026 … decisions are indexed in `architecture/decisions.md`." | this PR |
| 2 | `platform/docs/limitations.md` | "ZK verification defaults to a **deterministic stub** unless `ZK_VERIFIER_URL` points at the Rust verifier; EZKL circuits are scaffolding for small claims only." | Proof verification is not available for GeFi runs; demo reports `simulation` (memory) or `unavailable` (PostgreSQL); production refused; the one relation is `fzknum-1.0.0`, a standalone `research_candidate`; no EZKL circuit exists. | `apps/api/src/readiness.ts` L50; `apps/api/src/runtime-config.ts` L50-L57; `apps/web/src/lib/m8/public-proof-records.json`; `git ls-files platform/circuits` |
| 3 | `platform/docs/limitations.md` | "Auth is a Bearer demo stub pending the dedicated `gefi-auth` Worker." | Demo mode checks no credential; authenticated mode accepts only GitHub OAuth app tokens or Google ID tokens verified by `gefi-auth` through the relay, with issuer, audience and ≤300 s lifetime checks; web Google session cookie; no `amr`/`acr` check yet. | `apps/api/src/index.ts` L86, L124-L127; `authorization.ts` L15-L39; `identity-relay.ts`; `apps/web/src/lib/google-session.ts`; #1256 row 2 |
| 4 | `platform/docs/cryptographic-assumptions.md` | "ZK: EZKL/Halo2 for supported ONNX ops; soundness inherits from the proving system and circuit correctness." | `fzknum-1.0.0` on FZKML BN254 Groth16, per-session research key, `research_candidate`; soundness from Groth16, circuit and key setup; no EZKL/Halo2 circuit. | `public-proof-records.json` (`keys.setup`, `status`) |
| 5 | `platform/docs/cryptographic-assumptions.md` | "… from production paths (`services/secure-aggregation`, `services/zk-verifier`)." | "… from the service paths (…). Neither service path is production-ready: the API refuses production start-up." | `runtime-config.ts` L50-L57; `docs/threat-model.md` L69 |
| 6 | `platform/docs/protocol.md` | ZK tooling table with no status | A current-state paragraph before the table; the table is the original plan, kept as history. | `public-proof-records.json` |
| 7 | `platform/docs/protocol.md` | "ONNX + EZKL (Halo2)" | "ONNX + EZKL (Halo2) (historical plan; not implemented)" | `git ls-files platform/circuits` |
| 8 | `platform/docs/financial-tool-lifecycle.md` L5 | "Numerical/unit policy acceptance still depends on #65." | "When written, … depended on #65, which closed on 6 December 2026; this note is kept as history." | #65 closed 2026-12-06 |
| 9 | `platform/docs/financial-tool-lifecycle.md` L129 | "Confirm … semantics with #65 before production rollout." | "Confirm … against the policy #65 produced (#65 closed …; not re-checked here) before any production rollout." | #65 closed |
| 10 | `platform/packages/ai-tools/src/index.ts` L170 | "used by the Workers AI orchestration layer" | "used by the canonical API's tool routes (apps/api/src/tool-routes.ts)" | `tool-routes.ts` L5, L82, L96 import and call `invokeTool`; no Workers AI caller |
| 11 | `platform/evaluation/COPILOT-GROUNDING-HANDOFF.md` L34 | "Integrated acceptance still needs #81 …, #73 … and #67 …" | "When written, … waited on #81, #73, #67. All three closed on 6-7 Dec; #188 closed on 4 Dec; not re-checked …" | #81, #73, #67, #188 closed |
| 12 | `platform/evaluation/COPILOT-TRACE-METRICS-HANDOFF.md` L43 | "Integrated acceptance still needs:" | Same correction as 11; the three bullets kept as history. | as 11 |
| 13 | `infrastructure/cloudflare/AUTHENTICATION.md` | User identity named only the GitHub OAuth app | Added the Google OIDC paragraph: what `google.ts` checks, the emitted issuer and subject, no `amr`/`acr` check, and the Node API's two issuers. | `workers/auth/src/google.ts` L1-L21; `authorization.ts` L15-L39; #1205 |
| 14 | `infrastructure/cloudflare/AUTHENTICATION.md` | "It does not implement the browser OAuth redirect/code exchange, a passkey issuer, a new session cookie flow, …" | GitHub: tokens only, no redirect; Google: the web app implements redirect, code exchange with PKCE, state and nonce and a sealed `HttpOnly`/`Secure`/`SameSite=Lax` cookie; neither has a passkey issuer or subject migration. | `apps/web/src/lib/google-session.ts` L32-L33, L78-L129 |
| 15 | `platform/apps/web/src/app/(workspace)/evidence/page.tsx` L58 | "Scope awaiting engineering definition" (warning tone) | "Relation fzknum-1.0.0, a research candidate: one fixed SGD step over three public client values" | `public-proof-records.json` (`relation`, `status`, `shape.clients` 3, `optimizer.name` `one_sgd_step`, `visibility` public) |
| 16 | `platform/README.md` L25 | "zk-prover # EZKL stub prover" | "operator-local FZKML research-fixture prover (no EZKL)" | `services/zk-prover/README.md` L1-L7, L55-L56 |
| 17 | `platform/README.md` L27 | "circuits/ # EZKL/Halo2 placeholders" | "circuits/ # empty placeholders (.gitignore only)" | `git ls-files platform/circuits` |
| 18 | `platform/circuits/README.md` | "Circuit placeholders for EZKL / Halo2" and "Compile ONNX → EZKL settings here when promoting stubs to real proofs." | States the folders are empty, EZKL was the unbuilt plan, and names the one FZKML relation. | as 2 and 16 |
| 19 | `platform/docs/financial/project-finance-result-validation.md` L80 | "remain required (#81/#73/#67 and API/UI owners)" | "remain required (when written, tracked in #81/#73/#67, which closed …; not re-checked …; and API/UI owners)" | issues closed |
| 20 | `platform/docs/financial/valuation-models.md` L31 | "when #81/#73 publish the definition" | "of the catalogue definition that #81/#73 introduced (both closed …; mapping not re-checked …)" | issues closed |
| 21 | `platform/docs/financial/gf-m09-vendor-risk-aiops-research.md` L282 | "adoption is gated by #81, #73 and #67" | "was gated … when this was written; those issues closed …; not re-checked … Readiness is still not inferred from a passing synthetic test." | issues closed |
| 22 | `platform/docs/financial/session03-model-evidence.md` L33 | "The catalogue status itself is published by #73." | "… was to be published through #73 (closed 6 December 2026; the list below was not re-checked …)." | #73 closed |
| 23 | `platform/docs/architecture/migration-tasks.md` L23-L32 | Table D-01 to D-06 | A link to `decisions.md`; no second table. | `decisions.md` (this PR) |

Not changed, with reason:

- `platform/docs/privacy-accounting.md`: **no change**. Its only open reference is #64, which is
  open; no stale statement was found.
- `platform/docs/threat-model.md`: read for consistency only. Its L69 ("secure-aggregation and proof
  components are research candidates or simulations, not a production path") agrees with rows 2 to 5.
- `platform/apps/api/src/runtime-config.ts` L50-L57 cites closed #59 and #75: out of scope (#1271).
- `ADR-0001` (accepted) is not edited; its deployment note is #1291 PR 2.

## 2. Remaining "EZKL" matches after this PR

Command, from the repository root: `git grep -n -I -i ezkl -- platform/docs platform/README.md platform/circuits infrastructure/cloudflare/AUTHENTICATION.md platform/evaluation/COPILOT-*.md`.
Before this PR the same command returned 8 matches; after, 10 (the corrected sentences now say "no EZKL").

| File:line | Reason kept |
|---|---|
| `platform/README.md:25` | corrected ("no EZKL") |
| `platform/circuits/README.md:4` | corrected (historical plan named) |
| `platform/docs/limitations.md:7` | corrected ("No EZKL circuit exists") |
| `platform/docs/cryptographic-assumptions.md:6` | corrected |
| `platform/docs/protocol.md:104`, `:108` | corrected; the table row is marked historical |
| `platform/docs/canonical-authorization.md:272` | accurate: says a `prover: ezkl` string is not approval (wire enum value) |
| `platform/docs/verifier-v2-integration.md:61` | accurate: names the v1 `ezkl` wire enum value that v2 must not emit |
| `platform/docs/generative/evidence/memo-export-route-2026-12-08/*.json:1` | retained test-run evidence (test names containing the wire value); historical, not edited |

Outside these paths, `ezkl` remains as a versioned wire enum value in `contracts/v1/service.schema.json`,
`packages/schemas/src/{service-contracts,privacy}.ts`, `domain/releases.ts` and their fixtures and
tests. Those are registered protocol values; changing them needs a versioned contract path, so
they are kept.

## 3. Remaining references to closed #65, #81, #73 and #67 in `platform/docs`

Command: `git grep -n -I -E "#(65|81|73|67)\b" -- platform/docs`. Before: 61 text matches (plus 2
binary screenshots); after: 60 (the decision table moved out of `migration-tasks.md`).

| File (matches) | Reason |
|---|---|
| `architecture/ADR-0001-canonical-platform.md` (8) | historical: an accepted ADR, cited as of its decision date; not rewritten (#1291) |
| `architecture/contract-migration.csv` (14), `service-ownership.csv` (3), `migration-tasks.md` (5) | historical traceability columns naming the issue that owned each migration row; `validate-architecture.py` reads these files |
| `financial-tool-lifecycle.md` (2) | corrected (rows 8, 9) |
| `financial/project-finance-result-validation.md`, `valuation-models.md`, `gf-m09-vendor-risk-aiops-research.md`, `session03-model-evidence.md` (one each corrected; `session03` L39 is under "Acceptance criteria not yet met", now qualified by row 22) | corrected (rows 19-22) |
| `financial/experiment-coverage.md` (4), `model-capabilities.md` (2) | traceability headings ("Identity fields for activation (#81)") naming where a contract came from; no pending-gate claim |
| `financial/renewable-project-run-boundary.md`, `securitization-project-run-binding.md` (1 each) | links to dated handoff comments on #81; historical |
| `financial/hosted-readback-2026-12-06.md` (1), `durable-acceptance.md` (1) | dated session handoffs naming the then-owner of #72/#73; historical |
| `s01-queue-status.md` (4), `s01-overnight-handoff.md` (4), `s08-queue-status.md` (1) | dated session handoffs; historical |
| `evidence/issue-66.md`, `issue-76.md`, `issue-76-v2.md`, `issue-83.md`, `publication/issue-83-body.md` (1 each) | retained evidence records; historical, not edited |
| `design/g01-g10/g05-developer.md`, `data/g05.json` (1 each) | exported design boards; fictional fixture content; not edited |

## 4. Checks run

See the PR description for commands, the tested commit and results.
