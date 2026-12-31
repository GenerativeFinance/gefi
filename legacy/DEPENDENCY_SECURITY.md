# Archived dependency maintenance

Reviewed on 2026-12-01 and updated on 2026-12-10 and 2026-12-31 for the
minimatch, glob and ws overrides. This directory remains archived reference code. Security
maintenance used `npm install --package-lock-only --ignore-scripts` and
`npm audit --package-lock-only --ignore-scripts`; it did not install the archived
application, execute its workflows, connect a wallet, or deploy it.

## Changes and compatibility

- Refresh supported dependency ranges and pair Zod 4 with current drizzle-orm,
  drizzle-zod, and React Hook Form resolvers. Route validation reads `error.issues`
  while preserving the existing `errors` response field.
- Upgrade Puppeteer to 25.19 and require Node >=22.12. The report worker uses
  Puppeteer's managed browser instead of a hardcoded Chromium 125 store path.
  PDF bytes are converted to a Buffer for the existing storage interface.
  The service waits for `load` and then network idle, matching the current
  `setContent` API. See [Puppeteer configuration](https://pptr.dev/guides/configuration)
  and [release notes](https://pptr.dev/CHANGELOG).
- Remove unused direct dependencies `@google-cloud/storage`, `openai`, and
  `zod-validation-error`. Remove the unused Web3 object map/getter and direct
  `web3` dependency; every existing server operation already uses ethers.
- Upgrade the Vite, Drizzle, Jest, and related development dependencies. Retain
  same-major security floors for older semver, ws, selector-parser, bn.js, and qs
  transitive dependencies.

The following overrides require explicit compatibility review when their parent
packages change:

| Parent | Replacement | Reason and validation |
| --- | --- | --- |
| `@esbuild-kit/core-utils` | `esbuild@0.25.12` | Removes the vulnerable development server version. Isolated synchronous and asynchronous TypeScript transformation tests pass. The final lock actually deduplicates this dependency to 0.25.12. |
| `test-exclude@7` | `glob@15.0.14`, `minimatch@11.0.25` | Removes vulnerable matcher implementations. On 2026-12-10 the pin moved from 11.0.5 to 11.0.12 for [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), and [GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75). With 11.0.5 and with 11.0.12, coverage inclusion, exclusion, dotfiles, outside-tree filtering, and synchronous and asynchronous glob calls produced identical results in isolation. On 2026-12-31 the pins moved to 15.0.14 and 11.0.25, the first releases outside every affected range; see the update below. |
| `ethers` 6 | `ws@8.23.4` | ethers 6.17.0, the latest ethers 6 release, pins `ws@8.21.0`, which [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) affects (<8.23.0). The override applies only beneath ethers. The `"."` entry keeps the direct `ethers` range. In an isolated loopback test, `WebSocketProvider` passed network detection, a JSON-RPC call, and a `newHeads` subscription through the overridden ws. On 2026-12-31 the pin moved to 8.23.4 for [GHSA-8862-65x6-997w](https://github.com/advisories/GHSA-8862-65x6-997w) and [GHSA-25qv-j4h4-x525](https://github.com/advisories/GHSA-25qv-j4h4-x525), both high. |
| Jest 30 reporters, config, and runtime | `glob@15.0.14` | Uses the same supported glob APIs exercised above, including abort signals. Both published glob entry points were inspected: their bundled minimatch source matches patched 11.0.5. A metadata-only minimatch override under glob 13 would leave vulnerable bundled code. A recheck on 2026-12-10 found that glob 14.0.7's published `dist` entry points import `minimatch` rather than bundling it. In this lock they resolve the hoisted `minimatch@11.0.10`, which was outside every affected range on that date. On 2026-12-31 the pin moved to 15.0.14, and the hoisted `minimatch` to 11.0.31. |

## Update of 2026-12-31

The overrides pinned versions that later advisories cover, so Dependabot could not
update `glob` and `npm audit` reported 20 affected packages (2 high, 18 moderate).
With the new pins it reports none.

The old and the new pins were installed next to each other in an isolated project with
jest 30.5.2, test-exclude 7.0.2 and ethers 6.17.0. These gave identical results:
four include and exclude configurations of test-exclude, synchronous and asynchronous;
three glob patterns, with dotfiles and braces; an aborted glob call; a Jest run with
coverage; and `WebSocketProvider` over loopback with network detection, a block number
and a new-block subscription. The archived application itself was not installed or run.

## WalletConnect migration

The archived payment UI remains disabled. The v1 provider,
its provider engine, the request alias and the old query-string override have
been removed. There is no patched elliptic 6.x release for
[GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84).
The application no longer resolves elliptic through any package.

The archived helper retains browser-injected wallet support and disables
cached provider selection. Mobile QR pairing is retired with v1. Any future
mobile provider needs independent review of its dependencies, license,
session cancellation, and project configuration before enabling payments.

Run `npm audit --package-lock-only --ignore-scripts` in this directory.
Run `node compat/walletconnect-query-string/test-isolated.mjs` to check that
the v1 chain stays absent from the application and separately verify the
historical URI adapter in its isolated fixture. The adapter is no longer
an application dependency.

## Verification limits

In addition to lockfile audits and manifest consistency, isolated checks covered
34 exported application schemas, valid/invalid wallet input, form resolver types
and behavior, bounded Zod collection rejection, Drizzle identifier escaping,
Puppeteer report API types, and the retained ethers service types. No browser was
downloaded or launched. These checks do not establish that the archived application
as a whole builds or runs; its full application and external integrations were
not executed.
