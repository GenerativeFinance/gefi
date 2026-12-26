# GF-M27 refinancing slice

`recapitalization` version `recapitalization-1.0.0` has a strict schema in the function and complete fixture inputs. It uses one currency/minor-digit context, canonical int64 minor-unit strings and exact rational leverage. Closing is the first debt period start; all old facilities are fully repaid once with supplied accrued interest and prepayment fees. Up to 50 old facilities; the reused debt engine bounds 20 new facilities and 120 contiguous periods (1–366 actual days each). New debt has explicit terms, no opening arrears, and opening cash zero as a composition placeholder.

Sources = existing cash + equity injection + opening new principal. Mandatory uses = old principal + interest + prepayment fees + transaction fees. A shortfall blocks repayment/distribution and the forward schedule; a requested dividend is capped at residual cash after the explicit debt reserve. Retained cash becomes debt-engine opening cash. No fee, debt, dividend or operating earnings are conflated. The closing identity includes a separately reported unfunded gap, not fictional funding. Subsequent fixed/reset rates, priority, scheduled repayments, draws and sweeps follow debt-1.0.0 with half-even interest posting. No negative principal is permitted.

Hand reference: cash20 + new200 = sources220; old100+interest5+penalty5 + fees5 =115; dividend100 leaves5. A year at10% pays20 interest on200; operating50 leaves35. A full sweep repays35 and leaves principal165/cash0. New borrowing80 leaves a mandatory funding gap15 and no dividend. A20% rate shock leaves15 cash; a50 revolver draw raises principal to250. Duplicate payoff IDs fail. A1000 dividend request pays105. Net debt195 / supplied EBITDA50 =3.9, headroom0.1 under an explicitly supplied4.0 limit; nonpositive EBITDA yields undefined ratios. No lender interpretation or ratings are inferred. Combined suite:98 methods, exact monetary/residual tolerance0.

Remaining: partial refinancing, equity/conversion ownership changes, before/after agreement-specific coverage definitions, ratings and broader scenario experiments. Contracts #81, envelope #73, CI tiers #67 and API/UI remain integration gates. GF-M27 not_run; evidence is partial fixture evidence. Complete-workload proof unsupported.

## Rate-sweep declaration (#140)

`declarations/recapitalization-rate-sweep-1.0.0.json` pins the unchanged `recapitalization_scenarios` producer and its import closure. The nested input and outcome schemas are those of `recapitalization-1.1.0`. It records `not_run`: the registered GF-M27 study used 1.0.0.

## recapitalization-before-after-1.0.0 (#140)

`gefi_quant.recapitalization_before_after.recapitalization_before_after` runs the supplied old facilities as if they were kept, runs `recapitalization-1.1.0` unchanged, and compares interest, fees, coverage, maturity concentration and net debt over the same periods and operating cash flows.

- The change in ending net debt is split into fees, penalties, distribution, new equity and the change in interest and recurring fees. The residual is exactly 0. A distribution appears there and never in financing cost.
- Old facility identifiers, principal and accrued interest must match the payoff. Rates and maturities are caller inputs.
- If either side cannot meet its payments there is no comparison, and the side is named.
- Coverage is operating cash flow over amounts due, not a covenant definition. It excludes interest and fees already owed at opening, because a refinancing pays them at closing. The first period reports them as `openingArrearsDueMinor` and the comparison as `openingArrearsPaidMinor`.
- Costs beyond the supplied periods are not compared, so a longer maturity can look cheaper than it is.

No study was run on this version. Partial refinancing remains unsupported.
