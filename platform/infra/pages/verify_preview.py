"""Give each fork Pages preview a terminal commit status without holding a runner while Cloudflare queues.

`verify` runs on the Cloudflare app's completed `check_run` for a reserved `pages-fork-pr-<N>` mirror commit. It reads
the PR, source SHA, build run and attempt from trailers the trusted publisher wrote. It accepts only the immutable
`<id>.gefi-pr-previews.pages.dev` deployment of that check run. Success needs the PR open at the source SHA, the exact
marker on that deployment and a passing smoke check. `sweep` runs on a schedule. It turns a `pending` status into
`error` once the PR has closed or moved, or once the status is older than the deadline.

Mirror content is never checked out or executed: the smoke check is the default branch's script, run against the URL.
"""
import json
import os
import re
import subprocess
import sys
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
DEADLINE_HOURS = 12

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


def decide(event, commit_message, pull, marker_body, smoke_passed):
    """Pure state machine for one completed check run.

    Returns None to ignore the event, or (source SHA, state, description, target URL). `pull` is the current PR,
    `marker_body` is the marker read from the immutable deployment (None if unread), and `smoke_passed` is the smoke
    result there (None if not run). Callers fetch lazily, so later arguments may be None when an earlier one decides.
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

def gh(path, *fields, method="GET"):
    args = ["gh", "api", "--method", method, path]
    for field in fields:
        args += ["-f", field]
    out = subprocess.run(args, check=True, capture_output=True, text=True).stdout
    return json.loads(out) if out.strip() else None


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


def pull_or_none(repo, pr, api):
    try:
        return api(f"repos/{repo}/pulls/{pr}")
    except subprocess.CalledProcessError:
        return None


def verify(event, api=gh, marker=read_marker, run_smoke=smoke, publish=post):
    found = relevant(event)
    if not found:
        return None
    repo = event["repository"]["full_name"]
    message = (api(f"repos/{repo}/git/commits/{found[1]}") or {}).get("message", "")
    trailers = parse(message)
    if not trailers or trailers["pr"] != found[0]:
        return None
    pull = pull_or_none(repo, found[0], api)
    url = deployment_url(event["check_run"], found[0])
    body = None
    if url and pull and pr_current(pull, event["repository"]["id"], found[0], trailers["source_sha"]) \
            and event["check_run"].get("conclusion") == "success":
        body = marker(url + trailers["marker"])
    smoke_passed = None
    if decide(event, message, pull, body, None) is None and body is not None:
        smoke_passed = run_smoke(url)
        # Recheck the PR after the smoke so a head that moved meanwhile cannot receive success.
        pull = pull_or_none(repo, found[0], api)
    result = decide(event, message, pull, body, smoke_passed)
    if result:
        publish(repo, *result)
    return result


def sweep(repo, repo_id, now, deadline, api=gh, publish=post, lookback=timedelta(days=2)):
    """Check open fork PR heads, current mirror sources and recently closed fork PRs."""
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
    for ref in api(f"repos/{repo}/git/matching-refs/heads/pages-fork-pr-"):
        match = BRANCH.fullmatch(ref["ref"].removeprefix("refs/heads/"))
        if match:
            trailers = parse(api(f"repos/{repo}/git/commits/{ref['object']['sha']}").get("message", ""))
            if trailers and trailers["pr"] == int(match.group(1)):
                candidates.add((trailers["pr"], trailers["source_sha"]))
    changed = []
    for pr, sha in sorted(candidates):
        if not SHA.fullmatch(sha or ""):
            continue
        statuses = api(f"repos/{repo}/commits/{sha}/statuses?per_page=100")
        if not latest_status(statuses):
            continue
        if pr not in pulls:
            pulls[pr] = pull_or_none(repo, pr, api)
        result = sweep_one(pr, sha, pulls[pr], statuses, repo_id, now, deadline)
        if result:
            publish(repo, sha, *result, None)
            changed.append((pr, sha, *result))
    return changed


def main(argv):
    if argv[1:] == ["verify"]:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        result = verify(event)
        print(json.dumps({"result": result}))
        return 0
    if argv[1:] == ["sweep"]:
        repo = os.environ["GITHUB_REPOSITORY"]
        repo_id = gh(f"repos/{repo}")["id"]
        hours = float(os.environ.get("PAGES_PREVIEW_DEADLINE_HOURS") or DEADLINE_HOURS)
        changed = sweep(repo, repo_id, datetime.now(timezone.utc), timedelta(hours=hours))
        print(json.dumps({"changed": changed}))
        return 0
    print("usage: verify_preview.py verify|sweep", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
