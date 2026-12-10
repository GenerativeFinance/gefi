# GF-M29 retained financing and exit validation

Refs #142. Base `4eef94f2f79d2043a1b704da1e80c63d312aff3f`; tested
implementation `7cb87dcf`. The plan (`f97fd6bf`) and independently written
fixtures (`fb189309`) were committed before this ten-case population ran.
All inputs are public authored synthetic examples. No empirical return,
performance threshold or authorized product run was measured.

## Preserved implementations

Use `growth_equity` / `growth-equity-1.0.0`, SHA-256
`4242d56e7b11b3cd481e3c66a440baa698fd2aee034b03d63a3eb711e3c695a3`,
and `waterfall-1.0.0`, SHA-256
`011dae66a4615a70a6830d497373fe30ed780183840a68fc7450dd1f2fe48221`.
Both are unchanged. S02's #701 is merged (`e4245a42`, reviewed head
`0144ed4094ad9305ceb7d9f423dfbf4411b38104`) and is contained in the base.
Its `growth-equity-exit-1.0.0` adapter and full retained observations replay
unchanged. Coordination is recorded on #701 and the bounded file claim on #57.

The new `validate_growth_equity_result(config, payload_bytes)` checks the raw
output extracted from an already verified `valuation_result` envelope. It is a
model-local consumer, not another shared result schema. Its diagnostic output
binds the supplied input digest and actual payload bytes. It independently
reconciles primary funding, secondary seller proceeds, issuer fees, investor
fees, post-round units, ownership, dilution, class conservation, rounded versus
exact payouts, investor proceeds and MOIC. It preserves blocked funding gaps.
It then requires complete parity with the accepted producer for elections,
tie handling, exact allocations and bounded ACT/365F IRR. That final comparison
is explicitly producer replay, not an independent IRR or waterfall oracle.

Canonical decimal monetary strings stay exact through JSON, including above
JavaScript's safe integer limit. Numeric money, missing/wrong identity, changed
elections, plausible class-payout swaps with unchanged aggregate totals,
duplicate keys/classes, malformed or oversized bytes and fabricated blocked
returns are refused. The consumer does not infer access or historical data
provenance from matching numbers. The caller must verify current permission,
manifest/attempt/receipt identities and byte digest before extracting output.

## Actual results

All amounts below are USD minor units (`minorDigits: 2`). Exit equity is already
distributable equity; entry cash is never added to it again.

| Case | Company gross primary / closing cash | Selling-holder cash | Post units / investor ownership | Investor exit |
| --- | --- | --- | --- | --- |
| Primary only, exit 1200 | 200 / 250 | 0 | 120 / 1/6 | 200; preference retained on tie |
| Secondary only, exit 1200 | 0 / 50 | 200 | 100 / 1/5 | 240 common |
| Mixed, exit 1100 | 100 / 150 | 100 | 110 / 2/11 | 100 primary + 100 secondary |
| Primary below conversion breakpoint, exit 600 | 200 / 250 | 0 | 120 / 1/6 | 200 primary; remaining common 400 |
| Mixed below preference amount, exit 50 | 100 / 150 | 100 | 110 / 2/11 | 50 primary + 0 secondary |
| Separate issuer/investor fees 25/5, exit 600 | 100 / 125 | 100 | 110 / 2/11 | 150 on cost 205; MOIC 30/41 |
| Secondary-only issuer fee gap | 0 / -1 | 200 | 100 / 1/5 | unavailable; gap 1 |
| Wide secondary price 9007199254740993 | 0 / 50 | 180143985094819860 | 100 / 1/5 | 36028797018963972 |

Ten independent-reference cases (also zero exit and primary conversion) and
three retained exit-bridge transactions passed exact round-trip validation.
All 28 declared corruptions were refused. Minor-unit and rational tolerances
are zero. The bridge still pays 200/358/0 in base/upside/downside; assumptions
and simulated weights are not calibrated predictions. Full inputs, expected
and observed fields, class payouts, full output, refusal codes and source
digests are retained in
`../../evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json`.

On CPython 3.11.16, normal unittest discovery passed 13/13 growth tests. The
unchanged canonical `platform/ci/run.py:run_python_suite` collected and passed
13 growth + 32 waterfall + 7 transaction-owner + 4 registered-transaction tests:
56 methods, zero failures/skips. The five new methods are collected once by
the existing quant catch-all, with no CI changes.

The original GF-M29 protocol separately replayed **passed**, seven frozen
reference cases / 25 matching independent checks / 19 producer executions.
Funding, shares, exit allocation and MOIC residuals and ambiguity/reexecution
violations remain zero. Its old receipts and outcomes were not replaced; this
is a replay, not a newly admitted attempt. Each new ordinary producer output
continues to say `experimentStatus: not_run`.

## Reproduction

From this repository root, using Python >=3.11:

```sh
PYTHONPATH=platform/services/quant-engine python -m unittest discover \
  -s platform/services/quant-engine/tests -p 'test_growth_equity*.py' -v
python platform/evaluation/growth_equity_result_validation.py /tmp/growth142-replay.json
PYTHONPATH=platform/evaluation python -m unittest discover \
  -s platform/evaluation/tests -p 'test_gfm_s03_transactions.py' -v
```

Use a clean checkout and a new output filename; the recorder refuses dirty
source and overwriting a previous receipt. The actual interpreter was
`/private/tmp/s03-phaseb-python/bin/python`. The canonical checks used
`runpy.run_path('platform/ci/run.py')['run_python_suite']` with quant `tests`
patterns `test_growth_equity*.py`, `test_waterfall*.py`,
`test_transaction_owner_gaps.py`, then evaluation `tests` pattern
`test_gfm_s03_transactions.py`; `extra_paths` contained the quant-engine root.
Full console output, normalized counts, original-protocol replay and checksums
are alongside the complete observed report. No TypeScript/API/UI behavior
changed, and no PostgreSQL or browser result is claimed for this slice.

## Exact remaining acceptance gates

Issue #142 stays open. At the tested base the existing
`platform/apps/api/src/valuation-producer.ts` catalogue allowlists liquidation,
real options and runway, not GF-M29. The current output-status guard also needs
an owner-reviewed mapping for `blocked_issuer_funding`. A reviewed GF-M29
declaration/engine dependency binding, explicit accepted input/security policy,
project-scoped activation, authorized execution and retained shared envelopes
must be integrated by the runtime owner before serving these results. No
parallel registry or authorization path was added here.

The authorized reader must bind selected run, attempt, configuration, model
version, environment, actual dataset versions/source rights and artifact bytes,
and recheck current access. UI model selection, cash split, scenario table,
assumptions, uncertainty and failure/recovery acceptance still require that
path. Historical/operating scenario inputs and any predictive claim require
permitted point-in-time data and separately registered evaluation. Existing
SAFE/note conversion composition, existing preferred classes and multiple
seller/pricing policies remain outside this single-primary-preference model's
accepted capitalization basis. No financial approval, regulatory approval,
production privacy, proof-system or FZKML work is claimed.
