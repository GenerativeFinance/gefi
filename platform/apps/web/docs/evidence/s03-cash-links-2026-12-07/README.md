# Cash link and result identity — 7 December 2026

Refs #82, #88, #94, #96, #98, #101. This is a residual UI check of #655, preserving its original commit `1cfd5ce78c31b5149b6cfa1fdb97729b156e46ab` and integrating main `66526372fc90346cc001dfee88288079b46ed482`. Tested frontend source: `b34727acc7aa2df307663b9dbae2a7e0243cc6f5` (the subsequent evidence commit changes documentation only).

## Observed defects and correction

On the original source, selecting A from C temporarily removed `run` from the address while A loaded. Reload then opened no result. Separately, while a saved C link restored its version, manually opening A showed A's values and receipt but retained C in the address. The before JSON and screenshots retain these observations.

The correction serializes the already tracked requested run while loading, updates the address when that selection changes, and cancels saved-link restoration on manual run selection. It preserves the staged owner reads, asynchronous response guards and author implementation. The selected calculation version can differ from a historical run's recorded version; no equality restriction is introduced.

## Fresh normal-browser observations

Connected Chrome, native UI via the browser extension, on the production Next build. No headless cash test was run. `three-width-checks.json` and `unlisted-run-recovery.json` record actual 1440, 1024 and 390 × 1000 viewports:

- Open pending B using Enter; request its export using Enter. The owner refuses it, with zero of two approvals. The focused `Recovery` alert says nothing downloaded. Select approved C using Enter and recover the correct result. Page overflow: zero at every width.
- Read current policy using the normal UI. Its digest matches the recorded run; training is not listed as permitted. Audience and processing region remain unknown. Privacy/proof remain not run; reviewers are not identified as recipients.
- Open an intentionally unlisted run link. No result is shown and the specific recovery alert receives focus. Choose returned C using Enter; C's URL, closing value and retained receipt agree at every width.
- Reload during C loading at 1024 and 390, with one actual run response delayed five seconds: the address retains C and reload opens C. Earlier 1440 observations are in `after-switch-immediate-1440.json` and `after-manual-during-restore-1440.json`.
- At 1440, delay the real registry response fifteen seconds, manually choose A during saved-C restoration, and observe A after the delayed response releases. A remains selected, closing 1,000.00 USD with receipt `40a0c7…0066`. At 390 a delayed C response likewise cannot replace manually selected A (`late-response-390.json`).
- At 390, press the approved C download button. The new browser download is 3,165 bytes, run `ce1f9391-1510-46df-9bd8-4605fdc00470`, manifest `0c15b7f687885d1bd95c4d19ca61dad2b96e25c9d5deaead55cf2194e1ed2e16`, SHA-256 `6b972b5cb32d678a7c29de9a9bab1bbcb26c24095869828ac2f95eec91efb309`. No pending-B download was created. This is a fresh download of retained C, not a newly calculated model result.

Some initial browser calls reached the project list before async recovery completed and exceeded their locator deadline. Fresh snapshots were inspected before proceeding. The successful observations above use returned controls and settled identity checks; those tool deadlines are not counted as passed tests. The recovery button's authority refresh completes with project-picker focus; direct history selection is the recorded three-width recovery path.

## Service and numerical provenance

Existing disposable fixture `gefi_s03_cash_main_20261207`, PostgreSQL 18.6 on localhost:3889. Canonical API process on 4197 was started from source `ccc31199`; its owner-actor proxy on 4198 forwards the frontend on 4196. The optional read-latency wrapper on 4296 forwards original HTTP statuses/bodies unchanged; it delays only an explicitly armed read. Its source and timestamped releases are retained here. No grant, model admission, policy or database change was made for this slice. No replay execution was requested.

The retained artifact itself records producer source `a687d66323f07ba9e59d6438e4484e125f516ac2`, plus its engine and environment digests. It is not attributed to the newer frontend revision. The original input-edit, independent approval, recalculation and stale-result evidence remains in `../s03-authorized-cash/main-readback-2026-12-07/` from merged #644; this slice reuses those retained results rather than claiming another input edit or final approval.

`verify-v2-artifact.py`, reused from that evidence, was freshly executed against this new download. It independently constructs monthly boundaries and integer opening + receipts − payments bridges without importing the producer. All six expected/observed periods and both threshold/zero crossings match with tolerance zero minor units. Full output: `verify-v2-artifact.json`. This single synthetic fixture is numerical consistency evidence, not predictive validation, privacy assurance or model activation.

## Actual commands and results

From `platform`, with Node 24.22.3 / pnpm 10.33.3:

```sh
CI=true pnpm install --frozen-lockfile
pnpm --filter @gefi/web test
pnpm --filter @gefi/web build
```

273/273 tests passed, zero skipped/failed. Production build includes successful compilation, lint and TypeScript validation. Full logs are `test.txt` and `build.txt`. `git diff --check` passed. Normal UI served with:

```sh
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:4197 pnpm start --hostname 127.0.0.1 --port 4196
python3 platform/apps/web/docs/evidence/s03-cash-links-2026-12-07/verify-v2-artifact.py
```

## Remaining gates

Authenticated hosted API/session provisioning is still S01's gate; a Pages demo deployment is not evidence of authenticated hosted execution. Genuine recipient/audience and processing-region fields are not supplied by the owner. Exact capability activation is separate from the fixture's supported deterministic-cash path. #108 report/PDF browser verification remains explicitly pending at the user's request. No complete design issue is closed by this residual patch.

Screenshots are JPEG (including original captures renamed from `.png` after checking their actual bytes). Raw timestamps are UTC. `SHA256SUMS` covers this packet except itself.

## Current-main integration readback

After #655 merged, this candidate merged main `b4155069d2df945ec09c9f659c7954f45ebd0c9f` at frontend source `6e8191146622352cb5433c4aa342e652c09ce2be`. The residual production diff remains the same three files above; the original implementation is already on main. Fresh integrated web tests: **279/279 passed**, zero skipped/failed. Production build passed compilation, lint and TypeScript. Logs: `integrated-tests.txt`, `integrated-build.txt`. The frontend process alone was restarted, then Chrome reloaded it. Fresh three-width pending-export refusal / focused Recovery / keyboard selection of approved C all passed; C retained its exact URL, closing value and SHA, with no page overflow. Complete observations: `integrated-main-6e819114.json`. The additional six tests originate from the merged demo-licence slice. This is a residual main-targeting follow-up, not a second copy of #655.
