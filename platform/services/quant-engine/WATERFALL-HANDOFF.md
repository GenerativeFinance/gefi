# GF-M35 numerical handoff — waterfall-1.0.0

Refs #148. `gefi_quant.waterfall.distribute_waterfall` implements explicitly
declared common/nonparticipating/participating claims, seniority, equal-ranking
pro-rata preferences, total-return participation caps and common conversion
elections. Every field in the fixtures is required. There are at most ten classes
and at least one positive-share common residual class. Unknown terms block.

Money follows #65: canonical int64 minor-unit strings with explicit currency and
precision. Shares are positive whole-share strings. Preference and cap multiples
use integer PPM; each monetary claim/cap rounds half to even once at setup. A cap
cannot be below its preference. Nonparticipating classes cannot select a
participation cap. Common explicitly has no invested/preference/cap claim.

Lower seniority numbers pay first. An insufficient equal-rank tier splits its
available proceeds by monetary preference claim. After all preferences, residual
flows pro rata by as-converted shares to common, converted classes and remaining
participating classes. Capped participants leave that pool at their total cap;
the rest is redistributed. A converted class relinquishes preference and cap.

Conversion rights explicitly select `never` or `elect_common`. The supported
policy enumerates bounded class-level election profiles and checks individual
best responses against each alternate profile using exact payouts. A tie keeps
the preference. If no stable profile or different stable payouts exist, the
engine blocks rather than choosing an undocumented collective election rule.
These are reviewed-policy arithmetic assumptions, not interpretation of a term
sheet or a claim of complete instrument coverage.

Allocation uses Fraction through election and water-filling. Final minor units
use largest remainder with lexicographic class-ID ties; no proceeds vanish into
rounding. Exact and rounded residuals are returned. Displayed caps apply when
the class retains preference; an explicitly converted class instead receives
its common recovery. An exit grid must call this identical engine for every
point and expose each point's decisions rather than interpolate across elections.

Five hand-reconciled fixtures and four collected methods cover preferences,
conversion, caps, seniority and a one-minor-unit equal-rank tie. Breakpoint
neighbors 199/200/201 verify continuity and preference-on-tie; 100 seeded capped
cases verify nonnegative allocations, caps and exact conservation.
`waterfall-observed.json` records full actual observations, source and Python
environment with zero money tolerance. The seven `test_waterfall*.py` files
collect 47 methods (counted 22 December 2026 with
`python3 -m unittest discover -s tests -p 'test_waterfall*.py'`).

Partial numerical evidence only: GF-M35 remains `not_run`; complete proof and
contractual correctness are unsupported. Debt/tax/transaction costs must already
be reflected in the explicit distributable proceeds. Cap-table synchronization,
versioned authorized runs and UI remain with Sessions 01/02/05. #81/#73/#67 remain
integration/completion gates.
