"""Independent federated-round verification oracle (#1645, GEFI-INT-08.07).

PROTOTYPE CRYPTOGRAPHY. This module checks fixtures; it is not a secure-aggregation
implementation and gives no privacy, confidentiality or security guarantee. The
Pedersen group below is 67 bits (subgroup order 2**61-1): small enough to solve
discrete logarithms, so commitments are neither hiding nor binding against a real
adversary. HMAC "enrollment keys" are published synthetic fixture values, not
credentials. No Gaussian noise is sampled: the released aggregate is the exact
pre-noise sum, and privacy is reported as accounting only.

The shape follows the FZKML research candidate described in
platform/services/secure-aggregation/README.md (ordered scalar clients, degree-one
Shamir sharing with Pedersen commitments, three recipients, two release shares,
every availability receipt required before freeze). It is written independently
from that candidate and from GeFi's coordinator; it shares no code with either.

Standard library only. Every refusal is a typed reason; nothing is dropped,
coerced or counted silently.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import math
from decimal import Decimal, localcontext
from fractions import Fraction
from typing import Any

CONTRACT = "gefi.oracle.federation-fixture.v1"
RESULT_CONTRACT = "gefi.oracle.federation-result.v1"

# Prototype group: P is the Mersenne prime 2**61-1 (share field and subgroup order);
# Q = 52*P + 1 is prime, so the order-P subgroup of Z_Q* exists.
P = (1 << 61) - 1
Q = 52 * P + 1
G = pow(2, (Q - 1) // P, Q)
# Second generator: hash-to-subgroup with a published label, so nobody chose its logarithm.
H = pow(int.from_bytes(hashlib.sha256(b"gefi.oracle.pedersen.h.v1").digest(), "big") % Q, (Q - 1) // P, Q)

THRESHOLD = 2
# Below three participants, one of them can subtract its own update and read another's.
MIN_COHORT = 3
# Largest absolute update a round admits. With the weight total it bounds the true sum, so the field cannot wrap.
# An enrolled participant that shares a larger value is outside this oracle: only a range proof can show that.
UPDATE_BOUND = 10 ** 12
RECIPIENTS = ("r1", "r2", "r3")
RECIPIENT_X = {"r1": 1, "r2": 2, "r3": 3}

# Must equal the published order set of the GeFi conditional Gaussian accountant
# (services/privacy-accountant/gefi_privacy_accountant/__init__.py ORDERS); a test
# reads that file as text and fails on drift. The arithmetic below is independent.
RDP_ORDERS = (1.25, 1.5, 1.75, 2.0, 3.0, 4.0, 8.0, 16.0, 32.0, 64.0, 128.0, 256.0, 512.0)

COUNTED_STATES = ("reserved", "possible", "disclosed")
CANCELLED_STATES = ("cancelled", "cancelled_before_dispatch")
MIN_NOISE, MAX_NOISE = 0.5, 100
PROOF_STATES = ("verified", "rejected", "unavailable")
SUBMISSION_FIELDS = {"participant", "round_id", "nonce", "commitments", "shares", "proof", "mac"}
LIMITATIONS = (
    "prototype_67_bit_group_no_security_claim",
    "hmac_keys_are_published_synthetic_fixture_values",
    "no_noise_sampled_accounting_only",
    "single_process_oracle_not_a_participant_boundary",
    "proof_outcomes_are_fixture_inputs_not_verified_proofs",
)


class Refusal(Exception):
    """A typed, terminal refusal. `reason` is stable; `detail` names the item."""

    def __init__(self, reason: str, detail: str = ""):
        super().__init__(f"{reason}:{detail}" if detail else reason)
        self.reason = reason
        self.detail = detail


# ---------------------------------------------------------------- encoding helpers

def canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


def digest(value: Any) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def encode(value: int) -> int:
    """Signed integer -> field element; |value| must stay below P/2."""
    if type(value) is not int or abs(value) >= P // 2:
        raise Refusal("value_out_of_field_range", str(value))
    return value % P


def decode(element: int) -> int:
    return element - P if element > P // 2 else element


def _decimal_text(value: Any, reason: str, detail: str) -> int:
    # `isdigit` alone also accepts superscripts and other scripts' digits.
    if (type(value) is not str or not value.isascii() or not value.isdigit() or len(value) > 32
            or (len(value) > 1 and value[0] == "0")):
        raise Refusal(reason, detail)
    return int(value)


def _field(value: Any, reason: str, detail: str) -> int:
    # Fixtures carry field elements as decimal strings so JSON never rounds them.
    number = _decimal_text(value, reason, detail)
    if number >= P:
        raise Refusal(reason, detail)
    return number


def _group(value: Any, detail: str) -> int:
    number = _decimal_text(value, "malformed_commitment", detail)
    if not 1 <= number < Q or pow(number, P, Q) != 1:
        raise Refusal("malformed_commitment", detail)
    return number


def pedersen(a: int, b: int) -> int:
    return pow(G, a, Q) * pow(H, b, Q) % Q


# ---------------------------------------------------------------- participant side

def statement_digest(round_id: str, participant: str, commitments: list[str]) -> str:
    """What a participant's proof must be bound to: its round, identity and commitments."""
    return digest({"round_id": round_id, "participant": participant, "commitments": commitments})


