"""Record the dated-input rule on ten of its committed test vectors for the dataset page (#1538). Invented rows only.

Runs the unchanged `dated_input_view` on a fixed list of vectors from
packages/schemas/src/domain/dated-input-view-vectors.v1.json and keeps each exact request with the view or refusal it
produced. Not a study, not a registered run: nothing is stored by the rule and no source rights are checked.
Regenerate from `platform/`:
  python evaluation/dated_input_cases_view.py --output apps/web/src/lib/m8/dated-input-observed.json
"""
from hashlib import sha256
import json
from pathlib import Path

from dated_input_view import DatedInputError, dated_input_view

PLATFORM = Path(__file__).resolve().parents[1]
STORED = PLATFORM / "apps/web/src/lib/m8/dated-input-observed.json"
VECTORS = {"path": "packages/schemas/src/domain/dated-input-view-vectors.v1.json",
           "sha256": "1cb3ebbd0a064af8a4e9cda6369789a35b468c74f78cbe01a20ae96dbb6ec380"}
# The rule that runs must be the file at the named revision; otherwise the page would name different code.
PRODUCERS = [{"path": "evaluation/dated_input_view.py", "sourceRevision": "60ff8503fb090524ffad6602212f26a87603cf67",
              "sha256": "d1e3f512983c9b9884c1fbc34433b7b76eb77cb48cb2b7e33f0e6380adc8b260"}]
# (kind, vector id, label). The order is the order on the page.
CASES = [
    ("view", "published-late-for-an-earlier-period", "Published after the cutoff for an earlier period"),
    ("view", "published-in-time-but-held-here-late", "Published in time but received here after the cutoff"),
    ("view", "corrected-record-delivered-twice", "A corrected record delivered twice"),
    ("view", "retraction-arrives-before-its-target", "A withdrawal notice that arrives before the value it withdraws"),
    ("view", "spring-clock-change-orders-by-instant", "Two publications either side of the spring clock change"),
    ("view", "holiday-is-not-a-late-delivery", "A market holiday is not a late delivery"),
    ("view", "correction-after-the-cutoff-keeps-the-original", "A correction published after the cutoff: the original stays"),
    ("view", "later-view-of-the-same-tape-takes-the-correction", "A later cutoff over the same deliveries: the correction is used"),
    ("refusal", "skipped-local-hour", "Refused: a local time the clock change skipped"),
    ("refusal", "same-revision-different-content", "Refused: one revision id with two different contents"),
]


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def pinned(entry):
    if sha256((PLATFORM / entry["path"]).read_bytes()).hexdigest() != entry["sha256"]:
        raise ValueError(f"{entry['path']} changed. Update sourceRevision and sha256 in this script together.")
    return entry


def summary(view):
    """The hand-written decision form of the vectors file, as in tests/test_dated_input_view.py."""
    return {"selected": [x["revisionId"] for x in view["selected"]], "excluded": {x["deliveryId"]: x["reason"] for x in view["excluded"]},
            "missing": {f"{x['entityId']} {x['period']}": x["reason"] for x in view["missing"]}, "stale": [x["entityId"] for x in view["stale"]],
            "rowSha256": [x["rowSha256"] for x in view["selected"]], "viewSha256": view["viewSha256"]}


def observe(kind, vector):
    """Run the rule and hold the result to the vector's hand-written expectation: a difference stops the recording."""
    try:
        view = dated_input_view(json.loads(json.dumps(vector["request"])))
    except DatedInputError as error:
        if kind != "refusal" or error.code != vector["code"]:
            raise ValueError(f"{vector['id']}: unexpected refusal {error.code}") from error
        return {"status": "refused", "code": error.code, "field": error.field}, {"code": vector["code"]}
    if kind != "view" or summary(view) != vector["expected"]:
        raise ValueError(f"{vector['id']}: the view differs from the committed expectation")
    return {"status": "selected", "view": view}, {"viewSha256": vector["expected"]["viewSha256"], "rowSha256": vector["expected"]["rowSha256"]}


def build():
    file = json.loads((PLATFORM / pinned(VECTORS)["path"]).read_bytes())
    by_id = {"view": {v["id"]: v for v in file["vectors"]}, "refusal": {v["id"]: v for v in file["refusals"]}}
    cases = []
    for kind, vector_id, label in CASES:
        vector = by_id[kind][vector_id]
        outcome, expected = observe(kind, vector)
        cases.append({"id": vector_id, "kind": kind, "label": label, "request": blob(vector["request"]),
                      "outcome": blob(outcome), "expected": expected})
    return {
        "schema": "gefi.dated-input-cases-view.v1", "scope": "public_synthetic_reference_only", "issue": 1538,
        "producers": [pinned(producer) for producer in PRODUCERS],
        "vectors": {**VECTORS, "vectorCount": len(file["vectors"]), "refusalCount": len(file["refusals"])},
        "cases": cases,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
