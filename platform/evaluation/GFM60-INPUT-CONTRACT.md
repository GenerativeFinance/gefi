# GF-M60 coupon/settlement input contract over retained inputs (Refs #172)

`gfm60_input_contract.py` audits the **inputs the repository already retains and versions** for
`fixed-income-arb-1.0.0`, outside #920's new calendar fixtures. It separates the coupon and settlement inputs
the closed contract supports from the irregular-stub and calendar metadata it cannot express. It changes no
producer, declaration, fixture or study, and replays no #830 scorer.

| Retained input set | Inputs | Schema-valid | Runtime (producer's normal entry) |
|---|---|---|---|
| Owner-reference study `fixed-income-arb-2026-12-04-inputs.json` | 4 | 3 | 2 `computed_provisional`, `DAY_COUNT` refusal (ACT/365F), `proof_required` → `blocked`/`UNSUPPORTED_CAPABILITY`; all 4 match the retained observations |
| Declaration example `fixed-income-arb-1.0.0-example.json` | 1 | 1 | `computed_provisional` |
| #830 paper-stress inputs (rebuilt with its own `build_input`; scorer not run) | 7 | 7 | not run |

**Supported** (exercised by retained inputs):
- day counts `30/360` and `ACT/ACT_ICMA` at semiannual frequency;
- a literal settlement date, including settlement exactly on a coupon date;
- a regular coupon schedule generated backward from maturity.

**Declared but never exercised by any retained input:** frequencies 1 and 4, for both day counts. #920's own
fixtures are the only coverage for them.

**Unavailable: irregular-stub and calendar metadata.** The audit adds each of 13 fields to each of the 11
schema-valid retained inputs (220 mutations):
- the fields: `issueDate`, `datedDate`, `firstCouponDate`, `penultimateCouponDate`, `stubType`, `endOfMonth`,
  `businessDayConvention`, `calendarId`, `settlementLagDays`, `settlementCalendar`, `businessDayAdjustment`,
  `adjustedSettlement` and `exCouponDays`;
- **all 220 are refused by the declaration's closed schema**;
- 206 are refused by the producer with `INPUT_FIELDS`, and 14 return `blocked` because they are
  `proof_required` inputs;
- none is computed, and every input stays unchanged.

The output never reports a schedule basis or stub field, and the declared output schema has none. So a
bond with a genuinely irregular first or last coupon **cannot be represented**. It is outside the contract,
not approximated. If such a bond were submitted using only its maturity, it would be priced on a regular
schedule. That is a usage limit for reviewers and callers, not something the model can detect.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation python3 evaluation/gfm60_input_contract.py --verify
```

It recomputes the audit and requires byte equality with `results/gfm60-input-contract/report.json`. The PR-tier
tests in `tests/test_gfm60_input_contract.py` (7) include a live positive call, a live stub refusal and a
declaration-digest refusal.

## Remaining gates (#172 stays open)

- A reviewed contract version is needed before irregular stubs, issue or dated dates, or settlement calendars
  can be supported.
- Annual and quarterly frequencies need retained, versioned inputs.
- Permitted bond and funding data, authorized execution, durable attempts and workspace availability, as
  recorded in #830 and #920.
