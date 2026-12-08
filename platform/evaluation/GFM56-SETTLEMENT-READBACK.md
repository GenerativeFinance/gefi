# GF-M56 exact synthetic settlement readback — Refs #168

This completes Assignment 08's bounded cash readback, **not GF-M56 model acceptance, a payment, actual market settlement or a crisis/funding study**. The accepted `carry-trade-1.0.0` producer is unchanged. Main base `1c0ac1292eab4b7ab04847c2b6d019cd3fe8abba` contains #389, #411 and #851 (exact head `f9c9de48f96c59ffa89db19a84c7d97aad65c5cb`, merge `0b94488b52aee78c5beb5f0ef207485f10972285`). The existing #851 protocol, fixture and attempt bytes are pinned by SHA-256 in the new fixture and are never rewritten or rescored by this checker.

## Independently specified cash contract

`fixtures/gfm56-settlement-readback-v1.json` declares the ten-case population, independent expectations, exact-zero bridge thresholds and source pins. It was committed at `e6d7043b` before execution; `c81df699` corrected noncanonical decimal spellings before the first execution. This is authored synthetic **development numerical validation**, not permitted market data or a new predictive holdout.

Position: long base deposit financed by a fixed quote principal. Quote means quote units per one base unit. For base principal N, entry spot S0, and interval day fractions tb/tq:

- Quote principal Q = N × S0.
- Base interest Ib = sum(N × prior-date base rate × tb).
- Quote financing Iq = sum(Q × prior-date quote rate × tq).
- Converted deposit at maturity = (N + Ib) × explicit settlement fixing F.
- Loan repayment = Q + Iq (negative Iq is a financing credit).
- Entry fee = Q × entry bps / 10,000; exit fee = N × F × exit bps / 10,000.
- Net quote cash = converted deposit − loan repayment − entry fee − exit fee.
- Independently reconcile net = Ib × F + N × (F − S0) − Iq − fees.
- Reconcile Ib × F = sum(mark-time translated interest) + FX movement on previously accrued interest. Interest is not silently converted at the entry spot.
- Reporting legs = each exact quote leg × separately declared quote-to-reporting fixing; final net is posted **once**, half-even, at declared reporting minor digits. No claim that independently rounded legs sum to the final posted net.

ACT/360 and ACT/365F follow the accepted producer. Mark-date rates apply only to the following interval. Final mark rates cannot retroactively alter accrued financing. All cash arithmetic uses Python Fraction and TypeScript BigInt rationals; no floating producer amount is used as an exact monetary oracle. The unchanged native posted quote minor string must agree exactly. Native expected, hedge, drawdown and risk floats remain raw historical producer fields, not settlement or policy approval.

## Observed numerical references

All ordinary rows use N=1,000,000 AUD, S0=100 JPY/AUD, 360 ACT/360 days, quote rate 1.2%, entry/exit fees 5 bps. Final spot is 100 unless stated. These rates and dates are authored assumptions.

| Fixture | Base interest AUD | Converted deposit JPY | Loan repayment JPY | Total fees JPY | Net JPY |
| --- | ---: | ---: | ---: | ---: | ---: |
| Positive differential, base 2.4% | 24,000 | 102,400,000 | 101,200,000 | 100,000 | 1,100,000 |
| Negative differential, base 0.6% | 6,000 | 100,600,000 | 101,200,000 | 100,000 | −700,000 |
| Zero differential, base 1.2% | 12,000 | 101,200,000 | 101,200,000 | 100,000 | −100,000 |
| Both rates negative, base −0.6%, quote −1.2% | −6,000 | 99,400,000 | 98,800,000 | 100,000 | 500,000 |
| Appreciated to 105 | 24,000 | 107,520,000 | 101,200,000 | 102,500 | 6,217,500 |

Positive-JPY net converted at an explicit 0.01 USD/JPY fixing is **USD 11,000 / 1,100,000 cents**. The same numeral in JPY minor units does not imply the same currency or scale.

The wide AUD/USD fixture has base principal `100000000000000.01`, quote principal `10000000000000001`, net USD `110000000000000011/1000`, and half-even posted cents **`11000000000000001`**. The odd integer above 2^53 survives JSON/receipt/readback exactly; Number conversion loses one unit.

Missing settlement fixing, missing required reporting fixing and marks ending at day 270 produce three distinct unavailable projections and **inconclusive** shared results, with settled cash/null metrics withheld. The truncated prefix retains AUD18,000 accrued interest and JPY900,000 funding; it does not extrapolate to maturity. A native prefix net or mature mark alone never substitutes for a required fixing. Actual hedged settlement remains unavailable pending a reviewed realized-hedge contract; the legacy entry-rate hedge illustration is preserved.

