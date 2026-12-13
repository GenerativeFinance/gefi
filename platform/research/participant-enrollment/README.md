# Project enrolment options for #63: test-only reference and acceptance matrix

**Status:** the owner has not recorded a decision. This folder enables nothing. Nothing on the platform imports it, and
it adds no migration, route, schema field or signed encoding. Its only job is to show, in executable form, what each
option proposed on [#63](https://github.com/GenerativeFinance/gefi/issues/63#issuecomment-7569572386) (D1–D6) does to
project scope, frozen-roster history, later revocation, retries and restore.

- `reference.mts`: an in-memory model of the proposed append-only decision chain, roster freeze and admission. Options
  are switches; `RECOMMENDED` holds the default proposed for each choice.
- `matrix.test.mts`: rows E1–E22, run once for each option where the choice changes observable behaviour.

Fixtures are synthetic organizations, projects and participants. Keys are 64-hex fingerprints, so there is no key
material, signature or secret. Presenting the frozen fingerprint stands in for the existing Ed25519 check in
`apps/api/src/contributions.ts`, which this reference does not replace.

## Run

From `platform/`:

```bash
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../research/participant-enrollment/matrix.test.mts
```

## Matrix and what each option does

| Row | Case | Recommended option | Alternative, where tested |
|---|---|---|---|
| E1 | Participant enrolled in the organization only, round on a project model | Roster refused (403), nothing written | — |
| E2 | Enrolled in project-beta, round on project-alpha | Refused; the project-beta round is admitted | — |
| E3 | D1 project binding | `policy_v2`: projectId is inside the signed policy hash; the contribution keeps today's v1 fields, and adding `projectId` is refused | `contribution_v2`: the policy carries no project; each contribution must carry the round's projectId, so a missing or wrong one is refused |
| E4 | D4 revocation after freeze | New contributions refused (403); roster, quorum and denominator unchanged; aggregation 409; the earlier receipt kept; replay of that receipt refused | — |
| E5 | D5 re-enrolment | `new_rounds_only`: the old round still refuses, a new round admits | `readmit_frozen`: the old round admits again. Under both, a revoked participant is refused until a new decision exists |
| E6 | D6 key rotation | The new decision supersedes the old one; the frozen round accepts only the frozen key; a duplicate fingerprint in one roster is refused | — |
| E7 | D3 permission | Enrol and revoke need the enrol permission **on that project**; a reader, another project's enroller, or a different permission name is refused (404) | — |
| E8 | History | The ordered enrolled → revoked → enrolled chain; returned and stored decisions are frozen; revoking a non-enrolled participant gives 409 | — |
| E9 / E9b | Concurrency and retry | Two concurrent enrolments: one commits, the other gets `concurrent_decision`; an identical retry replays; a changed retry under the same key conflicts. Contribution retry replays the receipt (200); changed content 409 | — |
| E10 | Participant from another organization | Refused | — |
| E11 | D2 organization-level model | `refuse`: 409 `project_required` | `labelled_organization_path`: admitted, with `enrollmentScope: organization_legacy_unscoped` and no decision ids |
| E12 | Contribution bound to another round's policy hash | Refused | — |
| E13 | Backup and restore | The restored state is byte-identical and gives the same reads, refusals and receipt replays. A snapshot missing a roster's decision, with an altered policy, or with a second chain head is refused | — |
| E14 | Negative controls | Bypassing the project check, the fingerprint check or the revocation check each lets the guarded case through | — |
| E15 | Enrolment after freeze | A participant enrolled after a round froze is refused by that round (403). The frozen policy, its hash and its denominator are unchanged. A new round admits the participant. | — |
| E16 | Repeated revocation | The same idempotency key replays the decision. A new key gets 409 `not_enrolled`, and changed content gets 409 `idempotency_conflict`. The chain grows once. | — |
| E17 | Point-in-time restore | An older snapshot lacks the later revocation and receipt. Replaying both under their keys gives identical decision and receipt ids, and the restored state then matches the original byte for byte. | — |
| E18 | Enrolment states | Never enrolled, pending, enrolled and enrolled-then-revoked are each distinguishable from the decision chain alone (`status`, `history`). Revoking a participant who was never enrolled, or who is only pending, gets 409. | — |
| E19 | Pending enrolment | A `pending` decision never enters an approved roster (403), and no round is written. A later `enrolled` decision is appended, and only then is the participant admitted. | — |
| E20 | Repeat reads | The frozen roster, its decision-id cutoff and its policy hash read identically, including after later revocation, re-enrolment and new enrolments. The history is append-only: an earlier read is a prefix. | — |
| E21 | Quorum versus roster | `quorum` is the minimum participating subset (1 to the roster size, otherwise 400 `invalid_quorum`). The denominator stays the whole approved roster. `aggregate` reports participating and roster separately. A later revocation changes neither. | — |
| E22 | Round opened once | A round's policy (roster, quorum, denominator) is fixed when it opens. An identical `createRound` replays the opened round. A different quorum or roster under the same round id is 409 `round_exists`, and the refused request changes neither the round nor its receipts. Negative control: with redefinition allowed, lowering the quorum releases the aggregate early. | — |

## Findings for the owner

1. **D5 and D6 interact.** The roster binds a decision id, so a strict reading of D5 ("a new decision does not re-admit
   to old rounds") would also lock a participant out of frozen rounds after a plain key rotation. The reference treats
   only an intervening **revocation** as ending admission to an old round; a rotation keeps it, with the frozen key
   only. The owner should confirm that reading.
2. **Rotation needs the registered key to change too.** A rotation decision alone does not make new rounds possible:
   E6 shows that roster freeze refuses when the participant's registered key differs from the decision's fingerprint.
   That ties D6 to the separate "authorised participant and key registration" dependency listed in the 9 December
   reconciliation.
3. **Replay after revocation is refused (E4)**, matching main's behaviour after organization suspension (#846). If the
   owner wants already-accepted receipts to replay after revocation, E4 and the admission order must change.
4. **Restore is point-in-time (E17).** A snapshot taken before a revocation re-admits that participant until the
   later decision is replayed. Decision and receipt ids are deterministic, so replaying under the original idempotency
   keys converges exactly. The owner should decide whether admission stays closed after a restore until decisions
   recorded after the backup are replayed, for example from a decision journal kept outside the backup. This
   reference does not choose.

## D1–D6 to acceptance cases

| Decision | Cases that change with it | Cases that hold under every option |
|---|---|---|
| D1 project binding | E3 (both variants), E12 | E1, E2, E15 |
| D2 organization-level models | E11 (both variants) | E1 |
| D3 enrol permission | E7 | E10 |
| D4 revocation after freeze | E4 | E16, E21, E22 |
| D5 re-enrolment | E5 (both variants) | E18 |
| D6 key rotation | E6 | E8, E20 |
| (no decision: invariants) | — | E8, E9, E9b, E13, E14, E17, E19 |

## Dependencies outside this reference

- **Participant key administration:** finding 2. A rotation decision needs the participant's registered key to change
  through an authorised registration path. That path is not on main and is not modelled here; fingerprints are
  synthetic.
- **Identity relay (#61, #1047):** `decide` and `history` take an already-authenticated actor. In production that actor
  comes from the canonical API's verified identity, through the private relay. Until the relay is deployed (an owner
  gate), no enrolment route can authenticate an administrator.

## Which cases become blocking only after an approved implementation

Today nothing imports this reference, so no case gates main. Once the owner records D1–D6 and an implementation
lands, these rows become blocking tests against the real repository and API:
- **Always:** E1, E2, E4, E8, E9, E9b, E10, E13, E14, E15, E16, E17, E18, E19, E20, E21, E22.
- **The chosen variant only:** E3, E5, E6, E7, E11, E12. The other variant's row is dropped.

The decision on E17 (whether admission stays closed after a restore until decisions recorded after the backup are
replayed) also sets that implementation's restore runbook.

## Migration ownership (for the owner's migration, not added here)

On main `7a6ce559`, the last migration is `0028_governance_decision_binding.sql`. Two open PRs already hold the next
numbers:

| PR | Migration | Owner / claim |
|---|---|---|
| #1003 (`ac081f2e`, branch `claude/s01-82-idempotent-model-create`) | `0029_model_scenario_idempotency.sql` | S01 |
| #1050 (`59007ba1`, branch `claude/s01-85-lapsed-artifact-handling`) | `0030_dataset_artifact_handling.sql` | Claimed by Session 02 on #85 |

Neither touches `participants`, `round_roster` or contribution code. An enrolment migration would therefore be 0031 or
later, depending on merge order, and it belongs to the component owner (API and persistence).
