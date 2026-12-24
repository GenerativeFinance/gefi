# Control, audit export and handoff reference

Offline reference for [#1555](https://github.com/GenerativeFinance/gefi/issues/1555), [#1557](https://github.com/GenerativeFinance/gefi/issues/1557) and [#1558](https://github.com/GenerativeFinance/gefi/issues/1558). Nothing in the product calls it, and every record in its tests is fictional.

The code is `control-register.ts`, `audit-export.ts` and `project-handoffs.ts` in `platform/packages/schemas/src/domain/`.

## Controls

- An obligation is scoped to an entity, activity, region and version. Its applicability is in scope, excluded or unknown. The first two need a rationale, a reviewer and a next review date.
- Missing, expired or untested evidence leaves a control unresolved. An approved exception is shown as an exception, never as support.
- A failed test opens a case: contain, remediate, retest, close. The owner cannot retest or close it. A policy revision reopens it and keeps the history.
- The matrix reports recorded judgements. It does not decide which law applies, and it is not a certification.

## Audit export

- The rows are fixed when the export is made. Later events, including the record of the export itself, are not in it.
- An export is `full_history` only when nothing was left out. Otherwise it is an `authorized_subset`, and it carries no source sequence numbers. Those would show how many events were withheld.
- Rows carry no payload, person or raw subject identifier.
- `verifyExport` finds removed, reordered, altered and truncated rows with only the manifest digest noted at issue. It does not check the source chain. The tenant audit writer of #1275 does that.
- A gap in the source refuses the export. A failed destination stops with its position and reasons.

## Handoffs

- A question belongs to one exact artifact revision. A comment never resolves it. Only its assignee can, with evidence, and never the person who asked.
- A material question blocks approval. After the artifact changes, it must be carried forward and resolved again.
- An inbox holds no question text or values. Losing a role or project removes the items and their count.

## Not done

- No route, UI, notification or monitoring connection. Only the control register is stored, as described below.
- The audit export expects an actor role and result on each event. The current event schema has neither.
- Caller-supplied times, grants and memberships are trusted here. A service must supply them.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/control-register.test.ts src/domain/audit-export.test.ts src/domain/project-handoffs.test.ts
```

## Stored control register (#1555)

`apps/api/src/control-records.ts` keeps one append-only history per project in `domain_control_records` (migration 0048). No route calls it, so no user can reach it. A real register needs the reviewed activity and territory scope of #1254.

- **Applicability:** a writer may list an obligation as unknown. Only a reviewer may call it in scope or excluded, under their own name.
- **Independence:** nobody who ever owned a control tests it, approves its exception, or retests or closes its case. The database repeats this rule.
- **Failed test:** it opens a case with materiality, an owner and a deadline in the same record.
- **Policy or control change:** the test and exception end, and the latest case reopens. The register can still be read as it stood on an earlier day.
- **Restricted auditor:** sees only the entities in a current grant. A person who can read the project but has no grant sees nothing. Ending the grant also ends access to earlier days.
- **Deletion:** the operator role can clear content. Digests, people and times stay.

`scripts/test-control-records.sh` runs the tests as the restricted application role, restarts PostgreSQL and reads the register back.
