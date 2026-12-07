# Contribution review versus reward approval (#90)

S04 supplies the existing public synthetic method, versioned review policy,
actual artifact/manifest consumption and manipulation evidence. S01 owns the
durable approval and payment operation. No new issuer, schema or ledger is
defined here. A rail, admin role, KYC entry or research score is insufficient.

## Eligibility and evidence to bind in the owner operation

- The independently authorized project/round and accepted result, manifest,
  report receipt and byte digest, exact evaluation method and selected reward
  policy revision. Check current access and revocation at consumption.
- Data/model versions and permission for evaluation separately from training;
  registered protocol, payoff/proxy label, cohort, attempts and uncertainty.
  This synthetic study establishes its declared fixed-predictor MSE game only.
- Exact recipients, enrolled identities, payout addresses, currency/unit,
  allocation rule and amounts. Negative research scores remain signed; any
  clamping, normalization or conversion to money needs its own declared policy.
- A reviewer authorized independently of the score producer. Record permission,
  decision and supporting evidence; client flags never supply approval.
- A declared challenge deadline and disposition. An unresolved dispute, changed
  evidence, revoked permission or expired approval prevents dispatch. Preserve
  challenged/rejected decisions and subsequent reviews instead of overwriting
  results. This document does not set commercial terms or a default deadline.

## Executable conformance cases to compose with the owner interface

| Case | Required owner outcome |
|---|---|
| Legacy count-share or consensus-target score; configured rail and KYC | Refuse before financial dispatch or round closure (actual Worker case now passes). |
| Forged approved/verified/method fields; concurrent identical and changed requests | Refuse without a payout row or closure (actual Worker cases now pass). |
| Valid review bytes, foreign round/project, substituted receipt or amount/recipient | Deny at owner binding/current authorization; a digest alone grants no authority. |
| Producer tries to approve own score or approval lacks permission | Separate evaluation from approval; deny money movement. |
| Dispute opened, approval revoked or evidence access withdrawn before dispatch | Keep historical review; prevent dispatch under the old decision. |
| Identical authorized retry | Return original durable operation/receipt, never pay twice. |
| Changed release under the same identity | Conflict; obtain a new reviewed decision rather than reuse authorization. |
| Crash before dispatch versus uncertain/confirmed financial dispatch | Reconcile through the existing durable effect identity; never erase a possible payment or retry it as a new transfer. |
| Protected holdout used by evaluation | Require the approved disclosure mechanism and durable expenditure, including repeated subset evaluations; private epsilon remains unavailable here. |

Only the first two rows are implemented by the legacy refusal. The existing
TypeScript research consumer separately tests artifact, scope, method, policy
and context substitutions using the accepted in-memory repositories. It is not
the owner payment service or a durable financial authorization test. #90 remains
open until the approved positive operation and required integration evidence
exist on main. All original synthetic manipulation/cohort outcomes are retained.

Legacy Worker score labels (Session 03). `GET /v1/federation/contributions/:tenant_id`
and the round aggregate response now name each legacy row's actual method,
identified by the stored permutation count: `legacy-worker-declared-sample-count-share`
(an allocation proxy over unverified self-reported counts) or
`legacy-worker-tmc-shapley-consensus-alignment` (an experimental score against a
target derived from the participants' own updates). Both carry
`heldOutEvaluation: not_run`, `causalModelValue: not_established`,
`reviewedMethod: null` and `payoutEligible: false`. Neither is the reviewed
held-out `exact-uniform-fixed-predictor-coalition-shapley-v1` payoff.
