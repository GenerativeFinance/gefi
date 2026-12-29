# Support cases

Work item [#2334](https://github.com/GenerativeFinance/gefi/issues/2334). Status: **draft for owner approval**. No support channel is open, and nothing here may be offered to a partner until the owner confirms the [open points](#before-support-can-be-offered).

The public contact form is for sales and privacy questions. It is not a support channel.

## Which route

| Topic | Who handles it |
|---|---|
| Access, a figure that looks wrong, missing evidence | Support: a first person and a backup |
| Service incident | The lead of the [incident response runbook](incident-response.md) |
| Security report | The security mailbox of that runbook. Support people cannot handle it, and nobody holds both roles |
| Privacy request | The person who handles privacy requests. Nobody is named yet (#1253) |
| Commercial dispute | The owner. Payment and access are separate, see #2330 |

## Handle a case

1. **Take the report.** Ask for the run or request number, never for figures, files, passwords or a screenshot. What the person writes stays in the channel. A case has no field for text.
2. **Check who asks.** They need a current membership of that project. If they or the number do not match, answer `not_available`. Never say that the number exists somewhere else. Someone who lost an invitation asks their own administrator.
3. **Set the severity**: `normal`, `blocking` or `deadline_at_risk`. A repeat of an open case joins it.
4. **Ask for the diagnostic**, if it helps. It is optional, and the person reads it before sending it.
5. **Acknowledge.** Only a confirmed delivery counts. A failed or unknown one stays on the list.
6. **Find out what happened**, from the stored original. Compare its digest first.
7. **Resolve, and ask the person to confirm.** They can open the case again.

If the first person is away, the backup takes it. If nobody is there, the case says so. An escalation counts only when its delivery is confirmed.

A case gives nobody at GeFi access to a workspace. If the original has to be read, the partner's administrator grants that separately, for one project and with an end.

## A figure that looks wrong

| Finding | What follows |
|---|---|
| `product_defect` | Goes to #1556 with every decision that used the figure. The case closes only when a corrected result is linked to the original and a second person approved it |
| `usage_clarification` | The result follows from its inputs. A person explains which input makes the difference |
| `input_withdrawn` | The original stays as a record and supports no new decision. See [Dataset rights](../financial/dataset-rights.md) |
| `inconclusive` | The case stays open |

The original is never edited or removed.

## Messages to a partner

[`support-case.json`](support-case.json) holds one fixed text for each situation. A person with that role approves the exact text for each case, and a new situation needs a new approval. The tool drafts. It never sends.

## The diagnostic

```bash
# From platform/. RECORD.json is one run, or one failed operation.
python3 scripts/support_case.py diagnose RECORD.json
```

It gives the run or request number, commit, model version, stage, error code and time. Each value has a fixed shape or comes from a list. Anything else becomes `other` or stays empty, and the output says only how many fields were left out.

## Rehearse

```bash
python3 scripts/support_case.py rehearse docs/operations/exercises/2026-12-28-support-cases.json
```

It replays a synthetic case book. It gives the times from detection to report, and from report to acknowledgement, recovery and confirmation. A step that did not happen has no time. The [exercise of 28 December](exercises/2026-12-28-synthetic-support-cases.md) describes the result.

## Before support can be offered

1. The channel, and a test that a person reads it (#1282).
2. The first person and the backup, by name.
3. Service hours, coverage and targets. Until then, promise none.
4. Who handles privacy requests.
5. The fixed texts, approved by the owner.

The product has no button for the diagnostic yet, and no case is stored in it. For incidents, this page follows the runbook, which should be read with [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final).
