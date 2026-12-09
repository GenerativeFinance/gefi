# GF-M51 provenance and per-market retrieval (Refs #163)

#803's attempts retain aggregate metrics and one canonical dataset digest per partition, but no per-market
rows (see `GFM51-RETAINED-READBACK.md`). `gfm51_provenance_retrieval.py` adds what can be established
**without scoring the sealed final holdout again**. The final decision stays **inconclusive** and unchanged.

| Item | Development (seed 5101) | Final (seed 51) |
|---|---|---|
| Pinned #803 source and result bytes (`fixtures/gfm51-retained-artifacts-v1.json`) | checked | checked |
| Dataset digests regenerated from `synthetic-futures-trend-dgp-1.0.0` and the registered seed (no producer call, no metric) | 3/3 partitions match | 3/3 partitions match |
| Per-market input manifest (id, bars, first/last date, rolls, sha256 of bars) | 200 markets | 200 markets |
| Per-market scored rows | **retrieved**: 160 held-out rows rescored with the retained choice (`channel_breakout` 55) | **unavailable**: not retained; recomputing would score the sealed holdout |
| Rows reproduce retained aggregates (mean, markets better, median net return, both bootstrap intervals) | exact, trend and null | not applicable |

So for the final attempt, the identity of every scored market's input is now point-in-time verifiable:
the bars hashed at execution are exactly the bars the registered generator produces for the declared ids. What
the markets scored remains unrecorded. `development_rows` refuses the final seed, even under a development
label.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_provenance_retrieval.py --verify
```

It recomputes everything (about 45 s) and requires byte equality with
`results/gfm51-trend-following/provenance-retrieval.json`
(sha256 `2233272cd8d03c344ffee2ca2d2542d52d641ae1dccaca2f2a2bbc6ba3cfd9e5`). The PR-tier tests are
`tests/test_gfm51_provenance_retrieval.py` (8 tests, about 3 s). They regenerate final-seed data digests,
rescore two development markets live, and exercise the refusals: changed digest, changed generator
parameters, final-seed rescoring, altered or missing rows, and missing or changed pinned files.

## Limitations

- **Synthetic data.** "Provenance" means the digests are reproduced from the registered generator, version
  and seed. It is not admission, licensing or historical market evidence.
- **Recomputed now.** Development rows are recomputed from pinned code. They match the retained aggregates
  exactly, but they are not receipts written at the original execution time.
- **Still unavailable for the final attempt:** per-market scored rows, window receipts, bootstrap draws and
  absolute execution times. #163 stays open for those, and for the authorized-run, admission and UI gates in
  `GFM51-RETAINED-READBACK.md`.

## Per-market readback (`gfm51_market_readback.py`)

This reads the retrieval above, byte-pinned at `2233272c…`, together with #958's attempt pins. It regenerates and
scores nothing. A request names a stage and market ids:

- **Held-out markets** (holdout and nullHoldout) at the development stage return the retained row and the manifest
  entry: bars digest, dates and rolls.
- **Training markets** return the manifest entry only. The row is `training_rows_not_retained`.
- **Final-stage markets** return the manifest entry only. The row is `sealed_final_rows_not_retained`.
- **Ids not declared in the stage** return `market_not_declared` for both the provenance and the row.
- **A supplied bars digest that doesn't match** refuses the whole request (`market_provenance_mismatch`). For example,
  final `HO-M000` and development `HO-M000` are different markets.
- **Other refusals:** a duplicate id, an unknown stage, a changed retrieval file and changed attempt pins are all
  refused.
