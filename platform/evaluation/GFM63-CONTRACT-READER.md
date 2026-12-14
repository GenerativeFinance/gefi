# GF-M63 retained contract metadata and exit-date reader

Refs #175. This is a read-only shared-web consumer of accepted #723/#812 bytes, not a producer change, new trading study, contract amendment or execution service. Public authored synthetic evidence only. The original issue remains open.

## Sources and identity

Base main: `1b07b925c7b99dc8866fe386c11c2e007bf211c2`. Application and diagnostic-recorder revision tested in the production browser: `266103aff65954fa49d873984b6a7936f5d2b048`. Controls were committed first at `28f33fca873a3bbde9733f224595b29a474bdad8`; no statistical evaluation or holdout scoring was performed.

| Source | Exact revision | Raw file SHA-256 |
|---|---|---|
| #723 worked example, `declarations/futures-calendar-marks-1.0.0-example.json` | `a49e2c7d5d1305a8c900c72bc69529c6b1b0f83b` | `03cefbe596aa6e99ae1fde56a3f638446e4ed727e373ef2e710939848a3a68a4` |
| #812 protocol, `evaluation/protocols/gfm63-fixed-calendar-replay-v1.json` | `e67fb5c8416beca4daf0bab400dab2aa7f30372c` | `70381ccf1cf6948cec0833d72e812bf9b4270a1332c90639114f4b1d0eac570c` |
| #812 fixtures, `evaluation/fixtures/gfm63-calendar-replay-v1.json` | same | `0beba1500d5056a9d0d56a7774a352a0e0395608ceaa4693cef91c7d6b122c93` |
| #812 final attempt, `evaluation/results/gfm63-fixed-calendar-replay/final-attempt-1.json` | same | `647d4e20ca63c283994386be18ceb0f0a4ac747717f8dd5fa61799c031efdf1c` |

Producer `futures-calendar-marks-1.0.0`; attribution `calendar-spread-attribution-1.0.0`. Original registration `c7bbb238b558c3f6395b82cfa93fbe20cdc46e75`, implementation `24f0a4ed46dd55390b1bb6840e06a97b97c9232b`. #723 merged at `056da2eb529fe438bfdf5acd9707cada1e45703e`; #812 merged at `313aeebe7b590cd4b5904f79533004718c1002fa`. The reader pins the whole raw inputs/report before projecting each contract and its JSON pointer. It then validates the shipped projection against canonical payload SHA-256 `f084cc0b5db132d0a0733939d195b8b9acee64f25b0ec8997483cab678a3fd87`.

## Journey and metadata limits

Open `/evaluation` → **Inspect calendar contracts and exit limits** → `/evaluation/calendar-reference`. Select a retained case, metadata source, review-as-of date and proposed roll/exit date. Submission identifies the displayed case/dates and focuses its result heading. Invalid dates show a recoverable unavailable state. Draft selections do not relabel the previously displayed result.

Each native contract shows ID, multiplier and unit, expiry, delivery interval and **exclusive** `exitBeforeDate`. The latest allowed **calendar date** is cutoff minus one UTC calendar day; this is never described as the actual last exchange session. For example, December 20's exclusive cutoff gives Saturday December 19, not an invented Friday trading session. Leap dates are checked separately.

| Requested information | Retained native fields | Consumer treatment / exact missing integration |
|---|---|---|
| Settlement type | Absent in both sources | Unavailable. Delivery dates cannot establish cash vs physical settlement. Need qualified contract-master settlement terms. |
| Last eligible exit | Date-only exclusive cutoff | Show supported cutoff and separate calendar bound. Actual exchange session remains unavailable without session calendar, notice/cutoff and broker restrictions. |
| Delivery restriction | Date ordering and delivery interval | Show only supplied date restriction. No assertion of physical-delivery eligibility or service. Need qualified notice and delivery terms. |
| Aged instrument record | No instrument-record identity, publication, revision or freshness policy | Native freshness unavailable. Separate synthetic reporting controls exercise stale and refreshed revisions. Need a dated contract-master record and reviewed freshness policy. |
| Approved roll window | Fixed registered rule, no approval authority/decision/window interface | Date screen never approves execution. Supplemental window is explicitly fixture-declared and unverified; an actual approved-window breach cannot be attested until the owner's reviewed authority is supplied. |

