"""Deterministically build the federation fixture set (#1645).

    python3 ci/financial-oracle/federation/build_fixtures.py          # rewrite fixtures/rounds.json
    python3 ci/financial-oracle/federation/build_fixtures.py --check  # fail if the committed file differs

Every value comes from fixed labels through HMAC-SHA256, so the file is
byte-reproducible. Expected outcomes are NOT produced here: they are written by
hand in fixtures/expected.json and checked against the oracle by the tests.
Synthetic participants only; enrollment keys are published fixture values.
"""
from __future__ import annotations

import copy
import hashlib
import hmac
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import secagg_oracle as o  # noqa: E402

OUT = HERE / "fixtures" / "rounds.json"
ROUND = "synthetic-round-0002"
PREVIOUS_ROUND = "synthetic-round-0001"
MODEL = hashlib.sha256(b"gefi.oracle.synthetic-model.v1").hexdigest()
# Research-candidate reference (services/secure-aggregation/README.md): updates [10,10,6], weights [1,2,1].
PARTICIPANTS = (("synthetic-p1", 10, 1), ("synthetic-p2", 10, 2), ("synthetic-p3", 6, 1))


def derive(label: str, modulus: int = o.P) -> int:
    return int.from_bytes(hmac.new(b"gefi.oracle.federation.fixture-seed.v1", label.encode(), hashlib.sha256).digest(), "big") % modulus


def key(pid: str) -> str:
    return hashlib.sha256(f"gefi.oracle.synthetic-enrollment.{pid}".encode()).hexdigest()


def nonce(pid: str, round_id: str, tag: str = "") -> str:
    return format(derive(f"nonce/{round_id}/{pid}/{tag}", 1 << 128), "032x")


def submission(pid: str, update: int, weight: int, round_id: str = ROUND, tag: str = "", proof: str = "verified") -> dict:
    return o.make_submission(
        round_id=round_id, participant=pid, key_hex=key(pid), update=update, weight=weight,
        nonce=nonce(pid, round_id, tag), secret_slope=derive(f"a/{round_id}/{pid}/{tag}"),
        blind0=derive(f"b0/{round_id}/{pid}/{tag}"), blind1=derive(f"b1/{round_id}/{pid}/{tag}"), proof=proof)


def resign(s: dict) -> dict:
    """A malicious-but-enrolled participant signs whatever it sends."""
    s["mac"] = o.mac(key(s["participant"]), s)
    return s


def base() -> dict:
    return {
        "contract": o.CONTRACT, "fixture_id": "positive-reference", "round_id": ROUND, "model_version_hash": MODEL,
        "data_scope": "public_synthetic",
        "roster": [{"participant": p, "weight": w, "enrollment_key": key(p)} for p, _, w in PARTICIPANTS],
        "submissions": [submission(p, u, w) for p, u, w in PARTICIPANTS],
        "previously_seen_nonces": [nonce(p, PREVIOUS_ROUND) for p, _, _ in PARTICIPANTS],
        "available_recipients": list(o.RECIPIENTS),
        "ledger": {"scope": {"scope_id": "synthetic-scope-1", "delta": 1e-5, "max_epsilon": 4.0},
                   "releases": [{"operation_key": "synthetic-release-0001", "input_digest": "0" * 64,
                                 "noise_multiplier": 2.0, "state": "possible"}]},
        "release": {"operation_key": "synthetic-release-0002", "noise_multiplier": 2.0},
    }


def case(fixture_id: str, mutate) -> dict:
    f = copy.deepcopy(base())
    f["fixture_id"] = fixture_id
    mutate(f)
    return f


def by(f: dict, pid: str) -> dict:
    return next(s for s in f["submissions"] if s["participant"] == pid)


