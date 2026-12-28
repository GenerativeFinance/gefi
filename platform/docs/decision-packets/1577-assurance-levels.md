# #1577 · Assurance levels for results GeFi did not compute

Status: **draft; nothing here is enabled** (Refs #1577). The issue starts only when a buyer needs in-place processing and hosted execution has qualified. Neither is recorded, so no route, key or operator exists.

## Three levels

| Level | What it rests on | What it does not show |
|---|---|---|
| Hosted execution | GeFi ran the pinned version and stored its input and output. A stored run can be calculated again. | That the input was right or complete |
| Imported evidence | Another operator signed the digests with a key GeFi had approved. GeFi did not run the calculation. | That the calculation ran as stated, or on what hardware |
| Self-attestation | Someone stated a result. | Who, or what was run |

A receipt never becomes hosted execution. A digest shows which bytes were used, not that the input was complete before it was hashed. The check adds that sentence to every accepted receipt.

## What a receipt must carry

Receipt and key IDs, scope, software name, version and source commit, image digest, input and output digests, operator, architecture, issue and expiry times, and known gaps. An empty list of gaps is a statement, so the field is required. Any other field makes the receipt invalid, which keeps ledger rows out.

`apps/api/src/computation-receipt.ts` checks this offline. Refusals are fixed codes that repeat nothing from the receipt. After a key is revoked, nothing it signed is accepted, because the signing time can no longer be trusted.

## Two architectures

A route is supported only if one registered workload gives identical money, and other numbers inside the registered tolerance, on x86-64 and on ARM. The plan must be registered before either run. **No such pair of runs exists, so no route is supported.** The comparison code was tested on invented results only.

## Still needed

| Item | From |
|---|---|
| A buyer who needs this, and a security decision to continue, narrow or stop | Owner |
| Freshness limit, key approval and revocation process | Security owner |
| Registered workload, tolerances, and one run on each architecture | Model reviewer, with authorized ARM hardware |
| Wording review of the three levels | #1257 |
