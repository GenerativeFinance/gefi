# PR #212 merge-resolution validation

Date: 1 December 2026. Merge inputs: PR head `7a5641d6c9829cd2859b998f13d805c9baaeb3c1` and main `1d24c7c4984c12434f51b5373958fff15a27c764`.
Validation ran on their resolved working tree before the merge commit (audit
metadata intentionally records `dirty: true`). Final merge commit is identified
in the PR update. Lockfile SHA-256: `c7b58feca9195b2d30f67c2227a42a92dc10352b3708d91ce7d36031abd154f4`.
Toolchain: Node 24.22.3 / pnpm 10.33.3, macOS arm64.

Retained main's Zod 4.6.7, Drizzle ORM 0.45.4, Vite 7.3.8, PostCSS 8.5.34
and esbuild override, plus the merged service-contract code. Preserved this PR's
advisory gates, compatibility tests, database integration target, and additional
source-map/shell-quote floors. The regenerated lockfile differs from main only
by those two floors and the database test's Node type dependency.

Results:

- PASS: pinned frozen install; production and all-dependency advisory gates both
  report zero findings, no active dispositions. Raw JSON, stderr and provenance
  are retained here. Previous two moderate dispositions remain historical and
  inactive, without waiving findings if they recur.
- Initial workspace typecheck failed because the newly merged shared contracts
  use BigInt literals while the web target was ES2017. Changed only the web
  compiler target to ES2020 and cleared its ignored generated tsbuildinfo cache;
  the fresh typecheck passed. Retained the failure log.
- PASS: all eight leaf workspace typechecks; 164 actual unit/compatibility tests,
  including the service-contract vectors. One existing API test remains skipped;
  echo-only scripts are not counted.
- PASS: five audit-policy regressions and two native sharp regressions.
- PASS: production Next/API build and two live production web/image checks.
- Live PostgreSQL integration was not rerun for this conflict-only resolution;
  earlier evidence remains separate, and the PR CI retains the PostgreSQL gate.
  Python/Rust conformance and Linux/native-target checks were not rerun locally.

See `compatibility-passed.log`, `build-production-passed.log`,
`typecheck-before-es2020.log`, and the two audit/summary pairs. Raw historical
logs preserve their original whitespace; no audit evidence was rewritten.
