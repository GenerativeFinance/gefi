# Dependency remediation — 2026-12-01

## Status and baseline

The maintained JavaScript workspaces, root tooling, and both Ruby dependency sets now return **zero audit findings**. This report covers the dependency alerts in the [GeFi Dependabot dashboard](https://github.com/GenerativeFinance/gefi/security/dependabot). The archived application retains **one low-severity source advisory affecting four dependency nodes**, with no patched upstream release. The three GitHub Actions workflows and the external **Cloudflare Workers Builds check passed** for the maintained and initial archive remediation commit. The final wallet adapter is covered separately below.

- Pull request: [#209](https://github.com/GenerativeFinance/gefi/pull/209).
- Baseline main commit: [`84f437f82a0e183519dc1dee4d695db40ce4cd3d`](https://github.com/GenerativeFinance/gefi/commit/84f437f82a0e183519dc1dee4d695db40ce4cd3d).
- Initial dashboard inventory: **405 unique alerts — 33 critical, 136 high, 188 moderate, 48 low**. The [compact inventory](dependabot-inventory-2026-12-01.json) preserves each alert number, severity, package, manifest, and title.
- No alerts were dismissed, and no advisory ignore lists were added.

| Scope | Initial dashboard alerts | Refreshed audit result | Validation completed |
| --- | ---: | --- | --- |
| `platform/` | 54 | 0, all dependencies and production separately | Frozen install; typecheck; **16 tests**; production build; HTTP and image-processing checks; Drizzle schema generation |
| `infrastructure/cloudflare/` | 65 | 0 | Frozen install; 29 typecheck tasks; **414 tests passed, 1 existing skip**; dashboard build; three Worker deployment dry runs |
| `playground/` | 89 | 0 for JavaScript and Ruby | Frozen install; lint; typecheck; **121 tests**; standard data generators; Worker dry run; Jekyll build |
| Root npm and Ruby | 36 | 0 for npm and Ruby | Root lockfile verification; Wrangler deployment dry run; marketing-site Jekyll build |
| `legacy/` | 161 | 120 → **4 low-severity dependency nodes**, representing one source advisory; zero critical, high, or moderate findings | Isolated compatibility checks; **4 frozen-fixture regression tests**; archive not installed or run |
| **Total** | **405** | Maintained scopes clear; one low-severity archived source advisory remains | **551 maintained-workspace tests plus 4 wallet compatibility tests passed; 1 existing skip** |

Dashboard alerts and package-manager audit counts are different units: a dashboard alert belongs to a manifest, while audit output can include shared advisories and vulnerable dependency nodes. They must not be subtracted from one another to claim a number of closed alerts. The refreshed baseline Ruby scan found **23 findings**, compared with **21 root Ruby alerts** in the initial dashboard; its final scan found zero.

## Changes and security rationale

The [PR file changes](https://github.com/GenerativeFinance/gefi/pull/209/files) contain the exact manifests, lockfiles, compatibility edits, and focused tests.

- **Platform:** Next.js 15.5.29 and sharp 0.35.6; Zod 4.6.7; Drizzle ORM 0.45.4 and Kit 0.31.11; Hono 4.13.23 and its Node adapter 2.1.11; Vitest 4.1.12; Vite 7.3.8. Source changes adapt Zod records, and tests exercise validation, SQL escaping, and the real HTTP adapter. Parent-scoped overrides repair Next’s PostCSS and Drizzle Kit’s esbuild dependency chains. Representative advisories cover [Next image processing](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [Zod collection validation](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), and [Drizzle SQL identifiers](https://github.com/advisories/GHSA-gpj5-g38j-94v9).
- **Cloudflare and playground:** Refresh direct and transitive packages, including Vitest 4.1.12, patched Vite 6.4.6, Zod 4, and Wrangler 4.169.1. Cloudflare’s router migration and asynchronous dashboard stub changes are covered by the dashboard tests. These upgrades address, among other findings, [Vitest mock registration](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) and [Vite middleware execution](https://github.com/advisories/GHSA-9jrq-w75r-8gcw).
- **Root tooling and Ruby:** Upgrade Wrangler and refresh the Ruby lockfiles. The root lock now resolves addressable 2.10.0, concurrent-ruby 1.3.8, json 2.21.2, and nokogiri 1.19.7. The changes include fixes for [Addressable template processing](https://github.com/sporkmonger/addressable/security/advisories/GHSA-4w5q-wg7v-w6gp). Both Jekyll sites build successfully with Ruby 3.4.13, which includes the [November interpreter security fixes](https://www.ruby-lang.org/en/news/2026/11/18/multiple-vulnerabilities-in-regexp-and-string/).
- **Toolchain and prevention:** Local validation used Node 24.22.3, Ruby 3.4.13, pnpm 10.33.3 for the platform, and pnpm 10.26.1 for Cloudflare/playground. The new [dependency-security workflow](../../.github/workflows/dependency-security.yml) gates maintained JavaScript scopes and the root Ruby bundle at every severity, checks lockfile consistency, and retains raw JSON audit artifacts for 30 days. Archive findings are reported explicitly rather than dismissed. Workflow syntax passed actionlint.

## CI evidence

These runs passed for the maintained and initial archive remediation commit [`2cc22423a66443605cf70bbdae2b6a11c3770fd2`](https://github.com/GenerativeFinance/gefi/commit/2cc22423a66443605cf70bbdae2b6a11c3770fd2):

| Run | Result |
| --- | --- |
| [Dependency security — 46547878008](https://github.com/GenerativeFinance/gefi/actions/runs/46547878008) | All six jobs passed. The archived-inventory job is explicitly report-only; its green result does not mean zero archived advisories. Raw JSON is available in the audit artifacts. |
| [Cloudflare — 46547878087](https://github.com/GenerativeFinance/gefi/actions/runs/46547878087) | Verification passed; deployment was skipped. |
| [Playground — 46547878163](https://github.com/GenerativeFinance/gefi/actions/runs/46547878163) | CI passed, including the normal `tsx` generators and both builds. |
| [External Cloudflare Workers Builds check](https://dash.cloudflare.com/c016d64a9a4f4a2900fb3385bd08144f/workers/services/view/gefi/production/builds/8ed8d841-378d-44af-b85d-079681fd4868) | Passed after selecting the updated Ruby installer release. The nonproduction build installed Ruby 3.4.13, ran npm/Bundler/Jekyll, and uploaded a Worker version without deploying it to traffic. |

These links identify the earlier integration run. The [pull request checks](https://github.com/GenerativeFinance/gefi/pull/209/checks) and PR description record final-head validation. The earlier runs predate the wallet adapter; its separate frozen-fixture results are reported below.

### Cloudflare build-tool compatibility

Cloudflare initially failed before application dependency installation while trying to install Ruby 3.4.13. Removing the final newline from `.ruby-version` normalized version detection but did not solve the failure. The supported `ASDF_RUBY_BUILD_VERSION=v20261119` setting selected a newer installer definition; the full nonproduction build then passed. See [asdf-ruby's documented override](https://github.com/asdf-vm/asdf-ruby#troubleshooting), the [ruby-build release adding 3.4.13](https://github.com/rbenv/ruby-build/releases/tag/v20261119), and the [successful build](https://dash.cloudflare.com/c016d64a9a4f4a2900fb3385bd08144f/workers/services/view/gefi/production/builds/8ed8d841-378d-44af-b85d-079681fd4868).

The runtime remains Ruby 3.4.13. Cloudflare's default Ruby 3.4.11 lacks later interpreter security fixes and was not used as a fallback. The successful preview used `wrangler versions upload`; production traffic was not changed by that command.

The same single build-only installer setting is now configured on both the nonproduction branch trigger and the `main` branch trigger. Other build variables, commands, and branch filters were not changed. No production build or deployment was manually triggered; the existing main-branch integration can run normally after merge.

## Archived application — compatibility and remaining advisory

The regenerated archive lockfile reduces the full npm audit from **120 vulnerable dependency nodes** (4 critical, 79 high, 28 moderate, 9 low) to **4 low-severity nodes**, all inheriting one advisory:

| Remaining package and advisory | Dependency chain and blocker |
| --- | --- |
| `elliptic@6.6.1` — [GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84), low severity | WalletConnect 1 → `web3-provider-engine` 16.0.1 → legacy Ethereum utilities. The advisory lists no patched elliptic release. Completing remediation requires a tested migration to a maintained wallet provider and its configuration. |

This is initial alert [#254](https://github.com/GenerativeFinance/gefi/security/dependabot/254). The other **160 of 161** captured archive alerts no longer match vulnerable versions in the final dependency graph. That comparison is not a dashboard closure claim: GitHub must rescan the default branch after merge. No advisory was dismissed or added to an ignore list.

### Wallet URI decoder fix

The old CommonJS/browser namespace contract prevented a direct upgrade from `query-string` 6 and `decode-uri-component` 0.2.2. A small [local compatibility adapter](../../legacy/compat/walletconnect-query-string/) now exports the existing `parse` and `stringify` functions directly from upstream **query-string 9.5.1**, whose locked decoder is **0.5.1**. It implements no custom decoding or cryptography. The real upstream package names, registry URLs, versions, and integrity hashes remain visible in both lockfiles and audits.

The update fixes both [GHSA-vcc3-ghjq-m6fr](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr) and the newer [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f). Query-string 9.5.1 preserves the tested URI and malformed-input behavior while avoiding newer browser runtime constructs introduced in version 10.

The reproducible check is:

```sh
cd legacy
node compat/walletconnect-query-string/test-isolated.mjs
```

It verifies the actual archive manifest, scoped override, npm configuration, and lockfile before installing only a frozen isolated fixture in a temporary directory. Clean installs succeeded with npm 10 and 11. The fixture audit reports **zero findings**; its four tests cover actual WalletConnect CommonJS helpers, the actual browser entry bundled for the existing Vite 6 targets, upstream dependency provenance, and a 224 KB malformed input with a separate-process deadline. The fixture lock remains unchanged. The security workflow runs this check when the adapter, its npm configuration, or dependency manifests change.

### Other archived changes and limits

Archive changes include Zod/Drizzle/Puppeteer compatibility edits, removal of unused dependency chains, patched scoped tooling dependencies, and a tested `@cypress/request` alias for the old provider engine. The regenerated lock contains no old esbuild 0.18.20 node. Isolated checks cover 34 exported schemas, form validation, SQL escaping, glob/coverage behavior, TypeScript transformation, and the request callback/browser-bundle contract. See [archived dependency maintenance](../../legacy/DEPENDENCY_SECURITY.md) for exact overrides and limitations.

`legacy/node_modules` remains absent, and the archived application was not installed, run, or deployed, consistent with its [archive policy](../../legacy/README.md). The isolated checks establish the tested compatibility contracts, not end-to-end archived wallet connectivity.

## Validation limits and alert closure

Validation includes package-manager audits, builds, static checks, unit tests, focused security regressions, local HTTP checks, and deployment dry runs. It does not establish production behavior against live databases, wallet providers, payment services, or Cloudflare resources. No production deployment or database migration was performed. Platform test scripts that only print placeholder messages are excluded from the test counts.

Raw audit outputs are retained as CI artifacts rather than copied into the repository. The committed inventory records the initial dashboard state; it is not a post-merge closure report. After the final changes are merged, check Dependabot’s refreshed default-branch dependency graph and record the actual remaining alerts. Audit results describe the advisory databases available when each check ran.

