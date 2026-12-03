# Recorded financial validation

Open **Recorded financial validation** from Evaluation. It shows frozen reference results for exact cash flow and venture portfolios. The case view keeps the information cutoff, criteria, observed and expected values, units, denominator, cost basis, and limitations. The numerical results are separate from the unexecuted model experiment, proof and privacy checks.

The projection came from running Session 02’s `platform/evaluation/owner_references.py` at `53fe1fe870323a172b6d1e00479d63f8dc7997a5` in a clean detached checkout. It keeps the source revision, source-tree SHA-256, input fixture SHA-256, protocol digest and original receipt SHA-256. The large duplicate expected and actual full cash-artifact objects are represented by the owner’s exact-match flag. All other projected values are copied without financial recalculation. The owner producer’s three tests passed. The receipt contains 15 cash and three portfolio cases, including two observations for the portfolio position-units criterion.

The production build, lint, typecheck and 25 web tests passed. Chrome at 1440, 768 and 390 CSS pixels checked both studies, exact large cash amounts, rational portfolio figures, source links, unknown case recovery and keyboard navigation. Chrome for Testing confirmed native 200% zoom with keyboard focus in the case view. Human screen-reader coverage was not exercised.

With the production web preview running, use `node scripts/owner-evaluation-browser-check.mjs` from `platform/apps/web`. Use `scripts/project-owner-references.mjs` to regenerate the projection from the owner output. Authorized experiment reads, real model-specific evaluation, and publishable results still require the owning services.
