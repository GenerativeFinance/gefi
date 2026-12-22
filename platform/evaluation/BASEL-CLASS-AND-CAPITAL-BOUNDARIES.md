# GF-M84 synthetic class and capital boundaries

These tests exercise the on-main `basel-rwa-controls-1.0.0` calculation under
an invented rule pack. Its threshold, weight and minimum values are fixtures.

| Control | Independent reference |
| --- | --- |
| Conversion, collateral and substitution | EAD 120, recognized collateral 17 including FX haircut, residual 103, and 30 guaranteed. Corporate RWA is `73 + 30×0.2 = 79`. |
| LTV edge and default | LTV 0.60 selects 25 RWA. LTV 0.600000000001 selects 50 RWA. A defaulted exposure uses the supplied 125 RWA regardless of the LTV at this edge. Group total is 279. |
| Exact minimum | CET1, Tier 1 and total are 5, 6 and 8 against 100 RWA. All equal their fixture minimum. One additional unit of deduction makes all three comparisons fail. |
| Rounded denominator | Two independently posted half-unit contributions round to zero under half-even. Exact aggregate RWA is one before posting. The posted denominator is zero and ratios are unavailable. |
| Unresolved classification | An unclassified mortgage leaves a visible partial RWA total and all ratios unavailable. |
| Dated source | June 1 and June 30 use the same exact rule-pack digest. May 31 and July 1 are outside its effective interval. |

The regulated method and applicable legal texts depend on the institution,
jurisdiction and effective date. The [GeFi regulatory research](../services/quant-engine/research/GF-M84-BASEL-RWA-REGULATORY-RESEARCH-2026-12-07.md)
maps the primary sources for standardized credit (Basel CRE20–22), risk-based
capital (RBC20), and capital components (CAP10/30). Domestic adoption,
classification evidence, parameter eligibility, buffers and permitted IRB usage
require owner and independent regulatory review. The tests change no existing
pack, declaration, producer, or registered GF-M84 attempt.

From `platform/services/quant-engine` on Python 3.12.14:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests \
  -p test_basel_class_and_capital_boundaries.py -v
```
