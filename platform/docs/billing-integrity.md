# Canonical billing transition slice — #71

This follows PR #213's proposed ownership decision: the canonical API owns the
product ledger; existing Cloudflare provider primitives are adapter inputs. No
legacy Cloudflare handler, authentication implementation, D1 ledger or frontend
was changed. Its paid-launch risks are not claimed repaired by this branch.
Operator continuity and a reviewed migration/cutover remain required.

## Catalog, checkout and recovery

Server administration provisions tenant-owned `billing_products`: product/model,
license kind, tier, provider product/price, currency and integer minor-unit amount.
The request repository treats those rows as read-only. No customer endpoint can
provision or alter them. Owner/admin can list the active customer-facing catalog
at `GET /v1/billing/products`; private provider IDs are omitted.

`POST /v1/billing/checkout` accepts only `{productId}` and an `Idempotency-Key`.
Caller price, amount, currency, tier or model overrides are rejected. The API
commits an immutable price/context snapshot and operation before invoking the
provider, using `billing:<operation UUID>` as the stable external key. Original
key retries return the original checkout; changed input conflicts. A second key
for a still-open checkout/license cannot create another session. Plan changes
require an explicit reconciliation contract. Owner/admin summary includes the
original key for recovery. A canceled subscription may start a new operation.

External work runs outside SQL. Claims use a revision CAS and expiring token;
stale completion cannot replace another claimant. Lost/malformed acknowledgements
remain uncertain. An expired or uncertain effect calls `reconcileCheckout`, never
blindly creates again. Unknown remains 202; retry the original request/key to
reconcile. Current membership is checked again before committing a completion.
Checkout creation itself grants no license.

## Signed observations, ordering and entitlements

Only the exact POST webhook route bypasses browser credentials. It requires the
configured Stripe-compatible `t=...,v1=...` HMAC over the raw body, a five-minute
timestamp window and matching test/live mode. The 64-KiB body limit applies before
parsing. Signature tests interoperate with the existing Cloudflare primitive.
Provider event ID and raw-body hash prevent replay rebinding; raw payment bodies,
credentials and signatures are not retained in the journal.

The signed event is a wake-up signal. Its success, price and payment fields cannot
grant rights: the private `BillingProvider.observe` adapter must fetch actual
provider objects for the operation and link the known checkout and operation
key. The server, not the adapter, assigns the durable revision (see *Durable
provider receipts* below). The control API validates account, session,
subscription, product/price, currency, unit amount, quantity, paid invoice amount
and bounded period end against the frozen server snapshot. This supported slice
requires exact price/amount; discounts, prorations and multi-line plans need an
approved server policy rather than caller overrides.

Older state cannot revive a past-due/canceled subscription. Contradictory reads
hold the license pending reconciliation. Canceled provider
subscription IDs cannot reopen; a new paid subscription uses a new operation.
Current price mismatch also holds existing rights. A higher revision with a new
verified paid invoice can clear a hold; no client override can do so.

`GET /v1/entitlements` returns only active, paid, unheld licenses whose provider
period has not expired. License kind is platform/model/data; this does not create
capital-allocation or trading authority. Reviewer/support roles receive no billing
grant. Financial catalog/checkout/summary routes require owner/admin.

## Money and durable history

Accepted invoice/refund/usage/payout receipts are append-only and deduplicated by
provider reference. Refunds require a known invoice and cannot exceed its accepted
amount. A refund arriving first stays blocked and can be retried after invoice
reconciliation. Fully refunding the currently paid invoice holds its license.
The owner/admin summary derives per-currency totals and usage from accepted rows;
no currencies are silently combined. Net collected means invoice amount less
refunds, not profit, available capital or a reconciled provider bank balance.

Migration 0008 adds the catalog, operations, subscriptions, provider inbox and
money ledger with scoped foreign keys, uniqueness, immutable completed receipts,
monotonic subscription guards and deferred accepted-receipt/refund constraints.
Backup/restore retains blocked events and uncertain checkouts alongside licenses
and money. Apply ordered migrations; schema push would omit custom constraints.

## Production gates

No provider is wired by default: checkout/webhooks return 503 and do not simulate
a successful payment. The integration requires an explicit private provider,
account, test/live mode and webhook secret. Do not connect a live provider before
approving the one-ledger migration/cutover and price/rights catalog.

