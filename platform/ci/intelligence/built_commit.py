"""Which commit did a run build? Joins GitHub's artifact metadata to a manifest's attribution (#1613, #1614).

GitHub's artifact metadata names the head of the branch. A pull-request run builds a temporary merge of that head into the
base branch, and the job's manifest records the merge. Comparing the two directly refuses every pull-request record, and
accepting whatever the manifest says would trust the artifact about itself.

`expected_sha` accepts exactly two cases: the claimed commit is the head, or it is a merge of two commits whose second
parent is the head. `parents` must come from GitHub or a local clone, never from the artifact. Pass the result to
`manifest.verify` as `sha`, with the run identifier and repository that GitHub reported.
"""
from __future__ import annotations

import re
from typing import Sequence

SHA = re.compile(r"[0-9a-f]{40}")


class CommitRefused(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def expected_sha(head_sha: str, claimed_sha: str, parents: Sequence[str] | None) -> str:
    """Return the commit the manifest must name. `parents` are those of `claimed_sha`, or None when it is unknown."""
    if not all(isinstance(value, str) and SHA.fullmatch(value) for value in (head_sha, claimed_sha)):
        raise CommitRefused("commit_invalid")
    if claimed_sha == head_sha:
        return head_sha
    if parents is None:
        raise CommitRefused("commit_unknown")
    if isinstance(parents, str) or not all(isinstance(value, str) and SHA.fullmatch(value) for value in parents):
        raise CommitRefused("commit_invalid")
    if len(parents) != 2 or parents[1] != head_sha or parents[0] == head_sha:
        raise CommitRefused("commit_unrelated")
    return claimed_sha
