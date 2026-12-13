"""Bounded review-volume inventory over unchanged vendor identity candidate rules.

Labels remain caller-supplied conformance observations. Unlabelled pairs are unknown,
not correct negatives; no supplier record, spend, incident or review case is changed.
"""
from fractions import Fraction
from itertools import combinations
import json

from .cash import NumericalError
from .reference_common import fields, integer, metadata, ratio
from . import vendor_risk as vr
from .vendor_identity_eval import _pairs, _score, _name_key, _tax_key

VERSION = "vendor-identity-review-1.0.0"
MAX_VENDORS = 200


def build_identity_review(c):
    fields(c, "vendors labelledPairs maxReviewPairs", "identityReview")
    try:
        size = len(json.dumps(c, allow_nan=False).encode())
    except (ValueError, TypeError) as error:
        raise NumericalError("INVALID_JSON_INPUT", "identityReview") from error
    if size > 2 * 1024 * 1024:
        raise NumericalError("INPUT_SIZE", "identityReview")
    if not isinstance(c["vendors"], list) or not 1 <= len(c["vendors"]) <= MAX_VENDORS:
        raise NumericalError("VENDOR_REVIEW_BOUND", "vendors")
    limit = integer(c["maxReviewPairs"], 1, 19900, "maxReviewPairs")
    vendors = vr._vendors(c["vendors"])
    if not isinstance(c["labelledPairs"], list):
        raise NumericalError("PAIR_SHAPE", "labelledPairs")
    labels = _pairs(c["labelledPairs"], vendors) if c["labelledPairs"] else []
    by_pair = {p["pair"]: p for p in labels}
    _, scored = _score(labels, vendors)
    candidates = {"slice1_candidate_groups": {}, "exact_normalised_name_baseline": {}}
    for group in vr._merge_candidates(vendors):
        for pair in combinations(sorted(group["vendorIds"]), 2):
            row = candidates["slice1_candidate_groups"].setdefault(pair, {"matchedOn": set(), "conflicts": set()})
            row["matchedOn"].add(group["matchedOn"])
            if group["conflict"]:
                row["conflicts"].add(group["conflict"])
    names = {}
    for vid, vendor in vendors.items():
        key = _name_key(vendor["legalName"])
        if key:
            names.setdefault(key, []).append(vid)
    for ids in names.values():
        for pair in combinations(sorted(ids), 2):
            candidates["exact_normalised_name_baseline"][pair] = {"matchedOn": {"exact_normalised_name"}, "conflicts": set()}
    policies = {}
    for policy, pairs in candidates.items():
        count = len(pairs)
        labelled = sum(p in by_pair for p in pairs)
        rows = []
        # Explicit over-limit state and exact counts; never a silently truncated queue.
        if count <= limit:
            for pair, hit in sorted(pairs.items()):
                gaps = []
                for vid in pair:
                    if not vr._name_key(vendors[vid]["legalName"]):
                        gaps.append("empty_normalised_name:" + vid)
                    if not _tax_key(vendors[vid]["taxId"]):
                        gaps.append("tax_identity_missing_or_empty:" + vid)
                conflicts = set(hit["conflicts"])
                tax_a, tax_b = (_tax_key(vendors[v]["taxId"]) for v in pair)
                if tax_a and tax_b and tax_a != tax_b:
                    conflicts.add("conflicting_tax_ids")
                if vendors[pair[0]]["country"] != vendors[pair[1]]["country"]:
                    conflicts.add("conflicting_countries")
                rows.append({"vendorIds": list(pair), "matchedOn": sorted(hit["matchedOn"]), "conflicts": sorted(conflicts),
                             "label": by_pair[pair]["label"] if pair in by_pair else None,
                             "labelState": "caller_labelled" if pair in by_pair else "unlabelled_not_adjudicated",
                             "identityEvidenceGaps": gaps, "reviewState": "unreviewed", "mergeAction": "none"})
        score = scored[policy]
        policies[policy] = {"queueState": "over_declared_limit" if count > limit else "prepared_for_review",
                           "candidateReviewCount": count, "labelledCandidateCount": labelled, "unlabelledCandidateCount": count-labelled,
                           "candidateLabelCoverage": ratio(Fraction(labelled, count)) if count else None,
                           "withheldSuggestions": count if count > limit else 0, "suggestions": rows,
                           "labelledPairMetrics": {k: score[k] for k in ("truePositives", "falseMerges", "missedMerges", "trueNegatives", "precision", "recall", "falseMergeRate")},
                           "metricScope": "Caller-labelled pairs only; falseMerges counts proposals, never actual merges."}
    meta = metadata({**c, "requestedAssurance": "none"}, "GF-M09", VERSION)
    return {"model": "GF-M09", "modelVersion": VERSION, "configurationSha256": meta["configurationSha256"],
            "operationStatus": "bounded_candidate_review_inventory", "reviewState": "draft", "mergesApplied": 0,
            "casesRecorded": 0, "reviewerTime": None, "incidentPrediction": "not_run", "maxReviewPairs": limit,
            "vendors": len(vendors), "labelledPairs": len(labels), "policies": policies,
            "limitations": ["Caller-supplied records/labels; identity truth and source rights are not verified by this model.",
                            "Unknown pairs are not false negatives or true negatives; label coverage is explicit.",
                            "No score fitting, incident replay, certification, reviewer decision or supplier merge is performed.",
                            "Existing GF-M09 incident-study inconclusive outcomes are separate and unchanged.",
                            "Current authorized source ingestion and durable case/review adoption remain service-owner requirements."]}