The existing Cloudflare REST client does not supply this slice's full receipt,
monotonic reconciliation or uncertain-checkout lookup contract. An approved bridge
must implement those with actual provider observations and metadata propagation;
event timestamps alone are insufficient. Subscription/invoice/refund/usage/payout
allocation, currency/tax/discount/fee policy, marketplace publisher rights, customer
mapping, asynchronous retries and live account provisioning remain integration
requirements. No live charge or provider sandbox was called in these tests.
Provider fixtures retain synthetic outcomes in memory; GeFi state uses PostgreSQL.

## Durable provider receipts

Migration 0023 adds `billing_observations` and retry fields on `billing_events`.

**Flow.** A verified webhook first commits its inbox row (`received`, with
`next_attempt_at` one lease ahead). Then the reconciler:
1. claims the row (attempt count and backoff);
2. calls `observe()` outside any transaction for a complete, current read of
   the operation's provider objects;
3. decides under the tenant lock.

Every decided read becomes one append-only observation row:
- account and mode;
- checkout session and subscription;
- object identities (customer, current invoice, each money object);
- the full normalized read and its hash;
- ordering evidence and the comparison with the effective read;
- the entitlement decision (`granted`, `revoked`, `held`, `unchanged`,
  `stale_ignored` or `blocked`), its reason and the resulting entitlement.

The observation's `revision` is a contiguous per-operation fence, enforced by
a trigger. An `effective` observation must commit with its accepted event and
the subscription revision it produced. `GET
/v1/billing/operations/:id/receipts` (owner/admin) returns that trail with the
entitlement and the per-currency money ledger.

**What lets a newer decision supersede an earlier one.** Stripe gives no
revision for a subscription. Event `created` and delivery order do not order
provider objects, and neither do read timestamps. A read is therefore compared
with the currently effective read on facts that only move one way:

| Dimension | Moves forward when |
|---|---|
| `providerRevision` | the adapter attests a higher counter (optional) |
| `periodEnd` | the paid-through boundary is later |
| `latestInvoiceCreated` | a later invoice became the latest |
| `canceled` | the subscription became canceled (terminal) |
| `invoices`, `refunds` | the read lists a strict superset of money objects, with identical amounts |

- **Newer:** advances at least one dimension and regresses none. Only a newer
  read gets the next revision and passes through the existing price, currency,
  amount, period, refund-limit and paid-invoice checks.
- **Older:** regresses some dimension and advances none. It is recorded as
  `stale_ignored` and the event is accepted.
- **Same:** equal on every dimension with the same status, payment and current
  invoice. It is recorded as `unchanged`.
- **Disagreement:** a read that moves both ways, rebinds an amount, or matches
  every dimension but differs in status or payment. The reads disagree, so the
  license is held (`provider_reads_disagree`) and the event is retried with
  backoff. A canceled subscription regressing to active is held with
  `canceled_subscription_cannot_reopen` and is not retried. A disagreement
  hold clears only when a later read is newer than, or the same as, the
  effective read *and every disagreeing read since*.

Money objects are append-only provider facts. A late payment on a canceled
subscription is recorded in the ledger, but access is not reopened. A refund
seen any number of times is one ledger row.

**Concurrency and retries.** All billing writes for a tenant serialize on the
repository's advisory lock, including writes from different API processes.
- An accepted event is answered as a duplicate without a provider read.
- Concurrent processing of one event can read twice. `(event_id,
  observation_hash)` is unique, so an identical second read records nothing.
- A read that arrives after its event was accepted is not applied. The
  provider's next notification triggers a fresh read.
- Unaccepted events whose reason is retryable are picked up by
  `reconcileDue()`, or by `POST /v1/billing/reconcile` (owner/admin), once
  `next_attempt_at` passes. Backoff is the lease doubled for each attempt,
  capped at one hour.

A process that dies after the provider read but before the decision commits
leaves the row `received`. The next sweep re-reads and decides once.

**Scheduled retry.** `BillingOptions.reconcileEveryMs` (250 ms to 1 h) runs
the same sweep as `POST /v1/billing/reconcile` on a timer in the API process,
one sweep at a time. `signal` stops it, and `onReconcile` receives each result.
It refuses to start without a provider, account, mode and webhook secret.
Without it, retries happen only through the route.

**Stripe `observe()` adapter** (`stripe-checkout.ts`). It uses the same test
key, `Stripe-Account` and `Stripe-Version` as checkout, and only `GET` requests:
1. `/v1/checkout/sessions/{session}`. Customer, `client_reference_id` and
   operation/tenant metadata must match the operation.
