# GF-M28 partial numerical slice — purchase-allocation-1.0.0

Refs #141. `gefi_quant.purchase_allocation.purchase_allocation` has a required-key
runtime schema in code/fixtures. Explicit currency/precision, canonical int64
minor-unit amounts and valuation/start dates apply. Measurement total equals cash
+ supplied stock FV + contingent FV + NCI FV + previously held interest FV.
Identifiable net assets equal supplied asset FV minus liability FV and explicit
deferred-tax liability. Transaction expense is separate, excluded from consideration.
Signed residual is measurement total minus net assets; positive residual is
goodwill, negative residual is a **bargain amount requiring review**, not an
automatically booked gain. Missing FV (explicit null) blocks residual completion.

No fair-value, useful-life, tax-rate/jurisdiction, accounting-standard certification
or specialist report is inferred. Tax bases are required source inputs; DTL is a
supplied reviewed amount, not an assumed formula. Journal entries remain unavailable
until policy and carrying values exist. No historical/forecast accuracy is claimed.

Each asset explicitly selects no amortization/no life or straight-line monthly
amortization with life 1–600 months. Start is an explicit first-of-month date at
or after valuation. Charges are differences between cumulative half-even rounded
amortization, so full-life charges exactly exhaust the FV (100/3 ->33,34,33).
No partial stub month is inferred. Horizon1–600; at most100 assets/liabilities.
The reconciliation includes any unamortized ending book value.

Three hand fixtures/three methods cover contingent/mixed/cash-stock equivalent
consideration, negative residuals, missing FV, different lives, fee exclusion and
bad dates/terms. Full actual observations/source/environment/runtime are retained
in `purchase-allocation-observed.json`; monetary tolerance zero. The stack collects
89 Python methods. GF-M28 remains `not_run`, complete proof unsupported. #81/#73/#67,
reviewed valuation/tax policy, authorized journal approval and Sessions01/02/05
API/result/UI integration remain acceptance gates.
