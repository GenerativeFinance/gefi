# GF-M39 numerical handoff — fund-cash-1.0.0

Refs #151. `gefi_quant.fund_cash.fund_cash_flow` projects an explicit deterministic
new-fund schedule (zero prior calls/cash/recycling). Required fields include LP
commitments, call-fulfillment scenarios, investment/recycling end boundaries,
recycling limit, and every period's calls, investments, fees, expenses,
portfolio receipts, LP distributions, recallable distributions and retained cash.
Amounts use #65 exact minor-unit strings/currency/precision. Adjacent periods are
one to 366 days; at most 120 periods and 100 LPs. There are no sample schedules.

Ordinary calls allocate against remaining **uncalled** original commitments;
recalls allocate against previously distributed recallable amounts. Allocation
uses exact proportions plus largest remainder/LP-ID ties. Each LP explicitly
funds a PPM share of each requested call, rounded half to even. Defaults create
unpaid calls; they are not silently funded by another LP. Unfunded original
commitment includes unpaid ordinary calls, while uncalled and unpaid are also
shown separately. A recall consumes recallable uncalled capacity; an unpaid
recall remains an unpaid call rather than fresh recall capacity.

LP distributions use original commitment proportions in this supported reviewed
policy. Their recallable subset is allocated within actual LP distributions.
Different capital accounts, excuse rights, default cures, penalties or LPA
waterfalls need explicit additional policies and are not inferred.

Recycled investment is a labelled **subset** of total investment, never a second
cash outflow or capital call. Explicit retained portfolio receipts build a
reserved recycling pool; recycling consumes that pool and a cumulative limit.
The period must fit inside both relevant end boundaries. Fees and expenses are
explicit cash amounts, not an inferred management-fee/carry formula. Calls and
period receipts are available before period uses in this aggregate slice; it
does not establish intraperiod liquidity or a notice date within each period.

Cash = opening + actual paid calls + portfolio receipts - total investments -
fees - expenses - LP distributions. Funding gap is the amount needed to leave
the reserved recycling cash intact. Negative cash is retained, and any gap
labels the result `unfunded_plan`; proposed investments/distributions are not
claimed executed or financeable. The plan issues no capital-call notice.

Three hand references and three collected methods cover calls, retained recycling,
recalls, defaulting LPs and accelerated deployment without exits. Cash, recycling
and commitment residuals are zero; capacity/window/limit violations fail.
`fund-cash-observed.json` records full actual output, source and Python environment
with zero money tolerance. The stack collects 48 methods. There are no actual
observations, so forecast error remains unavailable; scenario dispersion is not
invented from this one deterministic plan.

Partial evidence only: GF-M39 stays `not_run`; complete-workload proof unsupported.
Session 01 API/persistence, Session 02 registry/results and Session 05 UI own
integration and must preserve unfunded/default/unavailable states. #81/#73/#67
remain completion gates. This does not claim LPA compliance or live LP notices.