def mac(key_hex: str, submission: dict) -> str:
    body = {k: v for k, v in submission.items() if k != "mac"}
    return hmac.new(bytes.fromhex(key_hex), canonical(body), hashlib.sha256).hexdigest()


def make_submission(*, round_id: str, participant: str, key_hex: str, update: int, weight: int,
                    nonce: str, secret_slope: int, blind0: int, blind1: int, proof: str = "verified") -> dict:
    """Participant-local preparation, used only by the fixture generator and tests.

    The weighted contribution c = weight*update is split as f(x) = c + secret_slope*x,
    blinded by g(x) = blind0 + blind1*x, committed as C_k = G^{f_k} H^{g_k}.
    """
    if type(update) is not int or abs(update) > UPDATE_BOUND:
        raise Refusal("update_out_of_bound", participant)
    c = encode(weight * update)
    a, b0, b1 = secret_slope % P, blind0 % P, blind1 % P
    commitments = [str(pedersen(c, b0)), str(pedersen(a, b1))]
    shares = {r: {"f": str((c + a * x) % P), "g": str((b0 + b1 * x) % P)} for r, x in RECIPIENT_X.items()}
    submission = {
        "participant": participant, "round_id": round_id, "nonce": nonce,
        "commitments": commitments, "shares": shares,
        "proof": {"status": proof, "statement_digest": statement_digest(round_id, participant, commitments)},
    }
    submission["mac"] = mac(key_hex, submission)
    return submission


# ---------------------------------------------------------------- privacy accounting

def rdp_epsilon(noise_multipliers: list[float], delta: float) -> Decimal:
    """Gaussian RDP alpha/(2 sigma^2), summed over releases, converted once at delta.

    Classical conversion eps = min_alpha RDP(alpha) + ln(1/delta)/(alpha-1)
    (Mironov 2017, Prop. 3) over the fixed published order grid.
    """
    if not noise_multipliers:
        return Decimal(0)
    with localcontext() as context:
        context.prec = 50
        inverse_variance = sum((1 / Decimal(repr(s)) ** 2 for s in noise_multipliers), Decimal(0))
        log_inverse_delta = -Decimal(repr(delta)).ln()
        return min(Decimal(repr(a)) * inverse_variance / 2 + log_inverse_delta / (Decimal(repr(a)) - 1)
                   for a in RDP_ORDERS)


