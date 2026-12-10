# Archived dependency maintenance

Reviewed on 2026-12-01 and updated on 2026-12-10 for the minimatch and ws
overrides. This directory remains archived reference code. Security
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
| `test-exclude@7` | `glob@14.0.7`, `minimatch@11.0.12` | Removes vulnerable matcher implementations. On 2026-12-10 the pin moved from 11.0.5 to 11.0.12 for [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), and [GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75). With 11.0.5 and with 11.0.12, coverage inclusion, exclusion, dotfiles, outside-tree filtering, and synchronous and asynchronous glob calls produced identical results in isolation. |
| `ethers` 6 | `ws@8.23.2` | ethers 6.17.0, the latest ethers 6 release, pins `ws@8.21.0`, which [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) affects (<8.23.0). The override applies only beneath ethers. The `"."` entry keeps the direct `ethers` range. The WalletConnect `ws@7` and provider-engine `ws@5` paths are unchanged. In an isolated loopback test, `WebSocketProvider` passed network detection, a JSON-RPC call, and a `newHeads` subscription through the overridden ws. |
| Jest 30 reporters, config, and runtime | `glob@14.0.7` | Uses the same supported glob APIs exercised above, including abort signals. Both published glob entry points were inspected: their bundled minimatch source matches patched 11.0.5. A metadata-only minimatch override under glob 13 would leave vulnerable bundled code. A recheck on 2026-12-10 found that glob 14.0.7's published `dist` entry points import `minimatch` rather than bundling it. In this lock they resolve the hoisted `minimatch@11.0.10`, which is outside every affected range. |
| `web3-provider-engine@16.0.1` | `request` aliased to `@cypress/request@4.0.1` | Uses the maintained request fork, fixing the original request SSRF advisory and replacing its old cookie/UUID chain. The actual upstream RPC source passed Unicode JSON POST, result, and error callback tests against a loopback fixture. Browser bundles still use upstream `xhr` and exclude `request` through the existing browser map. |
| `@walletconnect/utils@1.8.0` using `query-string@6.13.5` | Local namespace adapter over `query-string@9.5.1` and `decode-uri-component@0.5.1` | Preserves the CommonJS and browser named `parse`/`stringify` contract while delegating all parsing to maintained upstream code. The real registry packages, names, versions, and integrity hashes remain in the lockfile. |

The request alias replaces the implementation; it does not change the name of
the old vulnerable package to conceal it. See the
[request advisory and patched fork versions](https://github.com/advisories/GHSA-p8p7-x288-28g6).

## WalletConnect URI compatibility

The old WalletConnect URL helpers consume namespace `.parse` and `.stringify`
functions. Current query-string releases expose a default object. A direct
transitive upgrade breaks those helpers in both CommonJS and browser builds.
The package in `compat/walletconnect-query-string` provides only these export
bindings. It contains no decoder or cryptographic implementation.

Its `query-string-modern` dependency is an npm alias for the unmodified upstream
`query-string@9.5.1`, which uses patched `decode-uri-component@0.5.1` in the lock.
This fixes both [exponential decoding](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr)
and [quadratic replacement](https://github.com/advisories/GHSA-qr28-fpjm-wq7f)
advisories. The alternate dependency key prevents the WalletConnect override
from resolving the adapter's own dependency back to itself.

The root local-file dependency and `install-links=true` make npm package and
install the adapter with its dependencies. The parent override references that
root dependency and applies only to WalletConnect's original query-string
version. This was verified with clean installs using npm 10.9.0 and npm 11.

Version 9.5.1 preserves the tested malformed UTF-8 behavior of the old caller:
for example `%C3%28` becomes `%C3(` and `%E0%A4%A` stays unchanged. Query-string
10 would replace invalid bytes with U+FFFD and add newer browser requirements.
The selected release preserves these outputs while its upstream patched decoder
handles long malformed input without the old excessive processing time.

Run the focused regression suite with:

```sh
node compat/walletconnect-query-string/test-isolated.mjs
```

The runner copies only this adapter and its frozen test fixture to a temporary
directory, runs `npm ci --ignore-scripts`, requires a clean fixture audit, and
executes four tests. They cover actual WalletConnect CommonJS helpers, the actual
browser entry at the Vite 6 browser target, registry dependency provenance,
malformed UTF-8 and special object keys, and a 224 KB malformed-input case with
a separate process deadline. The runner verifies the fixture lock is unchanged
and checks the archive's actual manifest, override, npm configuration, and lock
entries against that fixture. It cleans up the temporary installation and never
installs the archived app.

## Remaining WalletConnect v1 finding

The archived client still imports `@walletconnect/web3-provider` in
`client/src/lib/web3.ts`. This finding remains open:

| Package in the lock | Advisory | Affected versions | Status |
| --- | --- | --- | --- |
| `elliptic@6.6.1` | [GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84): risky ECDSA implementation | <=6.6.1 | No patched release is listed. Incorrect nonce byte-length calculation can truncate the nonce and produce faulty signatures, with potential secret key exposure under the advisory's stated conditions. |

Elliptic is retained through the old Ethereum cryptography/provider-engine stack.
Completing this fix requires a tested migration of the archived WalletConnect
integration to a maintained provider and its configuration, rather than replacing
cryptographic implementations through unverified transitive overrides.

As of this review, `npm audit` reports four low-severity dependency nodes inherited
from this one source advisory. One of the 161 captured legacy Dependabot alerts
remains represented: #254. The other 160 captured alerts no longer match
vulnerable versions in the resulting graph;
GitHub closure still depends on merging and rescanning the default branch.

## Verification limits

In addition to lockfile audits and manifest consistency, isolated checks covered
34 exported application schemas, valid/invalid wallet input, form resolver types
and behavior, bounded Zod collection rejection, Drizzle identifier escaping,
Puppeteer report API types, and the retained ethers service types. No browser was
downloaded or launched. These checks do not establish that the archived application
as a whole builds or runs; its full application and external integrations were
not executed.
