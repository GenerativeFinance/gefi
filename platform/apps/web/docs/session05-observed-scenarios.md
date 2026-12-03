# Recorded cash scenario comparison

Open **Compare recorded cash scenarios** from Scenario Studio or Evaluation. Choose two recorded cases and one TypeScript or Python observation lane. The view uses Session 03’s `cash-flow-observed.json` report and renders its inputs, UTC period boundaries, exact monetary strings and recorded runway or crossing states. It computes only the displayed differences between matching closing amounts. Different currencies, precision, horizons, boundaries or numerical methods disable period deltas.

The downloadable JSON keeps the selected source, revision, runtime, input objects and recorded outcomes. These are deterministic numerical-conformance fixtures. The experiment is `not_run`. The export is local fixture evidence and conveys no tenant authorization or approval.

The production build, lint, typecheck and 26 web tests passed. Playwright in Chrome checked 1440, 768 and 390 CSS pixels, keyboard focus and activation, unknown-case recovery, incompatible horizons, exact integers beyond JavaScript’s safe range and unbounded static runway. The test read the actual TypeScript and Python downloads and matched the records and identities to the owner artifact. Chrome for Testing confirmed native 200% zoom at 720 CSS pixels and keyboard focus on the period table. Human screen-reader coverage was not exercised.

With the built application listening on port 3000, run `node scripts/observed-scenarios-browser-check.mjs` from `platform/apps/web`.
