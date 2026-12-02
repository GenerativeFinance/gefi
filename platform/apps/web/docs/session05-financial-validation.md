# Session 05: connected local financial journey

Base: #226 head `319631614411d4b36633bee277db8548a9cb0553` (depends on #215).
Tested implementation: `ae247e637ee86ac136709c94b457471f838d92d9`.
Node24.22.3 / pnpm10.33.3 / macOS arm64 / installed Chrome headless.

- Frozen install, 15 actual web tests, ESLint, typecheck and production build passed.
- Financial browser workflow passed at 1440/1024/390: registry filters and empty
  recovery; blank input rejection and first-error focus; A-03=0.03 creates
  LOCAL-RUN-1; the same immutable snapshot survives navigation through scenarios,
  evaluation, review packet and report. Required decision reason recovers to an
  unsubmitted draft. An actual downloaded JSON file was parsed, with 24 periods,
  matching explanation/summary values and explicit unrecorded-review labels.
- Six failure categories exercised: blank input, missing decision reason, persisted
  source unavailable, unsupported model, unknown model, and missing local run after
  refresh. None falls back to successful fixture execution.
- 66 shared-shell route/viewport checks and eight interaction checks passed after
  the final table/header corrections; zero browser page errors.
- Pure tests cover no persisted-source fallback, combined registry scope, finite
  and bounded inputs, valid zero/negative growth, immutable historical snapshots,
  exact report/explanation lineage and precision-range rejection.
- Screenshot review found the legacy report list ahead of the selected run and
  compressed mobile table words. Moved reference material into a labelled collapsed
  section, corrected financial review identity and imposed readable table width
  with horizontal scrolling. Rebuilt and reran both browser suites.

The earlier strict static audit passed during implementation. Its final rerun
could not execute because the installed plugin validator disappeared from:
`/Users/guillaumelauzier/.codex/plugins/cache/openai-curated-remote/frontend-design-premium/1.4.0/skills/frontend-design-premium/scripts/audit_project.py`
Exact error: `[Errno 2] No such file or directory`. Searching the plugin/skills
cache did not find a replacement. No stale report is presented as a final pass.
Project-owned checks and real browser tests above did complete.

Scope: browser-memory demo, existing fixture numeric model, fixed model v1.3,
user-defined assumption revisions, deterministic explanation template, unsubmitted
review drafts, and actual local JSON download. No backend endpoint, schema,
authentication, persistence, accepted run/evidence service or engine was altered.

Persisted mode stays unavailable until #58/#59/#81/#82 contracts land. Full #88
needs authenticated restart/reopen, canonical financial-engine parity, immutable
service artifacts, #73 ingestion and #83 recorded decisions. Local downloaded JSON
is not a retrievable server artifact or an authorization/share/delivery receipt.
Formula editing and the actual 92-spec capability mapping remain outstanding.
Generative/strategy/evaluation reference examples stay labelled prototypes.
Actual text zoom, assistive technology and full WCAG review remain outstanding.
