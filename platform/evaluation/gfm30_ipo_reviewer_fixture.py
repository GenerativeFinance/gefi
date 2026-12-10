"""Project pinned IPO receipt fields for presentation without running mechanics."""
from hashlib import sha256
import json
from subprocess import check_output

ROOT = "platform/services/quant-engine/tests/reference_studies/"
VALIDATED = {
    "revision": "aed224694ee24cf739b28369f335daac94388579",
    "path": ROOT + "ipo-result-validation-v1-observed.json",
    "sha256": "30a1f10b2d6c632ba7bce85cf669ea5db18b4b82a6b064c33de3811a44ed9ab0",
}
REFERENCE = {
    "revision": "6625746095e8f4ce96f0085d9c2d002ed41f4d4f",
    "path": ROOT + "ipo-2026-12-04-observed.json",
    "sha256": "6bc3266c0dccd1c7adb9067acd8f1cdaf18697133d4597b9f98cdba1a476958b",
}
CASES = {
    "mixed-conversion-endpoints": "Mixed primary and secondary offering",
    "secondary-only": "Secondary-only sales",
    "separate-issuer-and-seller-fee-gaps": "Offering with unresolved funding",
    "fractional-conversion": "Unresolved conversion terms",
}


def receipt(source):
    raw = check_output(["git", "show", f"{source['revision']}:{source['path']}"])
    if sha256(raw).hexdigest() != source["sha256"]:
        raise ValueError("IPO receipt bytes differ from the pinned evidence")
    return {case["id"]: case for case in json.loads(raw)["cases"]}


def project(case, source):
    observed = case["observed"]
    terms = case["input"]
    endpoints = observed.get("priceSensitivity")
    if endpoints is not None and [row["priceMinorPerShare"] for row in endpoints] != terms["pricePointsMinor"]:
        raise ValueError(f"{case['id']}: recorded prices differ from scenario terms")
    return {
        "id": case["id"],
        "label": CASES[case["id"]],
        "source": source,
        "currency": terms["currency"],
        "minorDigits": terms["minorDigits"],
        "pricePointsMinor": terms["pricePointsMinor"],
        "modelVersion": observed.get("modelVersion"),
        "primaryDilutionFraction": observed.get("primaryDilutionFraction"),
        "errorCode": observed.get("errorCode"),
        "endpoints": [
            {field: row[field] for field in (
                "priceMinorPerShare", "computationStatus", "primaryGrossMinor", "issuerNetProceedsMinor",
                "secondaryGrossMinor", "sellerNetProceedsMinor", "issuerFundingGapMinor", "sellerFeeGapMinor",
            )}
            for row in endpoints
        ] if endpoints is not None else None,
    }


if __name__ == "__main__":
    validation, reference = receipt(VALIDATED), receipt(REFERENCE)
    print(json.dumps([
        project(validation[name], VALIDATED) if name in validation else project(reference[name], REFERENCE)
        for name in CASES
    ], indent=2))
