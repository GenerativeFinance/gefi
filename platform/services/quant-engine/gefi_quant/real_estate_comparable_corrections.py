"""GF-M46 dated comparable corrections over the unchanged re-underwriting-comparables-1.0.0 producer.

A comparable may name, in ``supersedes``, the earlier comparable it corrects. A correction published on or before the
information cutoff removes the original from the rate set; the original input record is retained verbatim with the
correction that superseded it. A correction published after the cutoff is not yet known, so the original stays in use
and the correction is excluded by 1.0.0 as ``published_after_cutoff``.
"""

from copy import deepcopy

from .cash import NumericalError, day
from .real_estate_comparables import underwrite_acquisition_comparables
from .reference_common import blocked, fields, identity, metadata


VERSION = "re-underwriting-comparables-1.1.0"
BASE_FIELDS = ("id", "sourceId", "sourceUse", "submarketId", "assetClass", "closingDate", "availableDate", "priceMinor",
               "forwardNoiMinor")


def underwrite_acquisition_comparable_corrections(config):
    fields(config, "acquisition market requestedAssurance", "realEstateComparableCorrections")
    meta = metadata(config, "GF-M46", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    market = config["market"]
    if not isinstance(market, dict) or not isinstance(market.get("comparables"), list):
        raise NumericalError("INPUT_FIELDS", "market.comparables")
    rows = market["comparables"]
    if not 1 <= len(rows) <= 64:
        raise NumericalError("RE_COMPARABLE_LIMIT", "comparables")
    cutoff = day(market.get("informationCutoff"), "informationCutoff")

    by_id, order = {}, []
    for row in rows:
        if not isinstance(row, dict):
            raise NumericalError("INPUT_FIELDS", "comparables")
        names = " ".join(BASE_FIELDS + (("supersedes",) if "supersedes" in row else ()))
        fields(row, names, "comparables")
        name = identity(row["id"], "comparables.id")
        if name in by_id:
            raise NumericalError("DUPLICATE_ID", "comparables.id")
        by_id[name] = row
        order.append(name)

    corrections, successor = [], {}
    for name in order:
        row = by_id[name]
        if "supersedes" not in row:
            continue
        target = identity(row["supersedes"], "comparables.supersedes")
        if target == name or target not in by_id:
            raise NumericalError("RE_COMPARABLE_CORRECTION_TARGET", "comparables.supersedes")
        if target in successor:
            raise NumericalError("RE_COMPARABLE_CORRECTION_CONFLICT", "comparables.supersedes")
        available = day(row["availableDate"], "comparables.availableDate")
        if available <= day(by_id[target]["availableDate"], "comparables.availableDate"):
            raise NumericalError("RE_COMPARABLE_CORRECTION_ORDER", "comparables.availableDate")
        successor[target] = name
        corrections.append({
            "id": name,
            "supersedes": target,
            "availableDate": available.isoformat(),
            "status": "applied" if available <= cutoff else "not_available_at_cutoff",
        })

    # Corrections are published strictly after what they correct, so an applied correction's target chain is also
    # published by the cutoff and successor chains cannot loop.
    applied = {c["supersedes"]: c for c in corrections if c["status"] == "applied"}
    effective = [{k: by_id[n][k] for k in BASE_FIELDS} for n in order if n not in applied]
    superseded = [{
        "id": n,
        "supersededBy": applied[n]["id"],
        "correctionAvailableDate": applied[n]["availableDate"],
        "original": deepcopy(by_id[n]),
    } for n in order if n in applied]

    inner = underwrite_acquisition_comparables({
        "acquisition": deepcopy(config["acquisition"]),
        "market": {**{k: deepcopy(v) for k, v in market.items() if k != "comparables"}, "comparables": effective},
        "requestedAssurance": "none",
    })
    return {
        **meta,
        "computationStatus": inner["computationStatus"],
        "informationCutoff": cutoff.isoformat(),
        "corrections": corrections,
        "supersededComparables": superseded,
        "comparables": inner,
    }
