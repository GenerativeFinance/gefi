"""Reconcile reserved fork preview mirrors (`pages-fork-pr-<N>`) with their pull requests (#964).

GitHub restricts `pull_request_target` on public repositories by default, so the old close-time cleanup never
started. This replaces it with a trusted default-branch reconciliation that runs on a schedule.

`plan` lists every `refs/heads/pages-fork-pr-*` ref with `git ls-remote`, which returns the full set without
pagination. It gives each ref exactly one outcome:

- `delete`: an exact reserved name, a mirror commit that stage-fork.py wrote for that PR, and a closed fork PR of
  this repository. The fork's own repository may have been deleted, because the publisher only mirrors fork PRs. The
  PR must have been closed for at least GRACE, and its preview status must no longer be `pending`, unless it closed
  more than PENDING_LIMIT ago. pages-verify.yml's sweep uses existing mirrors as one source of preview identity, so
  it gets the chance to turn that status into an error first.
- Kept and reported, never deleted:
  - `open`;
  - `same_repo`;
  - `unrelated` (the PR is not this repository's PR with that number);
  - `invalid_name` (for example a prefix collision such as `pages-fork-pr-012`);
  - `unverified_provenance` (no trusted trailers, another PR's trailers, a parent commit, or another author);
  - `pr_not_found` (missing or inaccessible metadata never counts as closed);
  - `ambiguous` (one name listed with two SHAs);
  - `grace`, `status_pending` and `deferred` (over the per-run cap; handled on a later run).
- `lookup_error`: the API failed after bounded retries, for a permission, rate-limit, server or unknown reason. The
  run fails so the error is visible.

`delete` runs once per candidate in the publisher's `gefi-pages-fork-<N>` concurrency group. Immediately before
deleting, it rechecks the ref and the PR. It then deletes with `git push --force-with-lease=<ref>:<sha>`, so a
mirror the publisher changed meanwhile is never removed. Outcomes:

- `deleted`;
- `already_gone`;
- `ref_changed`;
- the planning outcomes above, if the PR or the ref changed;
- `delete_rejected` (for example a ruleset), which is an error;
- `lookup_error`, which is an error.

A reopen between the final check and the push is a residual race across two systems. The publisher recreates a
missing mirror on the next fork build.

Mirror content is never checked out or run. Nothing here calls Cloudflare: deleting a branch does not retire its
deployments or aliases on `gefi-pr-previews.pages.dev`.
"""
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone

from verify_preview import BRANCH, SHA, Unread, parse, preview_status

PREFIX = "refs/heads/pages-fork-pr-"
GRACE = timedelta(hours=2)
PENDING_LIMIT = timedelta(days=2)
MAX_DELETES = 20
BOT = ("github-actions[bot]", "41898282+github-actions[bot]@users.noreply.github.com")
ATTEMPTS = 3
KEPT = ("open", "same_repo", "unrelated", "invalid_name", "unverified_provenance", "pr_not_found", "ambiguous",
        "grace", "status_pending", "deferred")
ERRORS = ("lookup_error", "delete_rejected")


class ApiError(Exception):
    """A GitHub API call that did not succeed. `kind` separates what may be retried from what may not."""

    def __init__(self, path, status, detail=""):
        super().__init__(f"{path}: HTTP {status} {detail}".strip())
        self.path, self.status, self.detail = path, status, detail

    @property
    def kind(self):
        if self.status == 404:
            return "not_found"
        if self.status == 429 or (self.status == 403 and "rate limit" in self.detail.lower()):
            return "rate_limited"
        if self.status in (401, 403):
            return "permission"
        if isinstance(self.status, int) and self.status >= 500:
            return "server"
        return "unknown"

    @property
    def retryable(self):
        return self.kind in ("rate_limited", "server", "unknown")


