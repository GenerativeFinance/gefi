# Dated paper ledger (#1545)

`paper_ledger.py` rebuilds one paper portfolio at a cutoff from its opening position and dated events: trades, currency conversions, deposits and withdrawals, fees, splits and dividends. It places no orders.

- **Holdings follow the trade date, cash follows settlement.** Agreed but unsettled items are receivables or payables, marked overdue once past their date. Available cash is settled cash less payables; receivables are not counted.
- **Currencies stay separate** until valuation. A rate is reporting currency per whole unit, and minor units are converted by their own decimals (yen has none).
- **Missing or old data withholds the value**, and every reason is listed: missing or stale price or rate, not yet published at the cutoff, or a price from before a split. Cash and holdings are still shown.
- **Checks.** The stated consideration must match quantity times price to half a minor unit. Cash by currency must equal opening plus flows, fees, dividends, trades and conversions. Settled cash may not go below zero at the end of any day.
- **Statement.** Differences from a custodian statement are listed, ours less theirs. Nothing is adjusted.

Splits, dividends and a conversion at the valuation rate leave value unchanged under the stated prices. `paper_corporate_actions.py` remains the narrower one-holding check.

## Limits

Long-only. No tax, interest, rights, mergers, short sales or lots. Unsettled items are valued in full, without credit risk. Quantities and prices are limited to 1,000,000 by the shared decimal reader. Completeness of the events is declared by the caller. All cases are synthetic.
