"""Give each fork Pages preview a terminal commit status without holding a runner while Cloudflare queues.

`verify` runs on the Cloudflare app's completed `check_run` for a reserved `pages-fork-pr-<N>` mirror commit. It reads
the PR, source SHA, build run and attempt from trailers the trusted publisher wrote. It accepts only the immutable
`<id>.gefi-pr-previews.pages.dev` deployment of that check run. Success needs the PR open at the source SHA, the exact
marker on that deployment and a passing smoke check, and the reserved branch still at that mirror commit: a late result
for an attempt the publisher has since replaced never overwrites the newer attempt's status. `sweep` runs on a
schedule. It turns a `pending` status into `error` once the PR has closed or moved, or once the status is older than
the deadline. `settle` runs in the publisher just before it replaces a mirror, and does the same for the head that
mirror names, because the replaced mirror was the sweep's only record of it. If settle cannot reach GitHub, `carry`
still records that head: the publisher writes it into the new mirror commit as a `GeFi-Preview-Replaces-SHA` trailer
(with the replaced commit's own records, up to CARRY_LIMIT), and `sweep` reads those trailers. `link` posts the
publisher's `pending`, except on an unchanged-tree retry for a head that already has a status in this context, so a
re-run never turns a finished `success` back into `pending`.

A GitHub read that fails is never read as an answer. Only HTTP 404 means the PR or branch is absent. Any other failure
is retried, then leaves the status as it was and fails the run.

Mirror content is never checked out or executed: the smoke check is the default branch's script, run against the URL.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

CONTEXT = "Cloudflare Pages / fork preview"
APP = "cloudflare-workers-and-pages"
CHECK = "Cloudflare Pages: gefi-pr-previews"
PROJECT_HOST = "gefi-pr-previews.pages.dev"
BRANCH = re.compile(r"pages-fork-pr-([1-9][0-9]{0,8})")
SHA = re.compile(r"[0-9a-f]{40}")
TRAILERS = {
    "pr": "GeFi-Preview-PR",
    "source_sha": "GeFi-Preview-Source-SHA",
    "run_id": "GeFi-Preview-Run-Id",
    "run_attempt": "GeFi-Preview-Run-Attempt",
    "marker": "GeFi-Preview-Marker",
}
REPLACES = "GeFi-Preview-Replaces-SHA"
CARRY_LIMIT = 10
DEADLINE_HOURS = 12
STATUS_PAGES = 10  # of 100 statuses each, newest first, over every context on the commit
GET_ATTEMPTS = 3

PENDING = "Waiting for Cloudflare to publish this exact build"
SUCCESS = "Landing page and dashboard verified"
SMOKE_FAILED = "Published preview failed its website checks"
PROVIDER_FAILED = "Cloudflare did not publish this build"
MARKER_MISMATCH = "Deployment does not serve this exact build"
SUPERSEDED = "Superseded: the PR closed or moved to a new head"
EXPIRED = "Cloudflare did not publish this build within {hours} hours"


def marker_path(run_id, attempt):
    return f"/_next/static/gefi-preview-{run_id}-{attempt}.txt"


def trailer_block(pr, sha, run_id, attempt):
    """The commit-message trailers stage-fork.py writes; parse() is their only reader."""
    values = {"pr": pr, "source_sha": sha, "run_id": run_id, "run_attempt": attempt,
              "marker": marker_path(run_id, attempt)}
    return "\n".join(f"{TRAILERS[key]}: {values[key]}" for key in TRAILERS)


def parse(message):
    """Return validated trailers from a mirror commit message, or None if any is missing, repeated or malformed."""
    found = {}
    for line in message.splitlines():
        name, sep, value = line.partition(": ")
        for key, trailer in TRAILERS.items():
            if sep and name == trailer:
                if key in found:
                    return None
                found[key] = value.strip()
    if set(found) != set(TRAILERS):
        return None
    if not (found["pr"].isdecimal() and BRANCH.fullmatch(f"pages-fork-pr-{found['pr']}")
            and SHA.fullmatch(found["source_sha"])
            and found["run_id"].isdecimal() and found["run_attempt"].isdecimal()
            and found["marker"] == marker_path(found["run_id"], found["run_attempt"])):
        return None
    return {**found, "pr": int(found["pr"])}


def replaced(message):
    """Earlier source heads a mirror commit records as replaced, validated and capped; [] when there are none."""
    found = []
    for line in message.splitlines():
        name, sep, value = line.partition(": ")
        if sep and name == REPLACES and SHA.fullmatch(value.strip()) and value.strip() not in found:
            found.append(value.strip())
    return found[:CARRY_LIMIT]


def carry_message(message, previous_message):
    """The new mirror commit's message with the heads it replaces appended, or None when it records nothing new.

    The replaced commit's source head comes first, then that commit's own records, so a head whose settle failed
    stays listed across further replacements until the cap. A different PR's commit, or one without trusted
    trailers, contributes nothing.
    """
    current, previous = parse(message), parse(previous_message)
    if not current or not previous or previous["pr"] != current["pr"]:
        return None
    keep = []
    for sha in [previous["source_sha"], *replaced(previous_message), *replaced(message)]:
        if sha != current["source_sha"] and sha not in keep:
            keep.append(sha)
    keep = keep[:CARRY_LIMIT]
    if not keep or keep == replaced(message):
        return None
    lines = [line for line in message.rstrip("\n").splitlines() if not line.startswith(f"{REPLACES}: ")]
    return "\n".join(lines + [f"{REPLACES}: {sha}" for sha in keep]) + "\n"


BOT = ("github-actions[bot]", "41898282+github-actions[bot]@users.noreply.github.com")


def carry(worktree, previous_commit):
    """Amend the staged mirror commit in `worktree` to record what `previous_commit` (a local object) named.

    Only the message changes: the tree, the bot identity and the absence of parents stay as stage-fork.py made them.
    """
    git = ["git", "-C", str(worktree), "-c", "core.hooksPath=/dev/null"]
    read = lambda rev: subprocess.run([*git, "log", "-1", "--format=%B", rev], check=True, capture_output=True,
                                      text=True).stdout
    message = carry_message(read("HEAD"), read(previous_commit))
    if message is None:
        return []
    subprocess.run([*git, "-c", f"user.name={BOT[0]}", "-c", f"user.email={BOT[1]}", "commit", "--amend", "--quiet",
                    "--no-verify", "--allow-empty", "-F", "-"], input=message, text=True, check=True)
    return replaced(message)


def relevant(event):
    """Return the reserved PR number and mirror SHA for a completed preview check run, else None."""
    run = event.get("check_run") or {}
    suite = run.get("check_suite") or {}
    match = BRANCH.fullmatch(suite.get("head_branch") or "")
    if (event.get("action") != "completed" or run.get("status") != "completed"
            or (run.get("app") or {}).get("slug") != APP or run.get("name") != CHECK
            or not match or not SHA.fullmatch(run.get("head_sha") or "")
            or (suite.get("head_sha") not in (None, run["head_sha"]))):
        return None
    return int(match.group(1)), run["head_sha"]


def deployment_url(run, pr):
    """Return the check run's own immutable deployment origin, or None for a foreign or ambiguous URL."""
    deployment = run.get("external_id") or ""
    if not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", deployment):
        return None
    output = run.get("output") or {}
    text = "\n".join(str(output.get(key) or "") for key in ("summary", "text"))
    expected = f"https://{deployment[:8]}.{PROJECT_HOST}"
    hosts = set(re.findall(r"https://([A-Za-z0-9.-]+\.pages\.dev)\b", text))
    # The summary also lists this PR's mutable branch alias; any other pages.dev host means another project or PR.
    immutable = expected[len("https://"):]
    if immutable not in hosts or hosts - {immutable, f"pages-fork-pr-{pr}.{PROJECT_HOST}"}:
        return None
    return expected


