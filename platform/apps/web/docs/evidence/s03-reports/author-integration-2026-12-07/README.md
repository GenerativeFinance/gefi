# Existing report integration — partial #108

Existing candidate: #620, `claude/adoring-johnson-dg5r2t-108p`, preserved through `ddd322dff2506ff41e7ef998bf6ec9a7bdb03356` (including the author's `7e48c281` layout and later crossing correction).
Finishing draft: #622, `codex/s03/108-readable-private-report`, stacked onto #620.
Current tested source: `27c79d217f539b911605b81350d93c816e205d8c`.
Claims: #57 comments 7466794928 and 7467420315. S01 confirmed producer boundary wording and the absence of a current-authorized share interface for this local report.

## Preserved work and remaining diff

Keep the author's financial conclusion, readable assumptions, exact BigInt formatting, period table, method/limitations, full provenance, seven-category contents list, source JSON disclosure and print header rules. The author's follow-up fixes inclusive zero crossings and unreached strict thresholds; it is contained unchanged. Report JSON production (`cash-report.ts`) and source receipt identities are unchanged. No shared workbench/portfolio/API/schema/CI edit.

The finishing diff adds explicit prepare/error focus; clarifies no report has been shared and audience labels do not apply recipients/permission filters; distinguishes print summaries from complete JSON assumptions; preserves 1440/1024/390 in the unexecuted browser script; adds equality and currency-scale regressions and source-bound identity/immutability checks. The contents list no longer promises complete printed source assumptions when the raw disclosure is hidden during print. Earlier alternative renderer commits are retained in ancestry but no longer compete in the final diff. The adjacent `readable-private-report-2026-12-07` directory is historical evidence for the previous source only.

## Actual checks

Node24.22.3 / pnpm10.33.3 / Python3.9.6. From `platform` with pinned session PATH:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
pnpm --filter @gefi/api exec node --import tsx --test ../web/scripts/cash-report-contract-check.mjs
```

- Web212/212,0failures/skips; not a sum of repeated executions or added to historical188 counts.
- Full receipt/manifest report checks2/2,0failures/skips. Both draft audiences preserve exact run/artifact identities, complete assumptions, unreviewed state and unavailable sharing. Modified assumptions are refused even with the original matched receipt; original receipt/input is immutable.
- Typecheck/lint/production build pass. Lint preserves only the existing pages-entry anonymous-default-export warning. Separate script lint passed. No browser automation is invoked by these commands.
- A stale harness import initially compared the old formatter's suffix-currency text with the author formatter's prefix-currency expectation; actual failure retained in `initial-formatter-import-failure.txt`. Import now points to the actual report formatter and the full contract passes. This did not alter the fixture or expected monetary value.
- From `platform/apps/web`, regenerate `formatted-amounts.json` using `node docs/evidence/s03-reports/author-integration-2026-12-07/observe-amounts.mjs > docs/evidence/s03-reports/author-integration-2026-12-07/formatted-amounts.json`, then `python3 docs/evidence/s03-reports/author-integration-2026-12-07/verify_amounts.py`:124 independent Decimal formatting comparisons and47 recorded cash/continuity identities,0mismatches. Every input, expected/observed string and identity is retained. This evaluates formatter output, not DOM or a newly executed producer/experiment.
- Input artifact SHA256 `83d19614f6107fc1e0623c408c394ecf6f0b1ee87dd2cffd316d3bf1e845aab9`,9568bytes, run `6fe269f9-8cf6-42d9-bd01-72d1f4da4b09`. Above-safe-integer opening9007199254740993minor → `USD 90,071,992,547,409.93`; scales0–6/tiny negatives retained.

The accepted CashInputV1/projectCash contract requires complete calendar-month starts and nonnegative opening cash; finite runway denominators are positive. Source review found no admitted negative-static-runway or partial-period defect in this report. Those are not invented acceptance gates.

## Browser and issue status

**Pending by explicit user choice.** Chrome traversed landing→Home→Reports→receipt inspector at1440 before the source reconciliation, then file setting was refused even after the user reported enabling extension file-URL access. Native selection timed out. The user chose Keep browser verification pending for the prepared isolated cash-report script; it was not run. No report preview, success/recovery, keyboard focus, three-width reflow, actual print/PDF or normal-UI download/readback is claimed for this candidate. The temporary owned tab was closed and viewport reset. The author’s prior browser claims remain attributed to its earlier source, not a new S03 execution.

Keep #622 draft and #108 open. Required before readiness: final-source success/recovery at1440/1024/390, keyboard/focus, actual print/page headers, downloaded JSON identity, Pages source+landing navigation and integrated main readback. Broader #108 still includes authorized share/publication distinctions, per-audience contents/recipients, revoke-between-metadata-and-bytes refusal, volatile-work exit warning and real report list states where supported. #605 comparison remains separately preserved; neither this diff nor static review closes the issue.
