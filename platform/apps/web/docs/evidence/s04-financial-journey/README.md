# Financial form → comparison → review draft → downloaded artifact

Refs #94, #96, #98, #99, #103, #108. This retains acceptance evidence of the existing journey and a small accessible-form correction, not a new model, backend operation or full issue closure. Shared styles and proof-related interfaces/dependencies are untouched.

Tested main: `92d0b39a649c5454e9eff0caf3895acf1e5e36d3`. Next 15.5.29 production build `vBCiR8AXVnDLditQlqCgL`; Node 24.22.3 / pnpm 10.33.3. CUA controlled actual Chrome on 7 December 2026. The build ran from isolated checkout `gefi-s04-96-financial-journey-20261207`, branch `codex/s04/96-financial-journey-evidence-20261207`.

## Scope

**Fictional browser-local calculation**, MDL-0007 v1.3, fixed Jan 2027–Dec 2028 monthly USD graph. No observed market data, provider data selection, generative model, backend save, authenticated review, deployment, statistical calibration or current permission was established. Existing unavailable/scope labels remained in place. The current live route's session requirement is separately retained under PR #749.

## Executed journey

1. `/models/builder?source=demo&model=MDL-0007` begins at RUN-2291, USD 1,196,313 closing cash. Assumptions show 6% / 72% / 1%, with exact fractional readings 0.06 / 0.72 / 0.01.
2. Invalid `abc` growth → alert, focus `draft-A-03`, `aria-invalid=true`, a useful associated numeric-entry error. No new result is fabricated. This was observed at measured390 and1440 CSS pixels. Accessibility-tree/DOM checks are not a listening screen-reader pass. Existing `aria-describedby` also names absent `read-A-03` in the invalid state; the valid error description remains available through `help-A-03` The finishing correction includes the reading ID only when that reading exists; the error/source help remains associated in every state.
3. Replace with `3` → “Read as 3% per month · calculated as 0.03”. Enter computes `LOCAL-RUN-53c98865-d62a-4814-87c7-657eb4aee174`, ASM-0007 session revision1. An identical retry reopens that existing run.
4. Set Compare with RUN-2291, navigate to `/scenarios`: same run identities, USD −927,715 closing, 20 full nonnegative months, first shortfall Sep2028. Difference is explicitly base minus comparison, USD −2,124,028. Swap shows USD +2,124,028; swap back restores the pair. The period24 table shows the same closing figures. This is deterministic changed-assumption comparison, not generated uncertainty.
5. Navigate through `/evaluation` to `/reviews`; the selected run and comparator remain bound in links. Empty decision reason → alert, focus `decision-reason`, `aria-invalid=true`. A conditional draft naming F-1 is kept locally; status explicitly states **No approval was recorded**. Review summary still names one critical finding, first shortfall, run identity and local draft status.
6. `/reports` → JSON preview names the exact local run, comparator, six assumptions,24 periods, USD, horizon, difference direction and unrecorded review. Unsubmitted draft inclusion is visibly off by default. Click actual download → `downloaded-report.json`,12,092 bytes, SHA-256 `96317670909b4daa63b11f52640f1fcd4eea3c9286f57f40d03d0bcbaa461c5a`. The saved bytes contain the exact run/comparison and `review: not_recorded`; the unsubmitted rationale is absent.

## Numerical reconciliation

Run `python3 verify_download.py downloaded-report.json` here. The independent Python Decimal recurrence imports no GeFi calculator code. It verifies all120 numeric cells across24 periods against the exported assumptions, the first negative month, closing summary, comparison direction and explanation run identity. Maximum per-cell difference from the browser's binary floating-point computation is `4.6702051231420801665611572775130608E-10` USD. The declared check tolerance is0.00000003USD.

Independent high-precision closing is −927715.40136763916702051231420801665611572775130608USD; baseline1196312.8838610844943802618674237827355385302121994USD; base-minus-comparison−2124028.2852287236614007741816317993916542579635055USD. UI rounding agrees. `download-verification.json` retains actual results. `python3 exercise_rejections.py` rejects five changed-artifact cases: period cash, percentage representation, cross-run identity, invented recorded approval and reversed difference. This inspector is evidence tooling for this fixed fictional example, not a service admission mechanism.

## Responsive and keyboard observations

Scenario and review were measured at1440×1000,1024×1000 and390×844. Document horizontal overflow was0px in all six observations. Scenario period24 and delta matched at all widths. Review summary matched exact run/first shortfall/draft status at all widths. Screenshots retain those states. Table scrolling remains within its named region; no listening screen-reader or full keyboard-only pass is claimed. Input Enter, focus-on-error, decision Enter and route controls were exercised. Third-party extension buttons in screenshots are outside GeFi.

## Retained interruptions and remaining gates

- The browser capability initially resized the selected fixture-control tab rather than the financial tab. The actual financial `innerWidth` was390; the image was renamed accordingly. Native focus selected the financial tab before the three-width measurements, whose actual widths were checked explicitly.
- Exact `getByLabel('Compare with')` probes did not match the implicit label's text. The visible combobox was reached through its accessible role/name; settled results were checked before continuing.
- The real download completed on disk, but the browser download-event wait timed out and reset control. Reattachment reported the debugger detached, and native Chrome recovery stalled. The already-saved file was copied from the named Downloads path and reconciled. No second opt-in download, post-download UI confirmation, browser reload expiry or viewport-reset success is claimed. The second requested opt-in flow did not execute. Prior preview/screenshot and native downloaded bytes are preserved separately.
- Deployed browser identity/credential delivery, current dataset-use authorization, generative execution/history and hosted authorized review/export remain owner-contract and deployment acceptance work. S01's candidate #734 adds optional snapshot binding to financial runs; it is not a merged, provisioned browser credential or Scenario Studio generation interface. S02 retains tokens/contrast/reflow ownership; S05 governance release actions are untouched.

Production build passed. No issue is closed from this evidence; no output is presented as live financial performance or a real approval.

## Finishing form correction

The field description previously always referenced `read-A-01` / `read-A-02` / `read-A-05` although money inputs render no reading, and `read-A-03` remained referenced after invalid percentage input removed that paragraph. The source correction uses the same percentage/finite-number condition as the rendered reading. Currency fields and invalid rates now name only existing help; valid rates retain both help and the exact fractional interpretation. Numerical calculation, source metadata and errors are unchanged. The full browser journey above was executed at the original main revision; post-correction browser acceptance remains pending after the recorded browser-control interruption. Local build/type/lint/tests are recorded separately; do not relabel the earlier screenshots as the corrected revision.

Correction checks:306 web tests passed,0 failed/skipped; scoped ESLint and production build (including type validation) passed. `correction-build.txt` and `web-tests.txt` retain the actual output. The independent downloaded-artifact verification and five rejection cases also passed. The earlier #749 branch has310 tests because its separate project-navigation helper contributes four additional cases; this independent current-main branch does not contain that helper.
