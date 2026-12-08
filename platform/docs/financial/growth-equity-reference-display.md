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
