# GF-M61 retained scenario retrieval (#173)

Scope: as-of retrieval of the scenarios #823 retained. This is not a new study: nothing is recomputed and no
holdout is rescored. #921 shows the deal-terms publication timeline; this covers the rest of the record.

`gfm61_scenario_retrieval.py` reads only the frozen protocol and retained report, byte-pinned to the values
#823 registered. A digest mismatch or a missing artifact fails closed. For a deal and an as-of date D it returns:

| Field | Shown when | Otherwise |
|---|---|---|
| terms, schedule rows | `publishedDate <= D` | `no_public_announcement` / `schedule_unpublished` |
| market mark, forecast | `publishedDate <= D` | `market_mark_unpublished` / `forecast_unpublished` / `no_supplied_forecast` |
| retained signal and economics | D ≥ signal cutoff and the study computed one | `before_signal_cutoff`, or the study's own reason at every date |
| terminal label | `publishedDate <= D` | `terminal_label_unpublished` |
| Brier scoring row | label published and the deal was scored | the retained `unscoredReason` |

An unavailable entry is always exactly `{"status": "unavailable", "reason": ...}`; it never carries a number.

## Retained result (`results/gfm61-scenario-retrieval/report.json`, sha256 `d9bf2288…`)

* 7 deals × every publication date, the day before each, and the signal cutoff = 48 retrievals.
* Future-information leaks: 0. Unavailable values rendered as values: 0.
* At the label cutoff (2027-09-01) the scored set is exactly the retained Brier set (5 deals); the rows match.
* `delayed-unresolved` gains its terminal label on 2027-10-01 but stays unscored
  (`terminal_label_after_evaluation_cutoff`).
* `pre-public-announcement` keeps `no_public_announcement` for its signal at every date, including after the
  terms appear, because the study computed no signal at its cutoff.

Run from `platform/`:

    PYTHONPATH=evaluation python3 evaluation/gfm61_scenario_retrieval.py --verify
    PYTHONPATH=evaluation python3 evaluation/gfm61_scenario_retrieval.py --deal completed --as-of 2027-02-01

## Limits

* The deals and sources are #823's synthetic ones. There is no genuine release feed, licence or authorised runtime.
* The #921 preview was not reachable from this environment, so it was not inspected here.
