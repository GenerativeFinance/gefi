"""Per-assertion documents for one lane, from the reporter output its job kept (#1610, #1611).

`run.py` keeps the raw reporter output of each measured check under `ci-results/assertion-sources/<lane>/`, inside the
job only. This module turns it into `gefi-ci-assertions/v1` documents for the informational sidecar. The raw output is
never published.

Every measured check of the lane gets exactly one state in the index:

- `extracted`: its cases were read and agree with the counts in the lane report;
- `not_retained`: no source was kept (the check did not run, or its reporter has no adapter yet);
- `refused`: a source was kept but cannot be trusted; `reason` says why. Nothing is published for that check.

So a missing or refused check is visible and is never read as success. Nothing here is read by `aggregate.py` or
`Platform / Required`. Standard library only.
"""
import hashlib
import json
from pathlib import Path

from intelligence import assertions, canonical, manifest, redaction

INDEX_SCHEMA = "gefi-ci-lane-assertions/v1"
SOURCES = "assertion-sources"
SOURCE_FIELDS = {"group", "phase", "format", "root", "absolute_root", "file", "sha256"}
MAX_PHASES = 8
_OUTSIDE_COUNT = {assertions.FILE_FAILURE, *assertions.UNITTEST_FIXTURES}


class SourceRefused(ValueError):
    """A retained source that cannot be attributed or reconciled. The message is a code, never source text."""


def _read(path, limit=manifest.MAX_FILE_BYTES):
    if path.is_symlink() or not path.is_file():
        raise SourceRefused("source_missing_or_unsafe")
    with path.open("rb") as handle:
        data = handle.read(limit + 1)
    if len(data) > limit:
        raise SourceRefused("source_too_large")
    return data


def _descriptor(path):
    try:
        value = canonical.strict_loads(_read(path, 64 * 1024))
    except canonical.CanonicalError as error:
        raise SourceRefused("descriptor_malformed") from error
    if not isinstance(value, dict) or set(value) != SOURCE_FIELDS:
        raise SourceRefused("descriptor_malformed")
    if any(not isinstance(value[key], str) for key in SOURCE_FIELDS - {"file"}) or \
            not isinstance(value["file"], (str, type(None))):
        raise SourceRefused("descriptor_malformed")
    return value


def _document(path, lane, group, attribution):
    source = _descriptor(path)
    if source["group"] != group or path.name != f"{group}.{source['phase']}.json":
        raise SourceRefused("descriptor_group_mismatch")
    raw = _read(path.with_suffix(".raw"))
    if hashlib.sha256(raw).hexdigest() != source["sha256"]:
        raise SourceRefused("source_digest_mismatch")
    try:
        document = assertions.extract(raw, source["format"], lane, group, attribution, source["root"],
                                      source["absolute_root"], source["file"])
    except assertions.AssertionInputError as error:
        # The part after the first two code words can quote test output, so it stays in the job.
        raise SourceRefused("extract_refused:" + str(error).split(":")[0]) from error
    redactor = redaction.Redactor()
    for record in document["assertions"]:
        if any(redactor.scan(text) for text in (record["file"], *record["path"])):
            raise SourceRefused("title_secret_like")
    return source["phase"], document


def _merged(documents):
    """Outcome per id over the phases, by the rule `run.postgres_counts` applies to a multi-phase check."""
    by_phase = [{record["id"]: record["outcome"] for record in document["assertions"]
                 if record["path"][-1] not in _OUTSIDE_COUNT} for document in documents]
    if any(phase.keys() != by_phase[0].keys() for phase in by_phase):
        raise SourceRefused("phase_inventory_mismatch")
    totals = {"collected": len(by_phase[0]), "passed": 0, "failed": 0, "skipped": 0}
    for key in by_phase[0]:
        outcomes = [phase[key] for phase in by_phase]
        if "failed" in outcomes or outcomes.count("passed") > 1:
            totals["failed"] += 1
        elif "passed" in outcomes:
            totals["passed"] += 1
        else:
            totals["skipped"] += 1
    return totals


def _reconcile(documents, check):
    counts = check.get("counts") if isinstance(check, dict) else None
    if not isinstance(counts, dict):
        raise SourceRefused("lane_counts_missing")
    observed = _merged(documents)
    if not observed["collected"]:
        raise SourceRefused("no_assertions")
    # When the lane counted failures, unittest may have counted a failing subtest or fixture more than once, so only the
    # number of cases and the presence of a failure are compared. Otherwise every count must agree.
    failures = counts.get("failed") != 0
    outside = any(record["outcome"] == "failed" for document in documents for record in document["assertions"])
    if observed["collected"] != counts.get("collected") or \
            outside != failures or (not failures and observed != {key: counts.get(key) for key in observed}):
        raise SourceRefused("count_mismatch")


def collect(source, lane, groups, report, attribution):
    """(index, {file name: document}) for the lane's measured `groups`."""
    checks = {check["name"]: check for check in report.get("checks", ())
              if isinstance(check, dict) and isinstance(check.get("name"), str)}
    directory, states, files = Path(source) / SOURCES / lane, {}, {}
    unsafe = any(path.is_symlink() for path in (directory, directory.parent))
    for group in sorted(groups):
        try:
            if unsafe:
                raise SourceRefused("source_missing_or_unsafe")
            paths = sorted(directory.glob(f"{group}.*.json"))
            if not paths:
                states[group] = {"state": "not_retained"}
                continue
            if len(paths) > MAX_PHASES:
                raise SourceRefused("too_many_phases")
            documents = dict(_document(path, lane, group, attribution) for path in paths)
            _reconcile(list(documents.values()), checks.get(group))
        except (SourceRefused, OSError) as error:
            states[group] = {"state": "refused", "reason": str(error) if isinstance(error, SourceRefused) else "source_unreadable"}
            continue
        named = {f"assertions/{group}.{phase}.json": document for phase, document in documents.items()}
        files.update(named)
        states[group] = {"state": "extracted", "files": sorted(named),
                         "assertions": len(next(iter(documents.values()))["assertions"])}
    index = {"schema": INDEX_SCHEMA, "lane": lane, "attribution": dict(attribution), "checks": states,
             "complete": bool(states) and all(item["state"] == "extracted" for item in states.values())}
    return index, files
