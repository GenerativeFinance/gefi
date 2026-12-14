# Decision cards for #1254 to #1258

Prepared 14 December 2026 against `main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`
(Refs #1250, #1254, #1255, #1256, #1257, #1258). On that date no question has an answer and
no default has applied.

A card prepares a decision; it does not make one. The owner, or counsel where the issue
says so, answers **on the issue**. Session 01 then copies the answer into
`platform/docs/architecture/decisions.md` with its link and date. A proposed default is
not an answer. It may be recorded only on or after its date, and only as "default applied,
not decided", in a dated #1250 entry.

| Card | Issue | Decider | Questions |
|---|---|---|---|
| [`DEC-1254.md`](DEC-1254.md) | #1254 | Owner with counsel | 6 |
| [`DEC-1255.md`](DEC-1255.md) | #1255 | Founder (part 1); founder with legal (part 2); repository owner (part 3) | 7 + 4 + 3 |
| [`DEC-1256.md`](DEC-1256.md) | #1256 | Owner | 9 (also drafted as ADR-0002) |
| [`DEC-1257.md`](DEC-1257.md) | #1257 | Owner with counsel | 6 |
| [`DEC-1258.md`](DEC-1258.md) | #1258 | Owner | 9 |

## Deadlines, defaults and what may happen before them

Day 1 is Tuesday 15 December 2026 (#1250). "Settled" means answered, or default applied
and recorded.

| Date | What becomes possible on that date if no answer exists | Rows | Downstream issues that read them |
|---|---|---|---|
| 15 Dec 2026 (day 1) | The partner-results store default (private, outside the repository) may be recorded as applied | 1255-2d | #1251 |
| 24 Dec 2026 (day 10) | #1250 may record "default applied, not decided" for part 1 | 1255-1a to 1255-1g | #1278, #1279, #1261, #1293, #1294, #1289 label |
| 29 Dec 2026 (day 15) | Defaults for #1254, #1255 part 3, #1256 day-15 rows, #1258 | 1254-1 to -6; 1255-3a to -3c; 1256-1 to -4; 1258-1 to -9 | #1288, #1291, #1257 relabel, #1251 proposals; #1259, #1291 PR 2, #1295; #1271 to #1274, #1283; #1262 PR 2, #1264, #1268, ADR-0003 |
| 28 Jan 2027 (day 45) | Defaults for #1255 part 2, #1256 day-45 rows, #1257 | 1255-2a to -2c; 1256-5 to -9; 1257-1 to -6 | #1251, #1233, #106; #1284, #1274, #1253, #1282; #1252, #1253, #1293 |

**Permitted now (before any date), because it decides nothing:**
- drafting option analyses, ADR drafts (ADR-0002 is `Proposed`), templates, schemas and
  tests that work under every option (for example #1251's protocol and schema);
- correcting statements that are false today, citing `main` (#1291 PR 1);
- code that keeps today's refusals (production start-up, federation, payment, real data).

**Not permitted before the date, even as a draft merge:**
- writing a default into `decisions.md` as answered or applied;
- relabelling a blocked issue `state:ready` because of a default that has not applied;
- any public wording, certification row, region, provider or price that assumes an answer.

## Who answers what

Counsel-owned items (no AI session can stand in for them): #1254 questions 2, 3, 5 and 6
(perimeter, jurisdictions, narrative-output status, template review); #1257 rows 2 and 4
(retention review; FRED/ALFRED, ECB, USDA, NOAA and SEC source terms). Owner-only
operator items: #1256 section 11 of ADR-0002 (MFA claim check); naming two design partners
by day 15 (#1251).
