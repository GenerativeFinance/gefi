# Source permission reference

Offline reference for [#1515](https://github.com/GenerativeFinance/gefi/issues/1515) and [#1537](https://github.com/GenerativeFinance/gefi/issues/1537). It answers one question for every consumer: may this person use these source fields, for this purpose and recipient, at this time? Nothing in the product calls it yet, and every record in its tests is fictional.

The code is `platform/packages/schemas/src/domain/source-permissions.ts`.

## Rules

- **Ten separate rights.** Ingest, cache, store, compute, historical replay, AI inference, AI training, derived statistics, external reporting and redistribution. One never implies another. A right that is left out is unknown, and unknown is refused.
- **A location is not a licence.** Terms whose basis is a public URL, a committed file or a code licence are refused for every right, including AI training, even when the record claims the grant. An open-source licence covers the code beside a dataset or model, not its data, weights or output. A signed agreement must name its terms and rights owner, as `private:` references only.
- **Every source must agree.** The decision follows each output back to its source columns and requires all of them to permit the operation. Circular or incomplete lineage is refused.
- **Masking does not widen a licence.** Sending out a raw, masked or renamed column needs the redistribution right. An aggregate needs a covered transformation, a named recipient, and the derived-statistics right.
- **The current revision governs.** `recheckPermission` asks again before a download, cached read or queued delivery. It never revives a refusal. It returns the hold or delete action the terms name, and says whether the decision digest may be kept.
- **Ownership gaps block; maintenance gaps are reported.**

`rightsMatrix` returns counts only. `assessCommitments` lists the pilot promises that are incomplete, due for renewal or lack operational proof, with the gate owner for each.

## What this does not do

- It reads no register, session or stored policy. The existing register (`data-sources.ts`, #1252) and `DataPolicy` still decide snapshot admission.
- It does not prove that the API, UI, scheduled job and export agree. They will when each calls this function; that wiring is #1537's remaining work.
- It performs no hold or deletion (#1253), and approves no source. #1254 is unanswered. The owner answered #1257 rows 1 and 2 on 23 December 2026: which origins may be held before the gate is decided in the retention reference (#1253), not here.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/source-permissions.test.ts
```
