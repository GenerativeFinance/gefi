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
