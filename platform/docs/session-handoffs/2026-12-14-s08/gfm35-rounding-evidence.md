# GF-M35 displayed-payout rounding: evidence for the owner's choice (#1242)

S08-T14, 14 Dec 2026. This note is **evidence, not a decision**. Nothing in `waterfall.py`, `WATERFALL-HANDOFF.md` or any pinned file changes. The owner chooses A, B and/or C on #1242.

## What was measured

[`gfm35-rounding-rules.py`](gfm35-rounding-rules.py) is a standalone script using the standard library and exact `Fraction` arithmetic. It compares three whole-unit rules on **common-only stacks**, where class *i* holds *wᵢ* shares and its exact payout is *P·wᵢ/W*:

| Rule | What it is |
|---|---|
| Current (`waterfall-1.0.0`) | Floor each exact payout, then give the spare units to the largest remainders, breaking ties by class id. This is the declared rule; the script reimplements it, and at 70,000,003 and 70,000,004 it agrees with the #1242 table. |
| Webster (Sainte-Laguë) divisor | Units are handed out one at a time to the largest *wᵢ/(2aᵢ+1)*. This is monotone in proceeds by construction. |
| Balinski–Young quota method | Units are handed out one at a time to the largest *wᵢ/(aᵢ+1)* among classes still below their upper quota. It is monotone in proceeds and stays within quota. |

The population is all 322 nondecreasing weight vectors with 2 to 4 classes and weights 1 to 7, with proceeds 0 to 60 minor units: 19,642 scenarios. Command: `python3 gfm35-rounding-rules.py 60`, which takes about 7 s.

## Results

| Rule | Scenarios | Adjacent-proceeds falls | Stacks with a fall | Max abs(paid − exact) | Conserves proceeds |
|---|---:|---:|---:|---:|---|
| Current | 19,642 | 572 | 104 of 322 | 3/4 unit | yes |
| Webster | 19,642 | 0 | 0 | **6/5 unit** (more than one unit) | yes |
| Quota method | 19,642 | 0 | 0 | 19/20 unit | yes |

1:3:3 at proceeds 0 to 14 (classes a, b, c):

- Current: … P=3 `[1,1,1]`, P=4 `[0,2,2]` (A falls). P=10 `[2,4,4]`, P=11 `[1,5,5]` (A falls). This is the 2-in-14 pattern in #1242.
- Webster: P=3 `[1,1,1]`, P=4 `[1,2,1]`. No fall, but B and C, which hold equal shares, are paid differently.
- Quota: P=3 `[0,2,1]`, P=4 `[0,2,2]`. No fall, but at P=3 A gets 0 against an exact 3/7, while B and C differ by one.

## What this means for each option

- **A (keep and document):** this matches today's behaviour. In this population a one-unit fall affects about a third of small stacks (104 of 322), not only 1:3:3. It is never more than one unit, and the exact payouts never fall (the #1206 test pins this). A changes no arithmetic and needs no new version.
- **B (monotone rule):** a divisor method such as Webster is monotone but breaks B's own acceptance criterion "every payout within one minor unit of exact" (6/5 here). The quota method meets both monotonicity and the one-unit bound on this population, but it:
  1. is defined incrementally from 0, so its cost grows with proceeds in minor units (70,000,004 cents for the #1242 example), unless a closed form is designed and reviewed;
  2. gives equal-share classes different payouts at some proceeds (above);
  3. is not the closest-whole-unit allocation.

  Any B rule needs a new rounding policy id and a new model version, because `waterfall-1.0.0` is digest-pinned. Its expected values must come from an independent implementation; this script could be a starting point.
- **C (report falls in `waterfall_checks`):** independent of A or B. The current rule produces the 1:3:3 fall at 70,000,003 → 70,000,004, which a cross-point check would list.

## Limits of this evidence

- Common-only stacks only. Tiered preferred stacks, caps and conversion are not covered. #1242's 28-stack count (3 falls in 336 pairs) used a different population, so these counts are not comparable with it.
- The other `largest_remainder` callers (#1242 decision 2) were not measured here.
- Local run only; no hosted evidence applies.

State: **default applied, not decided.** The current rule stays in force until the owner records a decision on #1242.
