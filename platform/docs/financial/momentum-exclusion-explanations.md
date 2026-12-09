# Momentum ranking absence explanations — Refs #180

The existing `/models/momentum-factor-screener#momentum-exclusions` page now
explains whether an instrument appears in a selected **retained** price-only,
surprise-only or combined ranking. It uses saved native membership, component
availability and explicit exclusion codes, with exact report links and field
pointers. It does not decide eligibility, calculate ranks, replay source
availability, perform corporate-action arithmetic or evaluate a strategy.

This is a companion to #927's adjustment/delisting numerical reader. It does
not replace that component, expose another calculation path or adopt its open
branch. The original executable-version-unavailable state remains on the model
page. These are authored synthetic repository records, not authorized project
runs or current market-status checks.

## Sources and ownership

- #796 is merged as `6f8fcd361e141c986f410a77eaa9087d854d948d`, exact reviewed
  head `9ed73a1594c3c183196fe627add1766035c16279`. Original date-only attempt1
  stays failed; guarded attempt2 passed mechanics on the same fixtures, not
  independent post-fix confirmation. Both exact archives and manifest are
  byte-pinned by the projection builder and normally collected tests.
- The builder copies six already recorded guarded origins. It retains the
  native model/configuration identity, UTC cutoff, input-universe dates, ranking
  lists, Boolean component-availability fields and exclusion codes/pointers.
  No prices, actions, return values, future labels or performance metrics enter
  the runtime display projection. Hashing the whole archived file does not
  execute its producer or authenticate its inputs.
- #927 stays open at `38bf6d67a5a7cfc2fc8fcaef93519ff026927165`. Its numerical
  adjustment code, source qualification, route, tests and branch remain
  untouched. The UI links its exact owner documentation for that separate scope.
- Four immutable source targets (#796 failed/guarded reports, manifest and
  native source) and #927's related documentation were independently read with
  `git show revision:path`. See [byte identities](evidence/momentum-exclusion-explanations-2026-12-09/source-links.json).

Claims/scope handoffs were posted on #180, #57 and #927 before editing. No owner
acknowledgment or foreign-branch authorization is assumed. The isolated branch
is `codex/s09/180-exclusion-explanations-20261209`, based on refreshed main
`8ff9ab76ee1520882232de18c9179b89ba06f41b`.

## Recorded and unknown reasons

| Retained example | What the reader actually establishes |
| --- | --- |
| DELIST /p4 | Present on 2026-10-01, even though the input already supplies a future delisting date of 2026-10-05. The reader does not infer an early exclusion from the date. |
| DELIST /p5 | Absent on 2026-11-01 with native `delisted_by_as_of`; input date2026-10-05 is inspectable. No terminal-return, settlement, short-execution or strategy outcome is inferred. |
| NEW /p1 | Absent with native `insufficient_listing_history`. Saved listed-from2026-06-20 and price-window start2026-05-02 remain visible. It is present in the later p3 list. No new lookback/eligibility calculation occurs. |
| DELAY /p1, combined | Absent from combined/surprise-only, present in price-only. Native earnings-surprise and surprise/combined-percentile fields are unavailable, but the **screen** has no instrument-level exclusion code for their cause. The reason is explicitly unavailable at this layer. |
| Unknown instrument ID | No entry in the saved input universe, component rows or lists. The artifact does not say why the ID was not supplied. It is not assigned a delisting, zero return or strategy decision. |
| Unmapped reason code | Consumer-only tests retain unfamiliar codes, including prototype-like names, with an unknown explanation. They are not rewritten to a known code or added to the archived study. |

Explicit native reasons have channel scope. Missing boundary prices concern
price/combined lists; unavailable pre-announcement expectations or zero surprise
denominators concern surprise/combined lists. A reason attached to another
component cannot erase an instrument actually present in the selected list.
Global delisting/listing-history codes can explain all three lists only when
the native result records them for that instrument.

