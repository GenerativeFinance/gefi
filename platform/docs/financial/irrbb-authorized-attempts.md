# IRRBB: admitted curve bytes, model revision and per-attempt output (#194)

Before this change, `main` had the admitted GF-M82 evidence, the `irrbb-1.0.0` declaration and
retained-receipt views (#883), but no authorized way to execute IRRBB. Nothing therefore tied a
curve a project supplies to the reviewed producer and to a receipt for that attempt. This change
lists `irrbb-1_0_0` in the valuation producer catalogue. The valuation-run entry point then
verifies the declaration (`8c30a279…`) and the producer and dependency bytes (`irrbb.py`,
`cash.py`, `grounding.py`, `reference_common.py`) before it runs anything.

## The chain `scripts/test-irrbb-runs.sh` verifies

The suite runs against real PostgreSQL and the real Python producer, in writer and reader phases
separated by a database restart.

1. **Admitted bytes.**
   - The GF-M82 admission bundle names `populationInputSha256` = sha256 of
     `irrbb-2026-12-04-inputs.json` (`81adacb2…`).
   - The declaration's evidence and the frozen study name the same digest.
   - The bundle's producer sha is the engine sha the entry point dispatches.
2. **Model revision.** Each attempt's signed manifest records:
   - the definition, version, `sourceRevision`, engine digest and declaration digest;
   - the current activation;
   - the exact input, including `baseCurvePpm` and the shocks.
3. **Per-attempt output.**
   - Each attempt has its own attempt and receipt, and the bytes hash to the receipt.
   - The bytes carry run, attempt, manifest and version ids.
   - The admitted curve reproduces the frozen observation exactly; for example, `up200` shifts every
     tenor by 20,000 ppm.
4. **Retries and different curves.**
   - A retry under a new key is a new attempt with a new receipt. The earlier attempt is unchanged.
   - A different curve is recorded as its own input and output.
   - Reusing a key with a different curve returns 409.
5. **Refusals.**
   - Before activation: 409.
   - A viewer gets 403 on runs and cannot activate.
   - Another project gets 404.
   - An unknown balance-sheet treatment returns `failed` `BALANCE_SHEET_TREATMENT`, with no receipt.
   - A request that requires a proof returns `blocked` `UNSUPPORTED_CAPABILITY`.
   - Revocation returns 409 with the counts unchanged, and retained bytes stay readable.
6. **After restart.**
   - All three attempts reopen with exact bytes and replay idempotently.
   - Another project gets 404.
   - A downgraded grant gives 403 on reads and 404 on runs, with no new rows.

## Relation to other #194 work

- **#845 (open, Session 04):** an independent fixed and floating replay in evaluation only. It is
  untouched here.
- **#750 (merged):** the gap-ledger posting policy (`irrbb-gap-ledger-1.0.0`). It has no admitted
  evidence bundle, so it is not dispatched here.
- **#883 (merged):** the web views of retained receipts. It can now point at real authorized
  attempts.

## Not established here

- Approved ALM policy or behavioural assumptions. Everything is supplied synthetic data.
- Supervisory outlier tests.
- Production curve feeds and their rights.
- A web run button (owned by Session 04).
- Hosted acceptance.
