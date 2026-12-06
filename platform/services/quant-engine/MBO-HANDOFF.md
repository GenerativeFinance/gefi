# GF-M24 common rollover and incentive slice

`mbo` version `mbo-1.0.0` accepts a strict LBO transaction plus sponsor/management cash, noncash management rollover, incentive pool ppm, vested ppm and absolute equity hurdle. It inherits the LBO/debt currency, minor-digit, actual-day dates/horizon and limits. All money is canonical int64 minor strings; ratios are exact Fractions, all required fields explicit. Sponsor cash + management cash + rollover must equal economic equity investment; rollover cannot exceed seller enterprise consideration. Actual seller cash consideration subtracts rollover, and rollover is never counted as new company cash.

The narrow approved policy is equal-price common funding, then a vested fraction of the specified incentive pool applied only to distributable equity above an absolute hurdle. It is neither an invented preferred right nor a legal incentive-plan interpretation. Incentive is poolPpm × vestedPpm × max(0,equityValue−hurdle)/10^12. Common residual divides by invested common economic ownership. Deterministic largest-remainder posting (fractional remainder then ID tie) conserves every minor unit. Effective management proceeds share is scenario-dependent, distinct from common ownership and maximum incentive pool. Return metrics explicitly use economic opportunity cost including rollover, with ACT/365F IRR; new cash and rollover are separate fields. Unfunded LBO computations propagate a block; insolvency produces zero payouts and an undefined effective share. Invalid ownership or vesting fails.

Hand references reuse the independently specified230 LBO equity exit. Sponsor80/management rollover20: no pool pays184/46. Pool10%, half vested above hurdle100 yields incentive6.5 exact; exact sponsor178.8/common44.7, posted179/45/6. Fully vested yields13 incentive, sponsor173.6/common43.4, posted174/43/13. Posted residuals are0. Hurdle230 pays no incentive; hurdle229 yields exact0.1; no vesting restores184/46. Insolvency pays no stakeholders. Combined suite104 methods; fixtures use exact tolerance0.

The original slice excluded preferred/sponsor hurdles, seller-note stakeholder breakdown, award issuance and a fully diluted security register. Debt notes are supported by the underlying debt engine. Complete-workload proof remains unsupported.

## Dated-vesting acceptance

The [v1.1 declaration](declarations/mbo-1.1.0.json) identifies
`gefi_quant.mbo.mbo_dated_vesting` as registry version `mbo-1_1_0`. The
acceptance case uses June 30, January 1 and January 2 cliffs. The January 1
exit earns the first two allocations and leaves the third unvested. Of 230
minor units of proceeds, 179 posts to the sponsor, 45 to management common,
and 6 to earned incentive. Blocked funding leaves the stakeholder payout
unavailable. S01 must bind the exact project activation, schema and receipt.

The original nine-case GF-M24 experiment and its 12 executions retain the
`mbo-1.0.0` producer identity. The revised checks compare equivalent awards
against the archived economics and exercise the new date semantics.
