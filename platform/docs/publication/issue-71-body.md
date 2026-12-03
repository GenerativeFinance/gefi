Persist canonical server-owned product/price/currency/amount/tier/model mappings, checkout intent and stable provider keys before external work. Reconcile uncertain creates without blind replay. Verify signed webhook envelopes, fetch trusted current provider receipts, reject price/amount substitutions, retain monotonic subscription and immutable invoice/refund/usage/payout history, and derive paid, unheld, time-bounded licenses.

Refs #71. Base: `codex/s01/83-scoped-governance`. Follows the canonical ownership direction in PR #213; existing Cloudflare handlers/authentication and D1 ledger are untouched.

Validation: API/dependency types passed; 204 actual unit/schema tests; 93 actual PostgreSQL tests including 19 billing cases and five restored-state comparisons. Actual HMAC checks interoperate with the existing Cloudflare signature primitive. Provider outcomes are synthetic fixtures; no Stripe sandbox/live payment or deployment was called. See platform/docs/evidence/issue-71.md.

Default provider is unavailable (503), with no simulated payment fallback. Approved provider receipt/revision/reconciliation bridge, catalog provisioning and one-ledger cutover remain required. Legacy billing risks are not claimed repaired by this canonical transition slice; no issue closure.
