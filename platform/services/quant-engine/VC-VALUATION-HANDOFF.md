# GF-M32 numerical handoff — vc-valuation-1.0.0

Refs #145. Entry point `gefi_quant.vc_valuation.vc_valuation` is a required-return
sensitivity calculation with explicit exit metric/multiple, enterprise-to-equity
bridge, investment and dated future dilution. It does not predict a fair price.

All fixture keys are required. Currency and precision are explicit; money uses
canonical int64 minor-unit strings. Multiples and return targets use integer PPM
(1,000,000 = 1x or 100%, according to the named field). Revenue/EBITDA metric is
nonnegative in this supported slice. Exit enterprise value is metric times
multiple; equity is max(0, enterprise minus explicit net debt), allowing signed
net debt to represent net cash. No debt is silently assumed to be zero.

Targets explicitly distinguish MOIC (holding dates do not compound it) from
annual rates. The latter supports whole ACT/365F years only, up to 50 years;
fractional years block rather than borrow an unspecified compounding rule.
MOIC can use any strictly later exit date. Each strictly ordered dilution round
must be between valuation and exit; retention is the product of (1-dilution).
All arithmetic uses Fraction. Post-money = exit equity times retention / target
MOIC. Current required ownership = investment / post-money; exit ownership is
current ownership times retention. Pre-money = post-money minus the investment.
Ownership above one is infeasible and retained explicitly, with negative implied
pre-money visible. Zero exit equity or total future dilution returns undefined
valuations, never a manufactured price. Round post-money half to even, then
subtract the exact investment for the displayed pre-money reconciliation.

Four hand references and three collected methods cover dilution, holding periods,
net debt, missing/unsupported terms and infeasibility. Exact target-proceeds and
pre/post-money residuals are zero; `vc-valuation-observed.json` records the full
actual outputs, tested source, Python environment and zero minor-unit tolerance.
The numerical stack collects 33 methods. No benchmark feed or historical firm
comparison is connected; GF-M32 remains `not_run`, complete-workload proof is
unsupported, and no investment utility is inferred from arithmetic checks.

This domain API is ready for Session 01 API/persistence, Session 02 registry/result
and Session 05 UI adapters. Preserve distinct target units, undefined/infeasible
states and required dilution assumptions. #81/#73/#67 remain integration gates.
Sensitivity grids can call this same pure function with explicit changed inputs;
they must not be described as probabilities or trained predictions.

## vc-valuation-1.1.0: the multiple states its basis (#145)

`gefi_quant.vc_multiple_basis.vc_valuation_with_basis`. The exit metric and the exit multiple each name `revenue` or `ebitda`; different bases are refused (`MULTIPLE_BASIS_MISMATCH`). The multiple must be an enterprise-value multiple, because net debt is subtracted afterwards. The result states both bases, the target kind, and that post-money includes the investment.

The arithmetic is the unchanged 1.0.0 producer's: all its reference cases give the same values. Bases are caller-declared labels, not verified definitions. No study was run on this version.