def reserve_release(ledger: dict, release: dict) -> dict:
    """Reserve privacy exposure for one release on a protected scope.

    Semantics checked (mirroring the protected-scope ledger, not imported from it):
    an operation key replayed with the same input returns the earlier reservation
    and charges nothing; the same key with different input is refused; the bound
    includes every reserved, possible and disclosed release (no refunds once
    possible); exceeding the scope maximum refuses before any release. The input is the
    input digest and the noise multiplier. A cancelled reservation is not counted, so its
    key can never be replayed: a retry needs a new key and is charged. A ledger with an
    unknown state, noise or limit is refused, because its spent budget is not known.
    """
    _check_ledger(ledger)
    scope = ledger["scope"]
    sigma, key, input_digest = release["noise_multiplier"], release["operation_key"], release["input_digest"]
    if not _noise(sigma):
        raise Refusal("invalid_noise_multiplier", repr(sigma))
    if type(key) is not str or not key:
        raise Refusal("malformed_release", "operation_key")
    for prior in ledger["releases"]:
        if prior["operation_key"] == key:
            if prior["state"] in CANCELLED_STATES:
                raise Refusal("operation_key_cancelled", key)
            if prior["input_digest"] != input_digest or prior["noise_multiplier"] != sigma:
                raise Refusal("operation_key_conflict", key)
            return {"state": "replayed", "operation_key": key, "charged": False,
                    "epsilon": str(_bound(ledger["releases"], scope["delta"]))}
    projected = _bound([*ledger["releases"], {"noise_multiplier": sigma, "state": "reserved"}], scope["delta"])
    if projected > Decimal(repr(scope["max_epsilon"])):
        raise Refusal("privacy_budget_exhausted", f"{projected:.6f}>{scope['max_epsilon']}")
    return {"state": "reserved", "operation_key": key, "charged": True, "epsilon": str(projected)}


def _noise(sigma: Any) -> bool:
    return type(sigma) in (int, float) and MIN_NOISE <= sigma <= MAX_NOISE


def _check_ledger(ledger: Any) -> None:
    if type(ledger) is not dict or type(ledger.get("scope")) is not dict or type(ledger.get("releases")) is not list:
        raise Refusal("malformed_ledger", "shape")
    delta, maximum = ledger["scope"].get("delta"), ledger["scope"].get("max_epsilon")
    if type(delta) is not float or not 0 < delta < 1:
        raise Refusal("malformed_ledger", "delta")
    if type(maximum) not in (int, float) or not math.isfinite(maximum) or maximum <= 0:
        raise Refusal("malformed_ledger", "max_epsilon")
    keys = set()
    for index, row in enumerate(ledger["releases"]):
        if type(row) is not dict or type(row.get("operation_key")) is not str or type(row.get("input_digest")) is not str:
            raise Refusal("malformed_ledger", f"release[{index}]")
        if row.get("state") not in COUNTED_STATES + CANCELLED_STATES:
            raise Refusal("malformed_ledger", f"release[{index}]:state")
        if not _noise(row.get("noise_multiplier")):
            raise Refusal("malformed_ledger", f"release[{index}]:noise_multiplier")
        if row["operation_key"] in keys:
            raise Refusal("malformed_ledger", f"release[{index}]:operation_key")
        keys.add(row["operation_key"])


def _bound(releases: list[dict], delta: float) -> Decimal:
    return rdp_epsilon([r["noise_multiplier"] for r in releases if r["state"] in COUNTED_STATES], delta)


# ---------------------------------------------------------------- recipient and coordinator

def verify_share(submission: dict, recipient: str) -> bool:
    c0, c1 = (int(c) for c in submission["commitments"])
    share = submission["shares"][recipient]
    x = RECIPIENT_X[recipient]
    return pedersen(int(share["f"]), int(share["g"])) == c0 * pow(c1, x, Q) % Q


def recipient_view(submissions: list[dict], recipient: str) -> dict:
    """Exactly what recipient `recipient` is sent: its own share per participant, and commitments."""
    return {s["participant"]: {"share": s["shares"][recipient], "commitments": s["commitments"]} for s in submissions}


def release_share(submissions: list[dict], recipient: str) -> dict:
    """Recipient-local sum of its shares: F(x_j), G(x_j)."""
    return {"f": str(sum(int(s["shares"][recipient]["f"]) for s in submissions) % P),
            "g": str(sum(int(s["shares"][recipient]["g"]) for s in submissions) % P)}


def _lagrange_at_zero(points: list[tuple[int, int]]) -> int:
    total = 0
    for i, (xi, yi) in enumerate(points):
        num, den = 1, 1
        for j, (xj, _) in enumerate(points):
            if i != j:
                num = num * (-xj) % P
                den = den * (xi - xj) % P
        total = (total + yi * num * pow(den, P - 2, P)) % P
    return total


