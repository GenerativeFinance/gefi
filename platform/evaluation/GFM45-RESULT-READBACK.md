# GF-M45 development result readback

Issue [#157](https://github.com/GenerativeFinance/gefi/issues/157) · Tested `3188bf121e9f6a42ff23cf95f5c27c2b6a1a2b16`

The [readback protocol](protocols/gfm45-result-readback-v1.json), frozen in `76a48979`, binds the seven existing registered cases and the downside from the separate #718 artifact. The checker consumes accepted input and result records. It reconciles unit and cash identities and dates peak equity and debt exposure from the actual financing rows. It leaves the production calculations and the stress adapter with their owners. [#747 research at its exact head](https://github.com/GenerativeFinance/gefi/tree/2df830e74a259029d6bf11a8684e4f9a9e479c89/platform/services/quant-engine/research) · [Merged stress adapter #718](https://github.com/GenerativeFinance/gefi/pull/718)

## Observed on the public synthetic cases

All money below is recorded in USD minor units. A closing boundary is the exclusive end of the named period. The completion snapshot includes units ready by that boundary. A sale posted to a month still needs those units ready at that month's start.

| Case | Readback |
| --- | --- |
| Partial completion | At the first closing boundary, phase A had two completed units and phase B had zero. Both phases had zero contracted units for that period. The registered sale-before-completion case reopened as the original rejection. |
| Phase B overrun | Spend `500000` against budget `400000` retained the positive variance `100000`. Monthly land, phase and other costs reconciled to the recorded cash costs. |
| Slow absorption | One unit stayed unsold at the April 1 horizon. The debt tail was a measured zero. Developer profit and final distribution remained null. |
| Partial collection | All units were contracted, with `400000` receivable still outstanding and developer IRR unavailable. |
| Reference financing | Peak scheduled equity need `523720` and peak observed debt exposure `600000` both dated to the February 1 closing boundary. Closing debt exposure was `600000`, `600000`, then `0`. The peak date uses the first matching observed close. |
| Retained downside | The development plan reaches April 1. Financing stops at the February 1 close with shortfall `73720`, peak observed equity need `673720`, and debt exposure `603720`, comprising `600000` principal and `3720` unpaid interest. Later planned rows have no financed outcome. |
| Deferred sales and cash | In the downside, contracts `a1` and `a2` and receipts `r1` and `r2` remained scheduled for April 1 and May 1. Each receipt retained `900000` in its separate deferred record. Only `1000000` appears in the in-horizon development ledger. A zero in a monthly cash posting carries no inference about the amount of a deferred receipt. |

The [dated readback](results/gfm45-result-readback/dated-readback-v1.json) records the complete financing prefixes and terminal availability. Its SHA-256 is `d956071e406b75dd24c7d109cf0df4000f8ccf14221cd61c5adb0d02891d3f58`. The [separate registered replay](results/gfm45-result-readback/registered-v1-replay.json) passed **7/7 criteria** across the original seven cases and ten executions. It retains the 25/25 hand checks, zero recorded early-sale violations, and zero registered cash and cost residuals. Its SHA-256 is `16a0aedf8b178c2bd1be8ec9770d625d9eb28f5dac3efd611ace225d7b9bf0de`. Neither result changes the prior protocol, attempts or producer identities.

## Verification

CPython 3.12.14, from `platform/`:

```sh
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm45_result_readback.py -v
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm_s03_project.py -v
(cd services/quant-engine && PYTHONPATH=.:tests python -m unittest -v test_re_development_phase_stress test_re_development test_m45_re_development_appraisal test_debt)
python evaluation/gfm_experiments.py "$(mktemp -d)" GF-M45
```

The suites passed **7/7**, **5/5** and **18/18** with no skips. The new negative cases reject early sales, capped phase costs, mismatched currency, substituted principal, zeroed or misdated deferrals, falsely complete financing coverage and zero profit on an incomplete path. To export a fresh dated readback, set `GEFI_GFM45_READBACK` to a new output path and `GEFI_GFM45_REVISION` to the tested Git SHA before the first command.

## Remaining #157 gates

The catalogue still declares GF-M45 planned with empty input/output schemas and no capability. S01 still needs an exact producer declaration and project activation, authorized execution, and durable artifact retrieval. S02 still needs shared evidence admission for the activated workflow and the applicable scheduled study with permitted inputs. The workspace still needs the actual result and failure views. The retained populations are public synthetic cases. Market absorption, professional valuation and forecast performance remain unmeasured.