The controls in `fixtures/gfm63-contract-reader-controls-v1.json` are invented, independently precommitted **consumer-only** metadata, not amendments to #812's source contracts or a new empirical population. The baseline adds NEAR physical settlement/session March 12, FAR cash/session May 14 and NEXT physical/session April 14. Its publication March 1, valid-through March 6 and inclusive March 5–6 roll window are all explicit. Nine controls cover current, aged, outside, start boundary, before boundary, exclusive cutoff equality, future publication, unknown terms and refreshed revision. Unknown values remain null. Future publication hides supplemental identities/terms. Aged terms remain historical; v2 recovery does not overwrite v1. Current or inside-window checks always retain `unavailable_no_verified_approval` and `unavailable_retained_research_only`.

## Preserved numerical results

| Frozen case | Original gross USD | Original explicit costs USD | Original net USD / outcome |
|---|---:|---:|---|
| #723 signed marks example | −6,630 | 88 | −6,718; provisional accounting |
| #812 seasonal reversal | −3,000 | 108 | −3,108 |
| #812 mismatched contract sizes | 2,000 | 124 | 1,876 |
| #812 signed/zero marks | 2,000 | 108 | 1,892 |
| #812 roll-liquidity block | No completed strategy result | Known through block 38 | Null completed P&L; NEAR −1 and FAR +1 remain open |

All nine native records and all segment configurations, exact rational amounts and recorded log-carry availability are preserved. The negative-price example's log carry remains unavailable with `NONPOSITIVE_FUTURES_PRICE`; no shift, new logarithm, mark repricing or synthetic liquidation is introduced. Date controls do not replace the original March 6 roll, March 7 exit, `completed` outcome or 1,876 USD net with the proposed date's state.

Original #812 mechanics outcome remains **passed**, shared projection **not_admitted**, full empirical GF-M63 **not_run**. Original held-out descriptive results, losses, 12× development spread-instability observation and all receipts stay byte-identical. This diagnostic does not change investment-utility conclusions.

## Actual local checks

Use Node 24.22.3 and frozen workspace dependencies. From `platform/apps/web`:

```sh
node scripts/build-calendar-contracts.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/calendar-contracts.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
node --import ./scripts/ts-extension-hook.mjs scripts/record-calendar-contracts.mjs
npm run build:pages
```

Focused reader **16/16**, normal web **373/373**, typecheck and production build passed. Lint passed with one existing unused `dashes` warning in `state-contrast-browser-check.mjs`, outside this patch. Recorder retained complete expected/observed results for **9/9** precommitted controls and nine native records; producer calls **0**, holdout scores **0**. Exact currency fractions never pass through JavaScript Number.

Connected Chrome exercised a local **production** Next.js build, not a development-server surrogate, at 1440/1024/390. **117/117** assertions in **30** observations passed, no horizontal overflow or console errors. Success/recovery checks include native missing terms, supplemental physical/cash terms, aged → refreshed records, outside-window roll, invalid ISO date → corrected source, future-publication hiding, unknown terms, signed/nonpositive marks and blocked residual positions. Enter submits; Tab from the last input reaches Submit; invalid/recovered result headings receive focus. Evaluation index → route keyboard navigation succeeded; the URL-wait wrapper briefly timed out, and the subsequent fresh DOM verified the completed navigation without another click.

Retained outputs: `results/gfm63-contract-reader/reader-observations.json`, `browser-observations.json`, desktop/tablet/phone JPEGs. Browser observation SHA identifies the exact tested application; later evidence-only commits do not change it. `npm run build:pages` passed: OpenNext 1.20.19, Next 15.5.29 and locked Wrangler 4.171.0 packaged 223 assets; offline dry-run exited successfully (7,432.02 KiB worker, 1,621.54 KiB gzip). No deployment was performed by this command. Hosted CI/preview status is reported on the PR using the exact pushed head, not assumed from local results.

## Remaining issue gates

This slice improves truthful shared-UI presentation and meaningful reader tests. It does not complete the original authorized-run, durable shared-envelope or empirical acceptance criteria. Genuine instrument-master settlement/freshness/session/delivery metadata and reviewed approved-window authority are absent. Source rights and market/exchange/broker policies require their owners. Permitted point-in-time historical data and the registered complete GF-M63 experiment remain required for empirical outcomes. Options-calendar pricing remains a separate supported-model gate. No live exchange connectivity, order placement or FZKML work was added. Keep #175 open with `Refs #175`.
