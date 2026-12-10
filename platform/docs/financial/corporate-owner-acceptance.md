# Corporate and project-finance acceptance policies

## Model versions for new runs

| Issue | Entry and result version | Worked acceptance |
| --- | --- | --- |
| #137 GF-M24 | `gefi_quant.mbo.mbo_dated_vesting`, `mbo-1.1.0` | A caller supplies discrete vesting milestones totaling 1,000,000 ppm. Earlier milestones and a milestone on the modelled exit date count. Later awards do not contribute to the incentive payout. The case posts 179 minor units to the sponsor, 45 to management common and 6 to the incentive, reconciling to 230. |
| #140 GF-M27 | `gefi_quant.recapitalization.recapitalization_funding_priority`, `recapitalization-1.1.0` | Test the proposed distribution through the debt schedule. If debt funding fails, withhold the whole distribution and rerun with that cash retained. The case withholds 100, retains 105 and ends at 35 after 50 operating outflow and 20 interest. A remaining deficit still blocks the result. |
| #156 GF-M44 | `gefi_quant.renewable.renewable_v1_1`, `renewable-1.1.0` | A 5,000,000 minor-unit terminal debt tail blocks completion. Cash from operation-linked credits is refused in a period with zero operating hours. |

The historical `mbo`, `recapitalization` and `renewable` entries retain their v1.0.0 behavior for replay and identity binding. New project activation must select the version-specific entry above. The published v1.0.0 experiments and archived receipts keep their original source and input identities. The corrected cases are model-local conformance evidence for the new entries.

The [recapitalization declaration](../../services/quant-engine/declarations/recapitalization-1.1.0.json)
binds the revised entry, nested debt schedule, and the historical GF-M27 protocol
and archive. The historical six-case experiment ran nine executions. It remains
attributed to `recapitalization-1.0.0`. For new runs, use the bounded
`recapitalization-1_1_0` registry identity and the worked inputs in
`evaluation/tests/test_recapitalization_declaration.py`. A 50-unit operating
outflow leaves 35 cash after all 20 interest is paid when the 100-unit distribution
is withheld. At a 1,000-unit outflow it still withholds 100, records 20 unpaid
interest and reports the remaining funding block. Show the original proposed
funding status and the final disposition separately.

The dated management incentive assumes independent cliffs and treats unvested awards as unearned at exit. Employment, performance, acceleration and instrument-specific forfeiture terms require a separately specified policy. The recap result is a financing scenario. It does not authorize a transfer or a covenant interpretation. The renewable result accepts supplied cash receipts and physical inputs. It does not determine credit eligibility or estimate resource probabilities.

### GF-M27 funding and distribution readout

| Outcome | Existing result fields |
| --- | --- |
| Financing funded | `computed`, zero `fundingGapMinor`, and a debt schedule with `fundingStatus: covered`. Report the optional distribution separately. |
| Distribution partly funded | `computed`, positive `distributionMinor`, and positive `unfulfilledDistributionMinor`. The covered refinancing retires the full old facilities. |
| Distribution unpaid | A positive `unfulfilledDistributionMinor` and zero `distributionMinor`. `distributionWithheldForDebtFunding` identifies the debt-priority rerun. A zero request leaves both amounts zero. |
| Closing blocked | `blocked_insufficient_refinancing`, positive `fundingGapMinor`, zero distributed and retained cash, and a null debt schedule. The payoff and fees are mandatory uses in the proposed bridge. |
| Debt schedule blocked | `blocked_debt_funding`, zero closing financing gap, zero final distribution, and a debt schedule with `fundingStatus: shortfall`. Report the nested shortfall and arrears. |

The result declaration rejects incompatible status, debt schedule, closing gap, and distribution combinations. Partial funding here refers to the optional distribution. The implemented closing path is full refinancing of the supplied old facilities.