def _check_submission_shape(s: Any, index: int) -> None:
    detail = f"submission[{index}]"
    if type(s) is not dict or set(s) != SUBMISSION_FIELDS:
        raise Refusal("malformed_submission", detail)
    if type(s["participant"]) is not str or type(s["round_id"]) is not str:
        raise Refusal("malformed_submission", detail)
    if type(s["nonce"]) is not str or len(s["nonce"]) != 32 or any(ch not in "0123456789abcdef" for ch in s["nonce"]):
        raise Refusal("malformed_nonce", detail)
    if type(s["commitments"]) is not list or len(s["commitments"]) != THRESHOLD:
        raise Refusal("malformed_commitment", detail)
    for k, c in enumerate(s["commitments"]):
        _group(c, f"{s['participant']}:C{k}")
    if type(s["shares"]) is not dict or set(s["shares"]) != set(RECIPIENTS):
        raise Refusal("malformed_share", f"{s['participant']}:recipients")
    for r, share in s["shares"].items():
        if type(share) is not dict or set(share) != {"f", "g"}:
            raise Refusal("malformed_share", f"{s['participant']}:{r}")
        _field(share["f"], "malformed_share", f"{s['participant']}:{r}")
        _field(share["g"], "malformed_share", f"{s['participant']}:{r}")
    proof = s["proof"]
    if type(proof) is not dict or set(proof) != {"status", "statement_digest"}:
        raise Refusal("proof_missing", s["participant"])
    if type(s["mac"]) is not str or len(s["mac"]) != 64:
        raise Refusal("authentication_failed", s["participant"])


def evaluate_round(fixture: dict) -> dict:
    """Run one fixture round. Returns a result envelope; never raises on fixture content."""
    progress: dict = {}
    try:
        try:
            return _evaluate(fixture, progress)
        except (KeyError, IndexError, TypeError, AttributeError, ValueError, ArithmeticError, RecursionError) as error:
            raise Refusal("malformed_fixture", type(error).__name__) from None
    except Refusal as refusal:
        # A reservation made before the failure is cancelled before dispatch: nothing was released.
        state = "cancelled_before_dispatch" if progress.get("reserved") else "not_charged"
        return {"contract": RESULT_CONTRACT, "fixture_id": fixture.get("fixture_id") if type(fixture) is dict else None, "outcome": "refused",
                "reason": refusal.reason, "detail": refusal.detail, "accepted_cohort": 0,
                "aggregate": None, "privacy": {"state": state}, "limitations": list(LIMITATIONS)}


def _check_roster(raw: Any) -> dict[str, dict]:
    if type(raw) is not list or len(raw) > 64:
        raise Refusal("malformed_roster", "roster")
    roster: dict[str, dict] = {}
    for index, row in enumerate(raw):
        if type(row) is not dict or type(row.get("participant")) is not str or not row["participant"]:
            raise Refusal("malformed_roster", f"roster[{index}]")
        if type(row.get("weight")) is not int or row["weight"] <= 0:
            raise Refusal("malformed_roster", f"{row['participant']}:weight")
        if row["participant"] in roster:
            raise Refusal("malformed_roster", f"{row['participant']}:duplicate")
        roster[row["participant"]] = row
    if len(roster) < MIN_COHORT:
        raise Refusal("cohort_below_minimum", f"{len(roster)}<{MIN_COHORT}")
    if UPDATE_BOUND * sum(row["weight"] for row in roster.values()) >= P // 2:
        raise Refusal("aggregate_may_wrap", "weight_total")
    return roster


