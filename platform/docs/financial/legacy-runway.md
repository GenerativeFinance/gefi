# Legacy runway calculation behavior

The TypeScript demo returns a 24-period deterministic projection. The Python demo v2 returns the terminal cash percentiles of 256 seeded paths over 24 periods. Both calculate `runway_months` independently as opening cash divided by positive flat net burn (monthly burn less base revenue). This metric uses the supplied base revenue even when the projection applies growth. The demos use binary64 numbers and round finite runway to one decimal using their runtime rounding conventions. TypeScript rounds displayed cash and revenue series entries to whole input units after posting each period. Python retains binary64 terminal cash values.

Both demos require finite numeric opening cash and monthly burn. Opening cash, burn and revenue must be nonnegative, and monthly growth cannot be less than −100%. Rates are decimal fractions. Optional revenue and growth default to zero with named warnings. Python also requires supplied volatility to be nonnegative and warns when it defaults to zero. Invalid inputs and arithmetic outside the finite range produce an error. The Python validation endpoint reports invalid assumptions as warnings.

| Condition | TypeScript legacy record | Python demo v2 |
| --- | --- | --- |
| Positive flat net burn | Finite runway, including `0` for zero opening cash | Finite runway, including `0` for zero opening cash |
| Flat net burn is zero or negative | `runway_months: -1` and an unbounded warning | `runway_months: null` and an unbounded warning |
| No legacy break-even period | `break_even_month: -1` | The metric is absent |

The local lookup labels the TypeScript codes as unavailable instead of presenting `−1` as duration. These endpoints carry no ISO currency code, precision scale or exchange-rate source. Their money outputs use the supplied number scale, and the lookup displays the returned values without relabeling them as a currency. For exact currency-bearing runs, use the [exact cash API](cash-api.md). It carries a currency code, minor digit count and exact minor-unit strings, and the browser formats the stored amount using that context.

For a shared hand check with opening cash `100`, monthly burn `20`, base revenue `10`, growth `−1` and Python volatility `0`, flat runway is `10` months in both engines. TypeScript posts base revenue in period one before applying growth, so its closing cash is `100 − 24 × 20 + 10 = −370`. Python applies growth before the first receipt, so all 256 paths have closing cash `100 − 24 × 20 = −380`. This difference is expected for the two demo methods. The exact cash path has its own dated period and rounding contract. The [cash API](cash-api.md) documents the accepted result and artifact identities.
