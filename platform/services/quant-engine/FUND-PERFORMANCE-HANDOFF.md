# GF-M40 numerical handoff — fund-performance-1.0.0

Refs #152. `gefi_quant.fund_performance.fund_performance` calculates two required,
independent cash-flow series: portfolio gross before fund fees/expenses/carry and
investor net after all of them. It does not infer one from the other or invent a
fee/carry waterfall. Each flow has a unique ID, date, currency, nonnegative
contribution and distribution. There are at most 1,000 flows per series. Money
uses #65 canonical int64 minor-unit strings and explicit precision. FX must be
resolved upstream; mixed currencies, duplicate IDs and future records fail.

DPI = total distributions / all paid-in; RVPI = residual value / all paid-in;
TVPI and the explicitly defined MOIC = (distributions + residual) / all paid-in.
Ratios and the DPI + RVPI - TVPI residual use exact Fractions. Zero paid-in
returns undefined ratios, never zero performance. Source IDs, cash dates and
gross/net date alignment accompany each metric. Differing dates remain visible.

Residual values require a dated mark and explicit max age/stale policy. The
supported mark policy carries the supplied mark to the as-of date, exposes its
age, and does not pretend the old mark was revalued. Stale marks block unless
the caller explicitly permits a warning state. NAV is added to the final IRR
cash observation as an unrealized terminal mark, not a realized distribution.

`dated_returns.dated_irr` uses actual days/365, including irregular interim dates;
the [Microsoft XIRR reference](https://learn.microsoft.com/en-us/office/vba/api/excel.worksheetfunction.xirr)
also specifies a 365-day discount basis. After same-day netting, exactly one
sign change establishes a unique rate for this bounded method. It bisects
log(1+r) in [-32,32] at Decimal precision 70, with at most 256 iterations, a rate
bracket <=1e-12 and actual NPV residual <=1e-8 minor units. Limits return
inconclusive. No opposite signs/all-zero cash returns undefined. Multiple sign
changes return unavailable with an explicit need for an all-root dated method;
they are never labelled uniquely solved. The regular-grid all-root helper from
#233 is separate and is not silently applied to irregular dates.

Four hand fixtures and three collected methods cover gross/net/NAV identities,
known one-year rates, irregular interim flows, zero paid-in, multiple sign changes,
stale marks and invalid records. `fund-performance-observed.json` records complete
actual outputs, source and Python environment. Money/ratio tolerance is zero;
expected IRR floats use absolute 1e-12 tolerance, separate from actual root
residuals. The stack collects 51 methods.

This is partial numerical evidence. GF-M40 remains `not_run`, complete-workload
proof unsupported and benchmark coverage unavailable; no authorized benchmark
series exists here. Session 01 API/persistence, Session 02 registry/results and
Session 05 UI own integration and must preserve mark age and unavailable rate
states. #81/#73/#67 remain acceptance gates; no pooled/federated PME is claimed.
