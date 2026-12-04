"""Select open fork PRs whose current head matches this exact GitHub Actions build."""
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import urlencode


def github(path):
    return json.loads(subprocess.check_output(["gh", "api", path], text=True))


def targets(event):
    repo = event["repository"]
    run = event["workflow_run"]
    if run["event"] != "pull_request" or run["conclusion"] != "success" or run["repository"]["id"] != repo["id"]:
        return []
    head = run.get("head_repository")
    if not head or head["id"] == repo["id"] or not re.fullmatch(r"[0-9a-f]{40}", run["head_sha"]):
        return []
    # A PR cannot select its own publisher by reusing the build workflow's display name.
    workflow = github(f'repos/{repo["full_name"]}/actions/workflows/pages-build.yml')
    if run["workflow_id"] != workflow["id"]:
        return []
    owner = head["full_name"].split("/")[0]
    query = urlencode({"state": "open", "head": f'{owner}:{run["head_branch"]}', "per_page": 100})
    pulls = github(f'repos/{repo["full_name"]}/pulls?{query}')
    return [
        pr["number"] for pr in pulls
        if pr["base"]["repo"]["id"] == repo["id"]
        and pr["head"]["repo"] and pr["head"]["repo"]["id"] == head["id"]
        and pr["head"]["ref"] == run["head_branch"] and pr["head"]["sha"] == run["head_sha"]
        and type(pr["number"]) is int and pr["number"] > 0
    ]


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print("pulls=" + json.dumps(targets(event)), file=output)
