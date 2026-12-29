# Joined paper portfolio (#1545)

`paper_portfolio.py` values one [dated ledger](PAPER-LEDGER.md) on several dates and feeds the existing [performance](PAPER-ATTRIBUTION-REFERENCE.md), [risk](PAPER-RISK-REPORT.md) and [rebalance](PAPER-FUNDED-REPLAY.md) checks from it, so their figures cannot come from different books. It places no orders.

- **Known at the time.** Each date uses only events, prices and rates published by then. An event learned later that belongs to an earlier period withholds performance.
- **Groups hold their opening position.** Dealing prices, fees, cash and rounding sit together in `cash_and_trading`. Each period adds up to the ledger's value.
- **Deposits and withdrawals** count at the end of their date. The risk history is an index of returns, so they never look like gains or losses.
- **Gaps.** A date without a value is reported as missing. If a trade or deposit falls on one, performance is withheld and the risk history stops there.
- **Rebalance.** A proposal must start from the ledger's shares and its settled cash less what is owed. The independent review is still required first. If any price or rate the ledger needs is missing or stale, the rebalance is blocked with those reasons. Any difference from the custodian's statement also blocks it. The statement must give shares on the trade date and cash on settlement, as the ledger does; a list of settled shares differs, and blocks, for as long as a trade is unsettled. Without a statement it can proceed, and the result says `no_statement`. The result names the ledger date it was checked against.

## Limits

Risk needs prices and rates from the report date itself, even where the ledger allows older ones. The benchmark must use the same groups, including `cash_and_trading`; otherwise attribution is withheld and the return is still shown. The benchmark, mandate and all cases are synthetic.
