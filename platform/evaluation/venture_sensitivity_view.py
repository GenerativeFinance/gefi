"""Record one venture valuation sensitivity for the public GF-M32 page (#1542). A synthetic replay, not a registered study.

Runs the unchanged `venture_sensitivity` on the frozen `annual-rate-target` case. The digest passed to it only identifies
that input; nobody approved it. Regenerate from `platform/`:
  python evaluation/venture_sensitivity_view.py --output apps/web/src/lib/m8/venture-sensitivity-observed.json
"""
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
STUDY = "services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-observed.json"
CASE = "annual-rate-target"
STORED = PLATFORM / "apps/web/src/lib/m8/venture-sensitivity-observed.json"
# The revision read when this view was written. Later additions to the file are allowed; the replay test guards the output.
PRODUCER = {"path": "services/quant-engine/gefi_quant/venture_sensitivity.py", "sourceRevision": "0fcbb3b5773ac6a2a6089b6582e0a7f48fed7b25",
            "sha256": "9775a280dc39c324a830fc1161e051292b05310238dc1c595a6c1629c8f1de6a"}
CHANGES = {
    "exitMultiplePpm": [8_000_000, 10_000_000, 12_000_000],
    "dilutionPpm": [[0, 0], [200_000, 250_000], [300_000, 350_000], [200_000, 1_000_000]],
    "exitDate": ["2028-12-31", "2030-06-01", "2030-12-31", "2032-12-30"],
    "targetPpm": [100_000, 200_000, 300_000, 1_500_000],
}
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))

from gefi_quant.venture_sensitivity import input_digest, venture_sensitivity  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def build():
    raw = (PLATFORM / STUDY).read_bytes()
    config = next(case for case in json.loads(raw)["cases"] if case["id"] == CASE)["input"]
    return {"schema": "gefi.venture-sensitivity-view.v1", "scope": "public_synthetic_reference_only", "producer": PRODUCER,
            "study": {"path": STUDY, "sha256": sha256(raw).hexdigest(), "case": CASE}, "input": config,
            "result": venture_sensitivity(config, input_digest(config), CHANGES)}


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
