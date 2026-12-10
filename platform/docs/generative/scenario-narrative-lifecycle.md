# Retained narrative lifecycle — #191

The existing #804 reviewer kit is unchanged. This additive consumer lives in the canonical workspace at `/reports/scenario-narratives`, linked from Reports. It reuses the exact `grounded-document.ts` byte/citation verifier retained at #587 head `2b8b82d821312c6cf8a838c9307b52d1279992da`; it does not introduce another serializer or ledger. The earlier generic `/reports/documents` reader is absent from current main despite having merged into its old stack. This focused reader does not activate the whole stack.

The displayed narrative is a **historical source-bound revision**, with currentness unknown. Its immutable comparison digest, projection receipt/run, upstream run record, period, register, exact figures and saved-record digest stay inspectable. Review applies only to that revision. It does not imply language quality, financial approval, or current scenario status. Failed access/identity checks clear the display; changing the selected UUID invalidates pending reads. Provider attempts and source-proposal refusals remain audit states with no replacement narrative.

## Current authorized regeneration is a precise owner gate

The current `POST /v1/generative/attempts` accepts explicitly historical authorized receipt contexts. History ordering is not a current-version authority. A test retains this behavior rather than weakening the server contract or relabeling it as current-only enforcement.

`regenerateCurrentNarrative` is a typed consumer adapter prerequisite, **not an implemented owner endpoint**. Its resolver callback must obtain the current authorized scenario/model/source receipts under current tenant/project rights, rather than echoing saved context. The adapter checks model/project/period/register and retry lineage, resolves again immediately before submission, and refuses changed/revoked/cancelled selections. Submission uses the existing generation request and response. These client checks confer no authorization: S01 must enforce current-version authority atomically at acceptance, including changes after the second read. There is no configured resolver in the production page; regenerate is disabled and the page issues zero generation POSTs. It exposes no JSON override or historic-request retry as a current action.

Owner contract needed: an operation resolving an approved current scenario comparison/version and admitted baseline/scenario receipts for the authenticated project/model, plus an acceptance precondition that rechecks that exact version/grant. Current source fingerprints alone establish immutable source identity, not latestness. The owner must define historical-read permissions separately from current generation. No API/database, current-version pointer, shared schema or upstream execution is changed here.

## Actual fixture outcomes and limits

Plan committed before new execution: `28ae23e1` (`narrative-lifecycle-plan.md`). Tests use the registered `reference-adverse` and `milder-cet1` fixture records and the actual `registerGroundedRoutes`/`groundedDraftService`, with explicit synthetic principals and a transactional memory fixture. No production identity, durable PostgreSQL or upstream stress execution is established. Browser transport intercepts these actual recorded responses; it does not claim a live authenticated end-to-end deployment.

- Original adverse narrative has a recorded independent **synthetic** review and scenario CET1 11.7%, a −2.5 percentage-point change. Its record/figures/comparison remain identical after another source version is attempted. The #613 fix produces zero false same-quantity conflicts.
- Both fixtures share the comparison label `cmp-2026-adverse` but have different complete comparison digests. A label alone cannot identify a version. Baseline/scenario receipt-run IDs also differ.
- The original `milder-cet1` candidate has CET1 12.5%, delta−1.7pp, while its supplied contributors total−2.5pp: residual **+0.8pp**. Policy refuses it; the ordinary route returns blocked `invalid_grounded_proposal` with no draft. The initial planned positive replacement is **not demonstrated** by this population; its failed observation is retained. We did not rewrite the original fixture, manufacture a reconciled attribution, or claim a new unreviewed replacement existed. The upstream owner must supply supported completed/reconciled evidence before that positive case can run.
- Missing planner returns blocked `model_provider_unavailable`, null draft/digest and retained parent-attempt lineage. It leaves the earlier approved record unchanged. No provider ran.
- New receipt IDs with old comparison bindings are refused without a draft; revoked source access returns403. Rehashed changed scenario configuration/cross-run citations fail consumer identity checks.
- Human comprehension and provider-quality results remain `not_run`; #804’s 162 deterministic checks and facilitator packet remain independent and byte-identical. The original GF-M79 protocol/study/receipt retain their original outcomes.

## Replay and normal test entry points

```sh
# CLI loader avoids tsx's optional IPC listener in restricted shells.
node --import ./platform/apps/api/node_modules/tsx/dist/loader.mjs platform/apps/api/src/generative/scenario-lifecycle.fixture.ts > /tmp/scenario-lifecycle.json
pnpm --dir platform/apps/api exec vitest run src/generative/scenario-lifecycle.test.ts src/generative/scenario-review-evaluation.test.ts src/generative/scenario.test.ts src/generative/grounding.test.ts
pnpm --dir platform/apps/api test
pnpm --dir platform/apps/api typecheck
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
WEB_TEST_URL=http://127.0.0.1:45671 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/scenario-narrative-lifecycle-browser-check.mjs
```

The successful browser run used `next dev --hostname 127.0.0.1 --port 45671`; earlier IPv4/IPv6 port collisions are retained. The fixture exporter creates fresh UUIDs/times per invocation; replay asserts relationships and exact within-run preservation, not equality of newly generated UUIDs. The checked-in route fixture is a retained actual execution for deterministic browser/consumer tests. Never serve it as a private-result fallback.

## Criterion handoff

| #191 criterion | This slice / remaining gate |
| --- | --- |
| Versioned schemas, units, horizon, missing values | Existing projection/grounding contracts retained; consumer displays actual period/unit and null missing reasons. No new language model declaration. |
| Authorized runs/provenance | Included byte/citation/context checks reused. S01 must supply actual authorized upstream execution, model activation, current-version authority and admitted results. |
| Meaningful GF-M79 checks | Original25/25 synthetic reference checks/6cases/12executions remain separate; new lifecycle checks collected by normal suites. No human comprehension score inferred. |
| Shared attempts, retry retention | Actual component attempts retain parent lineage and blocked outcomes. Production current-only generation and durable owner/provider identity need owner integration. |
| Numerical CI and statistical evidence | #613 and #804 cases remain unchanged. Standard tests collect lifecycle additions. Provider/human studies and hosted required-check success remain separately observed. |
| Shared UI availability/recovery | Canonical retained reader, exact historical identity, disabled current regeneration, source/provider/session/identity recovery. Deployed authenticated preview, native select-popup and screen-reader acceptance remain unverified. |

Evidence index, tested revisions, actual counts, response hashes and screenshots: `evidence/narrative-lifecycle-2026-12-08/verification.json`. Issue #191 remains open; no closure or source/provider execution claim.
