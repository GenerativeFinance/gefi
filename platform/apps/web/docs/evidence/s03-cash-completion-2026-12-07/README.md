# Cash completion: independent review and export — 7 December 2026

Refs #88, #82, #94, #96, #98, #101. Frontend source `22cab210efca81695b7ff2cc120024eefd49ffbe`, on main `29d4fd4c342c205f5d43d3bd9d0537185387926c`. Original branch `codex/s03/444-cash-ui-completion` was safely fast-forwarded; its previous untracked evidence remains untouched. S01 reviewer fix `7ef2e09a` and merged #444/#448/#644/#659/#661 are contained. No backend authorization patch was authored here.

## Residual UI correction

The cash route now describes owner-stored records, snapshots of the last authorized read, and current access/policy/review checks at export. It retains the distinction between real owner API actions and the header's demo navigation.

A requester decision attempt produced a real `403 cash_project_permission_required`. The previous UI incorrectly announced that read access had been revoked and suggested restoring read permissions. Read access still worked. The new operation-specific state says **Review decision was refused**, names decision authority and offers **Recheck project access**. Values are still cleared conservatively; the recovery re-reads current grants and project records before reopening a result. Read refusals and sign-in/independent-review/pending-export handling retain their prior semantics. The existing selection epoch/run-ID guards are preserved.

The requester lacked `results:review`, so this fresh refusal checks permission denial before assignment-specific decision logic. It is not an additional execution of the backend self-review branch. Earlier normal-UI input proposal, proposer self-approval refusal, independent admin approval, application and stale-result evidence remain separately preserved in `../s03-authorized-cash/main-readback-2026-12-07/` and merged #644.

## Fresh real-API normal-browser journey

Connected Chrome and the production Next build; no headless cash script was used. Existing genuine Hono/PostgreSQL/Python fixture `gefi_s03_cash_main_20261207` on localhost:3889; API 4197 and actor proxy 4198 were not restarted or reseeded. API process source remains `ccc31199f18ca2ee082fa358313da08e152212c2`; the exported producer source remains `a687d66323f07ba9e59d6438e4484e125f516ac2`. Neither is attributed to the newer frontend. Existing fixture runtime was previously recorded as PostgreSQL 18.6; no new database restart/restore is claimed. S01's PostgreSQL primary/restore evidence is consumed from the #88/#522 handoff.

**Identity scope:** the loopback-only proxy selects existing synthetic owner/reviewer identities. This is not provisioned login or authenticated hosted acceptance. No grant, role, admission, policy, migration or producer change occurred. Only already admitted v2 executions and ordinary review records were created through the normal UI. Prior A/B/C and pending B were preserved.

1. As the fixture owner, choose portfolio/v2, open C and press **Calculate current version 2**. New D is `1ae3b1d0-e967-4792-baef-259496a1b841`, closing **−2,000.00 USD**, output SHA-256 `4f3b4c889304081f3e9facd848b1cb3afd7723fcf2be068b3091a5a9d68dffcc`. Same verified workspace revision 2; no new input revision/admission.
2. Request D's review from existing members `a1a1…` and `a2a2…`. Review `4763ffa4-d322-4a06-a5d9-cf72ba1a9a89` is pending. At **1440/1024/390 × 1000**, export is refused with **0 of 2** approvals; Recovery is focused and no file is created.
3. Requester decision attempts are refused at all three widths. Corrected wording, cleared values, focused Recovery and native project-access recheck are recorded in `decision-refusal-recovery.json`. Recovery returns focus to the project selector. Some immediately sampled review text is the transient loading state; `requester-no-decision-settled.txt` is the settled owner re-read proving both reviewers still have no decision.
4. Switch the fixture to reviewer one. Normal project/version/history/run/artifact reads succeed using S01's accepted reviewer path. Approve D using its normal decision form. Export still refuses with **1 of 2** approvals.
5. Reviewer two independently opens and approves D through the same UI. D becomes approved. A fresh owner navigation/reload re-reads both recorded decisions; neither was inferred from a local draft.
6. At all required widths, D retains its exact run/receipt/review and −2,000.00 USD closing; current policy reads match the recorded digest. Recipients and processing region remain Unknown; privacy/proof remain not run. The cash table receives keyboard focus with a 2 px outline. Page overflow is 0 px. Project/version selectors used `selectOption`; no complete native macOS popup-menu keyboard pass is claimed. Run/review/export actions used Enter.
7. Native owner download produces exactly **3,165 bytes**, D's run ID and SHA above. A later fresh retry produces identical bytes. No report/PDF route was tested.

