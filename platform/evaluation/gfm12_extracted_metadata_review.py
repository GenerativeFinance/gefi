"""GF-M12 screening on metadata extracted from the permitted synthetic fixtures (#125).

The registered development trace screens claims with authored sidecar metadata and
records that the 60 retained synthetic JPEGs carry no embedded EXIF; actual
extraction was not measured there. This check reads those exact retained payloads
(verified against the retained attempt-2 result), extracts what the bytes actually
contain, and screens through the existing ``claim_anomaly.screen_claims`` interface:

* ``sidecar``: the trace's authored metadata; six missing-hash copies withheld.
* ``extracted``: only facts extracted from the encoded bytes. Missing EXIF and
  timestamps must become abstentions, never reasons; referrals must not change.
* ``recovered``: a reviewer asks for the six withheld hashes to be computed from the
  permitted payloads. Re-screening returns those claims to human review only.

Every output is synthetic. No stage produces a denial, a fraud finding or a cleared
claim. Run from platform/:

    PYTHONPATH=evaluation:services/quant-engine python -m gfm12_extracted_metadata_review --out /tmp/gfm12-extracted.json
"""
from __future__ import annotations

import argparse
from copy import deepcopy
from hashlib import sha256
import io
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
if str(QUANT) not in sys.path:
    sys.path.insert(0, str(QUANT))
from PIL import Image  # noqa: E402
from gefi_quant import claim_anomaly as producer  # noqa: E402
import claim_image_development_trace as trace  # noqa: E402
import gfm12_claim_image_experiment as retained  # noqa: E402
import synthetic_claim_image_development as development  # noqa: E402

ATTEMPT = HERE / "results" / "gfm12-development-trace" / "attempt-2"
RESULT_FILE_SHA256 = "d3d964a024618a992e629d1e4c76484796237bc5f66a9f57ebaeedfa5dcba965"
RECEIPT_FILE_SHA256 = "fcfb4f2e9ba483947f1af9570d872ed99769912157f1fffc9550223b9bf0af56"
SOURCE_COMMIT = "7d2dc98c681b31125d9079956ab24f406149c47e"
THRESHOLD = 0  # the archived study's chosen threshold; nothing is selected here
VERSION = "gfm12-extracted-metadata-review-1.0.0"
EXIF_DATETIME_ORIGINAL, EXIF_OFFSET_ORIGINAL, EXIF_IFD = 0x9003, 0x9011, 0x8769
EXIF_DATETIME, EXIF_OFFSET = 0x0132, 0x9010


class PermittedFixtureRefused(ValueError):
    pass


def permitted_payloads(attempt=ATTEMPT):
    """Return the retained payloads, refusing any byte, file-set or provenance difference."""
    result_bytes = (attempt / "result.json").read_bytes()
    receipt_bytes = (attempt / "receipt.json").read_bytes()
    if sha256(result_bytes).hexdigest() != RESULT_FILE_SHA256 or sha256(receipt_bytes).hexdigest() != RECEIPT_FILE_SHA256:
        raise PermittedFixtureRefused("retained result or receipt bytes differ from the pinned digests")
    result, receipt = json.loads(result_bytes), json.loads(receipt_bytes)
    if receipt["sourceCommit"] != SOURCE_COMMIT or trace.digest(result) != receipt["resultCanonicalSha256"]:
        raise PermittedFixtureRefused("retained result does not match its receipt")
    if result["dataKind"] != "synthetic_development":
        raise PermittedFixtureRefused("only synthetic fixtures are permitted")
    expected = {row["fileName"]: row["payloadSha256"] for row in result["images"]}
    present = {path.name for path in (attempt / "images").iterdir()}
    if present != set(expected):
        raise PermittedFixtureRefused(f"image set differs from the retained result: {sorted(present ^ set(expected))}")
    for name, digest in expected.items():
        if sha256((attempt / "images" / name).read_bytes()).hexdigest() != digest:
            raise PermittedFixtureRefused(f"{name} differs from its retained payload digest")
    return attempt / "images", result


