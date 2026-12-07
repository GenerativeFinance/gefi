# GF-M38 isolated worker handoff

Refs #113. The worker invokes the existing `gefi_quant.runway.plan_runway`
for `runway-1_0_0` / `runway-1.0.0`. The financial producer and its registered
evidence are unchanged. The worker uses the standard library.

## Invocation and identity

From the quant-engine directory, use the configured Python executable and a
reviewed copy of the package. Supply the raw object covered by
[`runway-1.0.0.json`](declarations/runway-1.0.0.json), including its nested
`cash` context, on standard input.

```sh
python3 -I -S -B -c 'import sys; sys.path.insert(0, sys.argv[1]); from gefi_quant.runway_worker import main; raise SystemExit(main())' "$PWD" < input.json > output.json
```

| Pinned file | SHA-256 | Bytes |
| --- | --- | ---: |
| `declarations/runway-1.0.0.json` | `2c7c31dcc095de4531006b1fd42b17d88a3cedb2fadbcc458ee85df7b3d99915` | 14085 |
| `gefi_quant/__init__.py` | `363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b` | 85 |
| `gefi_quant/cash.py` | `4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f` | 8072 |
| `gefi_quant/runway.py` | `0cdc98aabe7602421f2b05be8fb78b4e2a7a7fdf791ce66376289086ebc3a075` | 4597 |
| `gefi_quant/runway_worker.py` | `ffd5ba9c7bae4af555000af59da8d134634ee5ad7826ad374fc7505bb417d8a8` | 1401 |

Success is exit `0`, empty standard error, and exactly one complete JSON result
on standard output. Exit `2` returns one stable validation code on standard
error and no stdout. This includes `STALE_INPUT` with block policy,
`RUNWAY_INPUT_JSON` for malformed UTF-8/JSON or duplicate keys and
`RUNWAY_INPUT_LIMIT` above the 4 MiB input bound. Exit `1` reports
`RUNWAY_WORKER_FAILED` without input or partial output. The caller owns
subprocess deadlines, operating-system resource limits and output limits.

## Worked synthetic evidence

Use `collection-delay-15-days` from the unchanged
[`runway-2026-12-04-observed.json`](tests/reference_studies/runway-2026-12-04-observed.json).
Extract its full input with `jq -cS '.cases[] | select(.id == "collection-delay-15-days") | .input'`.
With the trailing newline, the input is 610 bytes, SHA-256
`cf891e635a78cb1f2575aa39b083921eb3da1aa53179fa81af8186b2e8974321`.
The actual stdout from CPython 3.12.16 is 2304 bytes, SHA-256
`7b41a1cb22af577fbbd3e7360482cc12972bffae542840e5738415b6eb85b669`.
The process reproduces the full retained observation. The January through
March USD minor-unit balances are `54000`, `46800`, and `-7000`. Threshold
breach is 2026-01-31, zero cash is reached on 2026-03-31, and `10000`
minor units of collections remain beyond the horizon. The freshness age is
four days against a seven-day maximum.

Keep `experimentStatus: not_run` for an ordinary new computation and
`alertDeliveryStatus: not_measured`. The prior registered GF-M38 result
remains independently attributable to its original execution.

For an authorized run, the API must dispatch only the exact active
declaration, bind request and current activation to the manifest, check
`projection.currency` and `projection.minorDigits` against the nested input,
and retain the attempt, artifact bytes and receipt under the current project.
The worker has no authorization, publication or proof role. API-level
idempotency, stale activation, proof-required refusal, access checks and
durable readback are separate from this subprocess conformance.
