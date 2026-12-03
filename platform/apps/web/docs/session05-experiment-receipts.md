# Local experiment receipt inspection

Open **Inspect experiment evidence** from Evidence. The shared synthetic example uses Session 02’s published unexecuted experiment and run manifest. To inspect local evidence, select JSON with `manifest`, `plan`, `result`, `attempt` (null before execution) and `receipts`. Two records can be loaded side by side.

The browser uses the shared manifest, experiment, attempt and output receipt schemas. It checks the manifest hash; binds project, model/version, configuration, criteria and data versions; and checks referenced artifact receipt identities. It preserves failed and missing metrics, denominators, expanded intervals, and separate computation/proof/privacy/review state. Comparisons require the same recorded project, model definition, experiment, criteria and numerical semantics, with matching units for shared metrics. Changed configuration and data remain visible. Bytes, current access and publication require the owning services.

The production build, lint, typecheck and 25 web tests passed. Chrome at 1440, 768 and 390 CSS pixels checked the unexecuted owner example, compatible passing and failed records, exact units/intervals, changed inputs, wrong-project and substituted-artifact denial, rejection of a contradictory pass, retry and keyboard focus. Chrome for Testing checked native 200% zoom. The two completed comparison records are synthetic shared-contract fixtures. No API request or human screen-reader exercise occurred.

Run `node scripts/experiment-receipt-browser-check.mjs` from `platform/apps/web` with the production preview running.
