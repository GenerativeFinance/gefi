"""Every external action a workflow uses must be pinned to a commit (#970).

A tag such as `@v4` can be moved to other code after review; a 40-hex commit SHA cannot. Each external
`uses: owner/repo[/path]@<ref>` must name a full commit SHA and carry its version as a trailing comment
(`# v4.2.2`), so a reader and Dependabot can tell which release it is. Local workflows (`./...`) are not
external. Three native workflows were pinned in place (16 references, same actions and versions). The fourth,
native-service-distribution.yml, stays exempt while #1068 edits it (its 6 tag references belong to the native
track); it is reported as such, never silently skipped.

It also reports, without failing, declared-toolchain drift in the same workflows: a floating `node-version` or
`python-version` (not an exact X.Y.Z or a version file), `runs-on: ubuntu-latest`, and an action used at more
than one version. `--strict-toolchains` makes those fail too.

Stdlib only, in the same style as workflow_bounds.py.
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sys

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"
EXEMPT = ("native-service-distribution.yml",)
_USES = re.compile(r"^\s*(?:-\s+)?uses:\s*(?P<ref>[^\s#]+)\s*(?:#\s*(?P<comment>.*))?$")
_SHA = re.compile(r"^[0-9a-f]{40}$")
_VERSION = re.compile(r"^v\d+(?:\.\d+){0,2}\b")
_EXACT = re.compile(r"^\d+\.\d+\.\d+$")
# dtolnay/rust-toolchain publishes one branch per Rust channel or release instead of vX.Y.Z tags; its pin comment
# names that branch. A floating channel is reported as toolchain drift below.
_CHANNEL_ACTIONS = {"dtolnay/rust-toolchain"}
_CHANNEL = re.compile(r"^(?:stable|beta|nightly|\d+\.\d+(?:\.\d+)?)\b")


def references(text):
    """(line number, action, ref, comment) for each external `uses:`."""
    for number, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("#"):
            continue
        match = _USES.match(line)
        if not match:
            continue
        ref = match["ref"].strip("'\"")
        if ref.startswith("./") or ref.startswith("docker://") or "@" not in ref:
            continue
        action, _, version = ref.rpartition("@")
        yield number, action, version, (match["comment"] or "").strip()


def toolchain_notes(name, text):
    notes = []
    for number, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        for key in ("node-version:", "python-version:"):
            if stripped.startswith(key):
                value = stripped.split(":", 1)[1].strip().strip("'\"")
                if not _EXACT.match(value) and "${{" not in value:
                    notes.append(f"{name}:{number}: {key[:-1]} {value!r} is not an exact X.Y.Z or a version file")
        if stripped.startswith("toolchain:") and stripped.split(":", 1)[1].strip().strip("'\"") in ("stable", "beta", "nightly"):
            notes.append(f"{name}:{number}: Rust toolchain {stripped.split(':', 1)[1].strip()} is a floating channel, not an exact X.Y.Z")
        if re.match(r"^runs-on:\s*ubuntu-latest\s*$", stripped):
            notes.append(f"{name}:{number}: runs-on ubuntu-latest is not an explicit runner image")
    return notes


def check(workflows=WORKFLOWS, exempt=EXEMPT):
    files = sorted(Path(workflows).glob("*.y*ml"))
    result = {"problems": [], "exempt": {}, "toolchain": [], "versions": [], "pinned": 0}
    if not files:
        result["problems"].append(f"no workflows found in {workflows}")
        return result
    seen = defaultdict(set)
    for path in files:
        text = path.read_text()
        listed = list(references(text))
        if path.name in exempt:
            result["exempt"][path.name] = sum(1 for _, _, ref, _ in listed if not _SHA.match(ref))
            continue
        result["toolchain"].extend(toolchain_notes(path.name, text))
        for number, action, ref, comment in listed:
            where = f"{path.name}:{number}: {action}@{ref}"
            if not _SHA.match(ref):
                result["problems"].append(f"{where} is not pinned to a 40-hex commit SHA")
            elif not (_VERSION.match(comment) or (action in _CHANNEL_ACTIONS and _CHANNEL.match(comment))):
                result["problems"].append(f"{where} has no version comment (# vX.Y.Z)")
            else:
                result["pinned"] += 1
                seen[action].add((ref, comment.split()[0]))
    for action, versions in sorted(seen.items()):
        if len(versions) > 1:
            result["versions"].append(f"{action} is used at {len(versions)} versions: "
                                      + ", ".join(f"{comment} ({ref[:8]})" for ref, comment in sorted(versions, key=lambda v: v[1])))
        shas = defaultdict(set)
        for ref, comment in versions:
            shas[comment].add(ref)
        for comment, refs in shas.items():
            if len(refs) > 1:
                result["problems"].append(f"{action} {comment} is pinned to {len(refs)} different SHAs")
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--workflows", default=str(WORKFLOWS))
    parser.add_argument("--strict-toolchains", action="store_true", help="fail on toolchain and version drift as well")
    args = parser.parse_args(argv)
    result = check(args.workflows)
    failing = result["problems"] + ((result["toolchain"] + result["versions"]) if args.strict_toolchains else [])
    print(json.dumps({"status": "failed" if failing else "passed", **result}, indent=2))
    return 1 if failing else 0


if __name__ == "__main__":
    sys.exit(main())
