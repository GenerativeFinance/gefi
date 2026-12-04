"""Run an existing model owner's replay with frozen inputs and cutoff checks."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

from harness import ProtocolLedger, split

OWNER_TESTS = Path(__file__).resolve().parents[1] / "services/quant-engine/tests"
STUDIES = OWNER_TESTS / "reference_studies"
sys.path[:0] = [str(OWNER_TESTS), str(OWNER_TESTS.parent)]
from reference_study import execute, replay


def study_split(protocol, samples):
    ledger = ProtocolLedger()
    ledger.register(protocol)
    manifest = split(samples, protocol)
    if set(manifest["splits"]["test"]) != set(protocol.universe) or manifest["excluded"]:
        raise ValueError("evaluation population differs from its plan")
    return protocol, manifest


def frozen_report(profile, input_digest, archive_digest, units, make_split, experiment_id, producer,
                  *, require_exact_archive=True, revision=None):
    if not __debug__:
        raise RuntimeError("required owner reference checks need Python assertions")
    source = (STUDIES / f"{profile}-inputs.json").read_bytes()
    archive = (STUDIES / f"{profile}-observed.json").read_bytes()
    if sha256(source).hexdigest() != input_digest or sha256(archive).hexdigest() != archive_digest:
        raise ValueError("reference inputs or archived receipt changed")
    spec = json.loads(source)
    cases = spec["cases"]
    protocol, manifest = make_split(cases)
    # Models with library-dependent diagnostics still run every pinned independent check.
    # A declared producer version revision replays the unchanged archive with only modelVersion mapped.
    rows = replay(profile, revision) if require_exact_archive else execute(spec)
    counts = Counter(check["path"] for row in rows for check in row["checks"])
    if len(rows) != len(cases) or set(counts) != set(units):
        raise ValueError("reference criteria were not fully covered")
    metrics = {name: {"unit": unit, "matched": counts[name], "denominator": counts[name]} for name, unit in units.items()}
    return {
        "profile": profile, "version": protocol.version, "scope": "public_synthetic_reference", "status": "passed",
        "experiment_id": experiment_id, "experiment_status": "not_run", "proof_status": "not_run", "privacy_status": "not_run",
        "producer": producer, "fixture_sha256": input_digest, "archived_observations_sha256": archive_digest,
        "baseline_id": protocol.baseline_id, "horizon": protocol.horizon, "cost_basis": protocol.cost_basis,
        "protocol": manifest, "metrics": metrics, "observations": rows,
    }
