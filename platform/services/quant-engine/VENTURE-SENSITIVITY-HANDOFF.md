# Venture valuation sensitivity (#1542)

`gefi_quant/venture_sensitivity.py` shows how one approved `vc-valuation-1.0.0` case moves with its exit multiple, dilution, exit date and return target. Each row runs the pinned model again with one input replaced. The model, its declaration and its retained study are unchanged.

- The caller passes the digest of the approved input. Any other input is refused as `INPUT_NOT_APPROVED`. The approval itself belongs to the definition register, not to this function.
- `approved_sensitivity` takes the request the definition register returns for an approved version (`docs/model-definitions.md`) and puts the definition, version and reviewer in the result.
- A row the model refuses, cannot value, or finds infeasible stays in the table with its reason.
- Under a multiple-of-money target the holding period has no effect, and the result says so.

## Limits

One assumption moves at a time. There are no probability weights, preferences, options or convertible notes, and this is not a fair value for accounting. All cases are synthetic. No route or screen uses it.
