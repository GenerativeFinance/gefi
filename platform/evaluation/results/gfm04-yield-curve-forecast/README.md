# GF-M04 yield-curve forecast: the first measurement failed

`first-result.json` is the first run of the registered experiment, made at commit `a06703b1eac84f32b1f9a8ca03a2238a97cc3eec`. It failed: 4 of 1,392 rate fields differ. All other criteria were met.

The cause was in the measuring code, not in the engine. All four fields are the unchanged rates of one case of the hand study. Its rates have 18 decimals, and the engine reports 12. The registered plan allows half of the last reported decimal, but the measuring code compared this one field exactly.

The next version of the measuring code applies the registered rule to this field too. The engine, the plan, its criteria and its thresholds did not change.
