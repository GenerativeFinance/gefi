# Session 01 review stack — 3 December 2026

The current stack descends from main at `369df01607ce2999f76de5a0110eeaaae348578c`.
GitHub PRs and issue evidence were published through the authorized CLI. The
earlier publication record below describes the previous session.

| Issue | Review branch | GitHub |
|---|---|---|
| #59 | `codex/s01/59-durable-persistence` | [PR #284](https://github.com/GenerativeFinance/gefi/pull/284) |
| #58 and #61 | `codex/s01/58-canonical-authorization` | [PR #289](https://github.com/GenerativeFinance/gefi/pull/289) |
| #63 | `codex/s01/63-signed-contributions` | [PR #294](https://github.com/GenerativeFinance/gefi/pull/294) |
| #66 | `codex/s01/66-tool-validation` | [PR #295](https://github.com/GenerativeFinance/gefi/pull/295) |
| #76 | `codex/s01/76-durable-acceptance` | [PR #296](https://github.com/GenerativeFinance/gefi/pull/296) |
| #76 numeric verifier v2 | `codex/s01/76-verifier-v2-integration` | [PR #299](https://github.com/GenerativeFinance/gefi/pull/299) |
| #64 | `codex/s01/64-durable-privacy-ledger` | [PR #305](https://github.com/GenerativeFinance/gefi/pull/305) |
| #72 | `codex/s01/72-durable-manifests` | [PR #300](https://github.com/GenerativeFinance/gefi/pull/300) |
| #73 | `codex/s01/73-durable-evidence` | [PR #301](https://github.com/GenerativeFinance/gefi/pull/301) |
| #81 | `codex/s01/81-durable-model-versions` | [PR #302](https://github.com/GenerativeFinance/gefi/pull/302) |
| #84 | `codex/s01/84-durable-jobs` | [PR #307](https://github.com/GenerativeFinance/gefi/pull/307) |

Migration order is 0000–0002 (#59), 0003 (#58), 0004 (#63), 0005 (#66),
0006 (#76), 0007–0008 (existing #83/#71), 0009 (native numeric verifier),
0010 (#64), 0011 (#72), 0012 (#73), 0013 (#81), 0014 (#84).
The two review bases preserve this ancestry and the accepted Session 02
contracts. [Integrated verification](evidence/issue-84-durable-jobs.md) records
exact source revisions, commands and outcomes.

Production activation still requires the private Worker relay and live OAuth
resources, authoritative project and dataset rights, a provisioned artifact
service, genuine application-bound assurance, an approved privacy sampler,
and an isolated worker with enforceable resource limits. Numeric receipts
remain scoped to `numeric_statement_only` with `applicationBinding:not_proven`.
The job supervisor must supply trusted worker stop confirmation and an owner
ledger-to-job exposure resolver.

---

# Session 01 review stack — 1 December 2026

All work is isolated. Original checkout `codex/issue-59-session-01` was preserved.
Main remains `1d24c7c4984c12434f51b5373958fff15a27c764` after a fresh fetch.

| Issue | Branch (prefix `codex/s01/`) | Proposed base | Tested implementation |
|---|---|---|---|
| #59 | `59-durable-persistence` | main | `8bf4449`, follow-up `8828356` |
| #58 | `58-canonical-authorization` | #59 branch | `76e854b`, follow-up `3edab84` |
| #63 | `63-signed-contributions` | #58 branch | `bc858fb`, follow-up `3382437` |
| #66 | `66-tool-validation` | #63 branch | `d4610c5`, follow-up `1164404` |
| #76 | `76-durable-acceptance` | #66 branch | `f04ec9d9ec127a468d3724ae1b09623da5398b78` |
| #83 | `83-scoped-governance` | #76 branch | `851acc3969b288323cc66ee806e22eddc7e3a97d` |
| #71 | `71-billing-integrity` | #83 branch | `034e5bab6e5377b9a9ff599bfe66a6447530580a` |

The stack preserves migration order; no remote main merge or deployment occurred.
Final billing checkpoint passes API/dependency types, 204 actual unit/schema tests
and 93 actual PostgreSQL tests, including five restored-state comparisons. Skipped
native HTTP tests require the service URL; genuine crypto/payment/deployment
integration is not claimed. Per-issue exact checkpoints and logs are under
`docs/evidence/`.

## Publication state

Native Git fetch/push is available. The current tool catalog and complete cloud
skill discovery expose no GitHub connector operation; this is not a claim that
the account is disconnected. Direct GitHub API and connector capabilities were
considered separately. Each attempted `gh pr create` returns exit 1:

```text
Post "https://api.github.com/graphql": Forbidden
```

No issue claim/label change or opened PR is confirmed. Branch push success does not
establish PR creation. Prepared titles, bodies, exact proposed base/head SHAs,
intended commits, remote-head checks and returned publishing errors are saved in
the shared workspace `/workspace/gefi-s01-publication/manifest.json`; this path is
a workspace handoff artifact, not a committed self-referential head receipt.
Prepared PR bodies are also committed under `docs/publication/`.

## Remaining owner integrations

- Session 04: #76 production success stays blocked pending an approved genuine
  backend/expected statement/key context and supported mechanism/accountant.
  Exposure survives later failure. No `services/zk-*` or other crypto service edit.
- Session 02: #83 uses an internal evidence adapter, default blocked. #72/#73 had
  no issue comment handoff on recheck; their shared domain contracts remain owned
  there. Review decisions, exact artifact access and stale scopes are implemented;
  release authorization explicitly says `not_executed`. Actual deployment/rollback
  reconciliation and historical run-version policy still need integration.
- #70/#71: PR #213 supplies proposed canonical ownership. Canonical billing code
  and real database transitions are implemented with fixture evidence. Approved
  provider receipt/revision/reconciliation bridge, catalog/customer/rights policy
  and a one-ledger cutover are required; existing legacy billing risks are not
  silently declared fixed. No live charge or sandbox payment ran.
- #69/#210: preserve the runtime/private identity bridge owner. `createRuntime`
  accepts optional trusted acceptance/governance/billing adapters; no automatic
  credential wiring, provider fallback or `serve.ts` rewrite was introduced.
- Session 03/05 retain finance/frontend. #66 financial semantics, new authoritative
  run bindings and Parquet remain gates. Previously observed frontend typecheck
  failure (ES2017 target versus shared BigInt) was not changed in this scope.

No issue is closed by these slices. All remaining gates require another owner's
accepted contract or an actual external integration, rather than more speculative
control-plane code.