def pr_current(pull, repo_id, pr, sha):
    head = pull.get("head") or {}
    head_repo = head.get("repo") or {}
    return (pull.get("number") == pr and pull.get("state") == "open" and head.get("sha") == sha
            and (pull.get("base") or {}).get("repo", {}).get("id") == repo_id
            and head_repo.get("id") not in (None, repo_id))


def decide(event, commit_message, pull, marker_body, smoke_passed, mirror_current=True):
    """Pure state machine for one completed check run.

    Returns None to ignore the event, or (source SHA, state, description, target URL). `pull` is the current PR,
    `marker_body` is the marker read from the immutable deployment (None if unread), and `smoke_passed` is the smoke
    result there (None if not run). Callers fetch lazily, so later arguments may be None when an earlier one decides.
    `mirror_current` says whether the reserved branch still names this check run's commit.
    """
    found = relevant(event)
    if not found:
        return None
    pr, _mirror = found
    trailers = parse(commit_message or "")
    if not trailers or trailers["pr"] != pr:
        return None
    run = event["check_run"]
    sha = trailers["source_sha"]
    if pull is None or not pr_current(pull, event["repository"]["id"], pr, sha):
        return sha, "error", SUPERSEDED, run.get("html_url")
    if not mirror_current:
        # A later attempt for this same head replaced the mirror, and its own check run decides the status. This
        # result arrived late: neither its success nor its failure may replace the newer one.
        return None
    if run.get("conclusion") != "success":
        return sha, "error", PROVIDER_FAILED, run.get("html_url")
    url = deployment_url(run, pr)
    if not url:
        return None
    if marker_body is None or marker_body.strip() != sha:
        return sha, "error", MARKER_MISMATCH, url + trailers["marker"]
    if smoke_passed is None:
        return None
    if not smoke_passed:
        return sha, "failure", SMOKE_FAILED, os.environ.get("RUN_URL") or url
    return sha, "success", SUCCESS, url


