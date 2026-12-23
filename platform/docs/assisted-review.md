# Reviewing assistance (#1575)

`apps/api/src/generative/assisted-review.ts` holds the step between a suggestion and a record. It works the same whether a model or a person made the suggestion. No route or screen uses it, and the model gate in front of it stays off (`inference-gate.md`).

- **Field from a document.** A proposal quotes a span. The span must be in the document and the date, currency and amount must follow from it alone. A currency symbol is not enough: the code must be in the span. A date or amount with two readings, such as 03/04/2026, needs the person's confirmation. Accepting one field makes a new input revision.
- **Why two runs differ.** Changes are calculated exactly and link to both runs. A suggested reason is shown apart as an untested hypothesis and is refused if it holds an uncited figure.
- **Suggested scenario.** Inputs only. It goes through the caller's ordinary run request, with its estimate and permission check.
- **Report paragraph.** Figures are placeholders filled from approved evidence. Missing, contradictory or changed evidence stops saving, approval and export. Every edit removes the approval, and nobody who edited the paragraph can be the second reviewer.
- **Record.** Each step keeps who, what kind of origin, the model and prompt version, references and a digest. It keeps no document text, figures or prose.

## Stored records

`assisted-records.ts` keeps this history in PostgreSQL (migration 0044).

- Each accepted field and each saved paragraph is a numbered revision that stays. It names the person who accepted it and, for a model's suggestion, the model and prompt version.
- A rejected field is stored as a decision only, without its value.
- The actor and the reviewer are the signed-in person. A model is not a user, so it cannot accept or approve anything. Whoever edited any revision of a paragraph cannot approve it; the database checks this too.
- Someone working from an older revision gets a conflict, never an overwrite.
- A revision and its decision are written together. If evidence has changed, neither is written.
- `scripts/test-assisted-records.sh` checks this on PostgreSQL, including two people at once and a server crash.

## Limits

No route or screen calls the stored records yet. A scenario request is not stored here; its run record is the one the ordinary run request makes. The scenario estimate and permission check belong to the caller's `submit`. All tests use invented data, and no model was run.
