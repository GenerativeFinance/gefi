"""Stage an informational intelligence artifact from one normalized Platform CI report."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from aggregate import BASE_LANES, COMMANDS, MEASURED
from intelligence import fingerprints, lane_assertions, manifest
from intelligence.adapters import financial

LANES = (*BASE_LANES, "financial")


def _write_json(path, value):
    path.write_text(json.dumps(value, sort_keys=True, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def publish(source: Path, output: Path, lane: str, attribution: dict) -> dict:
    """Return the verified manifest and put only its files at a previously absent output path."""
    if lane not in LANES or attribution.get("job") != lane:
        raise ValueError("lane_job_mismatch")
    if output.exists() or output.is_symlink():
        raise ValueError("output_already_exists")
    report = source / f"{lane}.json"
    if source.is_symlink() or report.is_symlink() or not report.is_file():
        raise ValueError("normalized_report_missing_or_unsafe")
    with report.open("rb") as handle:
        raw = handle.read(manifest.MAX_FILE_BYTES + 1)
    if len(raw) > manifest.MAX_FILE_BYTES:
        raise ValueError("normalized_report_too_large")

    parsed = fingerprints.parse_report(raw)
    job_id = attribution.get("job_id")
    producer = parsed.get("producer")
    if job_id is not None and (not isinstance(producer, dict) or producer.get("job_id") != job_id):
        raise ValueError("producer_job_id_mismatch")
    coverage = fingerprints.coverage(
        {lane: MEASURED[lane] | COMMANDS.get(lane, set())},
        [raw],
        attribution["sha"],
        counted={lane: MEASURED[lane]},
    )
    failures = fingerprints.fingerprints(raw)
    index, documents = lane_assertions.collect(source, lane, MEASURED[lane], parsed, attribution)
    if lane == "financial":
        # Names the evidence by digest. The files themselves are in this job's `financial-conformance-summary` artifact.
        documents = {**documents, "financial-conformance.json": financial.adapt(source / "financial-conformance", attribution)}
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent, prefix=".ci-intelligence-") as staging:
        bundle = Path(staging) / "bundle"
        bundle.mkdir()
        (bundle / report.name).write_bytes(raw)
        _write_json(bundle / "coverage.json", coverage)
        _write_json(bundle / "failure-fingerprints.json", failures)
        _write_json(bundle / "assertions.json", index)
        for name, document in documents.items():
            (bundle / name).parent.mkdir(exist_ok=True)
            _write_json(bundle / name, document)
        receipt = manifest.build(bundle, lane, attribution)
        _write_json(bundle / manifest.MANIFEST_NAME, receipt)
        verification = manifest.verify(bundle, attribution)
        if verification["verdict"] != "verified":
            codes = ",".join(sorted({item["code"] for item in verification["findings"]}))
            raise ValueError(f"bundle_{verification['verdict']}:{codes}")
        bundle.rename(output)
    return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lane", choices=LANES, required=True)
    parser.add_argument("--source", type=Path, default=Path("../ci-results"))
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        attribution = manifest.attribution_from_env(os.environ)
        head = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL, timeout=5,
        ).strip()
        if head != attribution["sha"]:
            raise ValueError("attribution_head_mismatch")
        receipt = publish(args.source, args.out, args.lane, attribution)
    except (OSError, ValueError, fingerprints.ReportInvalid, subprocess.SubprocessError) as error:
        print(json.dumps({"published": False, "error": str(error)}))
        return 2
    print(json.dumps({"published": True, "manifest_sha256": receipt["manifest_sha256"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
