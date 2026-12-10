"""Reopen exact GF-M13 synthetic draft citations using the retained #818 attempt.

Preparation calls the pinned composer on existing fixture inputs. Readback
checks saved drafts without calling the composer or recording an approval.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path

from gfm13_independent_review import canonical, digest, load_pack, materialize, review_documents

ATTEMPT = Path(__file__).parent / "results/gfm13-independent-review/attempt-1.json"
ATTEMPT_SHA256 = "886a461b1c776c8710c458341d8ea381ec8e96d633eee64a3a4b4f88304acb43"
CASES = ("equivalent-units", "swapped-bill-pages", "simulated-degraded-extraction")
TARGET = ("lantern-bill", "quantity")


def load_receipts():
    raw = ATTEMPT.read_bytes()
    if sha256(raw).hexdigest() != ATTEMPT_SHA256:
        raise ValueError("The retained #818 attempt differs from the tested bytes")
    return {row["caseId"]: row for row in json.loads(raw)["observations"]}


def prepare(directory, receipts):
    _, fixture, _ = load_pack()
    for case in fixture["cases"]:
        name = case["id"]
        if name not in CASES:
            continue
        config = materialize(fixture, case)
        draft = review_documents(config)
        if digest(config) != receipts[name]["inputSha256"] or digest(draft) != receipts[name]["draftSha256"]:
            raise ValueError(f"{name}: regenerated input or draft differs from the retained attempt")
        with (directory / f"{name}.json").open("x", encoding="utf-8") as saved:
            saved.write(canonical(draft))


def field(row):
    return row["documentId"], row["field"]


def readback(directory, receipts):
    rows = {}
    for case in CASES:
        contents = (directory / f"{case}.json").read_bytes()
        if sha256(contents).hexdigest() != receipts[case]["draftSha256"]:
            raise ValueError(f"{case}: saved draft bytes do not match the retained attempt")
        draft = json.loads(contents)
        if (draft["reviewState"], draft["exportApproval"], draft["ocrExecution"]) != ("draft", "not_recorded", "not_run"):
            raise ValueError(f"{case}: readback must preserve the original draft and approval boundary")
        selected = [row for row in draft["fieldEvidence"] if field(row) == TARGET]
        unresolved = [row for row in draft["unresolvedFields"] if field(row) == TARGET]
        if len(selected) + len(unresolved) != 1:
            raise ValueError(f"{case}: expected one exact field outcome")
        citation = selected[0]["citation"] if selected else None
        if selected:
            [expected] = [row["expected"] for row in receipts[case]["comparisons"]["coordinatesExact"]
                          if tuple(row["key"]) == TARGET]
            if citation != expected:
                raise ValueError(f"{case}: citation does not match the independent page and coordinate labels")
        rows[case] = {
            "draftSha256": receipts[case]["draftSha256"], "modelVersion": draft["modelVersion"],
            "reviewState": draft["reviewState"], "exportApproval": draft["exportApproval"],
            "documentStatus": draft["documentStatus"], "citation": citation,
            "fieldStatus": (selected or unresolved)[0]["status"],
            "unresolvedLocations": unresolved[0]["locations"] if unresolved else [],
        }

    previous, moved, missing = (rows[name] for name in CASES)
    old, new = previous["citation"], moved["citation"]
    if not (old["receivedPage"] == old["manifestPage"] == 2 and new["receivedPage"] == 1
            and new["manifestPage"] == 2 and old["bbox"] == new["bbox"]
            and old["declaredArtifactSha256"] != new["declaredArtifactSha256"]
            and old["declaredPageSha256"] != new["declaredPageSha256"]
            and moved["fieldStatus"] == "review_required"):
        raise ValueError("The old annotation must not resolve at its prior location on the reordered draft")
    if missing["citation"] is not None or missing["unresolvedLocations"] != [
        {"receivedPage": 2, "reason": "value_box_unavailable"}
    ]:
        raise ValueError("A missing box must not acquire a substitute citation")
    return {
        "scope": "public_synthetic_draft_readback",
        "retainedAttemptSha256": ATTEMPT_SHA256,
        "historicalAnchorOnReorderedDraft": "document_and_page_binding_mismatch",
        "reviewerDecision": "unavailable_no_durable_review_record",
        "observations": rows,
    }


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("prepare", "readback"))
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    receipts = load_receipts()
    if args.phase == "prepare":
        prepare(args.directory, receipts)
    else:
        print(json.dumps(readback(args.directory, receipts), indent=2))
