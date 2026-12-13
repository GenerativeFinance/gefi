# Basel controls project policy verification

Refs [#196](https://github.com/GenerativeFinance/gefi/issues/196). The checked version is
`basel-rwa-controls-1_0_0`, the separate input-control profile merged in
[#756](https://github.com/GenerativeFinance/gefi/pull/756). The test verifies the declaration,
its full producer dependency closure, and the merged public synthetic example. The fixture
uses book-level EUR with two minor digits on 2026-12-07. Its exact figures are 78 minor units
of RWA, 19 of CET1, 22 of Tier 1, and 24 of total capital.

The numerical pack is `synthetic-controls-pack` version `research-1`, jurisdiction `research-only`,
effective from 2026-01-01. Its full content SHA-256 is
`f06c544338a3422807ca5d9066c005aa8a94b7b2ab2b9d9d8a34a89fd86e6ab4`.
The example is accepted as a synthetic test fixture. The producer retains
`rule_pack_supplied_not_reviewed` for regulatory use.

## Project policy and retained result

A disposable PostgreSQL project enrolls the canonical rule-pack bytes as a versioned synthetic
snapshot. The existing authenticated dataset API permits `derived_artifact` under project use
policy v1. The test runs the pinned Python producer and stores the resulting artifact through the
shared manifest, attempt, evidence and receipt repositories. The reopened manifest and result
bind the model version, rule-pack identity and bytes, source snapshot, project use policy,
currency and minor-unit scale, and output receipt. A separate repository connection verifies the
artifact bytes and SHA-256 through the normal receipt endpoint.

A missing mathematical pack returns `INPUT_FIELDS` on `rulePack`. Revoking the project data
use policy reports `rights_expired_revoked_or_incompatible` with the quarantine action. A
retry fails with `run_binding_unavailable` and artifact access returns HTTP 403. The original
result and receipt remain readable as metadata under the current project grant.

The authenticated catalogue reports the model as planned, and the exact runtime version is
absent from the product execution dispatch. The calculation above runs in the fixture harness.
New authorized execution requires a reviewed adapter registered for `basel-rwa-controls-1_0_0`,
an eligible deterministic project activation for that exact declaration and producer, and an
operator-approved, effective jurisdictional rule-pack digest bound to the project, reporting
date, available source snapshot and permitted use. The regulatory owner must validate
paragraph-level references, approach eligibility and capital adjustments.

The separate aggregate floor and buffer arithmetic from [#700](https://github.com/GenerativeFinance/gefi/pull/700)
stays distinct. [#906](https://github.com/GenerativeFinance/gefi/pull/906) tests the admitted credit
to aggregate handoff for the original `basel-rwa-1_0_0` and reports separate exposure-rule and
aggregate-policy identities. Those observations retain original book-level EUR and supply no
per-exposure FX provenance. The registered GF-M84 study and its outcome remain unchanged.

## Replay

Create an empty loopback PostgreSQL database named `gefi_basel_project_policy_test`, set
`TEST_BASEL_PROJECT_POLICY_URL` to its connection URL, and run from `platform/packages/db`.
`TEST_BASEL_PROJECT_PYTHON` can point to a supported Python executable. The suite applies
repository migrations and only uses the public synthetic example.

```sh
pnpm exec vitest run tests/basel-project-policy.test.ts
```