def utc(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def provenance(commit, pr):
    """True only for a parentless mirror commit by the Actions bot whose trusted trailers name this PR."""
    commit = commit or {}
    trailers = parse(commit.get("message") or "")
    people = [commit.get(role) or {} for role in ("author", "committer")]
    return bool(trailers and trailers["pr"] == pr and (commit.get("parents") is not None and not commit["parents"])
                and all((p.get("name"), p.get("email")) == BOT for p in people)), trailers


def classify(ref, sha, repo, repo_id, now, api):
    """One reserved ref's planning outcome, as a dict. API errors become `pr_not_found` or `lookup_error`."""
    item = {"ref": ref, "sha": sha, "pr": None, "outcome": None, "detail": ""}
    match = BRANCH.fullmatch(ref.removeprefix("refs/heads/")) if ref.startswith(PREFIX) else None
    if not match or not SHA.fullmatch(sha or ""):
        return {**item, "outcome": "invalid_name", "detail": "not refs/heads/pages-fork-pr-<positive PR number>"}
    pr = item["pr"] = int(match.group(1))
    try:
        proven, trailers = provenance(api(f"repos/{repo}/git/commits/{sha}"), pr)
        if not proven:
            return {**item, "outcome": "unverified_provenance", "detail": "no trusted mirror trailers for this PR"}
        try:
            pull = api(f"repos/{repo}/pulls/{pr}")
        except ApiError as error:
            if error.kind == "not_found":
                return {**item, "outcome": "pr_not_found", "detail": "PR metadata missing or inaccessible"}
            raise
        if pull.get("number") != pr or ((pull.get("base") or {}).get("repo") or {}).get("id") != repo_id:
            return {**item, "outcome": "unrelated", "detail": "PR is not this repository's PR with this number"}
        if pull.get("state") != "closed":
            return {**item, "outcome": "open" if pull.get("state") == "open" else "unrelated",
                    "detail": f"PR state {pull.get('state')!r}"}
        head_repo = (pull.get("head") or {}).get("repo")
        if head_repo is not None and head_repo.get("id") == repo_id:
            return {**item, "outcome": "same_repo", "detail": "head branch is in this repository"}
        closed = utc(pull["closed_at"])
        if now - closed < GRACE:
            return {**item, "outcome": "grace", "detail": f"closed at {pull['closed_at']}"}
        status = preview_status(repo, trailers["source_sha"], api)
        if status and status.get("state") == "pending" and now - closed < PENDING_LIMIT:
            return {**item, "outcome": "status_pending", "detail": "left for pages-verify.yml's sweep"}
        fork = "deleted fork" if head_repo is None else "fork"
        merged = "merged" if pull.get("merged_at") else "closed"
        return {**item, "outcome": "delete", "detail": f"{merged} {fork} PR, mirror of {trailers['source_sha']}"}
    except ApiError as error:
        return {**item, "outcome": "lookup_error", "detail": f"{error.kind}: {error}"}
    except Unread as error:
        return {**item, "outcome": "lookup_error", "detail": f"unread: {error}"}


def plan(repo, repo_id, now, api, refs, cap=MAX_DELETES):
    """Every listed reserved ref with one outcome, sorted by ref; at most `cap` are `delete`."""
    seen = {}
    for ref, sha in refs:
        seen.setdefault(ref, set()).add(sha)
    report = []
    for ref in sorted(seen):
        shas = seen[ref]
        if len(shas) != 1:
            report.append({"ref": ref, "sha": None, "pr": None, "outcome": "ambiguous", "detail": "listed with " + ", ".join(sorted(shas))})
            continue
        report.append(classify(ref, next(iter(shas)), repo, repo_id, now, api))
    deletes = [item for item in report if item["outcome"] == "delete"]
    for item in deletes[cap:]:
        item["outcome"], item["detail"] = "deferred", "over this run's deletion cap; next run"
    return report


def delete_one(repo, repo_id, pr, sha, now, api, refs, push_delete):
    """Recheck one candidate inside its concurrency group, then delete it only at the expected SHA."""
    if not (isinstance(pr, int) and pr > 0 and SHA.fullmatch(sha or "")):
        return {"ref": None, "sha": sha, "pr": pr, "outcome": "invalid_name", "detail": "invalid candidate"}
    ref = f"{PREFIX}{pr}"
    current = [found for name, found in refs() if name == ref]
    if not current:
        return {"ref": ref, "sha": sha, "pr": pr, "outcome": "already_gone", "detail": ""}
    if current != [sha]:
        return {"ref": ref, "sha": sha, "pr": pr, "outcome": "ref_changed", "detail": "now " + ", ".join(current)}
    item = classify(ref, sha, repo, repo_id, now, api)
    if item["outcome"] != "delete":
        return item
    ok, message = push_delete(ref, sha)
    after = [found for name, found in refs() if name == ref]
    if ok and not after:
        return {**item, "outcome": "deleted"}
    if not after:
        return {**item, "outcome": "already_gone", "detail": message}
    if after != [sha]:
        return {**item, "outcome": "ref_changed", "detail": "now " + ", ".join(after)}
    return {**item, "outcome": "delete_rejected", "detail": message.strip()[-500:]}


# ---- GitHub and Git adapters (replaced in tests) ----

def gh(path, attempts=ATTEMPTS, sleep=time.sleep):
    """GET a GitHub API path. HTTP errors become ApiError, and are retried with backoff only when that may help."""
    for attempt in range(1, attempts + 1):
        done = subprocess.run(["gh", "api", "--include", path], capture_output=True, text=True)
        head, _sep, body = done.stdout.replace("\r\n", "\n").partition("\n\n")
        status = re.match(r"HTTP/[0-9.]+ (\d{3})", head)
        code = int(status.group(1)) if status else None
        if done.returncode == 0 and code and code < 300:
            return json.loads(body) if body.strip() else None
        error = ApiError(path, code, (body + " " + done.stderr).strip()[:300])
        if not error.retryable or attempt == attempts:
            raise error
        sleep(2 ** attempt)
    raise AssertionError("unreachable")


def git_auth():
    return ["-c", "credential.helper=", "-c", "credential.https://github.com.helper=!gh auth git-credential"]


def remote(repo):
    return f"https://github.com/{repo}.git"


def ls_remote(repo, url=None):
    done = subprocess.run(["git", *git_auth(), "ls-remote", "--refs", url or remote(repo), f"{PREFIX}*"],
                          capture_output=True, text=True, check=True)
    return [tuple(reversed(line.split("\t", 1))) for line in done.stdout.splitlines() if line.strip()]


def push_delete(repo, ref, sha, url=None, cwd=None):
    done = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *git_auth(), "push", "--porcelain",
                           f"--force-with-lease={ref}:{sha}", url or remote(repo), f":{ref}"], capture_output=True, text=True, cwd=cwd)
    return done.returncode == 0, done.stdout + done.stderr


