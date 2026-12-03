# GF-M37 partial numerical slice — follow-on-1.0.0

Refs #150. Pure `gefi_quant.follow_on.follow_on` has a strict required-key domain
schema in code/fixtures. Currency/precision are explicit; money is canonical int64
minor-unit strings, ratios/shares exact Fraction. Three choices per company are
none/half/full of an explicitly supplied contractual maximum, rounded half-even
to a spend minor unit. At most eight companies and five aligned dated scenarios
bound exhaustive allocation at 6,561 combinations. No empirical model is trained.

Supported round policy is common equity, fixed total round including our cheque,
no unresolved preferences, exact fractional-share simulation. Price=pre-money/
pre-round units; total issuance=total round/price. Each choice uses that identical
round/exit scenario, so passing does not silently shrink the round. New ownership
and future proceeds remain exact; for IRR only, incremental cash proceeds round
half-even to minor units before reusing the dated-return helper. Zero incremental
spend gives unavailable incremental MOIC/IRR rather than invented return.

User-supplied objective weights sum to one million and are **not estimated success
probabilities**. Objective is undiscounted weighted incremental net exit proceeds;
negative-value spending is optional. Concentration is carried mark+new cost over
unchanged supplied fund NAV, which must cover reserves plus considered marks.
An existing concentrated position may pass, but cannot add spend beyond the limit.
Budget/concentration infeasible allocations are excluded. Exact ties prefer the
lexicographically earlier none/half/full tuple. Scenario regret compares the chosen
allocation to the best feasible allocation under that same alternative scenario.
This is a transparent objective comparison, not an approved investment decision.

Three hand cases/three methods test 5% passing versus 10% full ownership, partial
spend under insufficient reserves, competing uses, concentration, downside passes
and unsupported preferences/weights. Full observations, source/environment and
runner runtime are in `follow-on-observed.json`; money/ratio tolerance zero. The
stack collects 83 Python methods. GF-M37 remains `not_run`, full proof unsupported.
No preferred waterfall, legal rights determination, learned exit probability or
financial utility is claimed. #81/#73/#67 and Sessions 02/01/05 registration,
authorized persistence/results/UI integration remain acceptance gates.