def _evaluate(fixture: dict, progress: dict) -> dict:
    if fixture.get("contract") != CONTRACT:
        raise Refusal("unsupported_contract", str(fixture.get("contract")))
    round_id = fixture["round_id"]
    roster = _check_roster(fixture["roster"])
    submissions = fixture["submissions"]
    if type(submissions) is not list or len(submissions) > 64:
        raise Refusal("malformed_submission", "submissions")

    # Phase 1: collect until freeze. Any defect refuses the round; nothing is dropped.
    seen: dict[str, dict] = {}
    if type(fixture["previously_seen_nonces"]) is not list:
        raise Refusal("malformed_fixture", "previously_seen_nonces")
    previously_seen, nonces = set(fixture["previously_seen_nonces"]), set()
    for index, s in enumerate(submissions):
        _check_submission_shape(s, index)
        pid = s["participant"]
        if pid not in roster:
            raise Refusal("unknown_participant", pid)
        if not hmac.compare_digest(mac(roster[pid]["enrollment_key"], s), s["mac"]):
            raise Refusal("authentication_failed", pid)
        if s["round_id"] != round_id:
            raise Refusal("round_binding_mismatch", pid)
        if s["nonce"] in previously_seen:
            raise Refusal("replayed_submission", pid)
        if pid in seen:
            raise Refusal("duplicate_submission", pid)
        if s["nonce"] in nonces:
            raise Refusal("duplicate_nonce", pid)
        nonces.add(s["nonce"])
        for r in RECIPIENTS:
            if not verify_share(s, r):
                raise Refusal("invalid_share", f"{pid}:{r}")
        status = s["proof"]["status"]
        if status not in PROOF_STATES:
            raise Refusal("proof_status_unknown", pid)
        if status == "unavailable":
            raise Refusal("proof_unavailable", pid)
        if status == "rejected":
            raise Refusal("proof_rejected", pid)
        if s["proof"]["statement_digest"] != statement_digest(round_id, pid, s["commitments"]):
            raise Refusal("proof_statement_mismatch", pid)
        seen[pid] = s
    missing = sorted(set(roster) - set(seen))
    if missing:
        # The accountant profile fixes the roster and denominator: no dropout-dependent average.
        raise Refusal("participant_dropout", ",".join(missing))
    frozen = [seen[pid] for pid in sorted(seen)]

    # Phase 2: reserve privacy exposure before anything can be released.
    release = dict(fixture["release"])
    release["input_digest"] = digest({"round_id": round_id, "commitments": [s["commitments"] for s in frozen]})
    reservation = reserve_release(fixture["ledger"], release)
    progress["reserved"] = reservation["state"] == "reserved"

    # Phase 3: recipients publish summed shares; at least THRESHOLD verified ones are needed.
    c0 = c1 = 1
    for s in frozen:
        c0 = c0 * int(s["commitments"][0]) % Q
        c1 = c1 * int(s["commitments"][1]) % Q
    published = fixture.get("release_shares")
    if published is None:
        published = {r: release_share(frozen, r) for r in fixture["available_recipients"]}
    valid, rejected = [], []
    for r in RECIPIENTS:
        if r not in published:
            continue
        share = published[r]
        f = _field(share.get("f"), "malformed_release_share", r)
        g = _field(share.get("g"), "malformed_release_share", r)
        if pedersen(f, g) == c0 * pow(c1, RECIPIENT_X[r], Q) % Q:
            valid.append((RECIPIENT_X[r], f))
        else:
            rejected.append(r)
    if len(valid) < THRESHOLD:
        # Reservation is cancelled before dispatch; nothing was released.
        raise Refusal("release_threshold_unmet", f"valid={len(valid)} rejected={','.join(rejected) or '-'}")
    total = decode(_lagrange_at_zero(valid[:THRESHOLD]))
    weight = sum(roster[pid]["weight"] for pid in seen)
    if abs(total) > UPDATE_BOUND * weight:
        raise Refusal("aggregate_out_of_bound", "weighted_sum")
    released = Fraction(total, weight)
    return {
        "contract": RESULT_CONTRACT, "fixture_id": fixture["fixture_id"], "outcome": "released",
        "reason": None, "detail": "", "accepted_cohort": len(frozen),
        "aggregate": {"weighted_sum": total, "weight_total": weight,
                      "released_value": round(released),  # Python round(): ties to even
                      "exact": f"{released.numerator}/{released.denominator}"},
        "rejected_release_shares": rejected,
        "privacy": {"state": reservation["state"], "charged": reservation["charged"],
                    "epsilon_bound": reservation["epsilon"], "differential_privacy": "accounting_only_no_sampler"},
        "limitations": list(LIMITATIONS),
    }


def coordinator_view(fixture: dict, result: dict) -> dict:
    """Everything the coordinator learns in a released round: commitments, summed release shares, aggregate."""
    frozen = sorted(fixture["submissions"], key=lambda s: s["participant"])
    return {
        "commitments": {s["participant"]: s["commitments"] for s in frozen},
        "release_shares": {r: release_share(frozen, r) for r in fixture["available_recipients"]},
        "aggregate": result["aggregate"],
    }
