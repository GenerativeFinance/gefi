# Public page identities · 2026-12-07

Refs #328. S03 metadata slice only; no issue completion claimed.

## Revisions and scope

Parent PR #637 head `8830bf9f95b049ebe6ccb6d0923b255082572d58`, based on main `ccc31199f18ca2ee082fa358313da08e152212c2`. Tested implementation `3610d04807f945f9c8004ee112efdf1b6ce5792d`. Evidence is a subsequent commit. Branch `codex/s03/328-public-metadata` targets the existing contact-policy branch to preserve that work once; retarget after its merge.

Main and the earlier public preview had no canonical or og:url. All 12 existing public page families now preserve their titles/descriptions and publish canonical and Open Graph page identities on `https://gefi.io`. The Cloudflare project's apex and www domains both reported active, with active verification; read-only result retained here. This does not change DNS, deployment routing or redirects. The helper accepts only canonical pathnames, rejects hosts/query/fragment/traversal data, and does not consume a request host. No images, commercial facts or performance assertions are invented.

The dynamic catalogue uses its resolved inventory slug, preserving alias redirects and unknown-model 404s. No private workspace metadata is added. Contact policy facts remain unconfirmed as in the parent. The independent percentage/CSS repair is PR #636, not duplicated in this patch.

## Actual commands and results

Node 24.22.3, pnpm 10.33.3, Next 15.5.29. From platform:

- `CI=true pnpm install --frozen-lockfile`: pass. Initial invocation from repository root failed because the lockfile is in platform; rerun in the correct directory succeeded.
- `pnpm --filter @gefi/web test`: 236 passed, zero failed/skipped; 231 existing plus five metadata tests. The catalogue test exercises every existing entry/alias; this is not 236 model evaluations.
- `pnpm --filter @gefi/web build`: pass, including TypeScript validity and framework lint, 146 static pages. Initial sandbox execution could not fetch existing Google Fonts; authorized network execution succeeded without code changes.
- From apps/web, `pnpm exec eslint 'src/app/(public)/**/page.tsx' 'src/app/(public)/page.tsx' src/lib/site/public-metadata.ts`: pass, empty lint log.
- `git diff --check`: pass.

## Normal Chrome observations

Production build served in explicit demo mode on `http://127.0.0.1:4236`. No headless browser, external form submission or owner API used.

`local-metadata.json`: 12 source-defined public template families at each measured width 1440/1024/390/320, 48 observations. All have matching production canonical/Open Graph identities, unchanged title/description pairs, a visible h1 and no document overflow. Contact's `?topic=access` stays out of both identities. Next serializes root og:url without a trailing slash; URL-normalized identity equals the root canonical. The initial byte-string assertion rejected that equivalent serialization; the corrected probe compares URLs, not a product correction.

`local-alias.json`: startup-runway-tracker redirects to cash-flow-runway; both metadata identities name the resolved model.

`local-recovery.json`: at all four widths, an unknown model remains 404/noindex with no fabricated canonical. Landing recovery retains keyboard Skip to content focus on main. At 390/320, Menu → Close → Escape restores Menu focus.

`local-navigation.json`: keyboard landing → Demo workspace → Leave the demo for the public site, at all four widths. Home has no public canonical; the returned landing restores its own canonical/title/og:url. This checks identity boundaries. The separate workspace/public CSS correction is tested in #636, not claimed here.

Screenshots retain landing and legal views at each width. Metadata DOM values, not a screenshot, are the authoritative metadata observations. Hosted exact-revision readback remains a publication gate until a Pages deployment exists; this packet does not label localhost as a preview.

Remaining #328 criteria include owner-confirmed policy/commercial terms, the broader template/portfolio/trust paths and integration of sibling candidates. This partial patch does not close #328 or certify the wider public site.
