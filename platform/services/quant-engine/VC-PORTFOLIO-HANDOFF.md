# GF-M33 partial numerical slice — vc-portfolio-1.0.0

Refs #146. Pure entry point `gefi_quant.vc_portfolio.vc_portfolio`. The strict
required-key runtime schema is in the function and its hand fixtures. This is a
simulation/reconciliation view of supplied records, not another mutable approved
ledger. Supported policy: whole as-converted security units, no fund fees/carry.
Preferred rights and unknown conversions must be resolved before mapping records.

All cash/marks are canonical nonnegative int64 minor-unit strings, with explicit
currency/precision. Quote ratios mean **base minor units per foreign minor unit**;
each foreign cash date and mark date needs its own identified quote. There is no
implicit FX, rate carry-forward or major/minor exponent assumption. Conversion
rounds half to even per record. Limits: 500 positions, 1,000 events each, 2,000 FX
quotes. Ordered invest/sell/dividend/write-off events start from zero units;
overselling and cash write-offs fail. A mark is total remaining position value,
dated after its events; fully exited positions require zero mark. Its explicit
company fully diluted units define current ownership, not an inferred denominator.

Opening fund cash plus dated funding/LP payments and position cash flows reconcile
to cash. Same-day flows net, with a dated cash curve retaining earlier deficits.
Holdings NAV + cash = fund NAV. Sector/vintage NAV and stale-holding-NAV share use
holding NAV as denominator; zero denominators remain unavailable. Marks require
explicit max age/block-or-warning policy. Position metrics use cumulative capital
invested and proceeds, while fund metrics use actual supplied LP flows and residual
cash plus holdings; they are not silently interchangeable. Existing exact ratio
and dated all-root helpers are reused. Net-after-fee performance and approved peer
benchmarks remain unavailable. Negative cash is an unfunded record scenario.

Three hand cases and three methods execute follow-on, partial exit, write-off,
explicit dated FX, stale marks, overselling and early deficits. Cash/NAV/TVPI
residuals are checked at zero tolerance. `vc-portfolio-observed.json` records full
actual observations, source/environment and runner runtime. The inherited stack
collects 80 Python methods. Full GF-M33 remains `not_run`; no predictive/financial
utility or complete-workload proof is claimed. #81/#73/#67, authorized persistence,
shared result ingestion and UI remain with Sessions 02/01/05.
