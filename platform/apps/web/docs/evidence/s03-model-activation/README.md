# Project activation: actual browser evidence

Refs #82, #113. This finishes the recovered activation **presentation** slice; it does not claim a new runway execution interface or close either whole issue.

## Sources and runtime

- Recovered author commit `9a86e3890c05ebbce473cdd1587b15373da0554c` from `claude/funny-newton-t52uhs-activation-ui`, preserving its panel, adapter, tests and fixture harness. Cherry-pick `6b0e9337` resolves main's selection-clearing changes; merge `3d4375cf` retains #444's reviewed edits and response guards.
- Actual browser candidate: production web **`e0eab20d502d94906d5c50d7fe3289bdd50d6e82`**, served with Next 15.5.29 `next start` on 3227. Same-origin fixture proxy on 3228, exact S01 API **`7ef2e09a479004f6dc97772e95758765c9eaa593`** (#522) on 4517, PostgreSQL **17.12**, Python **3.12.16**, Node **24.22.3**, pnpm **10.33.3**.
- Fixture bearer verifier only; no provisioned browser login or production deployment. Actual API responses drive the UI. No browser route interception, invented authority or replacement service was used.
- The existing #489 was inspected and left as the separate durable read-only registry PR. This branch is stacked on #444 because both activation and cash selection share that page; it does not duplicate #489's implementation.

## Setup and provenance

The author's existing `model-activation-browser-check.mjs` fixture setup was extracted and run without its Playwright section against the already running real API. It completed adoption, version admission and activation. Browser operations were then performed through the connected Chrome tool, not shell Playwright. Scoped grant changes and experiment-state arrangements below are fixture/operator setup, not user UI actions.

The **pinned**, not hosted, `ci/fixtures/gfm-admission-GF-M38.json` bundle was adopted through the actual admission-bundle API. Bundle SHA-256: `3b8a0cc17fde58bfcbad9cdadc20cc495e7f614a1f67b7470bac12d6f8c7b810`.

- Version: `runway-1_0_0`, producer `runway-1.0.0`, engine `gefi_quant-runway`.
- Project-local manifest: `a97f40c8bf68693be142a665d3f5814e22dabbfee99295097823bce349cd3f6b`.
- Original study attempt/result: `GF-M38-attempt-1` / `GF-M38-result-1`.
- Report receipt: `GF-M38-receipt-1`, 7,360 bytes, SHA-256 `686ba9dd94cbdbaf00b8a23f69b7e8236eda8d8c559b93e15d7a493dd38358f3`.
- First activation: `46a30789-9f1b-4067-8606-b2e56947a6ee`.

This is presentation of retained study evidence accepted by S05. No new financial model experiment was executed for this UI check.

## Normal UI checks at `/reviews/cash`

1. Selected `portfolio` and the actual returned `runway-1_0_0` version. The page displayed **Available · deterministic** from the current owner response, all 12 recorded metrics with units and denominators, original result/attempt/receipt, permitted use and limitations. It showed `unsupported · not_run` for proof and explicitly separated activation from execution and from the distinct exact-cash contract. [Owner response](available-owner.json), [browser DOM](available-browser.txt).
2. Enter on **Exact activation and source identities** opened full engine/source/environment/manifest/evidence/criteria identities. Hashes are not silently truncated; the specialist identity section starts closed. The version response adapter was also run directly on the actual owner body and parsed `runway-1_0_0`, active, 12 metrics.
3. Removed the fixture read-only member's project grant. The actual version GET returned **404 `not_found`**. With that fixture identity, the normal UI showed **No authorized cash project**, no version selector and no activation/evidence values. Restored its original grant in fixture setup. [Unauthorized DOM](unauthorized-browser.txt).
4. Revoked the first activation using S01's actual `POST .../activations/{activationId}/revocations` interface. Reopened as the owner through the UI. It displayed **Revoked · deterministic**, exact reason/date and retained original evidence; no Available claim. [Revocation response](revocation-response.json), [owner view](revoked-owner.json), [browser DOM](revoked-browser.txt).
5. Created another activation through that same actual activation API, then arranged a later **registered failed fixture observation** using the author's accepted run/evidence repositories. The deliberately supplied 23-of-24 metric is a state-test fixture, **not a newly executed failing producer study**. The API and UI reported `superseded_by_later_attempt` / **Unavailable · deterministic**, retained the original passed evidence for inspection and did not show Available. [Arrangement classification](supersession-arrangement.json), [owner view](superseded-owner.json), [browser DOM](superseded-browser.txt). Actual scoped evidence GETs separately returned original `GF-M38-result-1` as passed and `S03-GF-M38-attempt-2-result` as failed; both bodies are retained here.

## Responsive, keyboard and code checks

- Available and revoked states were checked at **1440×900, 1024×900, 390×900**. Document scroll width equals client width throughout. IDs, metric populations, proof limits and source identities wrap. See [layout metrics](layout-metrics.json) and `available-*.jpg` / `revoked-*.jpg`. Unauthorized and superseded phone screenshots are also retained.
- Keyboard Enter opened the identity disclosure. The stacked cash journey's run/form/recovery/inspector keyboard evidence is preserved separately; it is not relabelled as a fresh activation execution.
- `pnpm --filter @gefi/web test`: **76 passed**, zero failures/skips.
- `GEFI_MODE=demo pnpm --filter @gefi/web build`: **passed**, including TypeScript and build lint. Scoped ESLint passed. Detector returned `[]`.
- Unit checks cover null vs zero metrics, interval/population validity, input immutability and refusing another version/definition/capability's evidence.
- The original harness left its separately created PostgreSQL repository open, which can keep the process alive after browser completion/failure. It now closes that repository and bounds browser waits. The revised standalone Playwright harness was **not executed** in this session; the complete four-state UI evidence above is from connected Chrome. Do not claim that harness passed.

## Remaining acceptance gates

- #444 is the parent UI PR; #522 supplies reviewer reads in the exact supported API used here. Neither dependency is silently merged by this work.
- The exact-head Pages preview and its landing-to-dashboard navigation remain hosted verification gates after publication. Local production checks are separate.
- S05's #113 execution seam remains: a project-scoped `plan_runway` run adapter accepting hiring/funding/staleness inputs and returning durable attempts/receipts. `cashflow-1-0-0` is not that runway workload. The panel states this plainly and offers no fabricated Run action.
- #82 still includes broader durable mutation/history and real identity integration. #489 remains its existing read-only registry surface. No issue closure or certification is claimed from this presentation slice.
