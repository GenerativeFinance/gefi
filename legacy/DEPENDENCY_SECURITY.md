# Archived dependency maintenance

Reviewed on 2026-12-01. This directory remains archived reference code. Security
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
| `test-exclude@7` | `glob@14.0.7`, `minimatch@11.0.5` | Removes vulnerable matcher implementations. Coverage inclusion, exclusion, dotfiles, outside-tree filtering, and synchronous/asynchronous glob calls pass in isolation. |
| Jest 30 reporters, config, and runtime | `glob@14.0.7` | Uses the same supported glob APIs exercised above, including abort signals. Both published glob entry points were inspected: their bundled minimatch source matches patched 11.0.5. A metadata-only minimatch override under glob 13 would leave vulnerable bundled code. |
| `web3-provider-engine@16.0.1` | `request` aliased to `@cypress/request@4.0.1` | Uses the maintained request fork, fixing the original request SSRF advisory and replacing its old cookie/UUID chain. The actual upstream RPC source passed Unicode JSON POST, result, and error callback tests against a loopback fixture. Browser bundles still use upstream `xhr` and exclude `request` through the existing browser map. |

The request alias replaces the implementation; it does not change the name of
the old vulnerable package to conceal it. See the
[request advisory and patched fork versions](https://github.com/advisories/GHSA-p8p7-x288-28g6).

## Remaining WalletConnect v1 findings

The archived client still imports `@walletconnect/web3-provider` in
`client/src/lib/web3.ts`. These findings remain open:

| Package in the lock | Advisory | Affected versions | Status |
| --- | --- | --- | --- |
| `decode-uri-component@0.2.2` | [GHSA-vcc3-ghjq-m6fr](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr): exponential decoding of malformed percent-encoded input | <=0.4.2 | Patched in 0.5.0; see the additional advisory below and the integration blocker. |
| `decode-uri-component@0.2.2` | [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f): quadratic replacement of percent-encoded runs | <=0.5.0 | Patched in 0.5.1; integration blocker below. |
| `elliptic@6.6.1` | [GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84): risky ECDSA implementation | <=6.6.1 | No patched release is listed. Incorrect nonce byte-length calculation can truncate the nonce and produce faulty signatures, with potential secret key exposure under the advisory's stated conditions. |

The decoder comes from `@walletconnect/utils@1.8.0` through
`query-string@6.13.5`. Its CommonJS caller requires a callable decoder. Patched
decoder 0.5.1 provides an ESM default export instead. Updating query-string to
9.5.1 or 10.0.0 also changes the export contract: WalletConnect uses namespace
`.parse` and `.stringify`, while those releases expose a default object. An
isolated test of the untouched WalletConnect CommonJS URL helpers with
query-string 10 reproduces TypeErrors for both methods. Bundling WalletConnect's
actual browser entry likewise reports those named exports as undefined.
Overriding those packages alone would break wallet URI handling.

Elliptic is retained through the old Ethereum cryptography/provider-engine stack.
Completing these fixes requires a tested migration of the archived WalletConnect
integration to a maintained provider and its configuration, rather than replacing
cryptographic implementations through unverified transitive overrides.

As of this review, `npm audit` reports 13 vulnerable dependency nodes inherited
from these three source advisories (9 high, 4 low nodes). Two of the 161 captured
legacy Dependabot alerts remain represented: #475 and #254. The newer quadratic
decoder advisory was not present in that captured alert list. The other 159
captured alerts no longer match vulnerable versions in the resulting graph;
GitHub closure still depends on merging and rescanning the default branch.

## Verification limits

In addition to lockfile audits and manifest consistency, isolated checks covered
34 exported application schemas, valid/invalid wallet input, form resolver types
and behavior, bounded Zod collection rejection, Drizzle identifier escaping,
Puppeteer report API types, and the retained ethers service types. No browser was
downloaded or launched. These checks do not establish that the archived application
as a whole builds or runs; its full application and external integrations were
not executed.
