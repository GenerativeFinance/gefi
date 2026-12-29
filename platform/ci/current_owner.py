"""Hold a current-owner native report to the candidate's own migration journal (#1222).

  python platform/ci/current_owner.py native_artifact|native_job <evidence directory>

The producers already refuse a wrong count. This also compares every applied migration with the candidate's files, by
position and SHA-256, with the reader the frozen-owner evidence uses. The result is informational: no lane reads it.
"""
import json
from pathlib import Path
import subprocess
import sys

from native_profiles import Rejected, owner_migrations


def check(label, evidence, revision):
    """The number of migrations a passing report applied; anything else about the report is refused by name."""
    try:
        report = json.loads((Path(evidence) / "report.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise Rejected(f"{label}_report_unreadable") from error
    if report.get("status") != "passed":
        raise Rejected(f"{label}_report_not_passed")
    for field in ("sourceRevision", "ownerSourceRevision"):
        if report.get(field) != revision:
            raise Rejected(f"{label}_{field}_not_candidate")
    if not isinstance(report.get("migrations"), list) or not report["migrations"]:
        raise Rejected(f"{label}_migrations_missing")
    owner_migrations(label, report, revision)
    return len(report["migrations"])


def main(argv):
    if len(argv) != 2 or argv[0] not in ("native_artifact", "native_job"):
        print(__doc__, file=sys.stderr)
        return 2
    revision = subprocess.run(["git", "rev-parse", "HEAD"], cwd=Path(__file__).parent, check=True,
                              capture_output=True, text=True).stdout.strip()
    try:
        applied = check(*argv, revision)
    except Rejected as error:
        print(f"{argv[0]}: refused: {error}", file=sys.stderr)
        return 1
    print(f"{argv[0]}: {applied} migrations equal the journal of {revision}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
