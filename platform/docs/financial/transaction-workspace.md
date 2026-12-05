# Authorized merger and per-share calculations

Refs #134 and #135. This slice uses the existing activated-valuation API from #510 with the unchanged GF-M21 and GF-M22 producers. The shared catalogue, evidence contracts, activation policy and #408 experiment outputs carry their existing versions.

## Project workflow

An operator adopts the exact financial-tier GF-M21 or GF-M22 admission bundle for the project. The registry entry binds the producer engine bytes, the reviewed declaration in `services/quant-engine/declarations`, the admitted evidence and its environment. The owner records a current deterministic project activation. The configured run environment requires PostgreSQL, verified identity, project grants, and the existing `GEFI_VALUATION_PYTHON` configuration.

Open [Transaction calculations](/models/builder?transaction=1) from the shared model builder. Enter the project, select the declared model and inspect project availability. To execute, supply the saved model UUID and revision and transaction inputs as JSON. GF-M21 accepts the transaction object at the root. GF-M22 wraps it under `transaction`. The version lookup links the associated project evidence and registered experiment protocol. The workspace reads the retained output from the authorized receipt endpoint and verifies its byte length, SHA-256 and run, attempt, manifest and model identities before rendering numbers.

The stored result uses the existing manifest, attempt and evidence envelope. A proof-required request records a blocked attempt and returns no artifact. An insufficiently funded deal returns a diagnostic receipt without an EPS or closing balance sheet. Invalid producer input records a failed attempt. Current authorization and version activation still govern new execution and retained reads.

## Worked cases

All monetary values below are USD minor units at two decimal places. Share counts and per-share values are exact fractions. The assumptions and independent rational checks are in the frozen reference inputs. The integration test compares each retained output to the corresponding complete observed reference result.

| Model and case | Expected and observed |
| --- | --- |
| GF-M21 `merger-1.0.0`, closing 2026-07-01 in the year beginning 2026-01-01 | Cash and stock consideration are 150 each. New debt 100 plus existing cash 65 funds cash uses of 165. Fifteen shares are issued, weighted for 184/365 of the period. Weighted shares are 7852/73. Period financing expense is 10396/1825. Closing cash/debt/equity are 475/350/835 with residual zero. Exact pro-forma earnings 190729/1825 post as 105 using half-even rounding. Dividing exact earnings by weighted shares gives EPS 190729/196300. |
| GF-M22 `accretion-dilution-1.0.0`, same timed share issue | Standalone EPS 1. Pro-forma EPS 190729/196300. Relative and absolute changes are −5571/196300 in their respective units. |
| GF-M22 zero standalone EPS | Standalone 0 and pro-forma 207/1000. Absolute change is available. The relative percentage is undefined. |
| GF-M22 negative standalone EPS | Standalone −1/2 and pro-forma −293/1000. Absolute change is +207/1000. Percentage comparison is withheld because it is misleading with a negative baseline. |
| GF-M21 and GF-M22 funding gap | Diagnostic bytes are retained under a blocked attempt. GF-M22 returns no EPS. |

Sources: [GF-M21 evaluation](../../evaluation/gfm_protocols/GF-M21.json), [GF-M22 evaluation](../../evaluation/gfm_protocols/GF-M22.json), [merger reference inputs](../../services/quant-engine/tests/reference_studies/merger-2026-12-04-inputs.json), [accretion reference inputs](../../services/quant-engine/tests/reference_studies/accretion-dilution-2026-12-04-inputs.json).

## Local verification

Run `pnpm --filter @gefi/db exec vitest run tests/valuation-runs.test.ts` from `platform` with a disposable `TEST_VALUATION_DATABASE_URL`, an absolute `TEST_VALUATION_PYTHON`, and `TEST_VALUATION_BUNDLES_DIR` set to the verified financial-tier bundles. Dump and restore that database and repeat with `TEST_VALUATION_RESTORED=1` to verify receipt bytes after restart. For the browser case, serve the built workspace and set `TEST_VALUATION_BROWSER_URL`, `TEST_VALUATION_BROWSER_API_PORT` and optionally `CHROMIUM_EXECUTABLE_PATH`. The workspace's `API_INTERNAL_URL` points to the same test port. The fixture supplies loopback-only user identity and replays the already retained authorized attempts using their original idempotency keys.

The deployed profile and hosted collection of this product integration still require their owners. Financial-tier experimental evidence remains separate from product execution. The named synthetic fixtures provide no production data rights or investment conclusion.
