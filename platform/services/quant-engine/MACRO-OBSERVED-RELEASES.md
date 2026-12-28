# GF-M01 observed-release successors

`gefi_quant.macro_observed_releases` exposes three opt-in research entry points.

| Entry | Declaration | Retained numerical method |
| --- | --- | --- |
| `nowcast_observed` | [macro-nowcast-2.0.0](declarations/macro-nowcast-2.0.0.json) | OLS quarterly bridge |
| `nowcast_observed_calendar` | [macro-release-calendar-2.0.0](declarations/macro-release-calendar-2.0.0.json) | Same bridge, with refusal when the target has already been published |
| `factor_nowcast_observed` | [macro-factor-bridge-2.0.0](declarations/macro-factor-bridge-2.0.0.json) | Same NumPy monthly factor bridge |

All three share an observed-release contract. A release must match the target
geography. January 1 at 00:00:00 UTC is inside the January reference month. A
timestamp one second earlier is outside it. Quarterly targets use the first
instant of their quarter's final month. A valid reading published after the
origin remains unavailable to the calculation. An invalid later record still
fails tape validation. The common refusal fields use the zero-based row index
(`releases.<i>.geography` or `releases.<i>.period`).

This policy serves observed releases. A survey value counts as known from its
publication date, not from the date of the survey (owner decision of 24 December
2026, recorded on #1759), so `publishedAt` carries the publication date. A survey
published before its reference month is still refused: these versions have no
convention for forward-looking values. Data rights and authenticated
publication timestamps remain requirements of the calling workflow. No
production registration, release, or additional forecast qualification is
implied. Legacy producers, declarations and evaluation receipts remain pinned
to 1.0.0. The factor output still identifies the historical direct bridge
separately.

## Checks

From `platform/` with Python 3.12.14, NumPy 2.3.5 and JSON Schema support:

```sh
export PYTHONPATH=evaluation:services/quant-engine
export PYTHONDONTWRITEBYTECODE=1
python3 -m unittest discover -s evaluation/tests -p 'test_gfm01*.py' -v
python3 -m unittest discover -s evaluation/tests -p 'test_macro_vintage_replay*.py' -v
python3 -m unittest discover -s services/quant-engine/tests -p 'test_macro_nowcast*.py' -v
```

The existing four input cases and the two monthly boundary cases run through
every successor. Additional checks cover quarterly publication boundaries,
foreign rows released after origin, expired calendar identity, explicit
unsupported proof and declaration validation.

Read-only replay also passed the shared validator over every request in both
historical OLS and factor studies. The OLS reports matched all retained report
fields for development (48 origins, passed) and final (96 origins, failed).
The factor reports kept the same population digest, integrity and availability
counts, aggregate metrics and successive outcomes (48 passed and 96 failed).
No difference was observed in compared rendered factor metrics on this
runtime. Reproduction of these synthetic receipts leaves the historical
forecast failures in place.
