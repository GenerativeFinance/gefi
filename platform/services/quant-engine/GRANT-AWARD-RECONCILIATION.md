# Restricted grant accounting reference

The offline reference reconciles synthetic reviewed terms, externally evidenced settled receipts and eligible charges through an explicit date. All records carry a project and entity. Award and invoice revisions must match their allocations. Receipt and expense evidence must be permitted and within the cutoff. An accepted settlement reference is counted once. Split charges across awards share one eligible expense ceiling.

The USD 100,000 award with USD 40,000 settled and USD 15,000 in eligible charges has USD 60,000 outstanding and USD 25,000 unspent from receipts. All USD 25,000 remains restricted. Advance spending appears separately from unspent cash. Currency totals sum each restricted award's balances without netting spending ahead of receipts against another award's funds.

```sh
PYTHONPATH=platform/services/quant-engine python3 -m unittest discover -s platform/services/quant-engine/tests -p test_grant_award_reconciliation.py -v
```

Nine tests cover the worked example, split charging, duplicate external settlements, corrected invoice and terms revisions, withdrawn permission, reporting date, cross-project or cross-currency mismatches, and exact report lineage even when totals match. A draft reconciliation names the charge, settlement and expense evidence and keeps its review state pending. This reference does not assign review authority. Milestone schedules, accepted award storage, independent review, recipient redaction and the cash-schedule adapter still require their owner contracts. Reviewer roles are grants controller and independent report reviewer.

Since #1573 the application has its own version of these rules in `packages/schemas/src/domain/award-accounts.ts`. `packages/db/tests/award-accounts.test.ts` compares 300 generated cases with this reference, by digest and by refusal.
