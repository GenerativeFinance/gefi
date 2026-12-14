"""Publish read-only copies of accepted #548 cases and the #706 receipt.

No producer, admission, original receipt or historical study is changed.
Run at the repository root with the quant-engine tests available on PYTHONPATH.
"""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[4]
WEB = ROOT / "platform/apps/web"
ENGINE = ROOT / "platform/services/quant-engine"
sys.path[:0] = [str(ENGINE), str(ENGINE / "tests")]
from gefi_quant.renewable import renewable_v1_1
from test_m44_renewable_acceptance import construction_case, renewable_input


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def encoded(value):
    return (json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + "\n").encode()


def build():
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    acceptance = ENGINE / "tests/test_m44_renewable_acceptance.py"
    ppa = ENGINE / "tests/reference_studies/renewable-ppa-project-2026-12-07-observed.json"
    cases = []
    for key, label, delayed, cash in [
        ("construction-paid", "Construction interest paid", True, "20"),
        ("construction-unpaid", "Unpaid construction interest · blocked", True, "0"),
        ("operation-on-time", "Commercial operation on time", False, "20"),
    ]:
        supplied = construction_case()
        supplied["project"]["openingCashMinor"] = cash
        if delayed:
            supplied["commercialOperationDate"] = "2026-01-31"
        cases.append((key, label, supplied, renewable_v1_1(deepcopy(supplied)), acceptance,
                      "Replay of accepted #548 worked inputs; not an authorized project run", revision))
    for ppm, label in [(0, "Negative merchant price · no curtailment"), (250_000, "Negative merchant price · 25% supplied curtailment"),
                       (1_000_000, "Negative merchant price · full supplied curtailment")]:
        supplied = renewable_input()
        supplied["project"]["periodDays"] = 1
        supplied["project"]["periods"][0]["endExclusive"] = "2024-01-02"
        supplied["project"]["facilities"][0]["maturityDate"] = "2024-01-02"
        supplied["intervals"][0].update(capacityFactorPpm=1_000_000, outageHours=0, curtailmentPpm=ppm,
                                        contractSharePpm=0, merchantPriceMinorPerMwh="-5", realizedCreditCashMinor="0")
        cases.append((f"negative-price-{ppm}", label, supplied, renewable_v1_1(deepcopy(supplied)), acceptance,
                      "Replay of accepted #548 negative-price inputs; curtailment is supplied, not optimized", revision))
    receipt = json.loads(ppa.read_bytes())
    for case in receipt["cases"]:
        cases.append(("ppa-"+case["id"], "PPA · "+case["id"].replace("-", " "), case["input"], case["observed"], ppa,
                      "Copied complete #706 public synthetic receipt; separate PPA/project version", "c87e591889e6e1a9805178cbcc586143b21643bb"))
    manifest = {"scope": "public_synthetic_recorded_evidence", "authorizedExecution": "unavailable",
                "cases": [], "sources": {str(p.relative_to(ROOT)): digest(p) for p in [acceptance, ppa,
                    ENGINE/"gefi_quant/renewable.py", ENGINE/"gefi_quant/renewable_ppa_project.py",
                    ENGINE/"declarations/renewable-1.1.0.json"]}}
    folder = WEB / "public/evidence/renewable"
    folder.mkdir(parents=True, exist_ok=True)
    for key, label, supplied, observed, source, scope, source_revision in cases:
        record = {"id": key, "version": observed["modelVersion"], "scope": "public_synthetic_recorded_evidence",
                  "source": {"revision": source_revision, "path": str(source.relative_to(ROOT)), "sha256": digest(source)},
                  "executionSourceRevision": receipt["sourceRevision"] if observed["modelVersion"] == "renewable-ppa-project-1.0.0" else revision,
                  "input": supplied, "output": observed}
        path = folder / (key+".json")
        path.write_bytes(encoded(record))
        manifest["cases"].append({"id": key, "label": label, "version": record["version"], "scopeNote": scope,
                                  "asset": "/evidence/renewable/"+path.name, "sha256": digest(path), "source": record["source"]})
    (WEB/"src/lib/m8/renewable-result-manifest.json").write_bytes(encoded(manifest))
    print(json.dumps({"cases": len(cases), "sources": manifest["sources"]}, indent=2))


if __name__ == "__main__":
    build()
