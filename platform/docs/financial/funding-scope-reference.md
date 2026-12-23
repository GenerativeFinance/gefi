# Funding scope reference

This is the offline #1566 decision reference. It distinguishes grant, research sponsorship, task bounty, licensing, loan and equity. A single matching, dated rule can allow review of an isolated synthetic grant fixture. That decision is scoped to tenant, seller, institution, territory, project role, compensation, intended use, instrument and action. A missing, inactive or conflicting rule blocks the request. The evidence reports the decision reason and selected rule references without copying counsel material.

The reference rejects customer-financial and pilot requests. It also rejects investor and lender introductions, advice, securities placement, transaction fees, order routing, escrow, payment, payout, partner referrals and external submissions for every role. The fixture's territory and review record are invented values.

## Reproduce

Run from `platform/packages/schemas`.

```sh
pnpm exec vitest run src/domain/funding-scope-reference.test.ts
```

The 19 tests cover a scoped fixture decision, cross-institution and cross-territory mismatches, conflict and expiry, and the denied action matrix. Reviewer roles are funding control owner and institution counsel. The reference does not resolve authority from session grants or store an audit event. An API adapter remains gated on accepted policy and the customer-data decision.

## Partner handoff

A future route would need a separately approved decision for that activity, institution and territory. Its review record would identify partner authorization evidence, fees and conflicts, recipient consent, responsibility for complaints, the minimum permitted data transfer and how the route is suspended. Until that separate release exists, referrals and transfers have no permitted path.
