# GF-M29 financing and exit reference display — #142

Route: `/evaluation/growth-equity-reference`, linked from the existing Evaluation
workspace and built with the shared Shell, StatePanel and financial formatters.
No result contract, producer, exit bridge, API activation or shared CI is changed.

## Source and operating mode

The complete public authored synthetic report from PR #825 is copied byte for
byte under `apps/web/src/lib/m8/fixtures/growth-equity-825-observed.json`:

- PR head: `f5d37c71b86051d3e88bd628cb90dc1afba2a066` (open at inspection).
- Execution source: `7cb87dcf1973ba1efb004b94fd639111218b8111`.
- Original path: `evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json`.
- Raw SHA-256: `b8e4376b9b493ebf65e3ae6fdbe4a738d772df87b6b3be2c36d39816afa7e31c`.

The report is **not_admitted** and its ordinary outputs say **not_run**. The view
preserves those limits; it is not a project receipt importer, independent
financial validator, production activation or predictor. A normal web test checks
the complete copied artifact's hash. Selected configuration/output digests are
read from that exact report, not manufactured from a UI selection.

## Presentation rules

- Entry primary funding goes to the issuer; the secondary cheque goes to selling
  holders and retains common rights. Issuer cash excludes secondary proceeds.
  Company opening/closing cash and issuer versus investor fees remain separate.
- Preference claim and actual payout are separate. A primary class may retain
  preference or convert to common. Secondary purchased common gets no primary
  preference. Remaining existing common holders are an **aggregate**, not
  identified founders or individually enrolled shareholders.
- All displayed money preserves exact decimal minor strings with BigInt-based
  USD formatting, including wide amounts. Ownership is an exact fraction, MOIC
  an exact multiple, and dates remain the recorded entry and exit dates.
- The three dated exit bridge cases are shown separately: they share an
  all-primary financing and 2028 exit. They are not sensitivities of the mixed
  financing case. No growth, margin or supplied weight is called a calibrated
  forecast/probability. Distributable equity is not enterprise value; issuer
  entry cash is not added to exit proceeds again.
- Known zero recoveries remain zero. An issuer funding gap retains its recorded
  entry cash context but withholds distributions and returns.
- #825 has no computed unresolved-terms output. The explicitly labelled UI-only
  failure case has **no result artifact, payouts or returns**. Unsupported terms
  in the read projection likewise withhold the result; no baseline output is
  relabelled as a successfully executed unresolved-term scenario.
- Unknown/ambiguous URL selections never fall back to a previous result. The
  query-selected case owns all financial values, dates and visible digests.

## Replay

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
cd platform/apps/web
GEFI_MODE=demo pnpm exec next dev --hostname 127.0.0.1 --port 3246
# Separate terminal at apps/web:
WEB_TEST_URL=http://127.0.0.1:3246 pnpm test:growth-equity-browser
```

Set `CHROMIUM_EXECUTABLE_PATH` for an installed browser and `WEB_TEST_EVIDENCE`
for screenshots/results. The browser gate covers 1440/1024/390, funding and
stakeholder values, preference shortfall, bridge switching, known-zero versus
funding-gap, unresolved/unknown state, wide money, Back restoration, rapid
selection, recovery, native form keyboard submission and table focus.

## Acceptance and owner handoff

#142 stays open. Current main `66257460` does not allowlist GF-M29 valuation
execution. S01 retains reviewed declaration/status mapping, current authorization,
admitted manifest/attempt/result/receipt and runtime activation/readback. S02
retains the exit bridge and its financial assumptions. Once that supported
interface exists, this display can consume the accepted model-local readback;
this patch does not create another result contract or a competing producer.

The original GF-M29 study and #825 outcome are unchanged. This is display
conformance, not a newly scored quantitative holdout, admitted experiment or
professional investment recommendation. Broader model evidence, permitted
operating inputs, actual authorized runs, complete workspace activation/failure
journey and individual stakeholder identity remain open criteria.

## Recorded display acceptance

Source `948d3ac068ed36d1ac5b59e07af3a546fbea4e68` passes 348 normal web tests
(33 new display cases; zero failures/skips), typecheck, focused lint and the
browser interaction gate with zero page errors. Actual Chromium 151.0.7922.34
checks cover 1440/1024/390, including regional table keyboard scrolling. The
[retained evidence index](evidence/growth-equity-display-2026-12-08/verification.json)
contains exact commands, source/reference hashes, screenshots and failed attempts.

The screenshots came from the final UI revision, before a subsequent
keyboard-modality harness correction. Their UI files are byte-identical to the
qualifying source; the successful interaction replay disabled screenshots, rather
than beginning another visual-polish cycle. The first missing label and later
harness failure remain explicit in the archive. Mechanical scanning found no
deterministic issues; it is not a full accessibility or design certification.

Observed values remain exactly those in #825: mixed primary/seller funding
100/100 with company closing cash150; preference shortfall pays primary50 and
secondary0; bridge base/upside/downside investor distributions200/358/0. All are
USD minor units, not dollars. Wide seller proceeds180143985094819860 retain
every digit. The view formats these as USD amounts with the raw minor units
visible. It does not reprice an exit or recompute a waterfall.

| Original #142 criterion | Scope observed here / remaining owner gate |
| --- | --- |
| Declared schema/units/horizon/limitations | Recorded version/units/dates/limitations displayed; full reviewed declaration remains with the owner. |
| Authorized provenance and artifacts | Exact pinned public report and selected configuration/output digests; no authorization, live run or admitted project receipt asserted. |
| GF-M29 collected study | Existing original study/#825 preserved; these 33 display cases are not a replacement financial experiment. |
| Shared attempt envelope and retries | No competing envelope; actual result/attempt/receipt adoption remains S01 work. |
| CI and broader validation | Existing normal web entry collects tests; browser package gate executed locally. Shared CI promotion and broader operating evidence remain separate. |
| Shared UI availability/failure | Bounded reference view and unavailable states verified; actual authorized financial run, access-loss recovery and complete model-result workflow remain open. |

Local Node24.22.3 and TypeScript5.9.3 were used. The available pnpm11.25.0
fallback reused dependencies with auto-install disabled; declared pnpm10.33.3
and hosted execution remain separately identified. No merge or closure is claimed.
