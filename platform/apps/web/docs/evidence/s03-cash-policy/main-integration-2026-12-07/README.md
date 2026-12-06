# Preserved #594 integration to main

Candidate2574d0f0bf6307f254ef081f78b27fc1ac06e5c3 merges current maina4498c500694cbd03353bd0ebed35626c7f5a59a into existing policy parent905ba822dae09be91fad3c7cd0c4439318fec1e4. #592 merged before #594 merged into that former parent; main therefore omitted the policy component. S01 confirmed no competing integration candidate.

All existing #567/#594 implementation and evidence commits are preserved, including c667b68782cbed9c16bef3e8f885e65a2a4e921c. No implementation was recreated. The four production policy/authorized-cash files are byte-identical to c667b687 (git diff --exit-code passed); main's newer shell, portfolio, Learning, collaboration, controlled scenario comparison and cash-history changes are retained.

Actual integrated commands from platform with Node24.22.3/pnpm10.33.3:

```sh
CI=true pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
```

187 tests passed, zero failed/skipped; typecheck, lint and production build passed. The existing pages-entry.mjs anonymous-default-export lint warning remains. Full actual outputs are adjacent, with checksums. These are fresh integrated executions; the parent main-acceptance-2026-12-06 evidence remains attributed to its own source.

Preserved actual browser/API evidence covers exact tenant/project/dataset/provider/snapshot/policy-digest binding, actual scoped grant loss/restoration, injected503 recovery at1440/1024/390, held-response C→A→C refusal and focus correction. That earlier execution is not relabelled a new run. Original6-case real Hono/PostgreSQL service conformance and its fixture policy mutation remain historical evidence; no database was seeded or modified again for this integration.

Existing exact c667b687 Pages https://64ce4905.gefi-1ns.pages.dev succeeded20:57:33Z. The new integrated Pages source and browser readback remain pending; a provisioned owner runtime/session is a separate gate. No hosted positive execution, privacy approval or disclosure permission is inferred. Refs #101 #88 #94 #96; whole design issue101 remains open.
