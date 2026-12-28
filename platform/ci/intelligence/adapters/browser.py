#!/usr/bin/env python3
"""Browser-journey evidence adapter (#1611).

Reads the `summary.json` that `platform/ci/browser/run-journeys.mjs` writes (#1230) into `gefi-ci-evidence/v1`, bound
to the commit the caller expects. Each journey becomes one item whose id is the `ga1:` identity of
`platform/apps/web/scripts/<journey>-browser-check.mjs` / `[<journey>]` (#1610).

The runner's own `passed` flag treats an excluded journey as acceptable. This adapter does not: an excluded journey
is evidence that was not produced, so the document is `evidence_missing`, never `passed`.

| Situation | State | Reason |
|---|---|---|
| every known journey passed with at least one assertion, no leak | passed | |
| a journey failed | failed | journey_failed:<journey> |
| the evidence scan found a private value (file named, value never copied) | failed | private_value_detected:<file> |
| `--force-failure` control run (`forced: true`) whose journey failed | failed | deliberate_failure_control:<journey> |
| a journey excluded for a missing fixture | evidence_missing | journey_excluded:<journey> |
| a known journey absent from the summary | evidence_missing | journey_absent:<journey> |
| no summary.json | evidence_missing | summary_missing |
| revision `local`, or another commit | rejected | revision_unbound, revision_mismatch |
| a forced journey that passed | rejected | control_not_failed:<journey> |
| `passed` with no assertion, unknown state or journey, repeated journey, `passed` flag contradicting the journeys | rejected | journey_inconsistent:<journey>, journey_unknown:<name>, summary_inconsistent |
| unreadable or malformed JSON, symlink | rejected | summary_malformed |

Usage, from platform/:

    python ci/intelligence/adapters/browser.py --summary "$RUNNER_TEMP/journeys/summary.json" --sha <40-hex> \\
        --repository R --run-id N --run-attempt N --job J [--out evidence.json]
"""
import argparse
import json
from pathlib import Path
import re
import sys

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from intelligence import assertions, manifest  # noqa: E402
from intelligence.adapters import common  # noqa: E402
from intelligence.redaction import Redactor  # noqa: E402

ADAPTER, VERSION = "browser-journeys", 1
LANE, GROUP = "browser", "browser-journeys"
# run-journeys.mjs JOURNEYS, in its order; a test reads that file and fails if the two differ.
JOURNEYS = ("runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure")
STATES = ("passed", "failed", "excluded")
MODES = ("synthetic", "api-down")
DETAIL_LIMIT = 400


def script(journey):
    return f"platform/apps/web/scripts/{journey}-browser-check.mjs"


def _clean(value):
    """A journey's message can quote a page or a request, so it is redacted before it becomes evidence."""
    return None if value is None else Redactor().redact_text(str(value))[0]


def _clip(value):
    text = str(value) if value is not None else ""
    return text if len(text) <= DETAIL_LIMIT else text[:DETAIL_LIMIT - 1] + "…"


def adapt(summary_path, attribution):
    problem = manifest.attribution_error(attribution)
    if problem:
        raise manifest.AttributionError(problem)
    summary, sha, size, error = common.read_json(summary_path)
    source = None if error == "absent" else {"path": Path(summary_path).name, "sha256": sha, "bytes": size}
    binding = {"revision": None, "mode": None}
    reasons, items = [], []
    if error == "absent":
        reasons.append("evidence_missing|summary_missing")
    elif error is not None:
        reasons.append(f"rejected|summary_malformed:{error}")
    elif not isinstance(summary, dict) or not isinstance(summary.get("journeys"), list) or not isinstance(summary.get("leaks"), list) \
            or type(summary.get("passed")) is not bool:
        reasons.append("rejected|summary_malformed:shape")
    else:
        _summary(summary, attribution["sha"], reasons, items, binding)
    return common.document(ADAPTER, VERSION, attribution, source, binding, items, reasons)


def _summary(summary, expected, reasons, items, binding):
    revision, mode = summary.get("revision"), summary.get("mode")
    binding.update(revision=revision, mode=mode if mode in MODES else None)
    if mode not in MODES:
        reasons.append("rejected|summary_malformed:mode")
    if revision == "local" or not isinstance(revision, str) or not manifest._SHA1.fullmatch(revision):
        reasons.append("rejected|revision_unbound")
    elif revision != expected:
        reasons.append("rejected|revision_mismatch")
    seen = set()
    for journey in summary["journeys"]:
        name = journey.get("journey") if isinstance(journey, dict) else None
        if name not in JOURNEYS:
            reasons.append(f"rejected|journey_unknown:{_clip(name)[:80]}")
            continue
        if name in seen:
            reasons.append(f"rejected|journey_inconsistent:{name}")
            continue
        seen.add(name)
        items.append(_journey(name, journey, revision, reasons))
    for name in JOURNEYS:
        if name not in seen:
            reasons.append(f"evidence_missing|journey_absent:{name}")
    for leak in summary["leaks"]:
        file = leak.get("file") if isinstance(leak, dict) else None
        # The file is named so the owner can find it; the value is never read or copied.
        reasons.append(f"failed|private_value_detected:{file if manifest.safe_path(file) else 'unnamed'}")
    produced = [item for item in items if item["outcome"] in STATES]
    runner_passed = (not any(i["outcome"] == "failed" for i in produced) and not summary["leaks"]
                     and any(i["outcome"] == "passed" for i in produced))
    if summary["passed"] != runner_passed:
        reasons.append("rejected|summary_inconsistent")


def _journey(name, journey, revision, reasons):
    state, count, forced = journey.get("state"), journey.get("assertions"), journey.get("forced", False)
    item = {"id": assertions.identity(LANE, GROUP, script(name), [name]), "kind": "journey", "name": name,
            "outcome": state if state in STATES else "unknown", "assertions": count if type(count) is int else None,
            "forced": forced is True, "detail": _clip(_clean(journey.get("detail")))}
    if state not in STATES or type(count) is not int or count < 0 or type(forced) is not bool:
        reasons.append(f"rejected|journey_inconsistent:{name}")
    elif journey.get("revision") is not None and journey.get("revision") != revision:
        reasons.append(f"rejected|journey_inconsistent:{name}")
    elif forced and state != "failed":
        reasons.append(f"rejected|control_not_failed:{name}")
    elif forced:
        reasons.append(f"failed|deliberate_failure_control:{name}")
    elif state == "passed" and count < 1:
        reasons.append(f"rejected|journey_inconsistent:{name}")
    elif state == "failed":
        reasons.append(f"failed|journey_failed:{name}")
    elif state == "excluded":
        reasons.append(f"evidence_missing|journey_excluded:{name}")
    return item


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--summary", required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--run-attempt", type=int, required=True)
    parser.add_argument("--job", required=True)
    parser.add_argument("--job-id")
    parser.add_argument("--out")
    args = parser.parse_args(argv)
    attribution = {"repository": args.repository, "sha": args.sha, "run_id": args.run_id,
                   "run_attempt": args.run_attempt, "job": args.job, "job_id": args.job_id}
    try:
        result = adapt(args.summary, attribution)
    except ValueError as error:
        print(json.dumps({"state": "rejected", "error": str(error)}))
        return 2
    text = json.dumps(result, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
    Path(args.out).write_text(text) if args.out else sys.stdout.write(text)
    return {"passed": 0, "failed": 1, "evidence_missing": 3, "rejected": 4}[result["state"]]


if __name__ == "__main__":
    raise SystemExit(main())
