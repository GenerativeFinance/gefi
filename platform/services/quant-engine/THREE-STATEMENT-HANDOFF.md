# Three-statement reference (#1542)

`gefi_quant/three_statement.py` links an income statement, balance sheet and cash flow statement through working-capital, debt and depreciation schedules. It is a synthetic calculation reference, not a registered model or run producer.

- **No balancing figure.** Each balance-sheet line comes from its own schedule and cash from the cash flow statement. A difference is refused as `BALANCE_SHEET_BREAK`, in the opening position, after the transaction and in every period.
- **Sources and uses** must be equal, and must not repay more debt or use more cash than exists.
- **Interest loop.** Interest on the average balance depends on the closing revolver, which depends on interest. The loop starts from no drawing and settles on the smallest consistent one. If it does not settle within the stated number of passes the result is refused, never shown at its last guess.
- **Revolver.** It draws only to hold minimum cash, spare cash repays it, and a drawing over the limit is refused.
- **Depreciation** is straight line with cumulative rounding, so every asset is written off exactly.

`perpetuity_value` is for research cases only. It refuses terminal growth at or above the discount rate.

## Limits

Tax is paid in the period and losses earn no credit. There are no dividends, leases, deferred tax, foreign currency or 365-day years. All cases are synthetic. No GF-M number, declaration or approval is attached.
