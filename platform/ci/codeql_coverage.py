"""CodeQL scanning keeps its language coverage, categories and fork-safe triggers.

`.github/workflows/codeql.yml` replaced the managed (default setup) CodeQL configuration on 2026-12-09 (#983).
The managed configuration analysed actions, javascript-typescript, python, ruby and rust. The workflow adds
Swift on a macOS runner. This check keeps that coverage from silently narrowing:

* the matrix lists exactly the agreed languages, and every CodeQL language detected from the tracked files has
  a matrix entry;
* results upload under the stable `/language:<language>` category that the managed configuration used, so
  existing alerts continue to match instead of being reopened under a new category;
* it runs on `pull_request`, `push` and `schedule`, and never on `pull_request_target`, so fork pull requests
  run with the read-only token and no secrets;
* top-level permissions stay `contents: read` and `security-events: write`, and checkout does not persist
  credentials;
* the concurrency group keeps scheduled and push runs apart, and only pull request runs cancel superseded runs.
  Before this, a push to main cancelled the in-progress analysis on main, including the weekly scheduled run.

These are offline checks of the files. Whether GitHub accepts the uploads and fires the schedule is shown only by
the workflow's own runs on main.

Stdlib only, in the same text-reading style as workflow_bounds.py.
"""
from pathlib import Path
import json
import re
import subprocess
import sys

REPOSITORY = Path(__file__).resolve().parents[2]
WORKFLOW = REPOSITORY / ".github" / "workflows" / "codeql.yml"

# Languages analysed today. Ruby is kept for the Jekyll site's Gemfile even though no .rb file is tracked.
LANGUAGES = ("actions", "javascript-typescript", "python", "ruby", "rust", "swift")
MACOS = {"swift"}
CATEGORY = "/language:${{ matrix.language }}"

# Tracked files that make a CodeQL language required.
_DETECT = (
    ("actions", re.compile(r"^\.github/(workflows/[^/]+\.ya?ml|actions/.+/action\.ya?ml)$")),
    ("javascript-typescript", re.compile(r"\.(c|m)?[jt]sx?$")),
    ("python", re.compile(r"\.py$")),
    ("ruby", re.compile(r"(\.rb$|(^|/)Gemfile$)")),
    ("rust", re.compile(r"\.rs$")),
    ("swift", re.compile(r"\.swift$")),
    ("go", re.compile(r"\.go$")),
    ("java-kotlin", re.compile(r"\.(java|kt)$")),
    ("csharp", re.compile(r"\.cs$")),
    ("c-cpp", re.compile(r"\.(c|cc|cpp|cxx|h|hpp)$")),
)


def tracked_files(repository=REPOSITORY):
    output = subprocess.run(["git", "ls-files"], cwd=repository, capture_output=True, text=True, check=True).stdout
    return output.splitlines()


def detected_languages(paths):
    return sorted({language for path in paths for language, pattern in _DETECT if pattern.search(path)})


def _block(text, key):
    """The lines of a top-level `key:` block, up to the next top-level key."""
    match = re.search(rf"(?ms)^{re.escape(key)}:[^\n]*\n(.*?)(?=^\S|\Z)", text)
    return match.group(1) if match else None


def matrix(text):
    """(language, runner, build-mode) for each `include` entry of the job matrix."""
    entries = []
    for chunk in re.split(r"(?m)^\s*- language:", text.split("include:", 1)[1] if "include:" in text else "")[1:]:
        fields = {"language": chunk.splitlines()[0].strip().strip("'\"")}
        for key in ("runner", "build-mode"):
            found = re.search(rf"(?m)^\s+{key}: *(\S+)", chunk)
            fields[key] = found.group(1).strip("'\"") if found else None
        entries.append(fields)
    return entries


def problems(text, paths):
    found = []
    on = _block(text, "on") or ""
    triggers = re.findall(r"(?m)^  ([a-z_]+):", on)
    for trigger in ("pull_request", "push", "schedule"):
        if trigger not in triggers:
            found.append(f"codeql.yml: lost its {trigger} trigger")
    if "pull_request_target" in triggers or "workflow_run" in triggers:
        found.append("codeql.yml: privileged pull_request_target/workflow_run triggers would expose fork runs")

    permissions = _block(text, "permissions") or ""
    granted = dict(re.findall(r"(?m)^  ([a-z-]+): *(\w+)", permissions))
    if granted != {"contents": "read", "security-events": "write"}:
        found.append(f"codeql.yml: permissions must be contents: read and security-events: write, got {granted}")

    concurrency = _block(text, "concurrency") or ""
    group = re.search(r"(?m)^  group: *(.+)$", concurrency)
    cancel = re.search(r"(?m)^  cancel-in-progress: *(.+)$", concurrency)
    if not group or "github.event_name" not in group.group(1) or "github.ref" not in group.group(1):
        found.append("codeql.yml: concurrency group must include github.event_name and github.ref")
    if not cancel or cancel.group(1).strip() != "${{ github.event_name == 'pull_request' }}":
        found.append("codeql.yml: only pull_request runs may cancel in progress")

    entries = matrix(text)
    languages = [entry["language"] for entry in entries]
    if sorted(languages) != sorted(LANGUAGES) or len(set(languages)) != len(languages):
        found.append(f"codeql.yml: matrix languages {languages} must be exactly {list(LANGUAGES)}")
    for language in detected_languages(paths):
        if language not in languages:
            found.append(f"codeql.yml: tracked files need CodeQL language {language}, which the matrix lacks")
    for entry in entries:
        wants_macos = entry["language"] in MACOS
        if wants_macos != str(entry["runner"]).startswith("macos-"):
            found.append(f"codeql.yml: {entry['language']} runs on {entry['runner']}")
        expected_mode = "manual" if entry["language"] == "swift" else "none"
        if entry["build-mode"] != expected_mode:
            found.append(f"codeql.yml: {entry['language']} build-mode must be {expected_mode}, got {entry['build-mode']}")

    categories = re.findall(r"(?m)^\s+category: *(.+)$", text)
    if categories != [CATEGORY]:
        found.append(f"codeql.yml: analyze must upload once with category {CATEGORY}, got {categories}")
    if not re.search(r"(?m)^\s+languages: *\$\{\{ matrix\.language \}\}\s*$", text):
        found.append("codeql.yml: init must take languages from the matrix")
    if not re.search(r"(?ms)uses: actions/checkout@[^\n]+\n\s+with:\n\s+persist-credentials: false", text):
        found.append("codeql.yml: checkout must set persist-credentials: false")
    return found


if __name__ == "__main__":
    found = problems(WORKFLOW.read_text(), tracked_files())
    print(json.dumps({"status": "failed" if found else "passed", "problems": found}, indent=2))
    sys.exit(1 if found else 0)
