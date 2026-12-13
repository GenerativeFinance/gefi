"""Create an orphan Git worktree containing a trusted Pages config and a data-only asset subtree."""
import json
import os
import re
import stat
import subprocess
from pathlib import Path

from verify_preview import marker_path, trailer_block


def stage(worktree, artifact, config_path, run_id, attempt, sha, pr):
    if (not pr.isdecimal() or pr.startswith("0") or not run_id.isdecimal() or not attempt.isdecimal()
            or not re.fullmatch("[0-9a-f]{40}", sha)):
        raise ValueError("invalid build identity")
    if not (artifact / "_worker.js/index.js").is_file() or not (artifact / "_next/static").is_dir():
        raise ValueError("missing Pages worker or Next static assets")
    # These bounded per-PR snapshots are stored as orphan branches in the upstream repository.
    count = size = 0
    for path in artifact.rglob("*"):
        relative = path.relative_to(artifact)
        if any(p.startswith(".") and p != ".well-known" for p in relative.parts) or any(
                ord(c) < 32 or ord(c) == 127 or c == "\\" for c in str(relative)):
            raise ValueError("unexpected hidden or special path in Pages artifact")
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            continue
        if not stat.S_ISREG(mode):
            raise ValueError("artifact contains a link or special file")
        n = path.stat().st_size
        count += 1
        size += n
        if count > 10000 or n > 25 * 1024**2 or size > 100 * 1024**2:
            raise ValueError("preview exceeds its Git/Pages artifact budget")

    config = json.loads("\n".join(s for s in config_path.read_text().splitlines() if not s.lstrip().startswith("//")))
    worktree.mkdir()
    artifact.rename(worktree / "site")
    marker = marker_path(run_id, attempt)
    (worktree / "site" / marker.lstrip("/")).write_text(sha + "\n")
    # Keep all executable/configuration surfaces at the repository root under trusted control.
    (worktree / "wrangler.jsonc").write_text(json.dumps({
        "name": "gefi-pr-previews", "pages_build_output_dir": "./site",
        "compatibility_date": config["compatibility_date"], "compatibility_flags": config["compatibility_flags"]
    }))
    subprocess.run(["git", "init", "--quiet", "--initial-branch=preview", "--template=", str(worktree)], check=True)
    git = ["git", "-C", str(worktree), "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false"]
    subprocess.run([*git, "add", "--force", "--", "site", "wrangler.jsonc"], check=True)
    subprocess.run([*git, "-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                    "commit", "--quiet", "-m", f"Build GeFi fork preview for {sha}",
                    # verify_preview.py trusts only these trailers, which this default-branch script writes.
                    "-m", trailer_block(pr, sha, run_id, attempt)], check=True)
    return marker


if __name__ == "__main__":
    tmp = Path(os.environ["RUNNER_TEMP"])
    marker = stage(tmp / "gefi-preview-branch", tmp / "gefi-pages-artifact", Path("platform/wrangler.jsonc"),
                   os.environ["SOURCE_RUN_ID"], os.environ["SOURCE_RUN_ATTEMPT"], os.environ["HEAD_SHA"], os.environ["PR"])
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print("marker=" + marker, file=output)