## Delayed responses and pending downloads

Separate v2 run E `a397fe20-e9c6-4a4a-9797-6d7d54411a9f` exists only for response-race testing. Its review is `2eb45c64-4f48-40f6-b1f0-f9ace7dbc4a8`; it remains pending after one assigned reviewer decision. Do not substitute it for D's approved result.

The existing fixture delays actual owner responses without altering status, bodies or authorization. Its `kind=review` control delays POST review creation, not GET. An initial GET-loading locator therefore timed out without consuming it; this was a test-instrumentation mismatch, not a product failure. E then consumed that 15-second POST delay. A post-release assertion for that creation response was not separately captured, so it is not counted as an independent passed race case.

The decisive fresh **decision** case delays E's real decision response 10 seconds. Select historical A while it is pending. After the recorded release at `14:00:28.525Z`, A still shows its own run, 1,000.00 USD, receipt `40a0c7…0066` and review `ca159c61-ad60-4d04-96fd-117402d8e713`; E's review does not attach. Before/after DOM and actual request/release timestamps are retained.

The fresh approved **export** case delays D's real export 10 seconds, then selects D → A → D. After release at `14:06:00.191Z`, D still has its own approved review and receipt, and **no new browser download** exists. A new explicit download succeeds with the same 3,165 bytes/SHA. `pending-export-ABA-files.json`, both DOM checkpoints and `retry-download-verification.json` retain complete identities. This tests a return to the same run as well as a different selection; it preserves the earlier epoch guard.

## Independent numerical and byte checks

`approved-D-result.json` is the actual new download. `verify-D-artifact.py` reuses the independent calendar/integer reference with D's recorded identity/digest. It imports no producer and constructs expected periods only from the artifact's documented inputs. All six opening + receipts − payments bridges, actual month boundaries, threshold crossing **2026-04-30** and zero-cash crossing **2026-05-31** match at tolerance **0 minor units**. Complete expected/observed values are in `verify-D-artifact.json`.

Manifest `0c15b7f687885d1bd95c4d19ca61dad2b96e25c9d5deaead55cf2194e1ed2e16` is the same frozen configuration manifest as C; the new run/attempt identity changes D's artifact hash. This one synthetic deterministic case is not predictive validation, an empirical experiment, proof, privacy assurance or a deployment promotion.

## Actual commands and results

Node 24.22.3 / pnpm 10.33.3, from `platform`:

```sh
CI=true pnpm install --frozen-lockfile
pnpm --filter @gefi/web test
pnpm --filter @gefi/web build
```

**290/290 local web tests passed**, zero skipped/failed. The new regression distinguishes a decision refusal from read denial while preserving sign-in/assignment/export states. Production compilation, lint and TypeScript passed. Full logs: `test.txt`, `build.txt`. `git diff --check` passed.

```sh
# From platform/apps/web:
GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:4197 pnpm start --hostname 127.0.0.1 --port 4196
# Independent check from this packet:
python3 verify-D-artifact.py
# Explicit loopback fixture arrangements, not product capabilities:
curl -X POST 'http://127.0.0.1:4198/_fixture/delay?kind=decision&ms=10000'
curl -X POST 'http://127.0.0.1:4198/_fixture/delay?kind=export&ms=10000'
```

## Remaining gates

Hosted owner API/session provisioning remains S01's boundary; prior exact Pages readback returned `runtime_not_configured`. The published candidate's exact preview will be checked separately. Actual recipient/audience and processing-region fields remain unavailable. S02 owns full hosted web collection (the earlier hosted runner executed only five narrow fixtures); local 290 is not asserted as a hosted count. #108 report/PDF browser verification stays on the user's hold. No full design issue closure or new model acceptance is claimed.

All images are JPEG. Raw timestamps are UTC. `SHA256SUMS` covers this packet except itself. Historical evidence retains its original sources and dates.
