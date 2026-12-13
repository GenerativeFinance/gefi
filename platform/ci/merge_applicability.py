"""Applicability matrix for #966 scopes 2-5; `lane_gate.py` (the `changes` job and Required) uses `proposed`.

Scope 2 adds a `changes` job whose per-lane output says whether each new `Platform / ...` lane applies; scope 3 runs
the lanes as called workflows, where GitHub's own `paths` filters no longer apply (a called workflow inherits the
caller's trigger), so `changes` must reproduce them. This module compares, for any changed-file set:

- `current`: which path-filtered workflows GitHub starts on a pull request today, from `merge-contract.json`'s
  recorded `pull_request` paths (the contract `main_protection.py check` keeps equal to the workflow files);
- `proposed`: which lanes #966's "Changed files -> lanes" rule (Evidence section) would apply, as `LANES` encodes it.

`LANES` is a reading of the issue, not a decision: the owner of the CI gate confirms it before scope 2 uses it.
Path patterns follow GitHub's filter rules: `*` stays inside one directory, `**` crosses them, `**/` may match no
directory, and a `!pattern` excludes when it is the last pattern that matches.
"""
import json
from pathlib import Path
import re

CONTRACT = Path(__file__).resolve().parent / "merge-contract.json"
# A change to the gate itself makes every lane apply (#966: "`platform-ci.yml` or the contract -> all lanes").
ALL_LANES = (".github/workflows/platform-ci.yml", "platform/ci/merge-contract.json")
_CLOUDFLARE_MANIFESTS = ("infrastructure/cloudflare/**/package.json", "infrastructure/cloudflare/pnpm-lock.yaml",
                         "infrastructure/cloudflare/pnpm-workspace.yaml")
_PLAYGROUND_MANIFESTS = ("playground/**/package.json", "playground/pnpm-lock.yaml", "playground/pnpm-workspace.yaml")
_ROOT_MANIFESTS = ("package*.json", "Gemfile*", ".ruby-version")
# lane -> (workflow, job, decision, paths). A lane also applies when its own workflow file changes. `None` means the
# lane is its workflow's only lane, so it takes that workflow's recorded `pull_request` paths from the contract: a path
# added there (e.g. #1054's `platform/ci/cloudflare_release.py`) reaches the lane without a second edit here.
LANES = {
    "platform-dependency": ("platform-dependency-security.yml", "advisory-inventory+dependency-compatibility", "blocking", None),
    "audit-platform": ("dependency-security.yml", "pnpm[platform]", "blocking", ("platform/**",)),
    "cloudflare-verify": ("deploy-cloudflare.yml", "verify", "blocking", None),
    "audit-cloudflare": ("dependency-security.yml", "pnpm[cloudflare]", "blocking", _CLOUDFLARE_MANIFESTS),
    "playground": ("playground-ci.yml", "ci", "blocking", None),
    "audit-playground": ("dependency-security.yml", "pnpm[playground]", "blocking", _PLAYGROUND_MANIFESTS),
    "root-tooling": ("dependency-security.yml", "npm-root", "blocking", _ROOT_MANIFESTS),
    "marketing-site": ("dependency-security.yml", "ruby", "blocking", _ROOT_MANIFESTS),
    "archived-advisories": ("dependency-security.yml", "archived-inventory", "informational",
                            ("legacy/package*.json", "legacy/compat/**", "legacy/.npmrc")),
    "service-contracts": ("service-contracts.yml", "contracts", "informational", None),
}
# Callable leaf workflows a lane's caller runs besides the lane's own workflow (#966 scope 3, #1155): editing one
# changes what the lane executes, so it applies the lane. A listed file that does not exist yet matches nothing.
LEAVES = {"cloudflare-verify": (".github/workflows/cloudflare-verify.yml",)}


def _regex(pattern):
    out, index = [], 0
    while index < len(pattern):
        if pattern.startswith("**/", index):
            out.append("(?:.*/)?")
            index += 3
        elif pattern.startswith("**", index):
            out.append(".*")
            index += 2
        elif pattern[index] == "*":
            out.append("[^/]*")
            index += 1
        elif pattern[index] == "?":
            out.append("[^/]")
            index += 1
        else:
            out.append(re.escape(pattern[index]))
            index += 1
    return re.compile("".join(out) + r"\Z")


def matches(path, patterns):
    """GitHub's rule: the last pattern that matches decides; a leading `!` excludes."""
    decided = False
    for pattern in patterns:
        negated = pattern.startswith("!")
        if _regex(pattern[1:] if negated else pattern).match(path):
            decided = not negated
    return decided


def current(paths, contract=None):
    """{workflow: matched paths} for each path-filtered workflow a pull request with these paths starts."""
    contract = json.loads(CONTRACT.read_text()) if contract is None else contract
    found = {}
    for name, entry in sorted(contract["workflows"].items()):
        patterns = entry.get("paths", {}).get("pull_request")
        if "pull_request" not in entry.get("triggers", []) or not patterns:
            continue  # unfiltered workflows (platform-ci) run on every pull request; not lanes here
        hits = [path for path in paths if matches(path, patterns)]
        if hits:
            found[name] = hits
    return found


def lane_patterns(lane, contract=None, lanes=None):
    """A lane's path patterns: its own, or its workflow's recorded `pull_request` paths."""
    workflow, _, _, patterns = (LANES if lanes is None else lanes)[lane]
    if patterns is not None:
        return tuple(patterns)
    contract = json.loads(CONTRACT.read_text()) if contract is None else contract
    return tuple(contract["workflows"][workflow]["paths"]["pull_request"])


def proposed(paths, lanes=None, contract=None):
    """{lane: {applies, matched, reason}} for every lane, as scope 2's `changes` job would report it."""
    lanes = LANES if lanes is None else lanes
    contract = json.loads(CONTRACT.read_text()) if contract is None else contract
    result = {}
    for lane in lanes:
        workflow, patterns = lanes[lane][0], lane_patterns(lane, contract, lanes)
        own = f".github/workflows/{workflow}"
        leaves = LEAVES.get(lane, ())
        hits = [path for path in paths if path in ALL_LANES or path == own or path in leaves or matches(path, patterns)]
        reason = f"applies: {len(hits)} of {len(paths)} changed paths" if hits else "not applicable (0 matched paths)"
        result[lane] = {"applies": bool(hits), "matched": hits, "reason": reason}
    return result


def matrix(cases, contract=None, lanes=None):
    """Markdown: one row per case, current workflows started and proposed lanes applying."""
    lanes = LANES if lanes is None else lanes
    rows = ["| Case | Started today (path filters) | Lanes applying (proposed) |", "|---|---|---|"]
    for case, paths in cases.items():
        started = ", ".join(current(paths, contract)) or "none"
        applying = ", ".join(lane for lane, item in proposed(paths, lanes, contract).items() if item["applies"]) or "none"
        rows.append(f"| {case} | {started} | {applying} |")
    return "\n".join(rows)