### Preserved reference correction

First execution failed on the wide **base-interest reference**, not the producer or final net: observed `30000000000000003/12500` versus a mistyped frozen denominator 1250. Independent calculation `(10000000000000001/100) × (3/125) × (360/360)` confirms denominator12500. Correction `de718f7d` retains the initial registration commits and a fixture correction record. Final net expectation did not change. No empirical observations, holdout scores, thresholds or producer calculations were adjusted.

## Existing infrastructure, exact identities and refusal behavior

`platform/apps/api/src/model-results/carry-settlement-readback.ts` reads already admitted results using the existing authorized result/run/artifact ports. Tests exercise the actual ManifestRepository and EvidenceRepository, their append-only attempt/output behavior, byte receipts, and the existing `checkExperimentReceipt` reader. These are **reference in-memory stores and synthetic fixture identities**, not a durable owner-API run or authorization grant.

The consumer checks producer hash/version, model definition, manifest/attempt/result/receipt scope and lineage, source/configuration/environment/data identities, byte length/hash/media type, native currency/horizon/rounding, exact cash/interest bridges and native quote posting. Selection binds settlement date, reporting currency, precision and fixing-context digest. Wrong/rehashed cash, native posting, status or metrics are refused even if generic receipt transport is valid. Missing fixing provenance, date/direction mismatch, nonpositive fixing and missing/mismatched artifact identities are refused. A final current-result authorization check after the byte read prevents access-loss recovery from returning retained cash. Earlier outputs remain immutable after a later currency selection.

Money is retained in the artifact as rational/posted strings. Shared scalar metrics carry only settlement readiness (1 or null), avoiding unsafe coercion into the generic numeric metrics contract. `settled` here means the synthetic calculation has all required maturity inputs, never that a payment executed.

## Reproduction and actual checks

From repository root, with the locked Python environment installed:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python3 -B platform/evaluation/gfm56_settlement_readback.py
PYTHONPATH=platform/evaluation:platform/services/quant-engine python3 -B -m unittest discover -s platform/evaluation/tests -p test_gfm56_settlement_readback.py -v
PYTHONPATH=platform/services/quant-engine python3 -B -m unittest discover -s platform/services/quant-engine/tests -p test_carry_trade.py -v
```

The actual recorded Python commands use `platform/ci/run.py:run_python_suite`, the normal counted collector, for both patterns: **12/12 new tests and 7/7 unchanged producer tests**, zero failed/skipped. The latter includes its existing numerical stress regression; no #851 study runner or final holdout is executed. The new exporter performs **146 explicit checks over ten fixtures**, seven settlement-ready and three unavailable. Source pins verify the retained paper attempt unchanged.

From `platform/apps/api`:

```sh
TEST_CARRY_SETTLEMENT_PYTHON=/path/to/locked/python npm test -- src/model-results/carry-settlement-readback.test.mjs
npm run typecheck
```

**12/12 API/admission/existing-reader tests pass**, including cash/refusal, delayed identity, current permission loss and immutable histories. From `platform/packages/schemas`, `npm test -- src/domain/manifests.test.ts src/domain/evidence.test.ts`: **29/29 existing shared tests pass**. API typecheck passes. Locked install needed authorized network after sandbox DNS failure; no lockfile changes.

`results/gfm56-settlement-readback/` retains the clean-source export, all ten admitted bundles/byte content/readbacks, actual logs, source/environment metadata and checksums. Re-execution uses current timestamps and manifest source SHA, so receipt hashes can differ while exact fixture cash stays fixed. No browser/durable owner API/production Pages evidence is claimed.

## Remaining gates and owner handoff

- S01: GF-M56 is absent from the reviewed `valuation-producer.ts` catalogue and quant declaration directory at this base. Provide the reviewed declaration/current project activation and a durable run/result/artifact route binding the existing CURRENT authorized ports. This PR neither self-admits a production model nor adds an alternate registry/route.
- Reviewed source/rights and fixing policy: exact settlement/reporting fixing ID+version, dates, rate direction, permitted use, calendar and precision must be supplied by an authorized policy/source owner. These authored fixtures do not qualify a vendor, certify currency conventions or grant market-data rights.
- Keep reference admission with its owner. Existing #851 realized hedge, all-in drawdown, maturity policy and crisis/funding sensitivity findings remain separate. No hedged payment is inferred from the legacy approximation.
- Permitted point-in-time market inputs, empirical out-of-time validation, independent review, full strategy/model acceptance and production UI availability remain incomplete. **#168 stays open; full GF-M56 experiment remains not_run.**
