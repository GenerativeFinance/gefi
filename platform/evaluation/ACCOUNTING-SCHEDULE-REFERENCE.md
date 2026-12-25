# Accounting schedule and inflation index lag (#1564)

`accounting_schedule_reference.py` holds exact, synthetic references. It adds no catalogue ID and says nothing about forecast or
investment performance.

| Case | Checked | Deliberate failing case |
|---|---|---|
| Shared schedule | Balance sheet, cash roll-forward, equity roll-forward and period links, with interest on the average debt balance | One wrong entry fails only the identity it breaks |
| Circular interest | Debt solved directly equals debt found by repetition: 200 rising to 400 at 10% gives interest of 30 | Three steps are not enough and are refused; at an after-tax rate of 200% there is no answer |
| Sources and uses | GF-M23 reports the same difference as an independent sum | The unfunded entry case is blocked |
| GF-M23 output | A balance sheet rebuilt from the cash and accrual records balances, on the retained cases and 150 random two-loan schedules | Changing any one record is found |
| Inflation index | The level three months back, moved daily towards the next month | A level that was not yet published is refused |

GF-M48 charges interest on the balance after the opening draw, not on an average, so its schedules have no circular interest. The
circular cases therefore check the reference only.

Quoted par rates and zero rates are kept apart in `ANNUAL-PAR-BOOTSTRAP.md`. The other valuation and redemption cases are in
`VALUATION-LIQUIDITY-REFERENCE.md`.

Still open in #1564: family selection, the MR01–MR18 mapping and the E01 figure 136.672483. The text of those proposals and the
inputs behind that figure are not in the repository.

Tests: `tests/test_accounting_schedule_reference.py`.
