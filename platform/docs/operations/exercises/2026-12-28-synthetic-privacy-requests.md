# Synthetic rehearsal: privacy requests

> **This is a SYNTHETIC rehearsal by an AI session, not an exercise with people.** The people, the firm, the addresses and the systems are invented, and the times are too. No real request was handled. It does not show how fast GeFi answers, or that any law is met.

- **Run it:** `pnpm --filter @gefi/schemas exec vitest run src/domain/privacy-case.test.ts`
- **Decision log:** [`2026-12-28-privacy-decision-log.json`](2026-12-28-privacy-decision-log.json). The test rebuilds it and fails if it differs, or if it holds a name, address, number, record id or content.

Ada and Ben work at one firm and both have an account. Ada changed her address. Cleo has no account and once sent a contact request.

| Case | What was rehearsed | Result |
|---|---|---|
| 1 | Ada asks for erasure. Her old address alone is refused, her sign-in is accepted. My workspace gives no answer at first | Five records are removed. Two audit lines stay after an exception that a second person decided. The first answer had an unknown delivery and did not count |
| 2 | Ben gives Cleo's request number and address, and answers from his own mailbox | Not confirmed, then disputed, then closed by two people. He learns nothing |
| 3 | Cleo asks for erasure while the contact service is not connected, then again | The provider times out, so the case stays open. It closes after the confirmation |
| Restore | An older backup of My workspace comes back after case 1 | Closed until all three markers are applied. The erased run stays gone |

The other tests cover access, correction, an undecided exception, missing markers, and a workspace that was erased earlier.

## Gaps found

| Gap | Where |
|---|---|
| An account, a session and a whole workspace cannot be erased. Only a saved run can | #1253 |
| The database keeps no deletion markers outside a backup, so a restore would bring erased figures back | #1253, #1285 |
| Workspaces and accounts have no export for the person | #2328 |
| The API writes an unexpected database error whole, and such an error can repeat an address | #2328 |
| The sign-in identity itself is stored in job, transport and verifier records, where an internal number would do | #1253 |
| No contact service, so no deletion or acknowledgement by a provider | #2327 |
