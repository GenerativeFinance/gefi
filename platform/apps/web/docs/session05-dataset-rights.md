# Local dataset rights preview

Open **Check dataset rights** from Data. Choose the bundled synthetic example or a local JSON object containing `dataset`, `snapshot`, and `snapshotPolicy`. Optional `suppliedPolicy` can describe a newer policy, and `parentSnapshot` can support a correction. The examples contain metadata and commitments. The browser keeps the file on-device and checks the shared schema, dataset/provider/project relationships, policy and snapshot digests, and any supplied parent.

Use the UTC date field to preview the submitted terms for training, evaluation, derived artifacts, synthetic release, redistribution and raw-record disclosure. The preview distinguishes unavailable snapshots, inactive terms, provider-local raw records, and quality limits. It shows the supplied artifact action after revocation or expiry. Current provider terms, workspace permissions, local boundary enforcement and release require the owning service.

The production build, lint, typecheck and 25 web tests passed. Chrome at 1440, 768 and 390 CSS pixels verified the policy/version display, correction, long name, distinct use outcomes, retention, revoked terms, wrong scope, older policy, keyboard navigation and recovery. The browser made no control API calls. Chrome for Testing checked focus and reflow at native 200% zoom. Human screen-reader coverage was not exercised.

Run `node scripts/dataset-rights-browser-check.mjs` from `platform/apps/web` with the production preview running. The synthetic example, shaped using Session 02’s contract, is in `src/lib/m8/dataset-rights-example.json`.