def latest_status(statuses):
    """GitHub lists a commit's statuses newest first; return the newest one in this context."""
    return next((s for s in statuses if s.get("context") == CONTEXT), None)


def sweep_one(pr, sha, pull, statuses, repo_id, now, deadline):
    """Return (state, description) to replace a stale `pending`, or None to keep the current status."""
    status = latest_status(statuses)
    if not status or status.get("state") != "pending":
        return None
    if pull is None or not pr_current(pull, repo_id, pr, sha):
        return "error", SUPERSEDED
    created = datetime.fromisoformat(status["created_at"].replace("Z", "+00:00"))
    if now - created > deadline:
        return "error", EXPIRED.format(hours=round(deadline.total_seconds() / 3600))
    return None


# ---- GitHub and network adapters (replaced in tests) ----

def http_status(error):
    """The HTTP status `gh api` reported for a failed call, or None for a network failure or an unreadable error."""
    found = re.search(r"HTTP (\d{3})", f"{getattr(error, 'stderr', None) or ''} {getattr(error, 'output', None) or ''}")
    return int(found.group(1)) if found else None


def gh(path, *fields, method="GET", attempts=GET_ATTEMPTS, sleep=time.sleep):
    args = ["gh", "api", "--method", method, path]
    for field in fields:
        args += ["-f", field]
    for attempt in range(1, attempts + 1):
        try:
            out = subprocess.run(args, check=True, capture_output=True, text=True).stdout
            return json.loads(out) if out.strip() else None
        except subprocess.CalledProcessError as error:
            # Repeat a read that may have failed for a temporary reason. A definite answer is raised at once.
            if method != "GET" or attempt == attempts or http_status(error) in (401, 403, 404, 422):
                raise
            sleep(2 ** attempt)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read_marker(url):
    try:
        with urllib.request.build_opener(NoRedirect).open(url, timeout=10) as response:
            return response.read(129).decode("ascii", "replace") if response.status == 200 else None
    except (urllib.error.URLError, OSError, ValueError):
        return None


def smoke(url):
    script = Path(__file__).with_name("smoke.mjs")
    return subprocess.run(["node", str(script), url], timeout=600).returncode == 0


def post(repo, sha, state, description, target):
    fields = [f"state={state}", f"context={CONTEXT}", f"description={description}"]
    if target:
        fields.append(f"target_url={target}")
    gh(f"repos/{repo}/statuses/{sha}", *fields, method="POST")


def absent(error):
    """Only HTTP 404 says a PR or branch does not exist. A 5xx, a rate limit or a network failure says nothing."""
    return http_status(error) == 404


def pull_or_none(repo, pr, api):
    try:
        return api(f"repos/{repo}/pulls/{pr}")
    except subprocess.CalledProcessError as error:
        if absent(error):
            return None
        raise


def mirror_head(repo, pr, api):
    """The commit the reserved branch names now, or None when the branch is gone."""
    name = f"refs/heads/pages-fork-pr-{pr}"
    try:
        ref = api(f"repos/{repo}/git/ref/{name.removeprefix('refs/')}")
    except subprocess.CalledProcessError as error:
        if absent(error):
            return None
        raise
    if not isinstance(ref, dict) or ref.get("ref", name) != name:
        return None
    return (ref.get("object") or {}).get("sha")


class Unread(Exception):
    """A commit's status list is longer than the read budget, so its preview status is unknown, not absent."""


