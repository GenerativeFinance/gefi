# Corporate and project-finance acceptance policies

## Model versions for new runs

| Issue | Entry and result version | Worked acceptance |
| --- | --- | --- |
| #137 GF-M24 | `gefi_quant.mbo.mbo_dated_vesting`, `mbo-1.1.0` | A caller supplies discrete vesting milestones totaling 1,000,000 ppm. Earlier milestones and a milestone on the modelled exit date count. Later awards do not contribute to the incentive payout. The case posts 179 minor units to the sponsor, 45 to management common and 6 to the incentive, reconciling to 230. |
| #140 GF-M27 | `gefi_quant.recapitalization.recapitalization_funding_priority`, `recapitalization-1.1.0` | Test the proposed distribution through the debt schedule. If debt funding fails, withhold the whole distribution and rerun with that cash retained. The case withholds 100, retains 105 and ends at 35 after 50 operating outflow and 20 interest. A remaining deficit still blocks the result. |
| #156 GF-M44 | `gefi_quant.renewable.renewable_v1_1`, `renewable-1.1.0` | A 5,000,000 minor-unit terminal debt tail blocks completion. Cash from operation-linked credits is refused in a period with zero operating hours. |

The historical `mbo`, `recapitalization` and `renewable` entries retain their v1.0.0 behavior for replay and identity binding. New project activation must select the version-specific entry above. The published v1.0.0 experiments and archived receipts keep their original source and input identities. The corrected cases are model-local conformance evidence for the new entries.

The dated management incentive assumes independent cliffs and treats unvested awards as unearned at exit. Employment, performance, acceleration and instrument-specific forfeiture terms require a separately specified policy. The recap result is a financing scenario. It does not authorize a transfer or a covenant interpretation. The renewable result accepts supplied cash receipts and physical inputs. It does not determine credit eligibility or estimate resource probabilities.

## Separation reconciliation

- **#138 GF-M25.** Reconcile historical shared cost by the reported driver and retain that allocation. Separately require an explicit outcome for every forecast pool in each period. Parent-retained, SpinCo-transferred and eliminated amounts must add to the supplied unseparated forecast amount. Stranded costs are a subset of the parent's share. An explicitly supplied zero forecast pool can reconcile while the historical pool remains nonzero. Transition fees are a transfer between the two entities. New and one-time costs appear in the adjustments to combined operating cash.
- **#139 GF-M26.** Require a mapped historical ledger with unique line IDs, a classification and a perimeter. Reconcile parent and SpinCo revenues and direct costs separately, and reconcile shared cost pools. Keep reported history, allocated history and standalone forecast in distinct columns. An unmapped line blocks reconstruction and leaves those columns unavailable. Checking equal-value line assignments requires an approved source-to-perimeter mapping outside the aggregate reconciliation.

The existing #476 development inventory tests still apply to #157. Scenario results and registered studies remain separate from authorized model execution, retained attempts and product presentation.
