"""Bind the uploaded financial conformance evidence to one commit, run and attempt (#967).

`write PATH SHA RUN_ID RUN_ATTEMPT [JOB [JOB_ID]]` records the identity before the set is hashed into `uploaded-sha256.txt`.
`check PATH SHA RUN_ID RUN_ATTEMPT [JOB [JOB_ID]]` runs on the downloaded copy: it refuses a set from another commit, run or
attempt, so a re-run job can never verify (and so pass on) the previous attempt's bytes, even identical ones.
JOB (#1223 part A) is the producing job's key; when given it is recorded and must match like the other fields.
JOB_ID is that job's numeric check-run id, the number in its GitHub address. It is recorded and matched the same way;
an empty value (a runner that does not give the id) records nothing, as in run.py's report producer.
Exit status 0 means the identity matches, 1 a mismatch, 2 unusable input.
"""
import json
from pathlib import Path
import re
import sys

FIELDS = ("source_sha", "run_id", "run_attempt")
_SHA = re.compile(r"^[0-9a-f]{40}$")
_NUMBER = re.compile(r"^[1-9][0-9]*$")
_JOB = re.compile(r"^[A-Za-z0-9_-]{1,100}$")


def identity(source_sha, run_id, run_attempt, job=None, job_id=None):
    if not _SHA.match(source_sha or "") or not _NUMBER.match(run_id or "") or not _NUMBER.match(run_attempt or ""):
        raise ValueError(f"not a commit/run/attempt identity: {source_sha!r} {run_id!r} {run_attempt!r}")
    if job is not None and not _JOB.match(job):
        raise ValueError(f"not a job key: {job!r}")
    if job_id and not _NUMBER.match(job_id):
        raise ValueError(f"not a numeric job id: {job_id!r}")
    return {"source_sha": source_sha, "run_id": run_id, "run_attempt": run_attempt, **({} if job is None else {"job": job}),
            **({"job_id": job_id} if job_id else {})}


def mismatches(recorded, expected):
    """Fields whose recorded value differs from this job's; a missing or extra field is a mismatch."""
    fields = tuple(expected)
    if not isinstance(recorded, dict) or set(recorded) != set(fields):
        return list(fields)
    return [field for field in fields if recorded[field] != expected[field]]


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) not in (5, 6, 7) or args[0] not in ("write", "check"):
        print(__doc__, file=sys.stderr)
        return 2
    command, path, *values = args
    try:
        expected = identity(*values)
    except ValueError as error:
        print(f"financial provenance: {error}", file=sys.stderr)
        return 2
    if command == "write":
        Path(path).write_text(json.dumps(expected, sort_keys=True) + "\n")
        return 0
    try:
        recorded = json.loads(Path(path).read_text())
    except (OSError, ValueError) as error:
        print(f"financial provenance: {path} is missing or not JSON: {error}", file=sys.stderr)
        return 1
    wrong = mismatches(recorded, expected)
    if wrong:
        print(f"financial provenance: downloaded evidence is from {recorded!r}, not {expected!r} ({', '.join(wrong)})", file=sys.stderr)
        return 1
    print(f"financial provenance: {expected['source_sha']} run {expected['run_id']} attempt {expected['run_attempt']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
