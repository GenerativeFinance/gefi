"""Deterministic throw-away git repositories for tests (#1630-#1634).

Author, committer, dates and config are fixed, so the same file contents always give the same commit ids. Each step
maps path -> text/bytes (written), None (deleted) or ("symlink", target).
"""
from __future__ import annotations

import os
import subprocess

ENV = {"GIT_AUTHOR_NAME": "fixture", "GIT_AUTHOR_EMAIL": "fixture@example.invalid",
       "GIT_COMMITTER_NAME": "fixture", "GIT_COMMITTER_EMAIL": "fixture@example.invalid",
       "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull, "HOME": os.devnull}


def git(repo: str, *args: str) -> str:
    env = {**os.environ, **ENV}
    return subprocess.run(["git", "-C", repo, *args], env=env, capture_output=True, text=True, check=True).stdout


def make_repo(root: str, steps: list[dict]) -> list[str]:
    os.makedirs(root, exist_ok=True)
    git(root, "init", "-q", "-b", "main")
    commits = []
    for number, step in enumerate(steps):
        for path, content in sorted(step.items()):
            full = os.path.join(root, path)
            if content is None:
                git(root, "rm", "-q", "--", path)
                continue
            os.makedirs(os.path.dirname(full) or root, exist_ok=True)
            if isinstance(content, tuple) and content[0] == "symlink":
                if os.path.lexists(full):
                    os.remove(full)
                os.symlink(content[1], full)
            else:
                with open(full, "wb") as handle:
                    handle.write(content.encode() if isinstance(content, str) else content)
            git(root, "add", "--", path)
        date = f"2026-01-01T00:{number:02d}:00+00:00"
        env = {**os.environ, **ENV, "GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date}
        subprocess.run(["git", "-C", root, "commit", "-q", "--allow-empty", "-m", f"step {number}"], env=env,
                       capture_output=True, check=True)
        commits.append(git(root, "rev-parse", "HEAD").strip())
    return commits
