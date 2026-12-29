# Evaluators that count each row once (#114, #116, #118)

Three evaluators accepted repeated rows, and two averaged different targets together. Each has a successor that wraps
the current version, so scores for unique, single-target input are identical.

| Successor | Refuses | Reports separately |
|---|---|---|
| `macro-nowcast-evaluation-1.1.0` (`macro_nowcast_evaluation_110`) | repeated forecast, two actuals for one outcome, two units for one target, a period not written `2024Q1` or `2024-03` | each target |
| `filing-sentiment-evaluation-2.1.0` (`filing_sentiment_evaluation_210`) | repeated filing, repeated span, spans on an abstained filing | unchanged |
| `commodity-flows-evaluation-1.2.0` (`commodity_flows_evaluation_120`) | repeated corridor, port and week | each cargo class |

Rows of the nowcast evaluator now name `targetId`, `targetPeriod` and `unit`; rows of the commodity evaluator name
`cargoClass`. Neither successor reports a pooled score.
A quarter and a month are different periods to the nowcast evaluator, so one target should use one of the two forms.

The earlier evaluators, their callers and every retained result are unchanged and were not rescored. No experiment was
run. Permitted vintages, annotated filings and voyage data are still required. #1859's price-impact evaluator still
calls an earlier flow evaluator; whether to move it is left to that pull request.
