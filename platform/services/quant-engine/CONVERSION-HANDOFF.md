# GF-M36 numerical handoff — conversion-1.0.0

Refs #149. `gefi_quant.conversion.convert_instruments` supports explicitly
declared pre-money SAFEs, post-money SAFEs and simple-interest pre-money notes.
It implements arithmetic policies, not automatic recognition/certification of a
YC, NVCA or jurisdiction-specific signed form. All clauses in the fixtures are
required; unknown/null policies, custom capitalization cycles and missing note
maturity/interest rules block. `capMinor: null` explicitly selects no cap.

The caller supplies the base capitalization (including whichever existing stock,
options and pool the reviewed policy specifies), exact round price in minor units
per share, new cash amount and qualifying-financing minimum for each instrument.
Qualification here means new cash >= that declared minimum, not a legal opinion
that the financing meets every provision. New-money pricing is an explicit fixed
input and is not solved from another circular pre-money valuation. There are at
most ten simultaneous instruments.

Pre-money policy excludes all conversion shares from each cap denominator.
Post-money policy includes base plus **all** conversion shares and excludes new
money. This denominator distinction is consistent with the
[YC conversion calculator's published capitalization explanation](https://www.ycombinator.com/safe/calculator).
No round-related pool increase, side letter, MFN, seniority, liquidity/dissolution
event or alternate share class is inferred. Review these omissions against the
actual instrument before mapping it to this supported policy.

Prices are the lower of cap price and explicitly discounted round price, with
ties reported. For post-money cap-binding instruments, conversion shares equal
amount/cap times (base + total conversion shares). The engine enumerates bounded
active sets, solves the resulting linear equation exactly and checks every cap
versus discount inequality. Equivalent tie solutions are deduplicated; no unique
finite solution returns a circular-conversion error. Unsupported cycles remain
unresolved rather than being iterated into a plausible answer.

Notes accrue simple interest from issue inclusive to conversion exclusive using
the debt engine's ACT/360, ACT/365F or ACT/ACT_ISDA conventions. Accrued interest
rounds half to even to a minor unit and converts at the same price as principal.
Post-maturity conversion needs additional terms and blocks. SAFEs explicitly
select zero interest/no maturity. Currency, precision and canonical int64 money
follow #65. Share counts and prices remain exact Fraction ratios under the
required `exact_fractional_simulation_not_ledger_commit` policy; whole-share
rounding or residual cash treatment must be settled before committing to #147's
whole-share ledger. Nothing silently discards a fractional allocation.

Five hand references and three collected methods cover cap/discount switching,
simultaneous pre/post instruments, note interest, zero interest, leap days and
singular/unknown clauses. Conversion amount equals shares times exact price;
ownership sums to one and share residuals are zero. `conversion-observed.json`
records full actual outputs, tested source and Python environment, with exact
zero money/share tolerance. The numerical stack collects 41 methods.

Partial evidence only: GF-M36 remains `not_run` and complete-workload assurance
unsupported. Session 01 API/persistence, Session 02 registry/results and Session
05 UI must preserve blocked clauses, fractional units and denominator choices.
#81/#73/#67 remain integration/completion gates. No form-wide regression
certification, document ingestion or authorized ledger finalization is claimed.
