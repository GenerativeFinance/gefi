# GF-M07 funding runoff sensitivity

`gefi_quant.funding_runoff.funding_runoff_sensitivity` (`liquidity-funding-runoff-1.0.0`) compares named deposit runoff assumptions under one supplied set of macro funding shocks. It calls the existing dated cash and collateral ladder for all settlement decisions. The existing `liquidity-stress-1.0.0` producer, declaration and frozen study keep their original identities.

## Inputs and interpretation

Pass a JSON object containing these fields:

| Field | Meaning |
| --- | --- |
| `ladder` | Full `liquidity-stress-1.0.0` input. Its currency, minor digits, starting balances, dates, settlement order, collateral and macro scenario apply to each profile. Use `requestedAssurance: "none"` inside this object. |
| `cohorts` | One to 100 disjoint deposit cohorts. Each has `id`, `sourceId`, `settlementDate` within the ladder horizon and `openingBalanceMinor` as an exact nonnegative minor-unit string. Each cohort settles once. The supplied balance represents outstanding deposits exposed to one withdrawal date. |
| `profiles` | Two to 16 alternatives, each with `id`, `ownerId`, `sourceId`, `effectiveDate` on or before the ladder as-of date and a `rates` object covering all cohort IDs. Rates are exact decimal strings in [0, 1]. |
| `baselineId` | One explicitly named profile against which the covered-day changes are measured. |
| `requestedAssurance` | `none` for research or `proof_required` to return `blocked / UNSUPPORTED_CAPABILITY`. |

The contractual ladder first prices the supplied macro scenario. Each profile adds one free-cash withdrawal per cohort, computed as half-even rounding of opening balance × rate. Contractual outflows are multiplied and posted once before passing the withdrawals to the ladder. The nested profile ladder therefore records an outflow multiplier of 1 for the pre-posted cash amounts. The original multiplier and original caller-declared scenario identity are in `contractualLadder.scenario`. The same receipt stress, delay and collateral haircut apply in each profile.

The caller must de-duplicate economic exposures across the contractual inputs and cohorts. The producer additionally rejects exact event ID or funding source reuse. The combined number of contractual and deposit flows must fit the ladder's 1,000-flow limit. All amounts use the same currency and minor digits. There is no implicit credit line, emergency transfer, early collateral sale or rollover.

Each profile returns the supplied assumptions, scheduled runoff, exact ladder balances, the first unmet obligation and the change in elapsed covered days from baseline. Scheduled withdrawals may be left unpaid. Read the settled IDs and unprocessed events to identify actual modeled settlement. A day counts as covered only if the ladder settles every obligation for that day. If none is missed, the horizon bounds observation of survival. Two profiles that both reach the horizon can have meaningfully different closing liquidity. Cash balances remain separate from restricted balances and from any regulatory denominator.

## Independent synthetic reference

The test fixture uses USD minor units over 28 February through 2 March 2024 inclusive. It starts with 100 free and 40 restricted. The contractual bills are 40 and 20, posted at 60 and 30 after a 1.5× shock. Applying the 0.5× receipt multiplier and one-day delay makes the 50 receipt worth 25 on 1 March. The 40 bond contributes 16 on 1 March after the 20% haircut and 0.5× receipt multiplier. The resulting contractual-only close is 51 free minor units.

| Supplied runoff | Scheduled withdrawal | Days covered | Free balance at end or stop | First funding gap |
| --- | ---: | ---: | ---: | ---: |
| 10% baseline | 10 | 4 | 41 | None in horizon |
| 50% adverse | 50 | 1 | 40 | 10 on 29 February |
| 100% severe | 100 | 1 | 40 | 60 on 29 February |

The adverse and severe profiles cannot use the March receipt or bond to cover the February withdrawal. A separate reference confirms half-even ties and no loss of precision above 2^53. The test suite checks every returned day's free and restricted cash identity, explicit variation across multiple cohorts, refusal of duplicate funding capacity, future or incomplete inputs, and proof-required requests.

```sh
PYTHONPATH=platform/services/quant-engine python3 -m unittest discover \
  -s platform/services/quant-engine/tests -p 'test_funding_runoff.py' -v
```

The inputs above are public invented examples. There is no random component and no fitted or calibrated runoff distribution. The comparison does not estimate probabilities or the dependence of shocks. LCR and NSFR remain unavailable pending an approved, dated and jurisdiction-specific rule pack. The registered GF-M07 experiment stays `not_run`. Product integration would require a separate version declaration and authorized model/run, source and evidence bindings. The caller-declared inputs and configuration digest alone do not establish any of those authorities.
