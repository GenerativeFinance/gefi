# Sensitive field metadata on versioned dataset records (proposal)

**Status:** Proposal for review, linked to #100. Nothing in this note is adopted.

This note is about one question: how field-level sensitivity markings should travel with a versioned dataset record, and how versions recorded without markings should display. It does not change:
- the shared `Dataset` contract in `packages/schemas/src/domain/datasets.ts`;
- the #85 provider registration API;
- any store or API.

Those remain with their owners. The executable form of the proposal is `apps/web/src/lib/m8/sensitive-field-record.ts`, which only computes values in memory, with tests in `sensitive-field-record.test.mjs`. Nothing in the app imports that module yet, and it persists nothing.

## Where markings come from today

The `/data` metadata draft (#1081) lets a provider mark fields in the typed schema with one of five categories:
- `personal_identifier`
- `contact_detail`
- `financial_account`
- `precise_location`
- `other_sensitive`

Those markings stay in the browser tab. They count toward the identity of the local draft, and the draft displays them as "local marking only".

## Why the markings sit beside the version, not inside `fields`

`Dataset.fields` is a strict array of `{name, type, unit}`. A snapshot binds to it through `SnapshotBody.schemaDigest`, which must equal `digest("data-schema", dataset.fields)`. Putting a `sensitivity` key inside `fields` would cause three problems:

1. Today's contract would reject it, because the field object is strict.
2. Even if the contract were loosened, the schema digest of any version that gained a marking would change. Every existing snapshot binding to that version would then fail with `snapshot_binding_mismatch`.
3. A data-handling classification would be bundled with the data shape. Changing a classification would then look like a schema change, and changing the schema would silently carry the old classification across.

The proposal is a separate **field classification record**. It is bound to one exact version through `datasetId`, `datasetVersion` and the version's existing `schemaDigest`. The test "the record sits beside the version, so existing schema digests do not change" checks all of this.

## Record shape (format 1)

The record is canonical domain JSON v1 (`canonical()` from `@gefi/schemas/domain/common`). Two equal proposals therefore encode to identical bytes, whatever order the markings were entered in.

Synthetic example for `SYN-LOANS v1`, whose fields are `borrower_ref:string:id`, `postcode:string:area` and `balance:number:USD`:

```json
{"datasetId":"SYN-LOANS","datasetVersion":1,"format":1,"kind":"gefi.dataset.field_classification.proposal","markings":[{"category":"personal_identifier","name":"borrower_ref"},{"category":"precise_location","name":"postcode"}],"schemaDigest":"<digest(\"data-schema\", fields) of SYN-LOANS v1>","status":"pending_review"}
```

Rules:
- **Exact keys.** Each marking must name a field in that version's schema. Each field appears at most once, the markings follow schema order, and the category comes from the list above.
- **Client-writable status.** `pending_review` is the only status a client may write. A reviewed classification needs an owner review path, which does not exist yet. The reader rejects any other status instead of trusting it.
- **Strict reading.** The reader rejects input that is not canonical, has extra keys, uses an unknown `kind` or `format`, or contains markings outside the schema.

## Round trip

1. **Propose.** `proposeFieldClassification(version, markings)` validates the version's fields with the shared field schema, rejects duplicate field names, validates the markings, sorts them into schema order and computes the `schemaDigest`. Anything invalid throws.
2. **Encode.** `encodeFieldClassification(proposal)` returns the canonical text.
3. **Decode and read.** `readFieldClassification(version, storedText)` returns a display state, described below. Decoding and then encoding again reproduces the stored text byte for byte.

## How each version displays

`readFieldClassification` has five outcomes. The key distinction is that **absent is not empty**.

| Stored beside the version | State | Label shown |
|---|---|---|
| Nothing (older or unclassified version) | `not_recorded` | "Sensitive fields: not recorded". The detail says this does not mean that no field is sensitive. |
| A valid record that marks no fields | `none_marked` | "Sensitive fields: none marked (pending review)" |
| A valid record with markings | `pending_review` | "Sensitive fields: N proposed (pending review)", plus a row for each field with its category or none |
| A record for another version, or for the same version number with a different schema digest | `other_version` | "Sensitive fields: not recorded for this version". The detail names the version the record belongs to. |
| Anything that fails to decode or validate | `unreadable` | "Sensitive fields: record unreadable". No field is shown as classified. |

Markings never carry forward. Suppose `SYN-LOANS v2` renames `postcode` to `region_code` and adds `opened_at:timestamp:UTC`. The v1 record then reads as `other_version` against v2, and v2 needs its own proposal. The same holds when a version is rewritten with different fields under the same number, because the digest binding refuses the old record.

## Decisions left to owners

- **Shared schema owners:**
  - whether a field classification record joins `@gefi/schemas`;
  - the record's name and `kind`;
  - whether the category list is closed or extensible.
- **#85 provider API and persistence owners:**
  - where the record is stored;
  - who may propose a classification;
  - what a reviewed status requires: the reviewer's role, a receipt, an audit event;
  - whether a reviewed classification affects admission. For example, `admitUse` could refuse `raw_records` or `synthetic_records` outputs while fields remain marked.
- **Web:** once a store exists, the `/data` version overview can show `readFieldClassification` for the selected version, and the draft form can submit a proposal. Until then the draft stays local.

## What this does not establish

A marking is a provider's declaration. It does not prove that the data actually contains sensitive values, that an unmarked field is safe, or that any privacy control applies. No connected service reads these markings.
