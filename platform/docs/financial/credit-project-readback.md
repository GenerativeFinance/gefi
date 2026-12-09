# Credit Oracle project evidence readback

Refs [#119](https://github.com/GenerativeFinance/gefi/issues/119). The permitted fixture uses a disposable PostgreSQL project, a controlled identity, a current project grant and two public synthetic rows from the [#827 retained decision review](https://github.com/GenerativeFinance/gefi/pull/827). It executes the existing score review reader on the original result bytes without scoring borrowers, fitting coefficients or changing an archived attempt. The existing project API reads the resulting evidence and artifact receipts through a separate repository connection.

## Exact identities and outcomes

The model declaration is `credit-oracle-1.0.0`, registry version ID `credit-oracle-1_0_0`. The retained scorecard is `retail-pd@1.0.0` with a 12-month `dpd90-12m` event, SHA-256 `8723616c05023915c9564f436c679239c4151b8f671302425ece5f23566f9234`. Its decision policy has no separately issued registry version. The exact policy revision is identified by SHA-256 `fbb364fc6b4046e1316c94ca74356e795b5b064c921ee5814d1d32c473867fd3`. Approval is below 5%, decline is at or above 30%, and the thin-file minimum is three tradelines. Neither case has a recorded reviewer decision.

| Retained case | Score outcome | PD | Expected loss (USD minor) | Project evidence |
| --- | --- | --- | --- | --- |
| Authored reference-imputed tradelines | Completed | 0.119202922022 | 53641 | `passed`, retained score available |
| Required DTI absent | Unavailable | null | null | `blocked`, missing required input |

Both records require manual escalation. The two preserved score digests end in `673992` and `309a`, respectively. Each project result binds its scorecard, policy, declaration and score digests through its manifest configuration digest. Each returned receipt points to the exact score and review bytes. Changing either the policy or score digest fails ingestion. A second project and a revoked reader are refused. The historical GF-M06 final study remains inconclusive at `ceab0b7fb1afd20da939054944e6eb0287ba44d39cf5bd957106c82a138dad59`.

The [#895 policy sensitivity study](https://github.com/GenerativeFinance/gefi/pull/895), reviewed at `618ea79c4ded67f2ba1684649cd75e007642f805`, compares fixed synthetic decisions. Its baseline uses 5% and 15% cutoffs under its own v1 plan. The five policy tests and the retained report digest were verified on that head. Those policies stay separate from the 5% and 30% configuration of the retained project cases.

## Reproduce

From `platform/packages/db`:

```sh
node node_modules/vitest/vitest.mjs run tests/credit-project-evidence.test.ts
TEST_CREDIT_PROJECT_EVIDENCE_URL=postgresql://postgres@127.0.0.1:5432/gefi_credit_project_evidence_test \
  node node_modules/vitest/vitest.mjs run tests/credit-project-evidence.test.ts
node node_modules/typescript/bin/tsc -p tsconfig.integration.json --noEmit
```

The second command expects the dedicated loopback database. It applies the existing migrations. `TEST_CREDIT_PYTHON` can select the interpreter for the normal review reader.

## Owner handoff

The authorized project registry reports `planned` with no active prediction capability. The exact registry version lookup returns 404 in this fixture, and the existing execution adapter lists no Credit Oracle producer. Live execution requires owner-approved model and scorecard configuration with the immutable decision policy, a permitted project dataset snapshot and current rights, a registered source/runtime with prediction activation, and a run-to-receipt binding for that producer. Retained historical admission still needs an authorized source and policy for missing historical timestamps. See the [retained-admission owner notes](https://github.com/GenerativeFinance/gefi/pull/759). Institutional calibration and subgroup validation and the permissioned reviewer/workspace flow remain pending.
