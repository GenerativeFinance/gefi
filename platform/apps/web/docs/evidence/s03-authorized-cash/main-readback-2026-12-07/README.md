# Current-main cash review readback · 2026-12-07

Refs #88, #94, #96, #101. Evidence-only continuation on `codex/s03/444-cash-ui-completion`.

## Containment and environment

#444 is merged, with head `b4ebfcefb6adafb9ef822d6124b7263264298463` contained in tested main `ccc31199f18ca2ee082fa358313da08e152212c2`. #448 is also merged. No residual cash implementation patch was needed; integrated privacy, exact edited-assumption binding, independent decisions, historical-result handling and policy reads are preserved. This packet supplements, rather than replaces, the earlier full successful v2 execution evidence in `../main-acceptance-2026-12-06/README.md` (source247dcaf2).

Current-main Next web4196 → fixture actor proxy4198 → genuine supported Hono/API4197 → PostgreSQL18.6 on localhost3889 and Python3.12 producer. Database `gefi_s03_cash_main_20261207` is a newly created disposable synthetic fixture, separate from the earlier `gefi_s03_design_cash_fresh`. No production API, data or identity is used. The proxy selects synthetic actors and delays real responses; it does not manufacture acceptance responses. No API source/migration/schema is changed. The fixture admission POST was not performed.

## Actual normal-UI observations

- Owner proposed monthly payments2500→3000USD, with source Board plan v2 · S03 current-main acceptance2026-12-07. Input change `da5c9190-2499-4633-864f-520e171d2c27` retained before/after/source bindings. Self-approval was refused with focused recovery. Separate synthetic modelAdmin approved; owner applied. New input snapshot `a581d74106bda55111b8cb0da6c5edd1a6755c37a062c617cdbcd1f751d64672`.
- Fresh calculation of v2 returned actual `cash_use_not_authorized`. The UI focused recovery and did not fabricate a result. Its fixture admission requires explicit permission (see remaining gate).
- Recorded six-period v1 run A `62b39c48-de53-4c48-a4e9-7365d56f9e6e` remains Stale after the edit. Historical review `ca159c61-ad60-4d04-96fd-117402d8e713` required both assigned independent reviewers. One decision left it pending; the second approved the exact historical bytes. Initial mistyped second reviewer ID was refused and corrected via the normal UI.
- Before approval, export returned403 and focused Recovery; nothing downloaded. After both decisions, the normal download saved exactly3181bytes, SHA-256 `40a0c7b3cf783b32d4b56f78e12dc2d871312259288538e331504aba412c0066`. The artifact retained here identifies run A and manifest `a7653e4ae12558f2e52d002ae13f5f82e08e71189343b79398b1898a8f4c889d`, original payments250000minor and closing100000minor. Review metadata is not injected into the approved bytes.
- A's genuine approved-export response was delayed15seconds. Keyboard A→B→A completed02:47:47.117Z, after request02:47:46.781Z and before release02:48:01.806Z. The superseded response did not create a second file or a late Downloaded notice. `proxy-export-observations.json` retains actual timing/status/byte observations; the immediate UI probe is separately retained and not itself a completed-response assertion.
- At measured1440/1024/390, pending five-period B export is refused and focuses the Recovery alert; keyboard reopening A restores its own approved historical review. The original1440 probe captured Reading the current review, an intermediate state, not success. A separately dated settled1440 JSON/PNG confirms approval. 1024/390 original probes already settled. No document overflow.
- Supporting-evidence inspector: four identity checks match at all three widths. Keyboard Enter opens it; Close returns focus. Terms read matches recorded policy digest60bff88e40cd: derived_artifact use, derived_artifact/aggregate_metrics outputs, training not listed, retention2099 and a quarantine action. This is not proof of deletion. Recipients/audience and processing region stay Unknown; reviewer IDs/environment digests do not establish them. Recorded privacy and proof remain not_run.

`cash-historical-layouts.json` and corresponding screenshots retain measured dimensions and focus. `cash-pending-recovery*.json` separates intermediate/settled probes. No report/PDF headless test was run; the earlier user hold remains.

## Verification and remaining gate

Actual `pnpm --filter @gefi/web test`:231/231 passed; production build including TypeScript/lint passed, logs retained as txt. These counts are web unit tests, not financial model evaluations. Independent integer arithmetic over this artifact is retained in `verify-artifact.py/json`; it compares all six expected/observed monthly bridges and identity/digest, without calling model code.

The final fresh v2 recalculation/export and access-revocation rerun are NOT completed. Automatic approval review rejected POST `http://127.0.0.1:4198/_fixture/admit-v2` because prior permission named the different database `gefi_s03_design_cash_fresh`. A precise new question requests only synthetic model `b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1-v2` and its scenario policy in `gefi_s03_cash_main_20261207`; it is pending. No admission/revocation bypass occurred. Earlier successful v2/fixture access-loss evidence remains historical and is not represented as this revision's execution.

Hosted exact-main runtime remains unconfigured without a provisioned supported login/API; localhost is not a Pages production acceptance claim. #88 was already closed on GitHub; this packet does not claim a new closure, reopen it or close broader design issues. S01 receives the actual new readback with these boundaries.
