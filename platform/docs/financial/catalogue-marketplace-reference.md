# Catalogue crosswalk and marketplace reference

Offline reference for [#1540](https://github.com/GenerativeFinance/gefi/issues/1540), [#1541](https://github.com/GenerativeFinance/gefi/issues/1541) and [#1546](https://github.com/GenerativeFinance/gefi/issues/1546). It admits no model, publishes no listing and pays nobody. Apart from the committed catalogue and build ledger, every record in its tests is fictional.

The code is `catalogue-crosswalk.ts` and `model-marketplace.ts` in `platform/packages/schemas/src/domain/`.

## Crosswalk

| Population | State |
|---|---|
| 92 GF-M entries | In the committed catalogue. |
| 92 historical model screens | All join the catalogue by exact slug, read from `tasks/archive/2026-08-claude-design-queue/BUILD-LEDGER.md`. Screen 42 is the project finance model by its slug. |
| 308 research proposals | Not in the repository. They are counted as missing, so the evidenced total is 92, not 400. |
| Sample workspace records | Never mapped to a model. |

- A matching number is never evidence, even where the numbers agree.
- A join without a matching slug needs a reviewer. So does a second alias for one model.
- A public card is built only from its own record, and says why it cannot run.

### Freeze

The owner closed the catalogue at GF-M92 for 90 days on 23 December 2026 (#1255, row 1255-1e). `checkFreeze` lists any model added to or missing from the 92. From 23 March 2027 the owner may decide again; the date alone opens nothing.

### Proposals

The owner will supply the 308 proposals as a file. It has not been received, so these steps are tested with four fictional proposals.

1. `importProposals` checks the file digest and the count, keeps every original id, and refuses an id that already calls itself GF-M.
2. `identityCandidates` lists the models and the other proposals each record might be. Only an exact slug suggests an alias. Shared words need a person, and finding no match does not show that a proposal is new.
3. A reviewer records an alias, extension, distinct proposal or unresolved collision. `checkCrosswalk` tests those rows.
4. `proposalDrift` names what a later file adds, changes or leaves out.

The expected file is JSON in the format `gefi-research-proposals-v1`. A spreadsheet would need converting first.

### Evidence entries

`crosswalkEntry` builds one entry per model from the committed [evidence register](model-evidence-register.json) and names what is missing. A test checks all 92. The register has no field for the intended decision, dataset dependencies, limitations or guide, and names no monitoring owner, so each entry lists those as missing.

The issue, declaration and evidence state of each GF-M entry stay in the [dated crosswalk](evidence/catalogue-crosswalk-2026-12-20.csv).

## Comparison

- Two feeds by two builds on the same blocks. A block counts once, however often it was delivered.
- A rank is withheld for too few blocks, different cutoffs, classes or conditions, mixed feed revisions, a winner that changes with the feed, or a difference that is not distinguishable. The test is an exact sign test on each feed.
- Failures belong to the feed, build, runtime or unknown. Sponsored and self-declared status have no input to the study.
- An upheld appeal creates a new study without the disputed blocks. The first is unchanged. The decider cannot be a party.

The minimum block count and threshold are inputs. The owner has not set them.

## Contributions

- Admission covers one artifact digest. A new version starts again.
- A build needs a valid signature, two matching rebuilds, an approved format, declared dependencies with approved licences, permitted data, resource limits and an independent benchmark.
- Author, rights reviewer, validator and release authority are different people.
- A recall or licence dispute stops new installs and runs, and lists the affected runs. History is kept.

## Not done

- The 308 proposals need the owner's file, with its use rights, and a named reviewer for each disposition.
- Signatures, rebuilds and benchmarks are recorded results here. Nothing is built or run.
- `catalogueHold` stays on for any real use while the freeze lasts.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/catalogue-crosswalk.test.ts src/domain/model-marketplace.test.ts
```
