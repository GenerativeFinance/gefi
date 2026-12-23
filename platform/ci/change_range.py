"""The commit range whose changed paths decide what a run validates (#963 containers, #966 lane applicability).

`HEAD^1..HEAD` is the whole change only when the first parent of the tested commit is the state validated before
it. That holds for a pull request's test merge and for a push of one commit. A push of several commits (a rebase
merge, a direct push) changes more than its last commit: a container input or lane path touched by an earlier
commit was selected by nothing. A pushed merge whose first parent is not the previous tip reads the wrong side.
So the range comes from the event:

- `pull_request`: the tested merge against its first parent, the base it was merged onto. HEAD must be that
  two-parent merge; a checkout of the pull request head, or one too shallow to show parents, is not a known range.
- `push`: the event's `before` and `after` trees, so every commit of the push counts. `after` must be HEAD. A
  created ref (`before` all zeros), a forced push, a push whose `before` equals `after`, and a `before` that is
  neither in the checkout nor fetchable are not known ranges.
- no event (a local run): HEAD against its first parent, as before.
- any other event (`workflow_dispatch`, `schedule`, ...): no range.

`Unknown` means "validate everything". Callers must never read it as "nothing changed".

Stdlib only, so it runs in every lane and in `Platform / Required`.
"""
import json
import os
from pathlib import Path
import re
import subprocess
from typing import NamedTuple

REPOSITORY = Path(__file__).resolve().parents[2]
_SHA = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})\Z")
FETCH_SECONDS = 120


class Unknown(ValueError):
    """No range can be proved for this run; callers validate everything."""


class Range(NamedTuple):
    base: str
    head: str
    source: str

    def __str__(self):
        return f"{self.source} {self.base[:12]}..{self.head[:12]}"


def _git(root, *args, timeout=30):
    try:
        return subprocess.run(["git", *args], cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                              timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None


def _present(root, commit):
    done = _git(root, "cat-file", "-e", f"{commit}^{{commit}}")
    return done is not None and done.returncode == 0


def _payload(path):
    try:
        value = json.loads(Path(path).read_text())
    except (OSError, TypeError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def resolve(event=None, payload=None, root=REPOSITORY, fetch=True):
    """The `Range` the tested event changed, or raise `Unknown`.

    `event` defaults to GITHUB_EVENT_NAME and `payload` to the JSON at GITHUB_EVENT_PATH. With `fetch`, a push
    whose `before` is outside a shallow checkout is fetched from `origin` at depth 1: two trees are enough to
    diff, and the checkout's own history is left as it was.
    """
    event = os.environ.get("GITHUB_EVENT_NAME", "") if event is None else event
    listed = _git(root, "rev-list", "--parents", "-n", "1", "HEAD")
    if listed is None or listed.returncode != 0 or not listed.stdout.split():
        raise Unknown("HEAD cannot be read")
    head, *parents = listed.stdout.split()
    if event == "":
        if not parents:
            raise Unknown(f"{head[:12]} has no parent in this checkout")
        return Range(parents[0], head, "local first parent")
    if event == "pull_request":
        if len(parents) != 2:
            raise Unknown(f"pull_request checkout {head[:12]} is not the two-parent test merge "
                          f"({len(parents)} parent(s) visible)")
        return Range(parents[0], head, "pull_request merge against its base")
    if event != "push":
        raise Unknown(f"{event} event has no changed-path range")
    payload = _payload(os.environ.get("GITHUB_EVENT_PATH")) if payload is None else payload
    if not isinstance(payload, dict):
        raise Unknown("push event carries no before and after commits")
    if any(flag in payload and not isinstance(payload[flag], bool) for flag in ("created", "deleted", "forced")):
        raise Unknown("push event carries malformed ref lifecycle flags")
    before, after = payload.get("before"), payload.get("after")
    if not all(isinstance(value, str) and _SHA.match(value) for value in (before, after)):
        raise Unknown("push event carries no before and after commits")
    if after != head:
        raise Unknown(f"push after {after[:12]} is not the checked-out commit {head[:12]}")
    if payload.get("deleted"):
        raise Unknown("push deleted the ref")
    if payload.get("created") or not before.strip("0"):
        raise Unknown("push created the ref; it has no before commit")
    if payload.get("forced"):
        # The replaced tip is not an ancestor, and may already be unreachable; nothing proves what it validated.
        raise Unknown(f"forced push replaced {before[:12]}")
    if before == after:
        # An empty range would read as "nothing changed": a payload that names no change is absent, not empty.
        raise Unknown(f"push did not move the ref ({after[:12]})")
    if not _present(root, before):
        if fetch:
            _git(root, "fetch", "--quiet", "--no-tags", "--depth=1", "origin", before, timeout=FETCH_SECONDS)
        if not _present(root, before):
            raise Unknown(f"push before {before[:12]} is not in the checkout" + (" and could not be fetched" if fetch else ""))
    return Range(before, head, "push before..after")
