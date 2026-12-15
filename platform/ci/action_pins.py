"""Every external action a workflow uses must be pinned to a commit (#970).

A tag such as `@v4` can be moved to other code after review; a 40-hex commit SHA cannot. Each external
`uses: owner/repo[/path]@<ref>` must name a full commit SHA and carry its version as a trailing comment
(`# v4.2.2`), so a reader and Dependabot can tell which release it is. Local workflows (`./...`) are not
external. All four native workflows are pinned in place with the same actions and versions: 16 references first,
then native-service-distribution.yml's 5 once #1068 had merged (21 in all). EXEMPT is empty. A workflow named there would be
reported as exempt, never silently skipped.

Each pin must also be a recorded one: `action-pins.json` lists, per action, the versions a workflow may use and the
commit each is pinned to. A SHA that is not the recorded one for its version comment fails, so a bump is a reviewed
edit of that file, not only of the workflow. `trusted_checkout` checks the trusted-checkout properties of one workflow
(approved pin, no mutable tag, `persist-credentials: false`), each with its own reason.

One version per action: the registry records each action at exactly one version, and an action used at more than
one version fails (also listed under `versions`), so a bump replaces the old pin everywhere at once (#970).

It also reports, without failing, declared-toolchain drift in the same workflows: a floating `node-version` or
`python-version` (not an exact X.Y.Z or a version file) and `runs-on: ubuntu-latest`. `--strict-toolchains` makes
those fail too.

Stdlib only, in the same style as workflow_bounds.py.
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sys

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"
REGISTRY = Path(__file__).resolve().with_name("action-pins.json")
EXEMPT = ()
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


def load_registry(path=REGISTRY):
    """{action: {version comment: sha}} from action-pins.json; an unreadable or malformed file raises ValueError."""
    try:
        actions = json.loads(Path(path).read_text())["actions"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ValueError(f"approved pin registry {path} is unreadable: {error}") from error
    if not isinstance(actions, dict) or not all(
            isinstance(versions, dict) and versions and all(isinstance(v, str) and _SHA.match(sha or "") for v, sha in versions.items())
            for versions in actions.values()):
        raise ValueError(f"approved pin registry {path} must map each action to {{version: 40-hex sha}}")
    return actions


def approval(registry, action, ref, comment):
    """None if `action@ref # comment` is the recorded pin, otherwise why not."""
    versions = registry.get(action)
    if versions is None:
        return "is not in the approved pin registry (ci/action-pins.json)"
    version = comment.split()[0] if comment else ""
    if version not in versions:
        return f"version {version or '(none)'} is not an approved version ({', '.join(sorted(versions))})"
    if versions[version] != ref:
        return f"is not the approved pin for {version} ({versions[version][:12]})"
    return None


def trusted_checkout(text, registry):
    """Reasons each `actions/checkout` in one workflow is not a trusted checkout (#970/#1159): the pin is a mutable
    ref, is not the recorded pin, or the step does not set `persist-credentials: false`. Empty when all are."""
    lines = text.splitlines()
    reasons = []
    for number, action, ref, comment in references(text):
        if action != "actions/checkout":
            continue
        where = f"line {number}: actions/checkout@{ref}"
        if not _SHA.match(ref):
            reasons.append(f"{where} is a mutable ref, not a commit SHA")
        else:
            why = approval(registry, action, ref, comment)
            if why:
                reasons.append(f"{where} {why}")
        # The step's own lines: those after `uses:` indented at least as deep as the `uses` key itself.
        key = len(lines[number - 1]) - len(lines[number - 1].lstrip(" -"))
        body = []
        for line in lines[number:]:
            if line.strip() and len(line) - len(line.lstrip()) < key:
                break
            body.append(line.split("#", 1)[0].strip())
        if "persist-credentials: false" not in body:
            reasons.append(f"{where} does not set persist-credentials: false")
    return reasons


def check(workflows=WORKFLOWS, exempt=EXEMPT, registry=REGISTRY):
    files = sorted(Path(workflows).glob("*.y*ml"))
    result = {"problems": [], "exempt": {}, "toolchain": [], "versions": [], "pinned": 0}
    if not files:
        result["problems"].append(f"no workflows found in {workflows}")
        return result
    try:
        approved = load_registry(registry)
    except ValueError as error:
        result["problems"].append(str(error))
        approved = None
    for action, versions in sorted((approved or {}).items()):
        if len(versions) > 1:
            result["problems"].append(f"approved pin registry lists {action} at {len(versions)} versions "
                                      f"({', '.join(sorted(versions))}); approve one")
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
                why = approved is not None and approval(approved, action, ref, comment)
                if why:
                    result["problems"].append(f"{where} {why}")
                result["pinned"] += 1
                seen[action].add((ref, comment.split()[0]))
    for action, versions in sorted(seen.items()):
        if len({comment for _, comment in versions}) > 1:
            result["versions"].append(f"{action} is used at {len(versions)} versions: "
                                      + ", ".join(f"{comment} ({ref[:8]})" for ref, comment in sorted(versions, key=lambda v: v[1])))
            result["problems"].append(result["versions"][-1])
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
    parser.add_argument("--registry", default=str(REGISTRY), help="approved pin registry (default: ci/action-pins.json)")
    parser.add_argument("--strict-toolchains", action="store_true", help="fail on toolchain and version drift as well")
    args = parser.parse_args(argv)
    result = check(args.workflows, registry=args.registry)
    failing = result["problems"] + (result["toolchain"] if args.strict_toolchains else [])
    print(json.dumps({"status": "failed" if failing else "passed", **result}, indent=2))
    return 1 if failing else 0


if __name__ == "__main__":
    sys.exit(main())
