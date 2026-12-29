# GF-M50, attempt 1: failed

`first-result.json` is the first result of the registered plan `gfm_protocols/plans/GF-M50.json` (#162). It is kept as it came out. It was made at commit `3a410bb488a643cc4a8f8247313500c115f18e19`, with the engine `securitization_120.py` (SHA-256 `1cd4c9e6…`) and the measuring code `gfm_measures/gf_m50.py` (SHA-256 `a1d926bb…`).

| Criterion | Result |
| --- | --- |
| Reference checks | 104 of 104 |
| Pool, tests, payments, balances, totals, cash of each date, shorter pool, refusals, repeated execution | 0 mismatches |
| Notes and tests in reverse order | 12 of 120, so the experiment **failed** |
| Yields | 4 of 380, so the experiment **failed** |

No amount of money was wrong. The plan and its thresholds were not changed.

- **Reverse order: a fault of the engine.** When two tests on the same note failed together, the engine named the one that stood first in the list as the cause. It now names the one whose id comes first in the alphabet, whatever the order of the list.
- **One yield: a fault of the engine.** The junior notes lost nearly everything within two months. Their yearly rate of -99.9999998% is so close to -100% that a binary number cannot hold it, and the reported number did not give the price back. The engine now reports a rate only if it does. Otherwise it answers `rate_too_close_to_total_loss`.
- **Three yields: a fault of the measuring code.** The rate lay outside the declared search range, and the engine said so with its declared reason. The measuring code did not know that reason. It now accepts it only when its own calculation shows that the rate is outside the range.

The engine version was still a draft. It had no declaration and could not be run in a project, so it kept its number 1.2.0. The admitted result comes from the corrected engine and measuring code.
