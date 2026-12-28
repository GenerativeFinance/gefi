# GF-M38 payment timing inside the month

`gefi_quant.runway_payment_timing.runway_payment_timing` (`runway-payment-timing-1.0.0`) shows cash shortfalls that month-end balances hide. Refs #113, part 3 of the 13 December findings.

`runway-1.0.0` posts recurring payments and hire costs on the last day of the month and nets flows on the same day. This diagnostic takes the same input plus `recurringPaymentDay` and one `hirePaymentDays` entry per hire (1 to 31; a day past the end of a short month falls on its last day). It moves those payments within their own month. Amounts, receipts, growth and rounding come from the unchanged producer, and the function refuses to return if any month-end balance differs from it. A hire's cost is never posted before the hire starts.

The result gives the lowest balance, its date and the first date below zero and below the threshold:

- from month-end balances only;
- with flows on the same day netted;
- with payments before receipts on the same day.

**Check.** The finding's 900 receipt and payroll date pairs all close at 3,000,000 minor units. The tests reproduce its counts: 435 shortfalls when netted, 465 with payments first, and 31/3 days below zero on average.

**Open.** This is not a new runway version. The owner still decides between stating the limit (option A) and modelling the path in a new version (option B), and which same-day order applies. It is not declared, dispatched or shown in the UI.

```sh
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p test_runway_payment_timing.py -v
```
