# GF-M15 KYB entity-resolution experiment (#128)

**Question.** Each case in a declared synthetic KYB population is one subject company with its records and ownership
reports. Does `kyb_graph`'s declared resolver find same-entity record pairs better than the exact-normalised-name
baseline, measured by pair F1 on held-out cases? The merge threshold is chosen on training cases only.

Alongside the primary question, the registered invariants ask four things of `analyse_kyb_graph`:
- it never reports unknown ownership as complete;
- it computes exact ownership when entities are resolved correctly;
- it terminates on every case;
- it withholds late evidence.

**Short answer: yes, on this population. Final attempt 1 has status `passed`.**

| Holdout (160 cases, 2,011 records, 1,031 true pairs) | Found | Missed | False pairs | Precision | Recall | F1 |
|---|---|---|---|---|---|---|
| Resolver, merge threshold 0.5 (chosen on training) | 870 | 161 | 442 | 0.663 | 0.844 | 0.743 |
| Exact-normalised-name baseline | 612 | 419 | 752 | 0.449 | 0.594 | 0.511 |

The registered F1 difference is **+0.232**. Its 95% case-bootstrap interval is **0.201 to 0.262**, over 160 cases.
The lower end is above 0, so the primary criterion passes.

All seven invariant criteria passed:

| Criterion | Value | Checked over |
|---|---|---|
| `complete` coverage where the true ownership is partial, missing or cyclic | 0 | 160 cases |
| Effective-ownership or unresolved-exposure mismatches on eligible cases | 0 | 44 eligible cases |
| Exceptions other than declared `NumericalError` refusals | 0 | every holdout call |
| Point-in-time mismatches | 0 | 73 cases with late items |
| Disagreements between `analyse_kyb_graph`, `evaluate_entity_matching` and the runner's own exact-name grouping | 0 | 960 counts on 160 cases |
| `proof_required` not blocked / `UNSUPPORTED_CAPABILITY` | 0 | 2 entry points |
| Record ids, entity labels or registry identifiers shared between training and holdout | 0 | both partitions |

The point-in-time check compares the full input with the input after late records and reports are removed.

No `NumericalError` was raised either.

This describes **this synthetic population only**. How large the difference is depends on the declared decoy mix; see
Limitations.

## Where the difference comes from

These counts are descriptive; no interval is attached.

| | Resolver | Baseline |
|---|---|---|
| Recall on true pairs sharing a registry identifier | 115 of 115 | 76 of 115 |
| Recall on true pairs with no shared identifier | 755 of 916 | 536 of 916 |
| False pairs: same name, other jurisdiction | 14 | 342 |
| False pairs: same name, same registry, other identifier | 197 | 314 |
| False pairs: a different person with an identical name | 206 | 94 |
| False pairs: similar name | 21 | 0 |
| False pairs: between two entities in the ownership graph | 4 | 2 |

**Where the resolver wins.** It uses registry identifiers and declines to merge names across jurisdictions; the
baseline ignores both. On true pairs with no shared identifier it also finds 755 against the baseline's 536. That is
consistent with merging the declared name variants (a dropped generic word, a typo, a transliteration, a middle
initial) that an exact token match cannot, but this attempt did not count recall by variant.

**Where it is weaker.** A lower threshold merges more:
- It makes about twice as many false pairs with same-name persons. Persons carry no identifier, so neither method can
  separate two persons with the same name in one jurisdiction.
- It makes 21 similar-name false pairs, where the baseline makes none.

**A post-hoc check, not registered.** All 197 of the resolver's same-registry false pairs involve at least one record
with no registry identifier. The producer always refuses to merge two records whose identifiers conflict, directly or
transitively. But a same-name decoy's identifier-less record (from onboarding, or a filing without an identifier) can
still merge by name into the real entity's cluster.

## Selection

On the final seed, training F1 at each grid threshold (80 cases):

| Merge threshold | Found | False pairs | Missed | F1 |
|---|---|---|---|---|
| **0.5** | 387 | 217 | 82 | **0.721** |
| 0.6 | 355 | 210 | 114 | 0.687 |
| 0.67 to 1 | 320 | 180 | 149 | 0.660 |

0.5 is the lowest value on the grid, and the review threshold is fixed at 0.5. A lower merge threshold was not
evaluated, and the optimum may lie below the grid. Thresholds from 0.67 to 1 give identical training counts.
Development seed 12801 also chose 0.5.

## Ownership analysis (descriptive)

Coverage status against the true flags (holdout):

