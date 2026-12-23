# Dated project funding-gap reference

`project_funding_gap` consumes two caller-supplied run references and spendable cash ordered by local date and event sequence. The references must agree on project, entity, scenario, cutoff, currency and minor-unit scale. The 13-week schedule is posted once. Its gross unrestricted receipts and payments must match the independently supplied portions of each overlapping calendar month. The monthly totals are cross-checks. Partial months need explicit overlap totals.

Each amount uses exact minor-unit strings. Base receipts include unrestricted settled funds and scheduled ordinary operating receipts. Conditional or hypothetical funding, unawarded grants, scheduled grant/credit/equity receipts, and restricted cash stay outside spendable balances. The ledger keeps those rows and their source references. The first below-reserve balance, the minimum balance, ending cash and minimum timely unrestricted contribution are separate results. An opening breach is explicit.

The synthetic fixture opens at USD 15,000. USD 50,000 payroll posts before USD 120,000 in operating receipts. The USD 10,000 reserve needs USD 45,000 before payroll. The base closes at USD 85,000. A timely USD 44,999.99 leaves a one-cent deficit. Moving the same USD 45,000 from before payroll to after payroll leaves the closing cash unchanged and preserves the earlier breach in the latter schedule. Each comparison receipt is a hypothetical net amount at a supplied date and order. It establishes no drawable amount, grant award or executed equity terms.

## Reproduce

```sh
PYTHONPATH=platform/services/quant-engine python3 -m unittest discover -s platform/services/quant-engine/tests -p test_project_funding_gap.py -v
```

Eight tests cover exact amounts, intraday ordering, gross reconciliation, excluded funding, run and currency scope, artifact digest binding, and overflow. The fixture IDs and hashes are placeholders, and the returned calculation digest binds only this reference projection. The control API still needs to resolve current project rights, read the pinned artifacts and persist the result and event reconciliation. Facility drawability, dated fees, repayment, equity dilution and qualified GF-M42–44 inputs require their respective model contracts. Reviewer roles are cash-model owner and independent treasury reviewer.
