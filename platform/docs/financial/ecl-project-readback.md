# GF-M81 CECL project readback

Refs [#193](https://github.com/GenerativeFinance/gefi/issues/193). This verification uses two retained
synthetic CECL outputs from [#797](https://github.com/GenerativeFinance/gefi/pull/797), bound to the
`ecl-1.0.0` declaration from [#696](https://github.com/GenerativeFinance/gefi/pull/696).
The policy-only comparison matches the public allowance-bridge view in [#904](https://github.com/GenerativeFinance/gefi/pull/904).

| Supplied CECL policy | Opening allowance (USD minor) | Remeasurement (USD minor) | Closing allowance (USD minor) |
| --- | ---: | ---: | ---: |
| Retained straight-line reversion over two periods | 40,000 | +1,667 | 41,667 |
| Immediate reversion | 40,000 | −5,000 | 35,000 |

The supplied policy change reduced closing allowance by **6,667 USD minor units (USD 66.67)**.
The two cases hold the reporting date, exposures, prior entries, scenario weights, PD/LGD,
forecast period, historical loss rate, and discounting fixed. The unchanged reporting date
makes this a policy comparison for the same portfolio and date. Both are CECL lifetime
measurements with no stages. Calibration remains unvalidated and accounting compliance
remains unestablished.

## Authorized receipt readback

The test validates the original #797 artifact bytes against both archive receipts. It then stores
each unchanged numerical output through the existing manifest, attempt, evidence, and receipt
repositories in a dedicated PostgreSQL project fixture. The fixture uses newly scoped wrappers and
receipts, with the original receipt ID and artifact digest bound in each manifest. Those wrappers
record storage and readback of synthetic evidence.

A separate connection reads both cases after both are stored. The normal authenticated project
evidence and receipt endpoints return the applicable receipt, exact bytes, and SHA-256 header.
The existing ECL reader verifies the framework, declaration identity, input configuration hash,
attempt lineage, and allowance bridge. The cases retain distinct policy and receipt digests.
Requesting IFRS 9 for either CECL result fails, and removing the current project grant makes
artifact access return HTTP 404.

The current project registry reports GF-M81 as planned with no active capabilities, and
`ecl-1_0_0` is absent from the runtime dispatch. New authorized execution requires a reviewed
ECL adapter wired to the existing execution route, version activation with eligible evidence,
and approved input provenance and snapshot binding where a project dataset is used.
The registered GF-M81 synthetic result and original receipt files remain unchanged.

## Replay

Create an empty loopback PostgreSQL database named `gefi_ecl_project_readback_test`, set
`TEST_ECL_PROJECT_READBACK_URL` to its connection URL, and run from `platform/packages/db`.
The suite applies repository migrations and uses public synthetic fixture inputs.

```sh
pnpm exec vitest run tests/ecl-project-readback.test.ts
```
