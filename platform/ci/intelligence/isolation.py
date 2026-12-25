"""Check that the Required job never reads an intelligence sidecar (#1629).

Sidecars hold lane-shaped files. If the Required job downloaded one into its input directory, that file could stand in for
the authoritative lane report. The workflow text is checked, not the runner, so this needs no YAML dependency.
"""

VERDICT_INPUTS = "platform/ci-results"


def _downloads(job: str) -> list[dict[str, str]]:
    steps: list[list[str]] = []
    for line in job.splitlines():
        if line.startswith("      - "):
            steps.append([])
        if steps:
            steps[-1].append(line)
    found = []
    for step in steps:
        if not any("uses: actions/download-artifact@" in line for line in step):
            continue
        inputs = (line[10:] for line in step if line.startswith(" " * 10))  # below `with:`
        pairs = (line.split(": ", 1) for line in inputs if ": " in line and line[0] not in " #")
        found.append({key: value.split(" #")[0].strip().strip("'\"") for key, value in pairs})
    return found


def required_artifacts(workflow: str) -> set[str]:
    """The lane artifacts the Required job merges into its verdict inputs. Raises unless every one is named.

    A download with no name and no pattern takes every artifact, so it is refused like a wildcard. A wildcard is allowed
    only below the verdict directory, where `aggregate.py` does not look for lane reports.
    """
    parts = workflow.split("\n  required:\n", 1)
    if len(parts) != 2:
        raise ValueError("required_job_missing")
    lines = []
    for line in parts[1].splitlines():
        if line.startswith("  ") and line[2:3] not in (" ", "#", ""):
            break  # the next job
        lines.append(line)
    selected: set[str] = set()
    for step in _downloads("\n".join(lines)):
        below_verdicts = step.get("path", "").rstrip("/").startswith(VERDICT_INPUTS + "/")
        name, pattern = step.get("name", ""), step.get("pattern", "")
        if name and not pattern:
            names = {name}
        elif pattern.startswith("platform-{") and pattern.endswith("}") and not set("*?[!") & set(pattern):
            names = {f"platform-{part}" for part in pattern[len("platform-{"):-1].split(",")}
        elif not pattern or not below_verdicts:
            raise ValueError("required_download_must_allowlist_artifacts")
        else:
            continue
        if any(name.startswith("platform-intelligence") for name in names):
            raise ValueError("required_download_includes_sidecar")
        if pattern:
            selected |= names
    if not selected:
        raise ValueError("required_download_must_allowlist_artifacts")
    return selected
