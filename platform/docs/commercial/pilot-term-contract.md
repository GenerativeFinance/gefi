# Pilot term contract

Status: **draft for owner approval** (Refs #2330). It works on synthetic records only. No term is signed, no fee is set, and the product does not read any of this.

[The owner decided](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582) on one private fixed fee, invoiced outside the platform, with no trial. `evaluation/pilot_term_reference.py` works out what that means for access, from a list of records and a moment in time. A later implementation can be tested against it.

```bash
# From platform/. CASE.json holds references only and stays in the private store.
python3 evaluation/pilot_term_reference.py CASE.json 2027-02-01T09:00:00Z
```

## The agreement

One agreement belongs to one organisation. Each revision names the deployment, the workflow, the projects, the permissions, the approver roles, the start and end, the end of the export window, the class of data and the fee. The agreement, fees, invoices and receipts are references such as `private:F-001`. An amount, a name or a card is refused.

A revision goes through these states:

| State | How it gets there |
|---|---|
| `draft` | Written down |
| `approved` | The owner approves it. It opens nothing yet |
| `active` | A person activates it. Access opens at its start |
| `paused` | A person pauses it, and may resume it before its end |
| `ended` | A person ends or withdraws it, or its end is reached |
| `superseded` | A newer approved revision is activated |

The history only grows. A repeated delivery changes nothing. The same id with other content, a missing step and an earlier time are refused.

## Four separate answers

| Question | Worked out from | Never from |
|---|---|---|
| Is the term in force? | The history and the clock | Payments, usage |
| What is the invoice status? | The invoice references | Access, usage |
| Is access open? | The term, the clock and a person's grant | Payments |
| May customer data be used? | A permission of its own, for this revision, with a gate review | Signature, payment |

So a late or repeated receipt cannot lengthen access, reopen a workspace, add a person, switch on AI or admit data. The report lists it as a question for a person. A failed calculation is in a separate list, so nobody mistakes one for the other.

There is one fixed fee for each approved revision, for no run or for many. Usage is shown for information. A new price needs a new revision.

## At the boundaries

- The start is included and the end is not.
- **Pause or end during a run:** no new run starts. A run that began while the term was active may finish, and its result is kept.
- **Extension:** it needs a new approved revision, and a person activates it. Nothing renews by itself. The new revision replaces the old one from that moment, so activate it when it should begin.
- **After the end:** work access is a finding. Reading the history and exporting stay allowed until `exportUntil`, for people who hold a read grant.
- **After the export window:** every remaining grant is a finding. Nothing is deleted on a timer. Follow [Customer exit](../operations/customer-exit.md).
- **A restored copy:** compare it with the list of withdrawn grants. A withdrawn grant that is active again is a finding.

## The operator report

The report compares the term with the memberships and project grants, by the rule of [`project-admission.ts`](../../apps/api/src/project-admission.ts): an active member, an open project, and a grant that is neither revoked nor expired. It names grants outside the term, but changes none. To end one, use the access change of [`access-changes.ts`](../../apps/api/src/access-changes.ts), which shows its effect first.

The snapshot is a file. No tool makes it from a database yet.

## For the owner to confirm

1. A run that began before a pause or the end may finish.
2. The length of the export window, and that a reader keeps the history until then.
3. Only the owner confirms a receipt and approves a revision.

## Not covered

- The API enforces none of this. Billing stays with #1576, and the conversion criteria with #1516.
- Tax, amounts, currency, refunds and payment providers.
- `pilot_invoice_reference.py` (#2047) models a charge for each job. That is a different offer, and the two are not combined.
