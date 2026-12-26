# Conversion, waterfall and fund-performance reconciliation (#1563)

`gefi_quant/fund_reconciliation.py` checks records against the existing GF-M34 cap table and GF-M35 waterfall producers and changes neither. It uses synthetic data only, exports nothing and is not a registered model.

| Check | Result on the issue's case |
| --- | --- |
| `ownership_by_effective_order` | The declared order decides a same-day split and transfer; event IDs and list order do not. If the order is unknown, only the holdings it changes are withheld. |
| `convert_note` | A 100,000 note at 10 gives 10,000 shares. Two 5,000-share allocations fit, two 10,000-share allocations are refused, and a repeated request changes nothing. Cash in lieu is owed once, and only if agreed. |
| `reconcile_installments` | Each installment is the change in the cumulative payout. Payouts always add up to proceeds, and rounding is shown per class. |
| `perspective_bridge` | Gross equals fees plus carry plus net exactly, or it is refused. |
| `roll_value_forward` | A 100,000 mark followed by a 20,000 payout leaves 80,000 and 1.00×. A reported 100,000 is blocked. |
| `check_rate`, `facility_comparison` | The exported rate must satisfy its own cash flows. A missing or ambiguous rate is `unavailable`, never zero. A facility can raise the rate while lowering the cash gain. |

## Two things the producers do today

- **`cap_table` replays same-day events in list order** and does not flag that the order was never declared.
- **`fund_performance` accepts a mark that predates a later payout** if the mark passes its age limit. It returns 1.20× in the case above.

Neither producer is changed here.

## Limits

- **Rounding falls:** with weights 6:6:2, raising proceeds from 10 to 11 lowers the third class from 2 to 1. Such an installment is `withheld_rounding_policy`. The owner kept the rounding rule on 22 December 2026 (#1242, commit `2c24cfcb1`, `WATERFALL-HANDOFF.md`); how to pay an installment whose displayed payout falls is still undecided, so the status stays.
- Cash on the mark date is refused, because the record cannot show whether the mark already includes it.
- At most 720 same-day sequences are tried; more are refused.
- Linking stored agreement versions, the report input and the screens remain open on #1563.
