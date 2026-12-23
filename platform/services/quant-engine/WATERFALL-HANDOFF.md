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
rounding. Exact and rounded residuals are returned. See "Rounding decision" below. Displayed caps apply when
the class retains preference; an explicitly converted class instead receives
its common recovery. An exit grid must call this identical engine for every
point and expose each point's decisions rather than interpolate across elections.

Five hand-reconciled fixtures and four collected methods cover preferences,
conversion, caps, seniority and a one-minor-unit equal-rank tie. Breakpoint
neighbors 199/200/201 verify continuity and preference-on-tie; 100 seeded capped
cases verify nonnegative allocations, caps and exact conservation.
`waterfall-observed.json` records full actual observations, source and Python
environment with zero money tolerance. The eight `test_waterfall*.py` files
collect 54 methods (counted 23 December 2026 with
`python3 -m unittest discover -s tests -p 'test_waterfall*.py'`).

Partial numerical evidence only: GF-M35 remains `not_run`; complete proof and
contractual correctness are unsupported. Debt/tax/transaction costs must already
be reflected in the explicit distributable proceeds. Cap-table synchronization,
versioned authorized runs and UI remain with Sessions 01/02/05. #81/#73/#67 remain
integration/completion gates.

## Rounding decision (#1242, owner, 22 Dec 2026)

`largest_remainder_id_tie` stays the declared rounding rule of `waterfall-1.0.0`.
A displayed payout may fall by one minor unit as proceeds rise, even though no
exact payout falls. Three common classes holding 1:3:3 shares show it:

| Proceeds (minor units) | a exact | a displayed | b and c exact | b and c displayed |
|---:|---:|---:|---:|---:|
| 70,000,003 | 10,000,000 3/7 | 10,000,001 | 30,000,001 2/7 | 30,000,001 |
| 70,000,004 | 10,000,000 4/7 | 10,000,000 | 30,000,001 5/7 | 30,000,002 |

The first total leaves one spare unit, which goes to a. The second leaves two,
which go to b and c, so a's displayed payout falls by one.

**Reason.** The rule conserves proceeds, keeps every displayed payout within one
minor unit of its exact value and gives the closest whole-unit allocation. The
monotone alternatives measured in
`docs/session-handoffs/2026-12-14-s08/gfm35-rounding-evidence.md` give up one of
those properties or pay equal holders differently, and need a new model version.

**What consumers must do.** Measure marginal returns, slopes and breakpoints on
`payoutExactMinor`, never on `payoutMinor`. When showing an allocation, show the
exact amount, the displayed amount and the penny adjustment (displayed minus
exact) per class. `waterfall-checks-1.1.0` returns that adjustment and lists
every fall between neighbouring grid points.

**Other `largest_remainder` callers.** The decision changes none of them:
`fund_cash`, `liquidation`, `mbo`, `securitization`, `spin_off` and
`spin_off_perimeter` keep their declared rounding. The same one-unit effect is
possible wherever they split a varying total among three or more recipients. It
has not been measured there, so none of them may claim monotone displayed
amounts. Changing one would be a separate decision for that model.
