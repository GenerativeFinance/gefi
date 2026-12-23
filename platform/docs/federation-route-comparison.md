# Three ways to share a result between institutions

Status: a comparison for a decision, not a decision (#1578). No use case has been approved, the hold in #1250 stands, and external federation stays disabled. No costs were measured.

## Start with the simplest route that answers the question

| | Minimal aggregate | Customer-controlled | Federated round |
|---|---|---|---|
| What happens | each institution computes one agreed figure and sends only that | each institution runs the reviewed calculation itself and shares a result with its evidence | institutions send protected updates; a coordinator combines them |
| What leaves an institution | the agreed figure | the result and evidence that it chooses to share | an update, its commitments and signature |
| What the coordinator sees | every institution's own figure | whatever is shared | who takes part and when. Hiding the updates themselves depends on secure aggregation, which is not available in the product |
| Smallest group | two, but with two each can subtract its own figure and learn the other's | one | three, fixed at the start |
| Withdrawal before sending | send nothing | share nothing | the round stops: the group never shrinks to fit |
| Withdrawal after release | a figure already sent cannot be recalled | a result already shared cannot be recalled | the released aggregate stays, and so does the charge to the privacy budget |
| Privacy guarantee | none beyond what the agreement limits | none beyond what the institution withholds | none can be claimed today |
| Ready in GeFi | no product flow | no product flow; compared in #1577 | admission, quorum and accounting code only, with synthetic tests |

A federated round is worth its cost only if the first two routes cannot answer the question. A reason has to be written down, for example that a single institution's figure is itself confidential from the coordinator **and** the group is large enough that the total does not give it away.

## What the person proposing a use case has to supply

- the question, the decision it supports and why a simpler route is not enough
- the lawful and contractual basis for each institution, confirmed by its own counsel
- the exact permitted output, who receives it and for how long
- the institutions, and who may enrol or withdraw each one
- the named mechanism, its reviewed budget and who approved it
- measured or quoted costs
- the person who can stop it

Payment for contributions is a separate decision. Activity, data volume and uptime do not show how much a contribution was worth.

## What is enforced, and which test shows it

All tests use made-up institutions. Database tests run on PostgreSQL.

| Case | Behaviour | Test in `packages/db/tests` |
|---|---|---|
| Not enrolled, wrong key, wrong tenant, model, round or policy | refused | `contributions.test.ts`: binds signature to identity… |
| Group below three, or changed after the start | refused | `contributions.test.ts`: rejects zero quorum…; cannot shrink or mutate the frozen roster |
| Too few contributions, dropout | aggregate refused | `contributions.test.ts`: rejects revoked enrollment… |
| Repeated delivery | the same receipt, stored once; different content is refused | `contributions.test.ts`: accepts concurrent duplicates once… |
| Withdrawal before acceptance starts, or before the charge | stopped, nothing charged | `acceptance.test.ts`: a participant that withdraws… |
| Withdrawal while the result is prepared or evaluated | stopped before publication, charge kept | the same |
| Withdrawal while the result is being published | not accepted; recorded as possibly disclosed, charge kept | the same |
| Withdrawal after acceptance | the accepted result and its charge stay; asking again returns the same receipt | the same |
| Two rounds competing for the last of a budget | one is admitted | `privacy-ledger.test.ts`: serializes two-model concurrent quota admission… |
| Lost acknowledgement or cancellation after possible release | never refunded | `privacy-ledger.test.ts`: retains possible exposure… |
| Simulated or missing proof outside a demo | refused | `acceptance.test.ts`: rejects missing, unsupported… |

A withdrawal does not delete the signed contribution or the list of the group. Whether that is acceptable is a retention question for #1257.

## What these tests do not show

- **Secrecy of an update from the coordinator.** That needs a reviewed secure aggregation protocol in production, see `services/secure-aggregation/CURRENT-HANDOFF.md`.
- **A privacy guarantee.** The charge in the acceptance tests is a configured number added to a counter (`docs/privacy-accounting.md`). It does not measure privacy loss or show that noise was added.
- **A valid proof.** The acceptance tests use a made-up prover answer.
- **Behaviour of real institutions**, networks or keys.
