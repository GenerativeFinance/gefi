# Combined main acceptance review for #77

Base: main `76d858b93ece8b6f25f264e7eb997aeec093a9d6`, containing both #459
(merge `91d0cf8d`) and #465 (merge `a6fbff6f`). The issue was closed by #465,
but their combined state had a failing assurance equality test: the API's fifth
`numericalVerification:not_run` state was absent from the dashboard. Budget.tsx
also still promised per-round calibrated Gaussian noise and automatic period resets.
The initial dashboard run with the new assertions was 37 passed / 7 failed / 0 skipped.

Source `3a55ac8e171cceb0cfeeb25ac8fb963a2fddb226` fixes the dashboard and
passes 44/44 render/assurance tests, zero skips, plus TypeScript and Vite build.
The 35 federation/node-agent assurance tests and the 56 real workerd/D1/R2 checks
passed at preceding source `9a34bf98`; only the asynchronous render assertion
changed afterwards. The original #459/#465 reports remain unchanged.

| #77 criterion | Current evidence |
| --- | --- |
| Reconstructible masks unavailable to private production | `reference-assurance.test.ts` reconstructs the public mask, refuses implicit/injected masking, and rejects required private capabilities. workerd refuses private create/submit/aggregate before object, intent, receipt or round mutation. |
| Hash-shaped SGX/Nitro never verified | `assurance.test.ts` refuses generators and caller flags; workerd refuses both hardware labels. Dashboard renders neutral claimed/unverified labels. |
| Separate protocol, DP, hardware and financial states | API and dashboard now agree on five independent states, also separating numerical verification. Render tests inspect the actual capability rows. Provider/federation counter views explicitly establish no measured DP expenditure. |
| Required unavailable capability blocks requests | workerd records actual 503 refusals and side-effect counts; public reference is the explicit dev-only control. Masked input does not fall back to public plaintext. Dashboard flags stay disabled. |

`report.json` retains normalized named test results and exact source hashes.
`workerd.json` retains request/expected/observed status and side effects, using
local disposable Miniflare/workerd with synthetic public vectors. Tool versions
are in those reports; this is not a deployed Cloudflare measurement.

The supported platform UI was source-reviewed at the base revision:
`platform/apps/web/src/app/(workspace)/evidence/proof-profile/page.tsx` and its
recorded proof data keep numeric verification, application binding, privacy and
hardware statuses separate. The evidence page labels secure aggregation not
integrated. No fresh browser/deployed-platform run is claimed by this review.

Exact reference mechanism IDs remain `gefi.public-seed-mask.fixture.v1`,
`gefi.mulberry32-gaussian.fixture.v1`, `gefi.stub-quote-shape.v1`; hardware verifier
is null. This change supplies no private aggregation, validated production DP,
vendor quote verifier or financial approval. Those are independent capabilities,
not prerequisites for honestly refusing them under #77. Closure is conditional
on this finishing change reaching main.
