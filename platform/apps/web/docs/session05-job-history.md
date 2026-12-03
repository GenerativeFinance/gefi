# Job history preview

Open **Job history preview** from Deployments. The read-only presentation uses the shared `JobState` type from the published Session 01 stack. Its synthetic examples show a retry after lease recovery, a requested cancellation, a confirmed canceled state and an enforced resource limit. The history preserves event order and attempt number. The measurements table distinguishes unavailable values from measured zero and retains the configured ceilings.

The browser preview performs no service actions. An enabled live history view needs browser authentication, an authorized job read with immutable run and manifest identity, and Session 01’s mounted cancellation and recovery routes.

The production build, lint and 25 web tests passed. Chrome at 1440, 768 and 390 CSS pixels exercised the examples, ordered attempts, retained measurements, numeric zero, unknown values, invalid-example recovery and keyboard focus. Chrome for Testing verified native 200% zoom at 720 CSS pixels and keyboard focus on the history table. Real job execution and human screen-reader coverage were not exercised.

With the built application listening on port 3000, run `node scripts/job-history-browser-check.mjs` from `platform/apps/web`. The shared job definitions are available on Session 01’s integration branch.