def summary(report, title):
    counts = {}
    for item in report:
        counts[item["outcome"]] = counts.get(item["outcome"], 0) + 1
    lines = [f"### {title}", "", f"{len(report)} reserved ref(s): "
             + (", ".join(f"{k} {v}" for k, v in sorted(counts.items())) or "none"), ""]
    if report:
        lines += ["| Ref | SHA | Outcome | Detail |", "|---|---|---|---|"]
        lines += [f"| `{i['ref']}` | `{(i['sha'] or '')[:12]}` | {i['outcome']} | {i['detail']} |" for i in report]
    return "\n".join(lines) + "\n"


def identity():
    """This run's repository, checked against the API so a renamed or substituted repository is refused."""
    repo, repo_id = os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_REPOSITORY_ID"]
    found = gh(f"repos/{repo}")
    if str(found.get("id")) != repo_id or found.get("full_name", "").lower() != repo.lower():
        raise SystemExit(f"repository identity mismatch: {repo} {repo_id}")
    return repo, int(repo_id)


def write(name, text):
    path = os.environ.get(name)
    if path:
        with open(path, "a") as handle:
            handle.write(text)


def main(argv):
    if argv[1:] not in (["plan"], ["delete"]):
        print("usage: reconcile_forks.py plan|delete", file=sys.stderr)
        return 2
    repo, repo_id = identity()
    now = datetime.now(timezone.utc)
    if argv[1] == "plan":
        report = plan(repo, repo_id, now, gh, ls_remote(repo))
        candidates = [{"pr": i["pr"], "sha": i["sha"]} for i in report if i["outcome"] == "delete"]
        errors = sum(i["outcome"] in ERRORS for i in report)
        write("GITHUB_OUTPUT", f"candidates={json.dumps(candidates)}\nerrors={errors}\n")
        write("GITHUB_STEP_SUMMARY", summary(report, "Fork preview mirrors: plan"))
        print(json.dumps(report, indent=1))
        return 0
    pr = os.environ["PR"]
    result = delete_one(repo, repo_id, int(pr) if re.fullmatch(r"[1-9][0-9]{0,8}", pr) else None, os.environ["SHA"], now, gh,
                        lambda: ls_remote(repo), lambda ref, sha: push_delete(repo, ref, sha))
    write("GITHUB_STEP_SUMMARY", summary([result], f"Fork preview mirror for PR {pr}"))
    print(json.dumps(result))
    return 1 if result["outcome"] in ERRORS else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