2. `/v1/subscriptions/{subscription}`. The customer and metadata must match.
   The status, the single item's price and `current_period_end`, and
   `latest_invoice` are read here.
3. `/v1/invoices?subscription=…&limit=100`. The list must be complete, and every
   invoice must belong to the customer. Each `paid` invoice becomes an `invoice`
   money row (`amount_paid`).
4. For each paid invoice, `/v1/invoice_payments?invoice=…`, then
   `/v1/refunds?payment_intent=…`. Each `succeeded` refund becomes a `refund`
   money row bound to that invoice.

`paid` is the latest invoice's status, and `latestInvoiceCreated` is its
`created`. `incomplete_expired` maps to `canceled`. `trialing` and `paused`
throw `stripe_subscription_status_unsupported`, because there is no entitlement
rule for them. An incomplete page, a missing latest invoice, a foreign
customer, operation or session, or a live-mode object also throws. The
reconciler then holds the event as `provider_receipt_unavailable` and retries
it.

**Evidence: what used a fixture and what used the provider.**

| Evidence | Source |
|---|---|
| Server-owned pricing; price, tier, amount and product substitution rejected | API + PostgreSQL; in-memory provider fixture |
| Interrupted checkout recovered with one provider create (`api-1` POST lost, `api-2` GET-only recovery) | HTTP-shaped Stripe fixture + PostgreSQL |
| Duplicate, out-of-order, canceled, past-due, refund and outage scenarios; concurrent processes; disagreeing reads; `pg_restore` repeat | Stripe-shaped receipt fixture + PostgreSQL (`billing-scenarios.test.ts`) |
| Signed `invoice.paid` → adapter read fails (503) → scheduled sweep after backoff → adapter GETs → granted; `charge.refunded` → GETs reach the refund through the invoice payment → held; ledger invoice 2900 / refund 2900 USD; the webhook body's `amount_paid` is ignored | `observe()` adapter over an HTTP-shaped Stripe fixture + PostgreSQL (`billing.test.ts`, "traces a verified notification…") |
| Stripe test mode (real `api.stripe.com` reads) | **Not run.** No test key was provided. The field mapping above follows Stripe's published object shapes and has not been checked against the live test-mode API. |

Usage and payout money rows reconcile from accepted records in the ledger
tests, but the adapter does not read usage records or payouts. Those still need
their own provider read.
`tests/billing-scenarios.test.ts` covers payment then cancellation, a late
payment after cancellation, duplicate notifications, a refund received twice,
retry after process death and provider outage, concurrent API processes and
disagreeing reads. It repeats the critical cases against a `pg_restore` copy.

## Test-mode Stripe checkout adapter

The checkout bridge uses Stripe's `2026-09-30.endive` API shape. The backend
supplies a canonical operation and operator-owned tenant/customer/account
mapping. The adapter checks the recurring provider price and uses the
existing operation's idempotency key when creating a session. Session and
subscription metadata carry operation and tenant IDs. It validates returned
session identity and one actual provider line item. An uncertain create
recovers by a bounded customer-scoped list and matching operation metadata.
An incomplete page, ambiguous match or substituted price leaves the
operation unresolved. Recovery only reads provider resources.

Verify against the [official Stripe OpenAPI specification](https://github.com/stripe/openapi/blob/master/openapi/spec3.json).
The disposable test exercises an HTTP-shaped provider fixture and real
PostgreSQL. The checkout bridge requires a test key. Invoice/webhook receipt
ordering still requires a durable per-operation observation fence and
monotonic revisions from current provider resources. Stripe event creation
time and delivery order do not supply those revisions.

## Legacy reconciliation and cutover review

1. Export the legacy account, customer, subscription, invoice, refund and
   catalog bindings under a fixed backfill watermark. Record each account and
   currency separately.
2. Map each legacy operation to a canonical tenant, product and provider
   account/customer. Quarantine unknown mappings, conflicting subscriptions,
   price or currency differences, and discounts or prorations outside the
   supported receipt policy.
3. Run a read-only reconciliation against current provider resources. Compare
   paid amounts, refunds, period ends and entitlements with the canonical
   ledger projection. Store unmatched and ambiguous observations for review.
4. Before live activation, verify webhook event replay and ordering under test
   mode with the independently accepted revision fence. Advance ownership at
   one agreed provider watermark and keep the legacy system available for
   historical reads. The canonical ledger records all new operations after
   the cutover.
5. On rollback, pause new checkout and webhook effects, retain both journals
   and revalidate the provider cursor and entitlement differences before
   resuming any writer.
