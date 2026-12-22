# Institutional pilot decision packet, 20 December 2026

Prepared for owner review against `main` at
`4a7e14802f5c04113ff79eb0e55de62fc6fdaa50`. [#1250](https://github.com/GenerativeFinance/gefi/issues/1250)
sets the sequence and [the decision register](../architecture/decisions.md) records decisions.
This packet gives reviewers the evidence and questions to resolve on the respective issues.
Private approvals, contracts, participant records and deployment evidence stay in the approved
restricted systems. No partner test, proposal delivery, purchase or production review was run
for this packet.

## Owner decisions to bring to review

| Decision and deadline | Evidence going into review | Record needed before downstream work |
| --- | --- | --- |
| First workflow, buyer, public wording and freeze, founder by 24 December ([#1255 part 1](https://github.com/GenerativeFinance/gefi/issues/1255)) | GF-M32 and GF-M38 have routed versions in the [model register](../financial/model-evidence-register.json). GF-M31 is in the reproduction suite. The same register lists a routed GF-M39 version but no routed GF-M40 version. This is engineering feasibility evidence. | Choose a workflow and buyer, label the pack's validated scope, name accountable model owners, and decide how to compare a second workflow while retaining the catalogue freeze. |
| Entity, jurisdictions, regulated activities and counsel, owner with counsel by 29 December ([#1254](https://github.com/GenerativeFinance/gefi/issues/1254)) | The [pilot template](../commercial/pilot-template.md) has placeholders for the legal party and review. The public certification wording correction merged in [#1340](https://github.com/GenerativeFinance/gefi/pull/1340). | Record signatory and entity, permitted buyer and data jurisdictions, prohibited activities, publication wording and the dated counsel review of the exact template. Keep narrative outputs for qualified review pending the scope decision. |
| Design programme, repository owner by 29 December ([#1255 part 3](https://github.com/GenerativeFinance/gefi/issues/1255)) | The [design brief](https://github.com/GenerativeFinance/gefi/issues/94) and [institutional roadmap](https://github.com/GenerativeFinance/gefi/issues/1513) define different acceptance audiences. Historical screens and the original queue contain unverified claims. | Record roles and result-origin labels, the board-to-source evidence required for acceptance, and approved disposition of historical sources. Archive work follows #1290 and #1291's shared-file order. |
| Hosting and identity, owner by 29 December, with region, tenancy and stores by 28 January ([#1256](https://github.com/GenerativeFinance/gefi/issues/1256)) | [ADR-0001](../architecture/ADR-0001-canonical-platform.md) keeps one canonical API. [ADR-0002](../architecture/ADR-0002-deployment-and-identity.md) is proposed. [#1424](https://github.com/GenerativeFinance/gefi/pull/1424), [#1735](https://github.com/GenerativeFinance/gefi/pull/1735) and [#1737](https://github.com/GenerativeFinance/gefi/pull/1737) are open candidate slices for readiness, local storage parity and restore isolation respectively. | Choose hosts, assurance requirements, verifier and session issuer. By day 15 record only the observed assurance claim names and values from an approved partner-like login. Then select jurisdiction-aligned region, tenant model, record and limiter stores, secret ownership and recovery. #1283/#1284 need these inputs and authorized staging. |
| Data classes and rights, owner with counsel by 28 January ([#1257](https://github.com/GenerativeFinance/gefi/issues/1257)) | #1251 permits fictional test inputs. The owner decision and [provider procurement evidence](https://github.com/GenerativeFinance/gefi/issues/1515) are prerequisites for wider use. | Approve source-by-purpose scope, provenance, vintage, licences and downstream export/retention restrictions. Resolve permitted locations and subprocessors, data retention/deletion and use with language models. Record source terms in #1252 and enforce lifecycle under #1253. Real customer financial inputs require #1287. |
| Evidence thresholds, review and gate authorities, owner by 29 December ([#1258](https://github.com/GenerativeFinance/gefi/issues/1258)) | The [evidence labels](https://github.com/GenerativeFinance/gefi/pull/1341) distinguish evidence states. [#1270](https://github.com/GenerativeFinance/gefi/issues/1270) and [#1279](https://github.com/GenerativeFinance/gefi/issues/1279) define independent review and pack reproduction work. | Record allowed review scopes, who qualifies as independent, preregistration and retrospective rules, the ADR-0003 bias-control decision and demo scope, gate approvers, break-glass holder and external tester. |
| Commercial route, pricing and private results store, founder with legal by 28 January ([#1255 part 2](https://github.com/GenerativeFinance/gefi/issues/1255)) | The [protocol and schema](../commercial/workflow-test-protocol.md) support aggregate reporting. #1250 says the private-store fallback may apply from day 1 if unanswered. [#1233](https://github.com/GenerativeFinance/gefi/issues/1233) still separates compute metering from a commercial authorization. | Name the approved private store and custodians. Choose the contracting, billing and entitlement route, terms, refund/escalation and trial or marketplace policy. Record any fallback through #1250 with its date and source. |

The #1251 protocol entered main through [#1348](https://github.com/GenerativeFinance/gefi/pull/1348)
and [#1459](https://github.com/GenerativeFinance/gefi/pull/1459). Request owner approval of the exact
protocol revision before any session. Request a dated counsel review of the template before any
proposal is sent. Day 15 calls for two partner rows or a reasoned `not_run` record, and day 90
calls for five tests and two proposals by stage. Only the [count template](../commercial/tracker-count-template.md)
belongs in #1250. No authorized private counts were reviewed.

## Draft continuation test for #1516

[The roadmap](https://github.com/GenerativeFinance/gefi/issues/1513) proposes a recurring
13-week cash review tied to a 24-month plan. The #1255 decision card proposes fund reporting as
the next workflow. The venture pack is the initial comparison candidate. Ask the founder to
record an explicit ranking and exclusions after reviewing observed results in
[#1516](https://github.com/GenerativeFinance/gefi/issues/1516).

| Candidate | Decision to score in a fictional fixture | Status quo to run in the same session |
| --- | --- | --- |
| Venture round pack | Price a round, identify whether cash lasts to the financing date, record dilution and obtain a separate reviewer decision on the exact result. | Partner's usual method replayed with equivalent fictional inputs. |
| Recurring cash review | Identify the first unfunded week and the distinct monthly runway implication. Explain balances, restrictions and the source vintage before a reviewer decides. | Partner's usual rolling cash review, with matched dates, currencies and information cutoff. |

Before recruitment, the facilitator records the actual role, cadence and baseline for each
participant. A separate reviewer reads the retained result. The budget holder states the
procurement decision. The product and independent review owners freeze the scoring key and
thresholds before first observation. Across the five planned sessions, alternate the two workflow
orders and preassign opposite status-quo versus pack order within each matched task; preserve
the fifth session's imbalance in the report. Measure completion time to the correct answer,
missed funding gaps and material explanation errors, review time, reuse intent and procurement
blockers. Report attempted, missing and adverse outcomes for each arm. Record paired time only
where both arms produced a correct decision.

Suggested decision rules for approval before recruitment:

- **Stop affected scope** after a material gap is missed, the wrong result is approved or data
  is disclosed outside the permitted scope. Resumption requires a successful retest.
- **Narrow** if fewer than four of five sessions have paired, correctly reviewed observations,
  the median time to a correct decision has not improved, or costs and procurement are unresolved.
  The proposed four-pair floor allows one missing pair and keeps it visible. This small
  formative sample supports a scope decision, with no population-wide effectiveness estimate.
- **Consider a limited continuation** only if the preceding criteria are met and the owner
  authorizes terms supported by a budget holder. Assess workspace allowance and capped run
  quote separately, with onboarding, rights, compute, reviewer and support costs for each.
  Track quoted, accepted, paid and repeated use as distinct observations.

## Exact-candidate release evidence for #1287 and #1579

The [P0 register](../../security/release-gates.json) and
[review template](../security/gate-reviews/p0-record-template.md) are the checklist of record.
The [retained no-candidate packet](../security/gate-reviews/packet-2026-12-14-no-candidate.json)
has 11 rows, seven blocked and four not run. Its candidate identifiers and review date are
null. Local evidence and tests at a source commit can nominate checks for the release candidate;
they cannot satisfy deployed identity, tenant isolation, agreements or independent review.

1. Assign a candidate commit, migration identity, configuration, manifest and image digests.
   Collect evidence for identity and MFA, tenant denial, durability, encryption and secret
   separation, classification and deletion, provider agreements, incident response, candidate
   scans and SBOMs, operator access, restore and recovery, and the external isolation assessment.
   Preserve each finding and link its disposition. #966, #1286, #1284 and #1285 supply candidate
   evidence. #1258 supplies authority.
2. Define independently releasable scopes before starting the
   [#1579 rehearsal](https://github.com/GenerativeFinance/gefi/issues/1579). Use two fictional
   institutions and distinct analyst, reviewer and auditor roles. Reproduce a corrected
   baseline/challenger cash decision from an authorized snapshot, verify the approved digest
   and scoped report, and test lost delivery acknowledgement, revocation and recovery.
   Record exact run and artifact identities, elapsed time, cost basis, decision errors and
   missing evidence. Exercise stale input, failed job, cap breach, restricted export, recalled
   model, a late callback and feature shutdown while checking the second institution.
3. Keep the funding rehearsal separate. If enabled for the fixture, pin an official notice
   fixture, withdraw and replace it, approve the redacted package, and tie the synthetic
   milestone to the exercise award. Leave actual submissions and money movement disabled.
4. Require the authorized decision record for each scope, with an independent reviewer,
   exact candidate and explicit thresholds. Missing required evidence blocks that scope.
   The [runtime production gate](../../apps/api/src/runtime-config.ts) still requires an
   authorizing record. Promotion or real-data use requires the separate authorized process.
   On a formal no-go, link the remediation for each unmet row from #1250.

## Programme readback

Keep [#57](https://github.com/GenerativeFinance/gefi/issues/57),
[#1250](https://github.com/GenerativeFinance/gefi/issues/1250) and
[#1513](https://github.com/GenerativeFinance/gefi/issues/1513) open. Continue the
[15 December acceptance ledger](../architecture/acceptance-ledger-2026-12-15.md) with
criterion-level observations. Existing work on [#1483](https://github.com/GenerativeFinance/gefi/pull/1483)
owns the #1291 register and stale-document reconciliation;
[#1580](https://github.com/GenerativeFinance/gefi/pull/1580) is a design-reference change for
#1513. Neither scope can imply owner approval, study completion or a release decision.