| `analyse_kyb_graph` coverage | Truly complete | Not truly complete |
|---|---|---|
| `complete` | 66 | **0** |
| `incomplete_unattributed` | 19 | 43 |
| `cycle_detected` | 0 | 8 |
| `conflicting_evidence` | 9 | 1 |
| `unsupported_ownership_total` | 13 | 1 |

**No false clean results.** The producer never reported a case as complete when the true ownership was partial,
missing or cyclic. It detected all 8 truly cyclic cases.

**Truly complete cases reported as not complete.** There are 41 such cases. Possible causes include:
- late items that were withheld;
- an entity split across clusters, which leaves an organisation looking unowned;
- a conflicting or stale report.

This attempt did not count how many cases each cause accounts for.

**Beneficial-owner outcomes:** `identified` 66, `identified_coverage_incomplete` 52, `undetermined` 42.

**Path completeness:**
- Over all cases, `analyse_kyb_graph` returned 167 of the 367 true person-to-subject paths in truth-at-cutoff, with
  the exact share.
- On the 44 eligible cases it returned 78 of 78.
- An eligible case has no conflicting or stale report, and every entity that owns into the subject is resolved
  exactly.
- All 200 missed paths are in cases that are not eligible. This attempt did not break the misses down further.

**Unresolved exposure and source freshness:**
- Unresolved exposure was computed on 128 cases and is 0 on 66 of them.
- The newest observation per source is a median of 44 days old at the cutoff (maximum 270 days).

## What was evaluated

**Protocol**
- `protocols/gfm15-kyb-entity-resolution-v1.json` was committed in `be74f71f`, with the generator and the runner,
  before any scoring method ran on any seed.
- Before registration, only structural counts of seed 15001 were inspected: records and reports per case, artefact
  and decoy counts, and cases with cycles. One change was made on those counts: the subject's records are never late.
- Protocol sha256: `293a0de5…`.

**Producer**

`gefi_quant.kyb_graph` `kyb-graph-1.0.0` was used unchanged (sha256 `3c2e9c1b…f359`).

**Population**

`synthetic_kyb_graph_dgp.py` (`synthetic-kyb-graph-dgp-1.0.0`, parameters sha256 `895a18a3…`) generates the data.
The final seed is 128, and all randomness comes from the seeded Python generator. Per case:
- **Ownership:** a tree of depth 1–3 with 1–3 owners per organisation.
  - 12% of organisations have no declared owners.
  - 15% of owner sets sum to less than 100%.
  - Persons are reused across paths.
  - Occasional cycles occur.
- **Records:** 1–3 per entity from a registry, a filing and an onboarding document, with declared name variants.
  Registry identifiers come in four formats.
- **Decoys:** 1–4 per case, outside the graph.
- **Artefacts:**
  - a conflicting second report (10% of cases);
  - a stale former holder that over-allocates an organisation (6%);
  - control edges (15%).
- **Late items:** 4% of records and reports are observed after the cutoff.

**Split**
- Training: 80 cases, cutoff 2027-06-30.
- Holdout: 160 cases, cutoff 2027-12-31.
- Each partition has its own id and identifier namespace.

**Runs.** Each stage took under a second of CPU.

## Attempts

| Attempt | Seed | Threshold | F1 difference | Interval | Status |
|---|---|---|---|---|---|
| `development-attempt-1.json` | 12801 | 0.5 | +0.221 | [0.191, 0.250] | passed |
| `final-attempt-1.json` | 128 | 0.5 | +0.232 | [0.201, 0.262] | passed |

The protocol was not changed after the development attempt. The final stage ran from a clean tree
(`treeDirty: false`).

## Limitations
- **Synthetic population only.**
  - Names come from a syllable generator and declared variant rules.
  - Ownership trees are small.
  - Nothing here is a claim about real registries, companies or beneficial owners.
- **Decoy mix.** The size of the difference depends on the declared decoy and variant mix.
  - The baseline ignores jurisdiction and identifiers by design, so same-name decoys in another jurisdiction favour
    the resolver.
  - Same-name persons favour neither method.
- **Selection at the grid edge.** The chosen threshold sits at the lowest grid value.
- **Eligible cases.** The ownership arithmetic check covers only the 44 eligible cases.
- **Not evaluated:**
  - reviewer disagreement, because the population has no reviewers;
  - calibrated match probabilities, because match scores are declared token rules.
- **Case size.** The producer caps one call at 300 records and 1,000 edges.
- **Proof** stays `not_run`.

## Re-running

From `platform/`:

```bash
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm15_kyb_experiment.py --stage development
```

```bash
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm15_kyb_experiment.py --stage final
```

Each run appends a new attempt file and never overwrites one. The final stage refuses to run on an unregistered
protocol, an uncommitted protocol, a dirty tree, or producer and generator versions that differ from the registered
ones.