def preview_status(repo, sha, api, pages=STATUS_PAGES):
    """The newest status in this context on a commit, or None when it has none.

    GitHub pages the list over every context, so the preview's status can sit behind 100 newer ones.
    """
    for page in range(1, pages + 1):
        batch = api(f"repos/{repo}/commits/{sha}/statuses?per_page=100" + (f"&page={page}" if page > 1 else "")) or []
        status = latest_status(batch)
        if status or len(batch) < 100:
            return status
    raise Unread(f"no {CONTEXT!r} status in the newest {pages * 100} statuses of {sha}")


def link(repo, sha, target, unchanged, api=gh, publish=post):
    """Post the publisher's `pending` for `sha`. Returns (posted, reason).

    A new mirror commit always gets `pending`: its own check run will decide. An unchanged tree (a re-run of the
    same attempt) starts no new check run, so it posts only when the head has no status in this context yet; a
    status it cannot read is left alone rather than risk replacing a terminal one.
    """
    if unchanged:
        try:
            status = preview_status(repo, sha, api)
        except (subprocess.CalledProcessError, Unread) as error:
            return False, f"kept: the existing status could not be read ({type(error).__name__})"
        if status:
            return False, f"kept: the unchanged tree already has a {status.get('state')!r} status"
    publish(repo, sha, "pending", PENDING, target)
    return True, "posted pending"


def verify(event, api=gh, marker=read_marker, run_smoke=smoke, publish=post):
    found = relevant(event)
    if not found:
        return None
    repo = event["repository"]["full_name"]
    message = (api(f"repos/{repo}/git/commits/{found[1]}") or {}).get("message", "")
    trailers = parse(message)
    if not trailers or trailers["pr"] != found[0]:
        return None

    def read_current():
        """The PR now, and whether this mirror commit still owns the status of the head it was built from."""
        pull = pull_or_none(repo, found[0], api)
        current = bool(pull) and pr_current(pull, event["repository"]["id"], found[0], trailers["source_sha"])
        return pull, current, not current or mirror_head(repo, found[0], api) == found[1]

    pull, current, owned = read_current()
    url = deployment_url(event["check_run"], found[0])
    body = None
    if url and current and owned and event["check_run"].get("conclusion") == "success":
        body = marker(url + trailers["marker"])
    smoke_passed = None
    if decide(event, message, pull, body, None, owned) is None and body is not None:
        smoke_passed = run_smoke(url)
        # Recheck after the smoke so a head that moved, or a mirror replaced, meanwhile cannot receive success.
        pull, current, owned = read_current()
    result = decide(event, message, pull, body, smoke_passed, owned)
    if result:
        publish(repo, *result)
    return result


def settle(repo, repo_id, pr, sha, pulls, now, deadline, api, publish):
    """Replace one candidate's stale `pending`. Returns the new (state, description), or None to keep the status."""
    status = preview_status(repo, sha, api)
    if not status:
        return None
    if pr not in pulls:
        pulls[pr] = pull_or_none(repo, pr, api)
    result = sweep_one(pr, sha, pulls[pr], [status], repo_id, now, deadline)
    if result:
        publish(repo, sha, *result, None)
    return result


def settle_replaced(repo, repo_id, pr, head_sha, now, deadline, api=gh, publish=post):
    """Before the publisher replaces PR `pr`'s mirror with a build of `head_sha`, settle the head the mirror names.

    Once replaced, nothing lists that earlier head: it is no PR's head and no mirror's source. If Cloudflare never
    completes the replaced commit's check run, its `pending` would otherwise stay for good.
    """
    mirror = mirror_head(repo, pr, api)
    trailers = mirror and parse((api(f"repos/{repo}/git/commits/{mirror}") or {}).get("message", ""))
    if not trailers or trailers["pr"] != pr or trailers["source_sha"] == head_sha:
        return None
    result = settle(repo, repo_id, pr, trailers["source_sha"], {}, now, deadline, api, publish)
    return result and (pr, trailers["source_sha"], *result)


