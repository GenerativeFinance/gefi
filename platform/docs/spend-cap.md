# Quote, approved cap and cost of a compute job (#1523)

**Status:** tested with invented prices and synthetic jobs. **It charges nobody.** The API serves it, but no deployment sets
a rate card, so every quote answers `rate_card_unavailable`. The card accepts only `basis: "synthetic"`, so a real price needs a code
change after the owner's decision (#1255).

| Step | What it guarantees |
|---|---|
| Quote | Bound to the exact job, its manifest, datasets, region, ceilings and rate card. An unknown price refuses the quote |
| Approval | The budget owner repeats the exact cap. It expires with the quote. A changed job needs a new one |
| Reservation | `approveRun` runs in the coordinator's claim transaction, so a job gets its funds and its slot, or neither |
| Costs | Every cost of every attempt is kept. A repeated report adds nothing |
| Settlement | One per job, after the worker is confirmed as stopped and every attempt has a cost. The rest of the cap is released |
| Late invoice | A separate adjustment. The quote and settlement stay as they were, and `compareInvoice` pays nothing |

Amounts are whole minor units of one currency, and currencies are never added together. The record is the organisation's audit chain, so no
table or migration was added. A settlement is a **cost**, not a bill. What a customer pays after a cancellation is still an
[owner decision](decision-packets/1233-compute-metering.md).

## Budgets and routes

An owner or admin stores what the organisation may commit in each currency. Without a budget no job gets funds. A change names the limit
the caller last saw, so two people cannot overwrite each other unseen, and every change is an event in the audit chain. A limit below what
is already committed is allowed: running jobs keep their funds, and no new job gets any.

| Route | Role | Project permission |
|---|---|---|
| `GET /v1/spending-budgets` | owner, admin | none |
| `PUT /v1/spending-budgets/:currency` with `{ limitMinor, expectedLimitMinor }` | owner, admin | none |
| `GET /v1/projects/:projectId/jobs/:jobId/spending` | every role except reviewer and support | `runs:read` |
| `POST …/spending/quotes` with `{ job, purpose, expected }` | owner, admin, analyst, developer | `jobs:write` |
| `POST …/spending/approvals` with `{ quoteDigest, amountMinor, currency }` | owner, admin | `runs:read` |
| `POST …/spending/costs`, `…/settlement`, `…/invoice-comparisons` | owner, admin, developer | `jobs:recover` |

Without the permission, or in another organisation, a job route answers `not_found`. Repeating a budget change, an approval, a cost or a
settlement is safe. Repeating a quote adds a new quote.

**To enforce the budget on jobs,** give the coordinator the `approveRun` of `createSpendCap(repository, principal,
storedSpendServices(organizationId, options))`. No deployment does this yet.

One owner or admin can both request a quote and approve its cap. If that must be two people, the owner has to decide it.

## Sharing slots between institutions

`packages/schemas/src/domain/fair-share.ts` decides an order by start-time fair queueing. Its two bounds are stated there and hold over 300
random mixes. It is **not connected** to the coordinator, which knows only one organisation's slots. Who owns a shared pool is undecided.

One replay on two slots: Northwind (weight 2) queues ten 60-second jobs at once, and the two others (weight 1) each send ten 5-second jobs.

| Wait in seconds, median / 95th percentile | First come, first served | Fair share |
|---|---|---|
| Northwind | 120 / 240 | 150 / 310 |
| Harbour | 274 / 299 | 34 / 59 |
| Summit | 273 / 298 | 33 / 58 |

These are simulated seconds for one mix, not a forecast. Northwind waits longer, because the others no longer wait behind its whole queue.

## Not done

- The cost sheet in `/workspace`, and a job service that uses the stored budget.
- A subscription plan does not set a budget. How a plan maps to an allowance waits for the owner's prices (#1255).
- Memory and GPU have no price component yet.
- Two isolated provider nodes (#1233). The tests use two attempts under one coordinator.
