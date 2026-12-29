# Source registers for studies and learning content

Refs #1531 and #1532. **Both registers are missing.** This folder holds the rules for them, not their content. Nobody should write placeholder studies or lessons here.

| Register | File, once supplied | Must contain | Supplied by |
|---|---|---|---|
| Product studies | `studies.json` | PD01 to PD24: 10 P0, 9 P1 and 5 P2 | Research owner |
| Learning content | `learning.json` | 12 common lessons and 29 specialist labs | Learning owner |

## What to supply

1. The approved source file, its digest, and a statement that GeFi may use it in a public repository.
2. For each study: ID, priority, hypothesis, task, fixture, dependency, pass rule, critical error, decision owner, and whether it was tested. An untested study needs a reason.
3. For each lesson or lab: ID, title, learning objective, model families from the catalogue, prerequisites, supported environment and reviewer.

Do not include participant records, consent forms or answer keys. They stay in the private store.

## What the check enforces

```bash
cd platform && python3 evaluation/content_register.py REGISTER.json --previous OLDER.json
```

- The counts above, exact fields, no repeats, real catalogue families, and prerequisites that exist and do not form a loop.
- Proposed content has no release and no run link. Released content names its version, the approving reviewer and the approved commit.
- Each revision names the digest of the one before it. Entries are withdrawn, never removed. Released content changes only with a higher version.
- A register marked `synthetic` cannot stand in for a missing one.

Keep the older revision beside the current one, as `studies.1.json`. Run the command with no file to see what is missing.

## Counting what follows a lesson

`evaluation/learning_follow_up.py` counts enrolments, attempts, outcomes and seven-day returns from records kept outside this repository. Someone who does not return stays in the follow-up denominator. Where a second scorer disagrees, the reconciled score counts and the difference is reported by part.

The follow-up is due seven days after a person's last attempt. That starting point is a proposal: #1532 does not say whether to count from enrolment or from an attempt.

## Research proposals (#1541)

**The owner's file of 308 proposals has not been received.** `packages/schemas/src/domain/research-register.ts` defines the register it will be read into. It does not stand in for the file.

1. `importProposals` reads the supplied `gefi-research-proposals-v1` file and checks its digest and count. Each proposal keeps its original ID.
2. A register revision (`gefi-research-register-v1`) gives every proposal:
   - its source locator in that file;
   - its relationship to the catalogue: alias, extension, distinct proposal or unresolved collision, with evidence, evidence owner and reviewer;
   - the rights to use it;
   - an owner;
   - an evaluation state;
   - whether it is active or withdrawn.
3. `checkResearchRegister` separates what is wrong (`invalid`) from what the owner has not yet supplied (`missing`). It reports these as missing and never fills them in:
   - rights not stated;
   - no owner;
   - an unresolved collision;
   - a short file.
4. Revisions form a chain: each names the digest of the one before. Entries are withdrawn, never removed, and a withdrawn proposal cannot become active again.

The register has no version, route or run field, and no evaluation state meaning "admitted". `researchView` always says a proposal cannot run, even when it is an alias of a catalogue model. The frozen GF-M01–GF-M92 catalogue is checked separately by `checkFreeze`.
