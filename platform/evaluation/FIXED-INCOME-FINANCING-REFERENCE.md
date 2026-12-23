# GF-M60 financing ledger and settlement dates

Refs #172. `fixed_income_financing_reference.py` rebuilds a `fixed-income-arb-1.0.0` path as gross cash: purchase, repo
loan, short sale, reverse repo, interest, coupons, unwind and costs. It uses 50-digit decimals and its own coupon dates,
accrual counts and hedge sizing, and imports nothing from `gefi_quant`. The producer is unchanged.

The test compares each netted term and the final outcome to within 1e-12 of the long face, on hand cases and 150 seeded
random trades. The hand cases fix these rules:

- the repo lends the long bond's price less its haircut, at ACT/360 simple interest;
- the reverse repo lends the whole short sale, so the short haircut changes margin demand and no cash;
- a rate declared at a mark applies from that mark, so the last mark's rates never accrue;
- the loan sizes stay at their entry amounts: later haircuts raise a margin demand but do not change interest;
- a coupon on the settlement date belongs to the seller, and one on a mark date is paid at that mark.

Margin calls are reported by the producer but their funding cost is not in its outcome, and the ledger does not add one.
All inputs are synthetic. This says nothing about market returns, available financing or executable quotes.
