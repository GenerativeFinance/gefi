# Privacy requests

Work item [#2328](https://github.com/GenerativeFinance/gefi/issues/2328). Status: **draft for counsel and the owner**. Do not handle a real request with this page. Nobody is named to handle one, no legal role, basis, time limit or retention period is decided, and [#1287](https://github.com/GenerativeFinance/gefi/issues/1287) is NO-GO. Deletion on stored records belongs to [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) and [#1518](https://github.com/GenerativeFinance/gefi/issues/1518).

| File | Holds |
|---|---|
| [`privacy-inventory.json`](privacy-inventory.json) | Where personal data is, who looks after it, why, what ends it, how a person gets it and what a backup keeps. A test fails when the database gets an identifying column that is not listed |
| `packages/schemas/src/domain/privacy-case.ts` | The case from request to closing, on synthetic systems. It uses the [deletion reference](../financial/retention-deletion-reference.md) of #1253 |
| [`exercises/2026-12-28-synthetic-privacy-requests.md`](exercises/2026-12-28-synthetic-privacy-requests.md) | The rehearsal and its gaps |

## Where a case is kept

In a private place that the owner names, never on GitHub. A ticket here may hold the case number and nothing else: no name, address, request number or content. The decision log holds only codes, counts and times.

## Handle a case

1. **Open it** as access, correction or erasure.
2. **Confirm who asks**, before looking for anything.

   | Proof | What it opens |
   |---|---|
   | A current sign-in | Records under that sign-in, also after a changed address |
   | A reply from the address, together with the request number | That one contact request. A mailbox can be shared or passed on, so other requests stay closed |
   | An email address alone | Nothing |

   The answer to a wrong number, a wrong address and an unknown person is the same. Never say that a record or another person exists.
3. **If the identity is disputed, stop.** Two people decide. Until then nothing is searched.
4. **Search every system.** "No answer" is not "nothing found", and the case stays open.
5. **Act.**
   - *Access:* give the listed fields. Leave out records that are also about someone else. A person judges those.
   - *Correction:* correct every copy. An audit line is not changed.
   - *Erasure:* a second person approves the exact plan. Copies made from a record go with it.
6. **Exceptions.** To keep something, name the basis: `audit_chain`, `financial_record` or `legal_hold`. Another person decides, and needs counsel's reference to approve it. Undecided means open.
7. **Wait for the other company.** Only its confirmation counts. A timeout or a refusal keeps the case open.
8. **Check.** Someone else searches again.
9. **Answer and close.** Say what was kept and why, and that earlier backups can still hold a copy. The case closes when the delivery is confirmed.

If the contact service is not connected, a contact request cannot be confirmed. Say that to everyone in the same words. `/privacy` shows what a person can do in the meantime.

## Restore an older backup

Keep the restored copy closed. Apply the deletion markers, which are stored outside the backup, and compare their number with the number that was recorded. If markers are missing, do not open it. A marker holds a digest that includes a random value removed with the record, so nobody can check a guess against it.

This works in the model only. The database has no such markers yet.

## For counsel

| Question | Why it matters |
|---|---|
| Is GeFi controller or processor, for each line of the inventory? | Decides who answers the person |
| Which law applies? The home jurisdiction is open | Decides rights, time limits and wording. The [EDPB guide](https://www.edpb.europa.eu/sme-data-protection-guide/home_en) is useful only if EU law applies |
| How long is each line kept? | Every period is empty |
| May the audit trail and the approvals of financial results be kept, or must the link to the person be cut? | Both conflict with erasure |
| Are the two proofs above enough? | They are proposals |

## For the owner

1. Who handles requests, who is the second person, and where cases are kept.
2. A contact service that can find, delete and acknowledge by request number (#2327).
