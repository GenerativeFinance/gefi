# #139 same-source allocation comparison plan

Add a comparison section to #808's existing reference consumer, preserving its
individual result/expiry view. The frozen protocol lives in
`evaluation/fixtures/carve-out-allocation-policies-v1.json` and is committed
before the new mechanical replay. No statistical holdout or new utility study.

Revenue and usage are supported by carve-out-1.0.0/spin-off-1.0.0. Only historical
pool basis and drivers may change within a pair; ledger, pool cost, history,
periods, forecast pool outcomes, TSA terms and dependencies stay fixed.
The two named revisions are **public fixture policy revisions**, not approved
project policies or a new registry. Source/history revenue drives one; explicit
usage1:3 drives the other. Current producer contains no independently approved
allocation-policy revision field, so original source/configuration identity and
fixture revision must stay distinguishable.

Hand-derived independent fixture expects allocation20→60, historical contribution
180→140, standalone cash140 unchanged and stranded12→12 (delta0). The zero is
material: future stranded cost is a separately supplied parent-cost subset, not
a result recomputed from historical allocation. Preserve that scope instead of
inventing a causal stranded-cost effect. Unmapped source lines yield null
columns on both sides, no numerical comparison, and retained ERP/TSA diagnostics.

#808 head b260d50025f887d46cc4db16ff7841d8f9abb0d9 supplies individual views;
#708 merged into #704, whose head f581ad0762f1bf68a65fbd260bd0d28b3df34243 remains
outside refreshed main6625746095e8f4ce96f0085d9c2d002ed41f4d4f. The main valuation
allowlist has no carve-out entry. No authorized project activation or production
readback is established by the public reference. API/activation, baseline ledger
reconciliation and accrual/working-capital completeness remain with owners.
