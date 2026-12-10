# Commodity-flow coverage explanation — Refs #118

The existing public `/explore/models/commodities-flow-nowcast#coverage` page
explains the ports, dates and source categories actually present in retained
GF-M05 evidence. A public nowcast remains unavailable. This is a reader-only
change: no new quantitative study, forecast scoring, source admission, producer,
quantity reader, API or activation operation.

## Evidence and scope

- Merged #731's synthetic GF-M05-MQ study uses fictional train/development/final
  ports and an oil cargo class. The retained final week starts span 2025-01-06
  through 2025-06-16 (2025-W02–W25). Simulated complete-target maturity dates
  2025-01-16 through 2025-06-26 are not provider receipts or decision cutoffs.
- Merged #826's source-vintage conformance probes use invented load/discharge
  ports, AIS/customs/receiver-roster identities and a restricted-satellite control.
  Their UTC decision cutoffs remain distinct from official-source edition dates.
  No licensed vessel feed or satellite imagery was exercised by those probes.
- NOAA's retained review is metadata-only: 2024 broadcasts, catalogue publication
  2025-02-25, dictionary update 2026-07-31. It reports U.S. coastal one-minute
  samples with Alaska excluded from that edition. It establishes no measured
  discharge population, verified discharge-port list or receiver uptime. Cargo
  is a type code, not a measured cargo amount.
- USDA's official inspection references are separate from fictional voyages and
  destination-port discharge. The historical week ending 2024-03-21 has editions
  2024-03-28/2024-04-04 and Pacific Northwest/Wheat, Mississippi Gulf/Corn and
  Mississippi Gulf/Wheat categories. Historical row receipt times are unknown.
  The separate capture concerns week ending 2026-11-26, edition 2026-12-03,
  captured 2026-12-06T10:27:15Z, with Pacific Northwest/Wheat and Mississippi
  Gulf/Soybeans. Categories stay attached to their own reporting period.

The model page links seven immutable repository records at #731 head
`6fa0c47724ce9fd8c89939b7d92f4a115f08b992` and #826 head
`afece1c7b997d0d60df6f30970e215c17c90454f`. These are both merged. The projection
builder checks each exact byte digest before copying descriptive fields into a
small web-local JSON file. Missing/substituted sources and stale projections
fail the normal collected tests. The build does not fetch external providers.
All seven link targets were independently read with `git show revision:path`
and matched to their displayed hashes; this verifies repository bytes, not live
provider freshness or rights. See [source identities](evidence/commodity-coverage-explanation-2026-12-09/source-links.json).

Open #910 head `5c8c6940df4f9fef88979d4476422077ab228ab5` owns the separate
observed/missing-volume numeric reader. Its source, filters, unit handling and
browser evidence remain unchanged. This page links that work without presenting
it as deployed or merged. The owner was notified that its older description of
#826 as unmerged is stale; no foreign branch was written.

## Reproduction and actual checks

Use Node 24.22.3 and repository-pinned pnpm 10.33.3. From the repository root:

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web exec eslint 'src/app/(public)/explore/models/[slug]/page.tsx' src/components/site/commodity-flow-coverage.tsx src/lib/site/commodity-coverage.test.mjs scripts/build-commodity-coverage.mjs scripts/commodity-coverage-browser-check.mjs
node platform/apps/web/scripts/build-commodity-coverage.mjs --check
GEFI_MODE=demo pnpm --dir platform/apps/web build
```

Production browser acceptance, from `platform/apps/web`, in two terminals:

```sh
GEFI_MODE=demo pnpm exec next start --hostname 127.0.0.1 --port 31118
WEB_TEST_URL=http://127.0.0.1:31118 WEB_TEST_EVIDENCE=/tmp/commodity-coverage-browser TEST_SOURCE_REVISION=$(git rev-parse HEAD) node scripts/commodity-coverage-browser-check.mjs
```

The exact application/build source `aac3cdc3f2789bc4bb41cb912492522372ff74fc`
passed **467/467 normal web tests** (5 new coverage checks, zero skips), typecheck,
focused ESLint and production build. Browser harness
`dec2bfd1211fb4f076486aab39374c05cd5a2297` adds only an awaited hash navigation;
application bytes are unchanged. Headless Chromium 159.0.8154.6 passed at
1440/1024/390: disabled Run, coverage link via Enter, exact source/categories
and dates, evidence disclosure via Enter, first-source Tab focus, all seven
hrefs/hashes, reload/Back/Forward, no document overflow and zero page errors.
Desktop/mobile screenshots were visually inspected. No quantity tables, upload
or eligibility controls occur in the new explanation.

The initial harness asserted the URL immediately after Enter and saw an empty
hash. Its failure log is retained; awaiting the asynchronous navigation fixed
the harness without changing the production page. Initial local startup also
refused absent `GEFI_MODE`, then succeeded with explicit demo configuration.
See [evidence index](evidence/commodity-coverage-explanation-2026-12-09/verification.json)
for logs, screenshot digests, exact revisions and limitations. No deployed Pages,
authenticated execution, screen-reader or cross-browser acceptance is claimed.

## Criterion and owner handoff

| Criterion | Observed result / remaining owner dependency |
| --- | --- |
| Understand covered ports, dates, source categories | Public model-specific explanation distinguishes fictional studies, metadata and official inspection references, linked to exact archived records. |
| Distinguish synthetic from observed evidence | Fictional ports/labels/cutoffs cannot be read as real-port coverage; official USDA inspection categories remain tied to period/edition. NOAA metadata is not relabeled as observations. |
| Inspect accepted evidence | Seven immutable links with checked SHA-256 bytes; preserved original protocols/attempts, no rescoring. |
| Numeric observed/missing-volume presentation | Remains #910's separate owned work; no quantity or estimate fields projected here. |
| Eligible point-in-time inputs | Source owner must supply permitted voyage/discharge/receiver data, historical receipt clocks, revisions, independent labels and use rights. No empirical sources were admitted in the archived #826 review. |
| Authorized execution and retained attempts | Runtime/API owners must bind admitted inputs, model version and authorized attempts to durable receipts/history. Public Run stays unavailable. |
| Empirical validation and CI | Synthetic results and conformance are not measured real-port forecast quality. Permitted point-in-time empirical replay and the separate price-impact model remain outstanding. New reader checks are collected by the unchanged normal web test command. |

#118 remains open. This PR uses `Refs #118` and makes no closure, production
source approval or live nowcast claim.
