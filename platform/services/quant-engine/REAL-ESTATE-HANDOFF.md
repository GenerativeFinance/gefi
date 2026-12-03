# GF-M46 numerical handoff — re-underwriting-1.0.0

Refs #158. `gefi_quant.real_estate.underwrite_acquisition` connects explicit rent
rolls and property costs to the reusable debt kernel and dated-return component.
This is a new acquisition with no assumed opening debt/arrears, at most fifty
adjacent **365-day** years, and at most 1,000 rent lines per year. It is not a
calendar-year escalation model or a comparable-price predictor.

Every fixture key and policy is required. Money uses #65 canonical int64 minor
strings, explicit currency/precision and half-even rounding. Each rent line
supplies annual potential rent, occupancy PPM and fixed concession. Occupied
rent rounds per line; concessions cannot exceed it. NOI = effective rent + other
income - property operating expenses. Those expenses explicitly exclude debt
service, capex and income tax. Property taxes/insurance belong in the declared
operating expenses. Capex is a separate property cash use. Forecast expense
inflation/vacancy are explicit changed yearly inputs, not learned assumptions.

Entry cap rate uses first-year NOI / acquisition price. Each period also reports
NOI / that purchase price without relabelling later forecasts as entry NOI.
DSCR uses NOI / **due** mandatory interest and principal; fees still reduce cash.
Break-even occupancy assumes all operating expenses and concessions are fixed
and rent varies linearly: (opex + due service - other income + concessions) /
potential rent. Values outside [0,1] remain visible rather than clipped. Zero
denominators return undefined. This ratio is not a covenant compliance decision.

Cash-on-cash uses (NOI - capex - due mandatory service - due fees) / initial equity,
excluding new borrowing and sale proceeds. Actual scenario distributions are a
separate output: all cash above the explicit reserve after service, with no
covenant test inferred. Refinancing can fund a distribution without converting
it into operating yield. Investor cash records the declared initial equity and
distributions; property cash excludes all debt/equity financing.

Debt actions reuse all #230 contract requirements. Draws happen at period start;
old debt service settles at end. A refinancing must therefore explicitly model
any overlap/accrual, or split its periods in a future finer-grid adapter. The
fixture uses zero-rate new refinancing debt so no overlap interest is hidden.
Opening acquisition funding is assessed before operating receipts: insufficient
equity/draws cannot be disguised by a later year's rent. Unpaid mandatory service
stops later periods pending default terms and preserves the partial result.

Exit uses explicit **next-year NOI** / explicit exit cap, rounded half to even,
less percentage/fixed selling costs. The payoff requirement includes remaining
principal and arrears; early payoff requires declared permission and the debt
kernel's explicit no-penalty policy. Cash reserve is released once at exit.
Negative equity exit is a funding requirement, not silently floored proceeds or
a claimed completed repayment. Unfunded acquisition/operation/exit scenarios
return unavailable investor IRR. Exit-cap sensitivities keep all other inputs
fixed and use the same debt/cash path. Property/investor returns retain dated
IRR limits and no historical/forecast accuracy is invented.

Four hand cases and four collected methods cover leverage, vacancy/concessions,
expense inflation, zero service, explicit refinancing, exit-cap stress and
unfunded deals. Rent/NOI/cash/exit residuals are zero. `real-estate-observed.json`
records full actual output, tested source and Python environment. Money tolerance
is zero; known IRR rates use 1e-12 absolute tolerance. The stack collects 62 methods.

Partial evidence only: GF-M46 remains `not_run`, complete proof unsupported,
comparable coverage and predictive accuracy unavailable. No authorized dated
submarket transactions, confidential pooling, promote or tax policy is connected.
Session 01 API/persistence, Session 02 registry/results and Session 05 UI own
integration. #81/#73/#67 remain completion gates; preserve unavailable rates and
funding requirements rather than displaying them as completed investment returns.
