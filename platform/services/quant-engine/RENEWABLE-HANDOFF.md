# GF-M44 physical generation and project finance

`renewable` version `renewable-1.0.0` requires the strict runtime schema in renewable.py and the GF-M42 project configuration. Capacity is integer milli-MW (1000=1MW); energy is exact rational MWh. ISO [start,end) dates are UTC calendar days×24 hours: leap years give8784 hours, not8760. Up to120 fixed-grid intervals1–366 days; capacity1..10^9 milli-MW; CF, curtailment, contract share and annual degradation0..10^6 ppm. Commercial operation day is included; unavailable pre-COD hours produce no energy. Outages cannot exceed active hours.

Generation = MW × (active hours−outage hours) × CF × (1−curtailment) × retained capacity. Retained capacity is (1−annual degradation)^completed calendar anniversaries at interval start, capped at100 years; it is a disclosed discrete period-start convention, not within-interval degradation. The physical envelope is MW×active hours. Signed contract/merchant prices are currency minor per MWh, mixed by explicit contract share. Exact energy×price is half-even posted once to canonical int64 minor money. Negative electricity settlement is a payment, mapped to additional cash operating cost in the nonnegative-revenue project kernel, and separately exposed; it is never clipped away. Positive settlement and separately supplied actually realized credit cash feed the project cash bridge. No tax eligibility, jurisdiction or sponsor tax-capacity rule is inferred. Other project construction/maintenance/financing assumptions remain explicit; revenue fields are zero placeholders.

Independent leap-year reference:1MW×(8784−24)h×0.5×0.9=3942MWh. Half contract10/half merchant−2 gives blended4 minor/MWh:15768 minor revenue plus separately100 credit cash. All-merchant−2 gives−7884 cash settlement and CFADS−7884. One completed10% degradation year gives3547.8MWh and14191 posted electricity cash. CF100%, no losses gives exactly8784MWh; delayed COD gives zero; excessive CF/outages and invented P90 policy fail. Combined suite122 methods, exact physical fractions and monetary fixture tolerance0.

Remaining: variable/calendar-hour grids, detailed PPA/incentive tax rules, calibrated resource/price data, matched weather/price experiment, probabilistic coverage and post-COD forecast reconciliation; #81/#73/#67/API/UI integration. No calibrated P50/P90 is available. GF-M44 not_run; full-workload proof unsupported.
## Versioned model declaration

The [v1.1 declaration](declarations/renewable-1.1.0.json) binds
`gefi_quant.renewable.renewable_v1_1` to registry ID `renewable-1_1_0`.
The version declares nested project and financing results, including signed
electricity cash, paid versus unpaid interest, and the outer funding status.
At the terminal debt case, use `blocked_terminal_debt` for presentation and
retain the inner schedule as diagnostic evidence. The supported construction
and negative-price cases are documented in the
[corporate acceptance notes](../../docs/financial/corporate-owner-acceptance.md).
The original six-case GF-M44 experiment remains bound to the v1.0.0 producer
and its original archive. The v1.1 checks exercise the additional financing
and operating-credit policies.
