"""One full rehearsal of scripts/offline_replay.py on the real quant engine, with synthetic inputs and a throwaway signing key.

    python3 research/offline-replay/rehearse.py <empty work directory> <revision> <record.json>
"""
import datetime
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import time

PLATFORM = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(PLATFORM / "scripts"), str(PLATFORM / "services/quant-engine")]
import offline_replay as tool  # noqa: E402
from gefi_quant.monte_carlo import monte_carlo  # noqa: E402
from gefi_quant.runway import plan_runway  # noqa: E402


def spec():
    runway = json.loads((PLATFORM / "packages/calc/fixtures/runway-v1.json").read_text())["cases"][0]["input"]
    protocol = json.loads((PLATFORM / "services/quant-engine/monte-carlo-reference-protocol.json").read_text())
    simulation = {"process": "correlated_geometric_index", "currency": None, "stateUnit": "dimensionless_index_level", "timeBasis": "ACT/365F", "startDate": "2026-01-01",
                  "stepDays": protocol["stepDays"], "steps": protocol["steps"], "paths": protocol["paths"], "rng": "pcg32-xsh-rr-64-32-box-muller-v1", "seed": protocol["seed"],
                  "stream": protocol["stream"], "driftConvention": "arithmetic_sde_drift", "correlation": [[1]], "samplePaths": 2,
                  "states": [{"id": "index", "initialLevel": protocol["initialLevel"], "annualDriftPpm": protocol["annualArithmeticDriftPpm"], "annualVolatilityPpm": protocol["annualVolatilityPpm"]}]}
    # The protocol's own criteria: five analytic standard errors around the analytic moments, plus its fixed allowances.
    level, drift, variance = protocol["initialLevel"], protocol["annualArithmeticDriftPpm"] / 1e6, (protocol["annualVolatilityPpm"] / 1e6) ** 2
    moment = lambda k: level ** k * math.exp(k * drift + k * (k - 1) / 2 * variance)  # noqa: E731
    limit = lambda k, allowance: 5 * math.sqrt((moment(2 * k) - moment(k) ** 2) / protocol["paths"]) + allowance  # noqa: E731
    here = f"computed before capture on Python {sys.version.split()[0]}, outside the archive"
    rights = {"retain": True, "replay": True, "basis": "rehearsal on one machine, deleted afterwards", "decidedBy": "rehearsal script; not a rights decision"}
    return {
        "architecture": "amd64", "python": "3.12", "wheelPlatforms": ["manylinux_2_28_x86_64", "manylinux_2_27_x86_64", "manylinux_2_17_x86_64", "manylinux2014_x86_64"],
        "rights": {role: rights for role in ("base-image", "wheel", "source", "sbom", "fixture")},
        "retention": {"expiresOn": str(datetime.date.today() + datetime.timedelta(days=30)), "legalHold": False},
        "rehearsal": {"custodian": None, "nextDue": None, "migration": "docs/offline-replay.md"},
        "fixtures": [
            {"id": "runway", "entry": "gefi_quant.runway:plan_runway", "class": "exact", "input": runway, "expected": tool.canonical(plan_runway(runway)).decode(), "expectedFrom": here,
             "calendar": "dates in the input; no holiday calendar"},
            {"id": "monte-carlo", "entry": "gefi_quant.monte_carlo:monte_carlo", "class": "tolerance", "input": simulation, "expected": tool.canonical(monte_carlo(simulation)).decode(),
             "expectedFrom": here, "seeds": {"seed": protocol["seed"], "stream": protocol["stream"]}, "calendar": "ACT/365F", "protocol": "services/quant-engine/monte-carlo-reference-protocol.json",
             "checks": [{"path": ["terminal", 0, "terminalMean"], "reference": moment(1), "limit": limit(1, 1e-10)},
                        {"path": ["terminal", 0, "terminalSecondMoment"], "reference": moment(2), "limit": limit(2, 1e-8)}]},
        ],
    }


def main(work, revision, record):
    work = Path(work)
    work.mkdir(parents=True, exist_ok=True)
    key, public, archive = work / "key.pem", work / "public.pem", work / "archive"
    subprocess.run(["openssl", "genpkey", "-algorithm", "ed25519", "-out", str(key)], check=True)
    subprocess.run(["openssl", "pkey", "-in", str(key), "-pubout", "-out", str(public)], check=True)
    started = time.monotonic()
    inventory = tool.capture(archive, revision, spec(), key)
    # The service's own schema, which needs the archived FastAPI, Pydantic and NumPy. There is no outside expectation for it, so
    # the first sealed run sets one and the second must repeat it exactly.
    service = {"id": "service-schema", "entry": "main:app.openapi", "class": "exact", "input": None, "seeds": None, "calendar": None, "expectedFrom": "the first sealed run of this archive"}
    (work / "probe").mkdir()
    first = tool.run_sealed(archive, {**inventory, "fixtures": [service]}, work / "probe")["outputs"]["service-schema"].encode()
    shutil.rmtree(work / "probe")
    service["expected"] = tool.sha(first)
    tool.blob(archive, service["expected"]).write_bytes(first)
    inventory["objects"][service["expected"]] = {"size": len(first), "role": "fixture", "rights": spec()["rights"]["fixture"]}
    inventory["fixtures"].append(service)
    tool.sign(archive, inventory, key)
    captured = time.monotonic()
    result = tool.replay(archive, public, work / "first")
    replayed = time.monotonic()
    shutil.rmtree(work / "first")

    # The same archive with one part damaged. Each must stop before anything runs.
    def refused(name, damage):
        copy = work / name
        shutil.copytree(archive, copy)
        damage(copy)
        ran = []
        try:
            tool.replay(copy, public, work / (name + "-work"), run=lambda *_: ran.append(1))
            outcome = "accepted"
        except tool.ReplayRefused as error:
            outcome = str(error)
        shutil.rmtree(copy)
        return {"case": name, "refusal": outcome, "ranAnything": bool(ran)}
    numpy = next(w for w in inventory["wheels"] if w["name"] == "numpy")["digest"][7:]
    layer = inventory["baseImage"]["layers"][-1][7:]

    def flip(path):
        data = bytearray(path.read_bytes())
        data[len(data) // 2] ^= 1
        path.write_bytes(data)
    refusals = [refused("missing-wheel", lambda a: (a / "objects" / numpy).unlink()), refused("changed-wheel", lambda a: flip(a / "objects" / numpy)),
                refused("changed-layer", lambda a: flip(a / "objects" / layer)), refused("changed-inventory", lambda a: flip(a / "inventory.json"))]
    size = sum(item["size"] for item in inventory["objects"].values())
    Path(record).write_text(json.dumps({"date": str(datetime.date.today()), "replay": result, "refusals": refusals, "archive": {"objects": len(inventory["objects"]), "bytes": size,
        "wheels": {w["name"]: w["version"] for w in inventory["wheels"]}, "baseImage": inventory["baseImage"]["index"]},
        "seconds": {"capture": round(captured - started, 1), "replay": round(replayed - captured, 1)}}, indent=2) + "\n")
    return 0 if result["accepted"] and all(r["refusal"] != "accepted" and not r["ranAnything"] for r in refusals) else 1


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
