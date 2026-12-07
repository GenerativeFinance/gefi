# Registry execution read projection — 7 December 2026

Refs #82, #98, #113, #132 and #133. Partial presentation integration of merged #489/#510/#461.

Base: `353347822e65c34f2ae53a3539e332fa2fc37aa0` (main, including #665 and #664).
Tested source: `1ccf27d1add4ba0125ea11b1b7039fbf33368867`.

The existing `/workspace/models?project=…&version=…` reader discarded the API's `execution` field. It now retains and displays the actual read decision separately from exact-cash availability and capability activation. Missing fields remain **not reported**. Runtime, activation and declaration-binding blocks carry their own reason and recheck path. An available response must match every configuration identity field and the current deterministic activation ID/digest/status. A substituted declaration or revoked/superseded activation cannot render available.

The page remains a reader. It submits no valuation runs, admissions, activations, grants or database changes. “Available in the service” does not mean a result exists. The current author code, URL identity, abort/late-response guards and read authorization are preserved. The execution environment and admission environment remain separately identified. Unknown reason codes stay inspectable.

## Actual commands and results

Node 24.22.3; pnpm 10.33.3; Next 15.5.29. From `platform/`:

```
pnpm --filter @gefi/web test
pnpm --filter @gefi/web build
```

**297 tests passed, 0 failed/cancelled/skipped** (292 existing plus 5 meaningful regression cases). The tests reject revoked/superseded or unrelated activations, each altered declaration field, missing/malformed runtime bindings and unauthorized responses. They preserve unknown block reasons, legacy unreported availability and input immutability. Full output: `tests.txt`.

The first sandboxed production build failed fetching the pinned Next fonts; its actual log is `build-network-denied.txt`. The network-enabled rerun compiled, linted, typechecked and built successfully: `build.txt`. No font/source substitution. `git diff --check` passed.

## Normal Chrome presentation checks

**Synthetic read-only HTTP projections**, not real owner authorization or valuation execution. No browser driver or headless browser ran. `read-projection-server.mjs` starts only HTTP servers. The built UI ran on localhost:54876 with `API_INTERNAL_URL=http://127.0.0.1:4207`; the browser proxy was localhost:4208. Labels include “synthetic reader fixture”; source and digest placeholders are synthetic. The projection never accepts writes. No personal credentials or production permissions are used.

Normal Chrome exercised keyboard Enter selection and recheck at **1440/1024/390**. Full expected/observed text, selected URLs, focus and overflow: `normal-chrome-reader-cases.json` (18 cases).

| Projection | Expected / observed |
| --- | --- |
| Available | Matching declaration/current activation retained; service availability, no financial result or proof claimed |
| Runtime absent | Blocked with operator recovery; no execution inference |
| Revoked | Blocked, current activation unavailable; prior version/source still inspectable |
| Superseded | Blocked, prior evidence cannot authorize a new run |
| Execution omitted | Not reported, even with active activation |
| Substituted declaration | Malformed-response alert; execution and untrusted version values absent |

All 18 observations have **0 document overflow**. Error focus is the alert; completed selection/recheck focuses the current version heading (the initial already-selected version retains its keyboard button focus). 2px focus outline is recorded. Native Enter opens the binding disclosure at 390; declaration IDs/digests wrap and stay inspectable (`available-binding-390.jpg`).

An HTTP availability toggle produced 503: the page cleared execution values and focused its recovery alert. After restoring this synthetic projection, native Enter on Try again recovered the matching version; the binding disclosure remains keyboard operable. Full before/after JSON retained. A deep link to `not-granted` is denied before a registry request and offers no execution panel (`ungranted-project.json`; all recorded upstream requests in `http-calls.jsonl`). No browser console errors observed. Six layout JPEGs and the expanded narrow binding view are retained.

## Exact remaining gates

- S01/S05's existing valuation API and retained numeric examples remain authoritative; their PostgreSQL/restore executions are prior owner evidence, not this browser execution.
- An existing authorized valuation fixture/project/current workspace model has been requested on #510 (comment 7484811582). No new admissions/activation rights were inferred from worked example UUIDs or the separately approved cash database.
- Still implement and exercise actual run submission, bounded input forms, retained result/receipt navigation and read-time artifact digest verification against that supported interface. No full declaration-to-result acceptance or issue closure is claimed by this read slice.
- The exact hosted Pages revision/readback is supplied in the PR conversation after automatic deployment. A hosted missing owner session is an unavailable state, not a successful owner execution.
- #108 report/PDF browser acceptance remains on the user's explicit hold.
