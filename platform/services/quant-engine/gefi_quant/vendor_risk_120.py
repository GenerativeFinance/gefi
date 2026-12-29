"""GF-M09 vendor-risk-1.2.0: version 1.1.0 with one rule for comparing all names.

Version 1.1.0 compares names in plain ASCII and all other names apart from each other. "O'Brien Ltd" with a straight
apostrophe and with a curly one have the same normalized name, but are not reported as a possible duplicate. Here equal
normalized names in one country always are. Scores, bounds, dates and cases are those of 1.1.0.
"""
from .vendor_risk import _merge_candidates, _vendors
from .vendor_risk_coverage import RULES_1_1, _name_key, assess_vendors_with_coverage
import re

VERSION = "vendor-risk-1.2.0"
RULES_1_2 = {**RULES_1_1, "identityMerge": RULES_1_1["identityMerge"].replace(
    "letters of every script are kept in a name,", "every name is compared after the same normalization, which keeps letters of every script,")}


def _duplicates(vendors):
    """Groups with an equal usable identity. Names are encoded, because the 1.0.0 grouping would shorten them again."""
    usable, shown = {}, {}
    for vid, v in vendors.items():
        key = _name_key(v["legalName"])
        name = ("k" + key if key else "v" + vid).encode().hex()
        shown[name + "|" + v["country"]] = key + "|" + v["country"]
        usable[vid] = {**v, "legalName": name, "taxId": v["taxId"] if re.search("[A-Za-z0-9]", v["taxId"] or "") else None}
    groups = [{**g, "normalizedKey": shown[g["normalizedKey"]] if g["matchedOn"] == "nameCountry" else g["normalizedKey"]}
              for g in _merge_candidates(usable)]
    return sorted(groups, key=lambda g: (g["matchedOn"], g["normalizedKey"]))


def assess_vendors(c):
    """Assess approved vendors on one day. No score depends on the possible duplicates, so only their fields change."""
    result = {**assess_vendors_with_coverage(c), "modelVersion": VERSION}
    if result["computationStatus"] == "blocked":
        return result
    groups = _duplicates(_vendors(c["vendors"]))
    members, rows = {i for g in groups for i in g["vendorIds"]}, []
    for row in result["vendors"]:
        actions = [a for a in row["actions"] if a not in ("identity_review", "monitor")]
        actions += ["identity_review"] if row["vendorId"] in members else []
        rows.append({**row, "actions": actions or ["monitor"]})
    return {**result, "rules": dict(RULES_1_2), "vendors": rows, "mergeCandidates": groups,
            "reviewQueue": [r["vendorId"] for r in rows if r["actions"] != ["monitor"]]}
