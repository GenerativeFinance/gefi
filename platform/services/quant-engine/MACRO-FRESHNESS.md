# GF-M01: marking old inputs

`gefi_quant/macro_freshness.py` holds three versions, one for each GF-M01 route:

| Version | Calculates with |
|---|---|
| `macro-nowcast-1.1.0` | `macro-nowcast-1.0.0` |
| `macro-release-calendar-1.1.0` | `macro-release-calendar-1.0.0` |
| `macro-factor-bridge-1.1.0` | `macro-factor-bridge-1.0.0` |

Each takes the same request plus `maxAgeDays`, with one limit for the target and one for each indicator. There is no default.
Older data is still calculated. The result then has `dataFreshness.status` `stale` and the warning
`stale_source_observation`. The repository owner chose this rule on 24 December 2026 (#1238).

**Age** is the number of days from the end of the newest published period to the forecast origin.

- It does not start at publication. A late revision of an old period would otherwise make a series look fresh.
- A normal publication lag counts towards the age, so allow for it in each limit.
- A period that has not ended has age 0.
- A series with nothing published by the origin is `no_observation`, which also marks the result stale. The factor model can
  still give an estimate without that series, so the mark may be the only sign.

The estimates are those of the 1.0.0 versions, which are unchanged. No experiment was run on these versions. They do not check
geography or publication dates beyond what 1.0.0 checks (#1244).

Tests: `evaluation/tests/test_macro_freshness.py`.
