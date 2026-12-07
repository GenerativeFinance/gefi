> Historical source only: superseded by the preserved #620 integration. See [current checks](../author-integration-2026-12-07/README.md). These results do not verify the reconciled renderer.

# Private matched-file report readability — partial #108

Base: `fe4580d2d0178429c4009f20e172ba860ce58712` (current main when this slice began).
Source: `1eef23e5fab5f5eb4486263f299f42863c640679` on `codex/s03/108-readable-private-report`.
The built UI is from `9c842f72211bc5f88ca7373cf66f8566d0355d69`; the second commit changes only test placement/runtime, not production UI bytes.
Claim: #57 comment 7466794928. Author comparison PR #605 remains separate and unchanged.

## Change

The private matched-file reader puts purpose, audience, local/unreviewed sharing state, UTC period, exact financial run, opening/closing cash and crossing dates before method/digests. Table amounts and residual use the existing string-only `formatMinor` with the artifact's declared currency/minorDigits. No Number conversion, rounding, exchange rate, producer recalculation or schema change is introduced. Exact integer strings remain in the unchanged JSON builder. Source identities and assumptions remain inspectable below the financial table. Explicit preparation focuses the preview heading; an error focuses the alert; changing settings still clears the previous preview. Print CSS explicitly repeats the table header group. These focus/print/layout changes require browser verification before readiness.

S01 confirmed there is no current-authorized share interface for this local matched-file report. Audience remains draft metadata; both audiences retain the full source values/assumptions. This is not recipient filtering, a shared report, current authorization or an evidence publication projection. Reviewed stored cash exports and evidence publication projections are separate service surfaces. No backend/shared workbench/portfolio/CI files were edited.

## Actual execution

Node 24.22.3, pnpm 10.33.3; Python 3 via system CommandLineTools.
Run from `platform` with the session's pinned Node/pnpm PATH:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
pnpm --filter @gefi/api exec node --import tsx --test ../web/scripts/cash-report-contract-check.mjs
```

- Web: 188/188 tests, zero failures/skips (`unit-tests.txt`). This is one execution, not a sum of reruns.
- Source-bound contract: 2/2, zero failures/skips (`report-contract.txt`): both audience labels preserve exact values, source identity, full assumptions and unavailable sharing; changed assumptions are refused despite retaining the previously matched receipt; input/receipt immutability is checked.
- Typecheck and production build pass. Lint has zero errors and the existing pages-entry anonymous-default-export warning. `script-lint.txt` separately checks both touched scripts.
- Independent Python Decimal reference: `python3 docs/evidence/s03-reports/readable-private-report-2026-12-07/verify_amounts.py` from `platform/apps/web`: 124 formatter comparisons and 47 recorded balance/continuity identities, zero mismatches. Regenerate observations with `node docs/evidence/s03-reports/readable-private-report-2026-12-07/observe-amounts.mjs > docs/evidence/s03-reports/readable-private-report-2026-12-07/formatted-amounts.json` from the same directory. Full inputs/expected/observed outputs are retained in `formatted-amounts.json` and `independent-amounts.json`. This checks formatter output, not a browser DOM or a newly executed financial model.
- Public synthetic artifact: 9568 bytes, SHA256 `83d19614f6107fc1e0623c408c394ecf6f0b1ee87dd2cffd316d3bf1e845aab9`; run `6fe269f9-8cf6-42d9-bd01-72d1f4da4b09`. Opening `9007199254740993` minor units displays exactly `90,071,992,547,409.93 USD` in the tested formatter. Scales 0–6, tiny negative amounts and values beyond Number's safe integer limit are included. No new financial result or experiment outcome is claimed.

Initial failures are retained rather than treated as passes: the Node-only web runner cannot import the shared JSON schema without an import attribute (`initial-unit-import-failure.txt`); moving full schema checks to the existing tsx runtime avoids modifying S02's test hook. The tsx CLI's sandboxed IPC pipe was refused (`initial-tsx-pipe-refusal.txt`); `node --import tsx --test` passed without a pipe. The first sandboxed build could not resolve Google Fonts (`initial-font-network-failure.txt`); the normal-network build passed. A first offline install lacked locked Playwright1.65.1; frozen install succeeded with registry access. No browser script was executed during installation.

## Browser status: pending, do not merge yet

The normal Chrome route `localhost:4176/ → Open the demo workspace → /home → Reports → Inspect a local cash receipt` was traversed at 1440 px. The receipt inspector was visible, with no files selected. The extension's file chooser stalled/expired, then explicitly refused `setFiles` because file-URL access was unavailable. The user reported enabling that permission; the next attempt still returned the same refusal. Native Chrome selection also timed out. No report preview, success/recovery, print, download identity, keyboard-focus or three-width acceptance is claimed for this source. The temporary owned tab was closed and the viewport reset.

The user explicitly chose **Keep browser verification pending** for the prepared isolated `cash-report-browser-check.mjs`. It was not run. Do not retry that alternative without a new explicit user request. The existing harness assertions were maintained for formatted amounts and 1440/1024/390 but are not evidence of execution. No PDF or normal-UI JSON report was downloaded during this check. No supported owner API requests, credentials or test permission mutations were used.

Pending: actual success and changed-file/download recovery at 1440/1024/390, keyboard/focus and table scrolling; actual print repeated headers/page fit; exact downloaded report identity/readback; successful Pages source match and landing navigation; merge/main readback. Broader #108 also needs per-audience/recipient content disclosure and current-rights distinctions, byte-retrieval revocation denial, volatile-work exit warning and real report list states where services support them. #605's comparison scope is not duplicated here. Keep #108 open; Refs #108 #94 #96 only.