def build() -> list[dict]:
    p2 = "synthetic-p2"

    def set_share(value, sign):
        def m(f):
            by(f, p2)["shares"]["r2"]["f"] = value
            if sign:
                resign(by(f, p2))
        return m

    def tamper_share(f):
        s = by(f, p2)
        s["shares"]["r2"]["f"] = str((int(s["shares"]["r2"]["f"]) + 1) % o.P)
        resign(s)

    def bad_commitment(f):
        s = by(f, p2)
        s["commitments"][0] = "2"  # 2 is not in the order-P subgroup (checked by the tests)
        resign(s)

    def rewrite_round(f):
        by(f, p2)["round_id"] = PREVIOUS_ROUND  # not re-signed: transit tampering

    def replay_previous(f):
        f["submissions"][1] = submission(p2, 10, 2, round_id=PREVIOUS_ROUND)

    def replay_nonce(f):
        s = submission(p2, 10, 2)
        s["nonce"] = nonce(p2, PREVIOUS_ROUND)
        f["submissions"][1] = resign(s)

    def duplicate(f):
        f["submissions"].append(submission(p2, 10, 2, tag="second"))

    def drop(pid):
        return lambda f: f.__setitem__("submissions", [s for s in f["submissions"] if s["participant"] != pid])

    def unknown(f):
        f["submissions"].append(o.make_submission(
            round_id=ROUND, participant="synthetic-p9", key_hex=key("synthetic-p9"), update=1, weight=1,
            nonce=nonce("synthetic-p9", ROUND), secret_slope=1, blind0=1, blind1=1))

    def proof(status):
        return lambda f: f["submissions"].__setitem__(1, submission(p2, 10, 2, proof=status))

    def proof_for_other_round(f):
        s = by(f, p2)
        s["proof"]["statement_digest"] = o.statement_digest(PREVIOUS_ROUND, p2, s["commitments"])
        resign(s)

    def unknown_proof_status(f):
        s = by(f, p2)
        s["proof"]["status"] = "verified-by-uri"
        resign(s)

    def exhausted(f):
        f["ledger"]["releases"].append({"operation_key": "synthetic-release-0000", "input_digest": "1" * 64,
                                        "noise_multiplier": 2.0, "state": "disclosed"})

    def replayed_release(f):
        commitments = [s["commitments"] for s in sorted(f["submissions"], key=lambda s: s["participant"])]
        f["ledger"]["releases"].append({"operation_key": "synthetic-release-0002", "noise_multiplier": 2.0, "state": "reserved",
                                        "input_digest": o.digest({"round_id": ROUND, "commitments": commitments})})

    def key_conflict(f):
        f["ledger"]["releases"].append({"operation_key": "synthetic-release-0002", "input_digest": "2" * 64,
                                        "noise_multiplier": 2.0, "state": "reserved"})

    def recipients(*names):
        return lambda f: f.__setitem__("available_recipients", list(names))

    def lying(available):
        def m(f):
            frozen = sorted(f["submissions"], key=lambda s: s["participant"])
            shares = {r: o.release_share(frozen, r) for r in available}
            shares["r2"] = {"f": str((int(o.release_share(frozen, "r2")["f"]) + 5) % o.P), "g": o.release_share(frozen, "r2")["g"]}
            f["release_shares"] = shares
        return m

    def malformed_release(f):
        frozen = sorted(f["submissions"], key=lambda s: s["participant"])
        f["release_shares"] = {"r1": o.release_share(frozen, "r1"), "r2": {"f": "-3", "g": "0"}}

    def release_row(state, noise=2.0):
        def m(f):
            replayed_release(f)
            f["ledger"]["releases"][-1].update(state=state, noise_multiplier=noise)
        return m

    def cohort_of_two(f):
        f["roster"], f["submissions"] = f["roster"][:2], f["submissions"][:2]

    def shared_nonce(f):
        s = by(f, p2)
        s["nonce"] = by(f, "synthetic-p1")["nonce"]
        resign(s)

    def scope(field, value):
        return lambda f: f["ledger"]["scope"].__setitem__(field, value)

    return [
        base(),
        case("recipient-dropout-one", recipients("r1", "r3")),
        case("recipient-lying-two-honest", lying(("r1", "r3"))),
        case("release-replayed-not-recharged", replayed_release),
        case("malformed-share-non-numeric", set_share("abc", True)),
        case("malformed-share-outside-field", set_share(str(o.P), True)),
        case("invalid-share-signed-by-participant", tamper_share),
        case("share-tampered-in-transit", set_share("12345", False)),
        case("malformed-commitment-outside-subgroup", bad_commitment),
        case("round-id-rewritten-in-transit", rewrite_round),
        case("replay-previous-round-submission", replay_previous),
        case("replay-previously-seen-nonce", replay_nonce),
        case("duplicate-submission", duplicate),
        case("participant-dropout", drop("synthetic-p3")),
        case("unknown-participant", unknown),
        case("proof-rejected", proof("rejected")),
        case("proof-unavailable", proof("unavailable")),
        case("proof-statement-other-round", proof_for_other_round),
        case("proof-status-unknown", unknown_proof_status),
        case("privacy-budget-exhausted", exhausted),
        case("release-operation-key-conflict", key_conflict),
        case("recipient-dropout-two", recipients("r1")),
        case("recipient-lying-and-one-dropout", lying(("r1",))),
        case("malformed-release-share", malformed_release),
        case("cancelled-release-replayed", release_row("cancelled_before_dispatch")),
        case("release-replayed-with-less-noise", release_row("reserved", noise=100.0)),
        case("ledger-unknown-state", release_row("dispatched")),
        case("ledger-zero-noise", lambda f: f["ledger"]["releases"][0].__setitem__("noise_multiplier", 0)),
        case("ledger-delta-above-one", scope("delta", 10.0)),
        case("cohort-of-two", cohort_of_two),
        case("roster-duplicate-participant", lambda f: f["roster"].append({**f["roster"][0], "weight": 1000})),
        case("roster-zero-weight", lambda f: f["roster"][0].__setitem__("weight", 0)),
        case("roster-weight-can-wrap-field", lambda f: f["roster"][0].__setitem__("weight", o.P)),
        case("shared-nonce-in-round", shared_nonce),
        case("share-superscript-digit", set_share("\u00b2", True)),
        case("release-missing", lambda f: f.pop("release")),
        case("unsupported-contract", lambda f: f.__setitem__("contract", "gefi.oracle.federation-fixture.v0")),
    ]


def render() -> str:
    return json.dumps({"contract": o.CONTRACT, "generator": "ci/financial-oracle/federation/build_fixtures.py",
                       "prototype_cryptography": True, "data_scope": "public_synthetic", "rounds": build()},
                      indent=1, sort_keys=True) + "\n"


def main(argv: list[str]) -> int:
    text = render()
    if "--check" in argv:
        if OUT.read_text() != text:
            print("fixtures/rounds.json differs from the generator; rerun without --check", file=sys.stderr)
            return 1
        return 0
    OUT.write_text(text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
