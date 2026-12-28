# Evaluation study (#1548)

`evaluation_study.py` gives the four model classes one request and one result, scored with the existing `backtest.py`. It is a synthetic reference: no project route dispatches it and no registered benchmark has been run through it.

**Before compute.** The model build, snapshots, purpose, protocol, baseline, environment, seeds, budget and target vintage must be pinned, known, unrevoked and permitted in the caller's current record. A protocol of another class, a reference that is the model itself, or any mode other than simulation is refused.

**Attempts.** The study identity is the digest of the request, so any change, including the target vintage, is another study. A retry adds an attempt and a completed study returns its first result. If an input is revoked while the study runs, the attempt is kept and the result is withheld.

| Class | Checks |
| --- | --- |
| Financial reconciliation | exact differences from an independent reference, in the declared unit |
| Predictive evaluation | folds rebuilt here with purging and embargo; loss against the baseline with a block-bootstrap interval |
| Generative diagnostics | constraint violations, tail coverage and distribution distance under every registered seed |
| Strategy backtesting | next-bar fills, universe on the entry date, capacity, costs and available cash; rejected trades keep their reason |

Every result counts planned, distinct, observed, excluded and missing units. A missing unit makes it `incomplete`. No result promotes a model.

[`BIAS-CONTROL.md`](BIAS-CONTROL.md) adds the layer that keeps a producer from choosing these settings, or seeing outcomes, itself.

## Limits

- The caller keeps the attempt list; it is not stored in the database.
- Feature transforms are the producer's. This checks which rows each fold may train on, not how a producer used them.
- The strategy check needs cash for the full entry value of long and short trades and ignores entry costs when it tests funding. It has no margin, corporate actions or partial fills; see `PAPER-FUNDED-REPLAY.md`.
