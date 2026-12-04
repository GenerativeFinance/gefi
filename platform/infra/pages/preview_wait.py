"""Wait for one exact Pages source marker without treating a slow deployment as a bad build."""
import os
import subprocess
import time


def published(url, sha):
    response = subprocess.run(
        ["curl", "--silent", "--fail", "--max-filesize", "128", "--max-time", "8",
         "--write-out", "\\n%{http_code}", url], capture_output=True,
    )
    marker, _, code = response.stdout.rpartition(b"\n")
    return response.returncode == 0 and code == b"200" and marker.strip() == sha.encode("ascii")


def wait(probe, current, *, seconds=2 * 60 * 60, now=time.monotonic, sleep=time.sleep):
    deadline = now() + seconds
    next_ref_check = now()
    while now() < deadline:
        if now() >= next_ref_check:
            if not current():
                return "superseded"
            next_ref_check = now() + 300
        if probe():
            return "published"
        sleep(max(0, min(45, deadline - now())))
    return "waiting"


if __name__ == "__main__":
    sha = os.environ["HEAD_SHA"]
    url = os.environ["PREVIEW_URL"] + os.environ["MARKER"]

    def current():
        # A long-queued deployment must release the PR's slot if its head changes or it closes.
        result = subprocess.check_output(
            ["gh", "api", f'repos/{os.environ["GITHUB_REPOSITORY"]}/pulls/{os.environ["PR"]}',
             "--jq", '.state + " " + .head.sha'], text=True,
        )
        return result.strip() == f"open {sha}"

    result = wait(lambda: published(url, sha), current)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print("state=" + result, file=output)
