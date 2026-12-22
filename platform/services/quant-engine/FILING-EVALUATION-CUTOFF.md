# GF-M03 filing evaluator publication cutoff

`gefi_quant.filing_sentiment_evaluation_200.evaluate_spans` retains the
issuer-separated exact span scorer. It reports
`filing-sentiment-evaluation-2.0.0` and the registered information cutoff.
Training releases at or before that UTC instant are eligible. Holdout releases
must occur strictly after it.

The pinned 1.0.0 scorer accepted a training filing one second after the
declared cutoff, and accepted a holdout published exactly at the cutoff. It
scored 0.400000000000 span F1 in each synthetic counterexample. The successor
refuses both cases with an indexed publication field before scoring. It still
refuses overlapping issuers, post-outcome registration and invalid source
offsets. The accepted fixture has one true positive, one false positive, two
false negatives, one abstention in two documents and 100 covered characters
out of 150. These are numerical checks of the scoring path.

The timestamp comes from the caller. A permitted issuer-separated corpus with
independent source publication and manual annotations is still required.
Calibration remains unavailable for the lexicon and GF-M03 remains
`not_run`. The original measurement implementation and declaration are intact.

From `platform/`, with Python 3.12.14:

```sh
export PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH=evaluation:services/quant-engine
python3 -m unittest discover -s services/quant-engine/tests -p 'test_filing_sentiment*.py' -v
python3 -m unittest discover -s evaluation/tests -p 'test_gfm03*.py' -v
```
