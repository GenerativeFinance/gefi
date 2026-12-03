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
provider receipts, link the known checkout and operation key, and return a
**durable monotonic revision**. The control API validates account, session,
subscription, product/price, currency, unit amount, quantity, paid invoice amount
and bounded period end against the frozen server snapshot. This supported slice
requires exact price/amount; discounts, prorations and multi-line plans need an
approved server policy rather than caller overrides.

Older state cannot revive a past-due/canceled subscription. Contradictory state
at the same revision holds the license pending reconciliation. Canceled provider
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
