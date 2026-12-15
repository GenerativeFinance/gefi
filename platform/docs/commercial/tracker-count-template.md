# #1250 partner, test and proposal count template

Status: template (Refs #1250, #1251). The count comments on #1250 for day 15
(29 December 2026), day 45 (28 January 2027) and day 90 (14 March 2027) use this shape.
They hold **counts only**: no partner names, contact details, company figures or quotes.

Fill each number from the private results store at the time of posting. Do not post a
count before its day, do not round up, and never count an intended or scheduled session
as held. Write `0` with a `not_run` reason rather than leaving a row out.

```markdown
**#1251 counts · day {{DAY}} ({{DATE}})** · protocol revision `{{PROTOCOL_COMMIT}}` · template revision `{{TEMPLATE_COMMIT}}`

| Item | Target by this day | Count | By status | Evidence or reason |
|---|---|---|---|---|
| Partners recruited | day 15: 2 | {{N}} | passed {{n}} · not_run {{n}} · blocked {{n}} | private store record ids only (P-…), or the `not_run` reason |
| Workflow tests held | day 90: 5 | {{N}} | passed {{n}} · failed {{n}} · inconclusive {{n}} · blocked {{n}} · not_run {{n}} | T-… ids, or the reason |
| Measures taken (of 5 per test) | 5 × tests | {{N}} | per measure: task time {{n}}, quality {{n}}, review time {{n}}, cost {{n}}, renewal {{n}} | reasons for each `not_run` |
| Proposals | day 90: 2 | {{N}} | drafted {{n}} · sent {{n}} · accepted {{n}} · declined {{n}} | PP-… ids; counsel review date or `not_run` |
| Counsel review of the pilot template | before any proposal is sent | {{done / not_run}} | — | date and template revision, or reason |
| Owner approval of the protocol | before the first test | {{done / not_run}} | — | link to the approval comment naming the revision |

Decision state read for this count: #1255 part 1 {{answered / default applied, not decided / open}}, part 2 {{…}}; #1254 {{…}}; #1287 {{go / no-go / not held}}.
```

Notes:
- Holidays are an accepted `not_run` reason for the day-15 partner count (#1251).
- A test on a build that could not execute a step is `blocked`, with the PR it waits on.
- The day-90 comment also states whether the workflow was useful enough to pay for, citing
  the counts; it does not state it from intent alone.
