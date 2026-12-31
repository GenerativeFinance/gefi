# What evidence stands behind each API route

`scripts/route_evidence_report.py` compares two revisions and lists, for every model route of the API, the exact version behind
it and the evidence recorded for that version (#2315). It works offline from the local clone. It activates nothing, changes no
register or check, and is not an approval.

```bash
python3 scripts/route_evidence_report.py --before origin/main --after <commit> --markdown report.md --json report.json
```

Run it from `platform/`. Fetch both commits first. Each side can be a commit, a `platform/` folder, or a snapshot saved with
`--save-before` or `--save-after`.

## Stored and regenerated evidence

By default both registers are the committed files, and the report says `stored`. To use evidence that you produced yourself:

1. Check out the revision in a separate worktree.
2. Run `python ci/run.py financial` there, from `platform/`.
3. Pass that `platform/` folder as `--after`, and
   `ci-results/financial-conformance/model-evidence-register.json` as `--after-register`. The report then says `regenerated`.

## How a route is matched

Each revision is read with its own producer table, runtime file, declarations, protocols and register. A route matches when its
definition, version tag, version ID, module and declaration digest all agree with one declaration file, its loaded modules have
the pinned bytes, and the source revision it names holds the declaration and the module.

An ID is never rebuilt from another one. Two declarations can share a tag. The digest decides then, and the report notes it.

| Match | Meaning |
|---|---|
| `exact` | Everything agrees |
| `mismatch` | At least one part disagrees. `reasons` names each one, with both values |
| `unknown` | Something could not be read. It is never counted as good evidence |

Common reasons:

| Reason | Meaning |
|---|---|
| `declaration_digest_differs` | The declaration file is not the one that the route pins |
| `digest_belongs_to_other_declaration` | The pinned digest is that of another version |
| `module_digest_differs` | A loaded module has other bytes than the pinned ones |
| `source_revision_lacks_file`, `source_revision_has_other_bytes` | The named source commit does not hold what the route runs. A stored run would point to the wrong commit |
| `experiment_protocol_engine_differs` | The recorded experiment measured another module |
| `register_route_without_producer` | The register lists a route that the API does not have |

## The source commit of a route

A run stores the commit that its route names. `apps/api/src/valuation-sources.test.ts` therefore fails if that commit is not in
the history, or does not hold the declaration and every module the route loads. To register a new model, commit its files first
and name that commit in the route. Merge the branch, because a squash drops the commit.

Until 31 December 2026, 25 routes named `61d787a315` although it did not hold their files (#2323). The calculation was not
affected, because the digests in each run were right. A run stored before the correction keeps its old reference and stays
readable. It cannot be replayed any more: the replay stops with `exact_engine_environment_or_determinism_unavailable`. To find
its source, use the declaration and module digests in its manifest. No run of these routes is retained in the repository.

## What the evidence columns say

- **Experiment** is the result for this exact declaration. If the experiment measured another version or another producer, the
  column says `none`, and `missing` says why.
- **Reference studies** are arithmetic checks. A passed one never replaces a missing or failed experiment.
- **Studies that disagree** are recorded for the model, not for one version. The report lists them and ranks neither side.
- **Independent review** and **deployment** are always `unknown`. No file in the repository records them.
- **Follow-up** links the issue that owns a gap. The report decides none of them.

A regression is a new gap of a route that is in both revisions. New and removed routes are listed apart. The list of routed models
with a disagreeing study is worked out again on every run, with the reason why a model entered or left it.

## Limits

- The producer table is TypeScript. The tool reads its present form without running it. If the form changes, the report says
  `producer_table_unreadable` or `route_unreadable`, and the reader needs an update.
- Only the routes in `apps/api/src/valuation-producer.ts` are covered. The cash, portfolio and other separate routes are not.
- The state of the dependencies comes from the register. `loadedButNotDeclared` in the JSON names the files behind it.

To undo, remove the script, its test, its fixtures and this page. Nothing else uses them.
