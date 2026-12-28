# Pull request stack report

The report answers three questions about open pull requests, from exact commits:

1. Which pull requests does a joining branch hold in full, and which only in an older state?
2. What must land before a pull request?
3. Which commit did the checks run on?

It makes no decision. It is not a review or an approval, and it changes nothing on GitHub.

## Run it

From `platform/`, with a signed-in GitHub CLI and a full clone:

```bash
python3 scripts/pr_stack_report.py --github GenerativeFinance/gefi --pr 2237 --save snapshot.json --json report.json --markdown report.md
```

`--pr` can be repeated. Without it, the report reads the checks, reviews and files of every open pull request, which takes several minutes. With it, the report still reads the commits of every open pull request, but the details only for those that matter to the ones you named.

To repeat a report without network access, or to see which earlier evidence no longer applies:

```bash
python3 scripts/pr_stack_report.py --snapshot snapshot.json --previous report.json
```

`--holds holds.json` adds decisions that GitHub does not record in a readable form, for example an open security review: `[{"pr": 2237, "kind": "security", "reason": "…", "source": "https://…"}]`. A hold also appears on every pull request that carries the held commits. The labels `state:blocked`, `state:needs-decision` and `security` are read as holds.

## What the words mean

| Word | Meaning |
|---|---|
| held in full | The child's current head is an ancestor of the holder's head. |
| behind | The holder has an earlier commit from the child's own line, and lacks later ones. Its checks did not test those. |
| based on | The base branch belongs to an open pull request, and its current head is an ancestor. |
| behind base | As above, but the base has newer commits. |
| diverged from base | The base branch belongs to an open pull request, and none of that pull request's own commits is behind this head. |
| missing base PR | The base branch exists, but no open pull request uses it. |
| base branch missing | The base branch does not exist. The report names the pull requests that contain its last known commit. |
| on main | The head is an ancestor of `main`. A squashed or rebased pull request is not recognised this way. |
| unclear owner | The commit is on the line of several pull requests. The report names them and does not choose. |

A branch's own line is its first parents, down to its recorded base commit or to `main`.

| Check state | Meaning |
|---|---|
| success, failed, skipped, cancelled, timed_out | As GitHub reports for the newest run of that check. `cancelled` is not a pass. |
| pending | Queued or running, also when an earlier attempt passed. |
| stale | The check belongs to another commit. |
| absent | The commit has no such check from GitHub Actions. A check of the same name from another app is listed as ignored. |
| unknown | The checks could not be read in full. |

For a cancelled check the report adds the reason that GitHub gives: `no runner took the job`, `replaced by a newer run`, or unknown.

**Code scan by language.** A scan is complete only when all six languages of `codeql.yml` were analysed on this head. One that is cancelled, pending or absent leaves it incomplete, even when the other five passed. The findings check is a separate column: it covers only the languages that were analysed.

Same titles, mentions, equal patches and equal trees are listed as hints. They never change an answer.

## What it cannot know

- **The tested merge commit.** A pull request check runs on a temporary merge of the head into the base of that moment. GitHub does not record that commit with the check. The report gives the head, the run, the attempt and the job, and shows the merge commit as unknown.
- **Anything that moved.** The heads and `main` are read at the start and at the end. If one moved, its answers are unknown.
- **Missing pages, refused requests and shallow clones.** These give `unknown` and a line under "Not known", never "no".
- **Conflicts between children.** Trial merges run only between the pull requests named with `--pr`, and with `main`.

## Undo

The command only reads, apart from adding commit objects to the local clone and writing the files you name. To remove it, delete `scripts/pr_stack_report.py`, `ci/tests/test_pr_stack_report.py`, `ci/fixtures/pr-stack/` and this page. No workflow uses it.
