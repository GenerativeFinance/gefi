# Financial evidence checks for report and memo approval

Scope for [#189](https://github.com/GenerativeFinance/gefi/issues/189),
[#190](https://github.com/GenerativeFinance/gefi/issues/190) and
[#1552](https://github.com/GenerativeFinance/gefi/issues/1552). The implementation
was tested at `7075769633a6f70920d750726ba2b303a5aeb775`, based on
`4a7e14802f5c04113ff79eb0e55de62fc6fdaa50`.

- Board and LP performance sources must pin the same mark snapshot as the
  report. A corrected marks artifact cannot lend its identity to figures
  calculated from an older snapshot. The mixed request retains a blocked
  attempt without a draft. A previously retained historical draft keeps its
  own immutable digest and marks attribution.
- A reconciling residual must be unique, historical and exactly zero.
  Missing, duplicate or forecast residuals cannot authorize approval.
  Performance figures in multiple currencies remain visible in a private
  draft with approval blocked. No conversion or subtotal is inferred.
- The disposable Python → PostgreSQL → Hono workflow preserved the original
  and corrected figures, approved only a permitted fixture recipient, and
  refused export after revocation with HTTP 403 `recipient_access_required`.
  The older 503 assertion failed on the unmodified base as well. The fixture
  now expects the API's existing explicit permission response.

## Reproduce

From `platform` with frozen pnpm dependencies, Node 24.22.3 and Python 3.12.14:

```sh
pnpm --filter @gefi/api exec vitest run src/generative
pnpm --filter @gefi/api --filter @gefi/db typecheck
pnpm --filter @gefi/api exec node --import tsx --test ../web/scripts/cash-report-contract-check.mjs
# Set TEST_DOCUMENT_DATABASE_URL to an empty disposable PostgreSQL *_test database.
# Set GEFI_DOCUMENT_PYTHON to the absolute local Python executable.
pnpm --filter @gefi/db exec vitest run --config vitest.document-workflow.config.ts
```

The generative suite passed 240 tests and both typechecks passed. All seven
document cases passed on PostgreSQL 17.12 with a separate Python producer and a
citation-only planner. The five new policy cases reproduced the prior behavior
before the fix. The cash report check uses the frozen receipt for its machine
values and the normal print-format functions for displayed values. The
independent Decimal replay checks 24 opening-plus-inflow-minus-outflow bridges
and confirms USD minor-unit inflows of `390826070`, outflows of `1320000000`,
and closing cash of `9007198325567063`.

## Remaining scope

The report-specific permission still requires synthetic fixture authority.
[#1553](https://github.com/GenerativeFinance/gefi/issues/1553) needs durable
recipient grants, approved field policies and independent release of the
exact disclosed copy. [#1554](https://github.com/GenerativeFinance/gefi/issues/1554)
depends on that issuance path and durable schedule, queue and settlement.
[#1555](https://github.com/GenerativeFinance/gefi/issues/1555) requires an
approved entity, activity and territory scope. [#1574](https://github.com/GenerativeFinance/gefi/issues/1574)
and [#1575](https://github.com/GenerativeFinance/gefi/issues/1575) require approved
data use and an evaluated provider before a real extraction or generation workflow.
[#1402](https://github.com/GenerativeFinance/gefi/pull/1402) and
[#1401](https://github.com/GenerativeFinance/gefi/pull/1401) already cover active
scenario-comparison and disclosure scope slices for #191 and #192.

The cash formatter check covers print-format numbers and the local JSON
projection. Tagged PDF generation, spreadsheet issuance, external distribution,
human model evaluation and production availability remain outside this result.