def sweep(repo, repo_id, now, deadline, api=gh, publish=post, lookback=timedelta(days=2)):
    """Check open fork PR heads, current mirror sources and recently closed fork PRs.

    Returns (changed, unresolved). A candidate whose status or PR could not be read keeps its status and is listed in
    `unresolved` with the reason, as is a mirror whose commit could not be read (by its mirror SHA, since the heads
    it names are unknown); the other candidates are still checked.
    """
    candidates, pulls = set(), {}
    for state in ("open", "closed"):
        for page in range(1, 11):
            batch = api(f"repos/{repo}/pulls?state={state}&sort=updated&direction=desc&per_page=100&page={page}")
            recent = [p for p in batch if state == "open" or now - datetime.fromisoformat(
                p["updated_at"].replace("Z", "+00:00")) <= lookback]
            for pull in recent:
                head_repo = (pull.get("head") or {}).get("repo") or {}
                if head_repo.get("id") != repo_id:
                    candidates.add((pull["number"], pull["head"]["sha"]))
            if len(batch) < 100 or len(recent) < len(batch):
                break
    changed, unresolved = [], []
    for ref in api(f"repos/{repo}/git/matching-refs/heads/pages-fork-pr-"):
        match = BRANCH.fullmatch(ref["ref"].removeprefix("refs/heads/"))
        if match:
            mirror = ref["object"]["sha"]
            # One unreadable mirror must not stop the sweep of every other candidate. Its heads are unknown, so it is
            # reported (and the run fails) rather than skipped; a mirror deleted since the listing is simply gone.
            try:
                commit = api(f"repos/{repo}/git/commits/{mirror}")
            except subprocess.CalledProcessError as error:
                if not absent(error):
                    unresolved.append((int(match.group(1)), mirror,
                                       f"mirror commit could not be read (HTTP {http_status(error)})"))
                continue
            if not isinstance(commit, dict):
                unresolved.append((int(match.group(1)), mirror, "mirror commit could not be read (no commit)"))
                continue
            message = commit.get("message") or ""
            trailers = parse(message)
            if trailers and trailers["pr"] == int(match.group(1)):
                candidates.add((trailers["pr"], trailers["source_sha"]))
                # Heads this mirror replaced whose settle may not have reached GitHub.
                candidates.update((trailers["pr"], sha) for sha in replaced(message))
    for pr, sha in sorted(candidates):
        if not SHA.fullmatch(sha or ""):
            continue
        try:
            result = settle(repo, repo_id, pr, sha, pulls, now, deadline, api, publish)
        except subprocess.CalledProcessError as error:
            unresolved.append((pr, sha, f"GitHub API call failed (HTTP {http_status(error)})"))
        except Unread as error:
            unresolved.append((pr, sha, str(error)))
        else:
            if result:
                changed.append((pr, sha, *result))
    return changed, unresolved


def main(argv):
    if argv[1:] == ["verify"]:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        result = verify(event)
        print(json.dumps({"result": result}))
        return 0
    if argv[1:2] == ["carry"] and len(argv) == 4:
        print(json.dumps({"replaces": carry(Path(argv[2]), argv[3])}))
        return 0
    if argv[1:] == ["link"]:
        repo, sha, target = os.environ["GITHUB_REPOSITORY"], os.environ["HEAD_SHA"], os.environ["PREVIEW_URL"]
        if not SHA.fullmatch(sha) or not re.fullmatch(rf"https://pages-fork-pr-[1-9][0-9]{{0,8}}\.{re.escape(PROJECT_HOST)}", target):
            raise SystemExit("invalid head SHA or preview URL")
        posted, reason = link(repo, sha, target, os.environ.get("UNCHANGED_TREE") == "true")
        print(json.dumps({"posted": posted, "reason": reason}))
        return 0
    if argv[1:] in (["sweep"], ["settle"]):
        repo = os.environ["GITHUB_REPOSITORY"]
        repo_id = gh(f"repos/{repo}")["id"]
        hours = float(os.environ.get("PAGES_PREVIEW_DEADLINE_HOURS") or DEADLINE_HOURS)
        now, deadline = datetime.now(timezone.utc), timedelta(hours=hours)
        if argv[1] == "settle":
            pr, head = os.environ["PR"], os.environ["HEAD_SHA"]
            if not (re.fullmatch(r"[1-9][0-9]{0,8}", pr) and SHA.fullmatch(head)):
                raise SystemExit("invalid PR or head SHA")
            print(json.dumps({"settled": settle_replaced(repo, repo_id, int(pr), head, now, deadline)}))
            return 0
        changed, unresolved = sweep(repo, repo_id, now, deadline)
        print(json.dumps({"changed": changed, "unresolved": unresolved}))
        # Unread candidates kept their status. Fail the run so the gap is visible; the next hourly run retries.
        return 1 if unresolved else 0
    print("usage: verify_preview.py verify|sweep|settle|link|carry <worktree> <previous-commit>", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