The focused declaration suite reconciles the bridge directly from the input, in USD minor units. In the fully funded case, 20 opening cash plus 200 new borrowing supplies 220. Old principal of 100, accrued interest of 5 and a prepayment fee of 5 form a 110 payoff. Separate transaction fees of 5 and the 100 distribution leave 5 for the new debt schedule. A request of 1,000 receives 105 and leaves 895 unfulfilled. Reserving 10 on the 100 request caps payment at 95. Sources of 100 against mandatory uses of 115 leave a 15 gap, no schedule, and no distribution. Duplicate old-facility IDs fail `DUPLICATE_PAYOFF` even when the claimed payoff amounts differ. The debt tests begin with retained closing cash and the new facilities, then independently recompute cash and principal from paid service in each period. The schedule's unique `cashEvents` reconcile to the same draws and paid service and are a detail view of those cash movements.

Rate/sweep compatibility uses the owner producer at [#716](https://github.com/GenerativeFinance/gefi/pull/716), exact head `c15bd7e8de4b430ccc1712be7c1af424888ef3d5`, already on main. The baseline and three nested scenarios match the owner receipt, including the downside's 45 principal sweep and 45 closing cash. A 900,000-ppm reference shock leaves the top-level grid `computed_scenarios` while its downside stays `blocked_debt_funding`. It pays 130 of 200 interest, leaves 70 unpaid, and distributes zero. Read each nested outcome before presenting availability. [Rate/sweep handoff](recapitalization-rate-sweep.md)

Run from the repository root.

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python3 -m unittest discover -s platform/evaluation/tests -p 'test_recapitalization_declaration.py'
```

The original GF-M27 experiment remains the six-case, nine-execution `recapitalization-1.0.0` result. Version 1.1.0 still reports `not_run` for its own experiment. Authorized product execution, dataset and attempt evidence, and workspace availability remain separate acceptance work.

### Renewable construction and negative prices

The worked cases in `services/quant-engine/tests/test_m44_renewable_acceptance.py`
exercise the current `renewable-1.1.0` entry. They use a public synthetic
one-MW project, USD minor-unit cash and explicit lender terms.

- A 1,200-minor-unit loan at 12% ACT/360 accrues 12 each 30-day period.
  Moving commercial operation to the second period makes the first 12
  payable in construction, when electricity cash is zero. With 20 cash at
  opening, the project pays the construction interest and closes the
  first period at 8. Without opening cash, it retains 12 of unpaid
  interest, stops at `blocked_default_terms_required`, and reports sponsor
  IRR as unavailable. Interest capitalization is outside the supported
  lender terms. Moving the operating date under the same loan terms does
  not itself extend maturity or change the interest accrual schedule.
- At −5 minor units/MWh, the uncurtailed 24 MWh day costs 120 minor units.
  Supplied 25% and 100% curtailment leave 18 and 0 MWh, and costs of 90 and
  0. The project cash bridge carries these payments as operating costs.
  Curtailment is an operating input. Automatic dispatch and separate
  contract suspension require their own supported policy and input.

These checks exercise the revised cash-policy entry without changing its
calculation or the original registered GF-M44 population. The separate
`ppa-settlement-1.0.0` contract suspension study retains its own identity.

## Separation reconciliation

- **#138 GF-M25.** Reconcile historical shared cost by the reported driver and retain that allocation. Separately require an explicit outcome for every forecast pool in each period. Parent-retained, SpinCo-transferred and eliminated amounts must add to the supplied unseparated forecast amount. Stranded costs are a subset of the parent's share. An explicitly supplied zero forecast pool can reconcile while the historical pool remains nonzero. Transition fees are a transfer between the two entities. New and one-time costs appear in the adjustments to combined operating cash.
- **#139 GF-M26.** Require a mapped historical ledger with unique line IDs, a classification and a perimeter. Reconcile parent and SpinCo revenues and direct costs separately, and reconcile shared cost pools. Keep reported history, allocated history and standalone forecast in distinct columns. An unmapped line blocks reconstruction and leaves those columns unavailable. Checking equal-value line assignments requires an approved source-to-perimeter mapping outside the aggregate reconciliation.

The existing #476 development inventory tests still apply to #157. Scenario results and registered studies remain separate from authorized model execution, retained attempts and product presentation.
