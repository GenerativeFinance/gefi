# Workbench brief (#94), current as of 14 December 2026

Refs #94, #1250. Checked against `main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`.

This file is the repository copy of the evidence-first workbench brief posted on #94 on
14 December 2026 ([issuecomment-7687552838](https://github.com/GenerativeFinance/gefi/issues/94#issuecomment-7687552838)).
It adds to the 4 December master brief and prompt on #94 and does not replace them. Where this
file and the issue comments differ, the issue comment governs and this file is corrected.

## What is decided and what is not

Nothing in this table is decided. Each item is a proposed default; its status (open,
answered, or "default applied, not decided") is kept only in the decision register,
`platform/docs/architecture/decisions.md`, under the row named here.

| Item (proposed default, not decided) | Register row | Decider and default date |
|---|---|---|
| First workflow and persona (venture round pack; analyst at a VC, private-market or family-office team, with a different person reviewing) | 1255-1a, 1255-1b | Founder, #1255 part 1, 24 Dec 2026 |
| Role words "analyst", "reviewer", "owner" | 1255-3a | Repository owner, #1255 part 3, 29 Dec 2026 |
| Result-origin words "First-party run", "Reported", "Synthetic fixture", "Demo" | 1255-3a | same |
| What closes a design issue (exported board plus field-to-source table) | 1255-3b | same |
| Fate of the August queue in `tasks/`, the Drive design PDFs and legacy model fields (archive; drop the fields from new boards) | 1255-3c | same |
| Display labels for model status (#1289's closed list) | 1255-1d | Founder, #1255 part 1, 24 Dec 2026 |

No board may be run with these words as if approved. Before a board is run, replace each
proposed word with the recorded answer, or with the default once #1250 records it as
"default applied, not decided" on or after its date.

## Research tasks and their design owners

| Task | Design owner | Runs after |
|---|---|---|
| Read what a status means: legend, origin label, status chips | #1259 [Claude Design 19]; #96 criteria 2 and 3 | #1289, #1255 part 3 |
| See where a result came from: the run record with its twelve evidence items | #1260 [Claude Design 20]; #103 criterion 3 | #1259, #1262 |
| Price a round (GF-M32) with the company's runway to it (GF-M38) | #1261 [Claude Design 21] | #1259, #1260, #1255 part 1 |
| Review, then export an evidence pack with an investment-committee summary | #98 and #108 (14 Dec comments) | #1264; #1267 |
| Judge a model on its public page | #328 (14 Dec comment) | #1277, #1259 |

Also: #95 pilot shell and identity states (after #1272); #103 evaluation card (after #1269).

## Repository facts at `7ea8ec55`

- G01 to G10 are exported specs under `platform/docs/design/g01-g10/`; every record is a
  fictional fixture. At `7ea8ec55`, `platform/docs/design/g11-workbench/` did not exist; on
  `main` since #1317 it holds only fixture data (`g11-workbench/data/northwind-vc*.json`), and no
  G11 board is exported.
- The run manifest (`packages/schemas/src/domain/manifests.ts` L7-L12) binds model definition and
  version, source revision and digest, environment digest, engine, datasets, transforms,
  numerical semantics, parameters, policies, ceilings and requested assurance. It has no
  point-in-time cutoff, seed, split, baseline or reproduction command, so a board shows those
  items as "Not recorded" with a reason.
- `template-coverage.ts` L14 lists the design issues 94 to 112 and 328; #1259 to #1261 are not
  listed yet (each adds its own entry when its board is exported).

## Rules every new board repeats

- No prompt or prefix is taken from `tasks/` (its prefix carries claims that #1290's phrase list forbids).
- Boards export to `platform/docs/design/g11-workbench/` in the G01 to G10 format.
- Must not show any phrase in #1290's claim-phrase list (`platform/ci/claim-phrases.json`, added by
  #1356), in any of its categories. The lint over `platform/docs/design/` checks boards against that
  list, so this brief names the list instead of quoting it. Also never shown: receipts for actions
  that did not happen, performance figures without a linked study id, prices or popularity, risk or
  jurisdiction chips, and status shown by colour alone.
- Fixture records are fictional and labelled: Northwind Analytics (demo), project PRJ-014
  (Atlas), MDL-0007 v1.3, RUN-2291, RUN-2292, DS-0102 v3, the Northwind Series A case.
- A board never shows a field before it exists on `main` or in a merged schema.

## Owner answers and external evidence still required

| Needed | From | For |
|---|---|---|
| #1255 part 1 answer or recorded default | Founder | #1261, #1294, the persona line above |
| #1255 part 3 answer or recorded default | Repository owner | Words above; #1259; #1295's closing rule |
| Exported boards for #1259 to #1261 and the #94 workbench map | Claude Design run by a person with browser access | #94 acceptance (widths, keyboard, states) |
| Hand check of each prompt and export against the must-not-show list | Reviewer | Until #1290's lint merges |

#94 stays open: its acceptance (one information architecture, flows at 1440, 1024 and 390 px,
tested interactions) is not met by this brief.
