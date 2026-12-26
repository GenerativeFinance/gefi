# INT-11 independent engineering evaluation

## Execution and custody boundary

The reference broker accepts only reads from a pre-authorized in-memory snapshot
and proposals containing inert bytes. Scope is an exact logical file allowlist
per run and authenticated subject. A grant expires and accounts for attempted
operations, bytes returned, and bytes staged. Independent runs have separate
snapshots and staging maps. The fixed resource-key grammar and logical store
keep filesystem resolution, shell, process launch, and network access outside
the broker. A proposal manifest carries byte identities for later review.

A grant can list proposal paths in `approval_required` and name `approvers`,
who can never include the run's own subject. A proposal at such a path is
refused until an approver authorizes its exact SHA-256. The approval works
once and expires. Audit rows name the logical path. Denials that spend no
budget (foreign principal, spent call budget, unknown approver) are audited up
to 256 rows, and `unbudgeted_denials()` always gives the full count.

The namespace probe supplies a closed command, process limits, empty environment
and a three-second timeout to start a fixed inert process through Bubblewrap.
It reports namespace startup only. Production isolation requires a qualified
executor, filesystem and network isolation checks, and an authenticated broker.
The reference never falls back to execution on the host when the probe fails.

`isolated.run` executes one Python file with none of the host's files, network, processes, environment or privileges. It
uses the kernel's namespaces through `unshare` and does not need Bubblewrap. If a setup step fails, the program does not
start. `isolated.escape_check` makes 19 fixed attempts to get out, and repeats 10 of them outside as controls. The manual
tests also remove six protections one at a time, and the check must notice each. GitHub's runners forbid user namespaces to
ordinary programs, so hosted CI does not repeat the check. It verifies that `evidence/escape-check.json` passed and belongs
to the current `isolated.py`. After a change to that file, run the manual tests and replace the receipt. The kernel is still shared, no system-call
filter is applied, the number of processes is not limited, and `/usr` can be read. A qualified executor has to close
those gaps before untrusted code runs in production.

The fixture store keeps prompt and solution views separate. Public reads return
the prompt and its digest only. Solutions require a separately assigned evaluator
and the specific scoring purpose. A custodian cannot be an evaluator for a
registered fixture. Fixture identity is immutable per task/version; a reported
training or retrieval exposure invalidates that version, and every version that
reuses its prompt, or its solution within the same task. Reused exposed content
cannot be registered again, and a prompt cannot contain its own solution (when
the solution has 8 bytes or more). Matching is byte-exact, so a paraphrase or
reformatted copy still needs human review. Invalidation returns the solution
checkouts already allowed, so their scores can be voided. Each access is bounded
and records the actor, task/version, purpose class and outcome, with no solution
bytes or digests in the public view or audit chain.

A trusted caller supplies subject identity, epoch clock and evaluator assignment.
These Python objects are policy references for separate process or service
boundaries. An agent process must receive only an approved public bundle and
must have no address-space or filesystem access to the evaluator store. Audit
persistence, independent evidence authenticity, contamination investigation,
raw solution storage, and the production approval publisher are separately
operated authorities.

## From a withdrawn source to the scores built on it

`Custody.invalidate` names the solution checkouts behind a leaked fixture. The review and level ledgers do not
know which of their scores used them. `evidence_links.EvidenceLinks` keeps that record in an authority-owned
SQLite file.

| Operation | Who | Effect |
| --- | --- | --- |
| `bind` | Evaluator | Records what a patch receipt or level observation rests on, once. No source, or a withdrawn one, is refused. |
| `require_clean` | Anyone | Refuses a score that was never bound, or that rests on something withdrawn. Call it before approval, publication or promotion. |
| `withdraw` | Revoker | Withdraws checkouts, receipts or observations, and returns every score they reach, through any depth. |

`void_scores` then voids those scores in the review ledger and revokes them in the level ledger, which blocks
publication and lowers levels. A voided failure still blocks its candidate: a leak can only help a candidate pass, so only
a reviewer who did not propose the change can clear it with `withdraw`. Both
steps are safe to repeat. The ledgers do not call this register themselves, so an evaluator who never binds a
score leaves a gap that only `require_clean` reveals. To roll back, stop using the register; the ledgers work
without it.

Run from the repository root.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_engineering_evaluation*.py' -v
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.engineering_evaluation.probe \
  --source-revision "$(git rev-parse HEAD)" --output /workspace/int11-namespace-probe.json
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.engineering_evaluation.isolated \
  --source-revision "$(git rev-parse HEAD)" --output /workspace/int11-escape-check.json
PYTHONPATH=platform/ci python3 -B platform/ci/tests/manual_intelligence_engineering_evaluation_isolated.py
```

The package is standalone. Reverting it removes these references and tests
without changing existing CI entry points, deployed services, repository
permissions, or retained INT-09 studies.
