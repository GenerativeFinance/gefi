# Inspectable dataset snapshot identity

Tested production sourceacfac84cc665cf1bab91d9d3ef4d0db15a858074 on isolated codex/s03/100-dataset-back-restoration, from maina4498c500694cbd03353bd0ebed35626c7f5a59a. Latest #100 brief requires technical keys/digests behind expandable details, while version/date/correction and the intended-use decision stay readable first. The existing primary answer showed truncated digests without the full recorded binding. This change moves them into a native disclosure and exposes the full snapshot ID and snapshot/schema/recorded-policy SHA-256 digests. No shared schema, policy, dataset fixture, financial calculation or permission decision changed.

Actual connected Chrome/CUA,6DecemberUTC /7DecemberEurope/Istanbul, normal localhost4146 public landing→Demo workspace→Home→Datasets:

- At measured1440/1024/390 by900, the identity disclosure starts closed; keyboard Enter opens it with focus on its summary. All four fields are visible and readable. Long digests wrap: last definition right edges1393/985/357 within respective viewports1440/1024/390, document widths exactly match viewports.
- Current DS0102v3 retains its2026-11-18 date and312-correction/8420-row explanation. Recorded aggregate-only permission remains separate from current authorization Not evaluated. Expanding a digest does not authorize use or establish proof.
- Inaccessible DS0120v1 shows only the four binding values already recorded by readable historical resultFR117. Foreign metadata, tasks and terms remain unavailable; LIC-D-0120-ATLAS is absent. The disclosure explicitly names that boundary. All3width foreign-binding/refusal→nativeBack recovery paths restore URL /data, headingDS0102v3 and selectorDS0102@3 without replacing the selected result.
- Final screenshots retain visible native focus. No captured console errors. This is local prototype browser evidence; no owner API/credentials/raw records or current service permission was used. Browser build is not exposed by CUA and is not guessed.

Independent Python3 standard-library readback compares every captured field with the accepted fixture's declared binding:24 expected/observed comparisons, zero mismatches. Python hashlib independently recomputes6 snapshot/schema/policy digests with the documented `gefi/domain/v1/{domain}` plus NUL domain prefix and compact sorted UTF-8 JSON (all fixture keys are ASCII); all6 match. Complete values are in independent-binding-readback.json. The first plain-canonical-JSON attempt omitted that contract prefix and failed; this verifier error is retained with its actual mismatch, then corrected after reading common.ts. No fixture or expected answer changed. These are recorded identity checks, not current-use, proof or private-data verification.

Actual commands from platform, Node24.22.3 / pnpm10.33.3:

```sh
CI=true pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start -H 127.0.0.1 -p 4146
```

181 web tests passed, zero failed/skipped; typecheck, lint and production build passed. Lint retains the existing pages-entry.mjs warning. Full outputs adjacent. The existing dataset-versions-browser-check.mjs assertion now checks the shorter primary answer and expanded full identity; that standalone Playwright script was maintained but not executed, because the user's standalone-browser authorization covers only Learning/collaboration offline checks. Actual UI evidence here uses the connected Chrome surface.

The earlier Back non-reproduction and full expired/schema/inaccessible/model-context cases remain in ../back-restoration-2026-12-07/. Six baseline Back cases and additional submitted/pending-selector cases passed before this change; this presentation change is not described as the Back-flake fix. Three new readable→foreign→Back paths also pass. Historical e9268c8 failure remains recorded; root cause is unresolved.

S02 independently confirmed no accepted downloadable dataset fixture exists on main: canonical dataset reads expose versioned metadata/advisory rights, not an authorized dataset download; existing synthetic participant_local data blocks raw export. Keep download unavailable and current permission Not evaluated until an authorized service decides the selected snapshot/output. No substitute private export or made-up entitlement was added.

Refs #100 #94 #96. #100 remains open for the historical Back-flake root cause, remaining original scope and exact new Pages/main acceptance. This is a focused partial UI completion, not full dataset-service delivery.
