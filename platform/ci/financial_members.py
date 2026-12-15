"""Record the successful producer's intended evidence set outside the upload and verify extracted bytes."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

import failures

FIXED = {"provenance.json", "summary.json", "owner-model-reference.json", "receipt-status-projection.json",
         "experiment-coverage.json", "uploaded-sha256.txt", "verified-bundles.jsonl"}
QUEUES = {"published-2026-12-02": "owner-queue", "extended-2026-12-03": "owner-queue-extended-2026-12-03"}
PATTERNS = ("owner-model-study-*.json", "gfm-experiment-*.json", "gfm-admissions/*.json")


def require(condition, label):
    if not condition:
        raise ValueError(label)


def fingerprint(path):
    require(path.is_file() and not path.is_symlink(), f"missing or non-regular member {path.name}")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def compare_names(expected, actual):
    require(expected == actual, f"missing={sorted(expected - actual)[:3]} unexpected={sorted(actual - expected)[:3]}")


def snapshot(root):
    """Ignore producer work files outside the upload selectors. Require exact declared outputs inside them."""
    summary = json.loads((root / "summary.json").read_bytes())
    require(summary["status"] == "passed", "expected a successful producer summary")
    require(summary["sourceRevision"] == json.loads((root / "provenance.json").read_bytes())["source_sha"],
            "wrong summary source")
    claims = {}

    def add(name, record):
        require(name not in claims and name not in FIXED, f"duplicate member {name}")
        require(type(record["bytes"]) is int and record["bytes"] > 0, f"invalid byte count {name}")
        claims[name] = record

    experiments = set()
    for group in ("modelReferenceStudies", "ownerStudies", "gfmExperiments"):
        require(isinstance(summary[group], list) and summary[group], f"missing {group}")
        for item in summary[group]:
            artifact = item["receipt"]["artifact"]
            if group == "modelReferenceStudies":
                stem = "owner-model-study-" + item["profile"]
            elif group == "ownerStudies":
                # A new queue profile needs its file here and in the workflow's upload list; say so, not KeyError.
                require(item["profile"] in QUEUES, f"undeclared owner study profile {item['profile']}")
                stem = QUEUES[item["profile"]]
            else:
                experiments.add(item["experimentId"])
                stem = "gfm-experiment-" + item["experimentId"]
            require(re.fullmatch(r"[A-Za-z0-9_.-]+", stem) and artifact["id"] == stem, f"wrong artifact {stem}")
            add(stem + ".json", artifact)
    require(all(name + ".json" in claims for name in QUEUES.values()), "missing queue")
    for item in summary["gfmAdmissions"]:
        name = f"gfm-admissions/{item['experimentId']}.json"
        require(item["experimentId"] in experiments and item["file"] == name, f"wrong admission {name}")
        add(name, item)
    require(len(summary["gfmAdmissions"]) == len(experiments), "missing admission")
    expected = FIXED | set(claims)
    require(not (root / "gfm-admissions").is_symlink(), "unexpected admission link")
    selected = {p.relative_to(root).as_posix() for pattern in PATTERNS for p in root.glob(pattern)}
    compare_names(expected, FIXED | {name + ".json" for name in QUEUES.values()} | selected)
    result = {name: fingerprint(root / name) for name in sorted(expected)}
    for name, claim in claims.items():
        require(result[name] == claim["sha256"] and (root / name).stat().st_size == claim["bytes"],
                f"receipt mismatch {name}")
    return result


def verify(root, expected):
    require(isinstance(expected, dict) and FIXED <= set(expected), "invalid producer inventory")
    delivered = set()
    for path in root.rglob("*"):
        require(not path.is_symlink(), f"unexpected link {path.name}")
        if not path.is_dir():
            delivered.add(path.relative_to(root).as_posix())
    compare_names(set(expected), delivered)
    for name, digest in expected.items():
        require(fingerprint(root / name) == digest, f"changed member {name}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("snapshot", "verify"))
    parser.add_argument("root", type=Path)
    parser.add_argument("inventory", type=Path)
    args = parser.parse_args(argv)
    try:
        if args.mode == "snapshot":
            records = snapshot(args.root)
            args.inventory.write_text(json.dumps(records, sort_keys=True) + "\n")
        else:
            records = json.loads(args.inventory.read_bytes())
            verify(args.root, records)
    except (ValueError, KeyError, TypeError, OSError) as error:
        # #967: one annotation naming the reason, as the other steps emit, instead of a Python traceback.
        reason = str(error) if not isinstance(error, KeyError) else f"missing field {error}"
        print(f"::error title=financial {args.mode}::{failures._escape(failures.clip(reason))}")
        print(f"financial {args.mode}: {reason}", file=sys.stderr)
        return 1
    print(f"financial {args.mode} checked {len(records)} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
