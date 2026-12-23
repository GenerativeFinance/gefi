# Catalogue crosswalk and marketplace reference

Offline reference for [#1540](https://github.com/GenerativeFinance/gefi/issues/1540), [#1541](https://github.com/GenerativeFinance/gefi/issues/1541) and [#1546](https://github.com/GenerativeFinance/gefi/issues/1546). It admits no model, publishes no listing and pays nobody. Apart from the committed catalogue and build ledger, every record in its tests is fictional.

The code is `catalogue-crosswalk.ts` and `model-marketplace.ts` in `platform/packages/schemas/src/domain/`.

## Crosswalk

| Population | State |
|---|---|
| 92 GF-M entries | In the committed catalogue. |
| 92 historical model screens | All join the catalogue by exact slug, read from `tasks/BUILD-LEDGER.md`. Screen 42 is the project finance model by its slug. |
| 308 research proposals | Not in the repository. They are counted as missing, so the evidenced total is 92, not 400. |
| Sample workspace records | Never mapped to a model. |

- A matching number is never evidence, even where the numbers agree.
- A join without a matching slug needs a reviewer. So does a second alias for one model.
- A public card is built only from its own record, and says why it cannot run.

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

- The 308 proposals need the research owner's source export, with its use rights.
- Signatures, rebuilds and benchmarks are recorded results here. Nothing is built or run.
- The catalogue freeze (#1255) is still open, so `catalogueHold` stays on for any real use.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/catalogue-crosswalk.test.ts src/domain/model-marketplace.test.ts
```