def _exif_time(exif, value_tag, offset_tag):
    """EXIF local time is admitted only with an explicit UTC offset; otherwise it is missing."""
    value = exif.get(value_tag)
    offset = exif.get(offset_tag) if offset_tag else None
    if not value or offset not in ("+00:00", "Z"):
        return None
    date, _, clock = value.partition(" ")
    return date.replace(":", "-") + "T" + clock + "Z"


def extract(payload: bytes) -> dict:
    image = Image.open(io.BytesIO(payload))
    exif = image.getexif()
    sub = exif.get_ifd(EXIF_IFD) if exif else {}
    return {
        "exifPresent": bool(exif),
        "captureTimestamp": _exif_time(sub, EXIF_DATETIME_ORIGINAL, EXIF_OFFSET_ORIGINAL),
        "modifiedAt": _exif_time({EXIF_DATETIME: exif.get(EXIF_DATETIME), EXIF_OFFSET: sub.get(EXIF_OFFSET)},
                                 EXIF_DATETIME, EXIF_OFFSET),
        "byteSize": len(payload),
    }


def _screen(pop, images):
    return producer.screen_claims(trace.config(pop, images, THRESHOLD))


def _summary(out):
    return {
        "referred": sorted(q["claimId"] for q in out["referralQueue"]),
        "actions": sorted({q["action"] for q in out["referralQueue"]}),
        "reasonCounts": out["reasonCounts"],
        "abstentionCounts": out["abstentionCounts"],
        "notReferredStatuses": sorted({row["status"] for row in out["notReferred"]}),
        "automatedDenial": out["automatedDenial"],
        "decisionAuthority": out["decisionAuthority"],
    }


def run(attempt=ATTEMPT):
    payload_dir, result = permitted_payloads(attempt)
    pop = development.population(payload_dir)
    sidecar, _ = trace.prepared(pop)
    withheld = sorted(m["id"] for m in sidecar if m["perceptualHash"] is None)

    extracted_meta = {m["id"]: extract(pop["payloads"][m["id"]]) for m in sidecar}
    extracted = [{**m, **extracted_meta[m["id"]]} for m in sidecar]
    # Review recovery: the investigator asks for the withheld hashes to be computed from
    # the permitted payloads. Only the hash changes; metadata stays as extracted.
    recovered = [{**m, "perceptualHash": m["perceptualHash"] or retained.phash(pop["payloads"][m["id"]])} for m in extracted]

    stages = {name: _screen(pop, images) for name, images in
              (("sidecar", sidecar), ("extracted", extracted), ("recovered", recovered))}
    withheld_claims = sorted({m["claimId"] for m in sidecar if m["id"] in withheld})
    return {
        "version": VERSION,
        "dataKind": "synthetic_development",
        "outputsAreSynthetic": True,
        "source": {"revision": SOURCE_COMMIT, "resultSha256": RESULT_FILE_SHA256,
                   "producerVersion": producer.VERSION, "threshold": THRESHOLD},
        "extraction": {
            "images": len(extracted_meta),
            "exifPresent": sum(m["exifPresent"] for m in extracted_meta.values()),
            "captureTimestampAdmitted": sum(m["captureTimestamp"] is not None for m in extracted_meta.values()),
            "modifiedAtAdmitted": sum(m["modifiedAt"] is not None for m in extracted_meta.values()),
            "byteSizeMatchesRetained": all(extracted_meta[r["imageId"]]["byteSize"] == r["byteSize"] for r in result["images"]),
            "metadataOrigin": "extracted_from_permitted_synthetic_fixture",
        },
        "reviewRecovery": {"hashesComputedFor": withheld, "claims": withheld_claims},
        "stages": {name: _summary(out) for name, out in stages.items()},
        "limitations": [
            "Synthetic development payloads only; no claimant, insurer or camera data.",
            "The retained JPEGs carry no EXIF, so extraction exercises the missing-metadata path only.",
            "EXIF time without an explicit UTC offset is never admitted as a UTC timestamp.",
            "Referral is for human review; no stage clears, denies or finds fraud in a claim.",
        ],
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    text = json.dumps(run(), indent=2, sort_keys=True)
    if args.out:
        args.out.write_text(text + "\n")
    else:
        print(text)


if __name__ == "__main__":
    main()
