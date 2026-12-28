# Schema, vintage, accounting and provenance checks (#1654)

`reporting.py` adds `schema-check`, `vintage-match`, `journal-check` and `report-provenance`. The contract is the function
signature `(arguments, evidence) -> result`, with `Refusal.reason` as the failure code. The evidence argument carries the
admitted standard, so the caller being checked cannot supply it.

A failed check is a result that lists each finding. `journal-check` balances each entry in each currency, because errors in
two entries can offset and leave the totals looking right. `vintage-match` separates superseded, look-ahead, unknown and
altered vintages. `report-provenance` recomputes each line from digest-bound inputs and never authorizes publication.

Limits: synthetic inputs; report lines are sums and differences of inputs in one currency; no FX conversion and no
rounding rule. A digest shows that an input is unchanged, not that it is true.

The specialist dispatcher registers these methods in policy version 2 (`specialists/dispatch.py`). Rollback: make version 1 the
current policy again; both versions stay in the file.
