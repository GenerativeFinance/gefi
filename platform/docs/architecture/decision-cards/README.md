# Decision cards for #1254 to #1258

Prepared 14 December 2026; facts brought up to date on 15 December 2026 against `main` at
`49803a8932c1f57b92a8af2047cb36ede35c4fba` (Refs #1250, #1254, #1255, #1256, #1257, #1258).
Paths starting `apps/`, `packages/`, `services/` or `evaluation/` are under `platform/`.

A card prepares a decision; it does not make one. The owner, or counsel where the issue
says so, answers **on the issue**. Session 01 then copies the answer into
[`platform/docs/architecture/decisions.md`](../decisions.md) with its link and date.

**Status lives in one place.** The register `decisions.md` is the single record of each row's
status (`open`, `answered`, `default applied, not decided`, `superseded`). The cards and the
tables below do not restate it; they link the register rows. A proposed default is not an answer.
It may be recorded only on or after its date, and only as "default applied, not decided", in the
register with a dated #1250 entry.

On 23 December 2026 the owner answered 17 rows on #1255 to #1258 (register, E-1255A to E-1258B). On 24 December they answered the rest of #1255 part 1 (E-1255C), all of parts 2 and 3 (E-1255E, E-1255D), all of #1254 (E-1254A) and the rest of #1256 (E-1256D). On 25 December they answered the rest of #1257 (E-1257B), so every row has an owner answer. Counsel has not reviewed the answers to #1254, #1255 part 2 or #1257. The facts in each card are dated and describe the state before that.

| Card | Issue | Decider | Questions | Register rows (status) |
|---|---|---|---|---|
| [`DEC-1254.md`](DEC-1254.md) | #1254 | Owner with counsel | 6 | [1254-1 to 1254-6](../decisions.md#1254--entity-jurisdictions-regulated-activity-certification-wording-counsel) |
| [`DEC-1255.md`](DEC-1255.md) | #1255 | Founder (part 1); founder with legal (part 2); repository owner (part 3) | 7 + 4 + 3 | [1255-1a to 1255-3c](../decisions.md#1255--first-paid-workflow-and-design-programme-rules) |
| [`DEC-1256.md`](DEC-1256.md) | #1256 | Owner | 9 (recorded in ADR-0002) | [1256-1 to 1256-9](../decisions.md#1256--hosting-identity-verifier-sessions-region-tenancy-storage-adr-0002) |
| [`DEC-1257.md`](DEC-1257.md) | #1257 | Owner with counsel | 6 | [1257-1 to 1257-6](../decisions.md#1257--data-classes-sources-language-models-federation) |
| [`DEC-1258.md`](DEC-1258.md) | #1258 | Owner | 9 (rows 5 and 6 go to ADR-0003) | [1258-1 to 1258-9](../decisions.md#1258--evidence-and-gate-policy-adr-0003) |

## Deadlines and defaults

Day 1 is Tuesday 15 December 2026 (#1250). The "Status" column points at the register; it
never says whether a row is answered or defaulted.

| Date | What may be recorded on that date if no answer exists | Rows | Status | Downstream issues that read them |
|---|---|---|---|---|
| 15 Dec 2026 (day 1) | The partner-results store default (private store outside the repository). **Default applies from 15 Dec 2026 if unanswered — not a decision.** #1255 says "the store default applies from day 1"; the founder's answer is still due by 28 Jan 2027. | 1255-2d | [register row 1255-2d](../decisions.md#1255--first-paid-workflow-and-design-programme-rules) and its #1250 entry | #1251 |
| 24 Dec 2026 (day 10) | "Default applied, not decided" for part 1 | 1255-1a to 1255-1g | [register rows](../decisions.md#1255--first-paid-workflow-and-design-programme-rules) | #1278, #1279, #1261, #1293, #1294, #1289 label |
| 29 Dec 2026 (day 15) | Defaults for #1254, #1255 part 3, #1256 day-15 rows, #1258 | 1254-1 to -6; 1255-3a to -3c; 1256-1 to -4; 1258-1 to -9 | register rows for [#1254](../decisions.md#1254--entity-jurisdictions-regulated-activity-certification-wording-counsel), [#1255](../decisions.md#1255--first-paid-workflow-and-design-programme-rules), [#1256](../decisions.md#1256--hosting-identity-verifier-sessions-region-tenancy-storage-adr-0002), [#1258](../decisions.md#1258--evidence-and-gate-policy-adr-0003) | #1288, #1291, #1257 relabel, #1251 proposals; #1259, #1291 PR 2, #1295; #1271 to #1274, #1283; #1262 PR 2, #1264, #1268, ADR-0003, #1287 approvers |
| 28 Jan 2027 (day 45) | Defaults for #1255 part 2 rows 1 to 3, #1256 day-45 rows, #1257 | 1255-2a to -2c; 1256-5 to -9; 1257-1 to -6 | register rows for [#1255](../decisions.md#1255--first-paid-workflow-and-design-programme-rules), [#1256](../decisions.md#1256--hosting-identity-verifier-sessions-region-tenancy-storage-adr-0002), [#1257](../decisions.md#1257--data-classes-sources-language-models-federation) | #1251, #1233, #106; #1284, #1274, #1253, #1282; #1252 criterion 6, #1253, #1293 |

No default other than 1255-2d can apply before 24 December 2026.

**Permitted now (before any date), because it decides nothing:**
- drafting option analyses, ADR drafts (ADR-0002 is on `main` as `Proposed`, #1351), templates,
  schemas and tests that work under every option (for example #1251's protocol and schema,
  merged in #1348);
- correcting statements that are false today, citing `main` (#1291);
- code that keeps today's refusals (production start-up, federation, payment, real data), and
  mechanisms that leave the open choice in configuration (for example #1332's issuer file, which
  keeps `mfa: null` and both issuers).

**Not permitted before the date, even as a draft merge:**
- writing a default into `decisions.md` as answered or applied;
- relabelling a blocked issue `state:ready` because of a default that has not applied;
- any public wording, certification row, region, provider or price that assumes an answer.

## Who answers what

Counsel-owned items (no AI session can stand in for them): #1254 questions 2, 3, 5 and 6
(perimeter, jurisdictions, narrative-output status, template review); #1257 rows 2 and 4
(retention review; FRED/ALFRED, ECB, USDA, NOAA and SEC source terms). Owner-only
operator items: the ADR-0002 section 11 MFA claim check (#1256); the Cloudflare check for a
deployed root Worker `gefi` (#1256 row 1256-1); naming two design partners by day 15 (#1251).
Gate approvers and the external tester are named only by the #1258 answer; no session acts as
either.