Unknown means unknown: component availability flags are not a causal account
of missing inputs. The full #796 artifact also contains a separate source-record
availability audit. This consumer does not perform a new join/selection from
that audit to assert an instrument-level exclusion cause. It links the full
artifact for inspection and labels the narrower screen-level evidence honestly.
No missing data is interpreted as strategy failure, a loss, a recommendation or
a numeric zero. The helper's strategy verdict is always `unassessed`.

Changing origin, instrument or ranking clears the old explanation immediately.
Empty/whitespace IDs get a field error and input focus; unknown IDs are valid
questions with unavailable reasons. Missing results, unknown ranking identifiers
and a ranking/input-universe identity contradiction refuse without selecting a
different result. Only local immutable references are inspected; this is not an
upload/admission/permission service.

## Reproduce and actual results

Node24.22.3, repository-pinned pnpm10.33.3, Python3.12.14. From repository root:

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web exec eslint 'src/app/(workspace)/models/[slug]/page.tsx' src/components/m8/momentum-exclusions.tsx src/lib/m8/momentum-exclusions.ts src/lib/m8/momentum-exclusions.test.mjs scripts/build-momentum-exclusions.mjs scripts/momentum-exclusions-browser-check.mjs
node platform/apps/web/scripts/build-momentum-exclusions.mjs --check
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p test_m68_momentum_screener.py -v
GEFI_MODE=demo pnpm --dir platform/apps/web build
```

Production browser acceptance, from `platform/apps/web`, in two terminals:

```sh
GEFI_MODE=demo pnpm exec next start --hostname 127.0.0.1 --port 31180
WEB_TEST_URL=http://127.0.0.1:31180 WEB_TEST_EVIDENCE=/tmp/momentum-absence-browser TEST_SOURCE_REVISION=$(git rev-parse HEAD) node scripts/momentum-exclusions-browser-check.mjs
```

Committed source `6456925fe247d97c524842f6a47737bc966b1730` passes **472/472
normal web tests** (ten new, zero failures/skips), typecheck, focused ESLint,
projection check and production build. Four unchanged native screener methods
pass separately; those existing core tests execute their original numerical
references, not #796's replay. No new holdout, source-selection or strategy
study is executed by this change.

Headless Chromium159.0.8154.6 passes at **1440/1024/390**: catalogue navigation,
DELIST before/after effective date, NEW's listing-history reason, DELAY's partial
coverage/unknown cause, unknown instrument, exact configuration/report pointers,
Enter submission/result-heading focus, field validation/recovery, immediate old
result clearing, rapid origin switching, reload/Back and no leakage to another
model. No page errors, document overflow or API execution requests. Desktop and
mobile snapshots were visually inspected in one batched pass; no further visual
refinement was needed. See [verification index](evidence/momentum-exclusion-explanations-2026-12-09/verification.json)
for logs, source hashes and screenshots. These are local demo-configured
production-build checks, not hosted Pages, authorized-runtime, screen-reader or
multi-browser acceptance.

The two-line model-page hook is placed separately from Assignment4 /#978's
factor-policy hook. A nonmutating merge-tree check of this source with #978 head
`589dd1b79a2ac1290a0d8ef23fab4f7edde5f756` succeeds, tree
`3d381f060805a8ca06a3221209b9fd2b7902308b`. This is a conflict check, not an
actual merge or a runtime test of the combined candidate.

## Remaining criteria and handoff

The bounded explanation/known-versus-unknown readback scope is reviewable.
The helper can be adopted by the authorized result reader after the owner binds
the exact admitted artifact and current access; this UI grants neither. #927
keeps corporate-action arithmetic and adjustment readback. Replay/source owners
keep the availability adapter, original failed/recovery evidence and independent
post-fix/regime evaluation.

#180 still needs reviewed adjustment/currency/action-coverage/provenance
contracts, permitted authenticated point-in-time inputs, broader independent
validation, full corporate actions and borrow/financing feasibility, plus
authorized exact-version execution and durable shared result/artifact admission.
Those missing interfaces/data are not replaced by inferred reasons. Original
producer, availability, scorer, protocol/input/report/receipt, API/schema and
shared CI paths are unchanged. Keep #180 open and use `Refs #180`; full empirical
GF-M68 remains not_run and shared admission not_admitted.
