#!/usr/bin/env python3
"""Cost limits, retention and emergency shutdown for the GeFi engineering intelligence system (GEFI-INT-01.04, #1608).

Two parts, both pure and offline:

1. `validate_limits` checks `limits.v1.json` (schema `gefi.intel-infra.limits.v1`) against the isolation (#1605) and
   identities (#1606) contracts:
   - money is exact: integer minor units only, never a float or a decimal string; no ceiling may be invented, so an
     unset ceiling must read `owner_decision_required`, and an approved one needs an approval record;
   - every Worker and store has native-unit usage caps (requests, CPU, rows, operations, bytes, messages);
   - every store, and the logs, has exactly one retention row with a mechanism valid for its type, bounded ages,
     and only CI data classes (customer, partner, personal and secret data are refused);
   - the kill switch defaults to `engaged` and covers every Worker;
   - the shutdown runbook holds each offline action once, in an order that closes human access first, and each
     step's identity really holds the Cloudflare permission that action needs.

2. `decide(state, limits)` is the reference run-or-halt gate every intelligence Worker must implement. It returns
   `halt` unless the policy it was given is well formed, the kill switch is exactly released, usage evidence is present, well formed, from the same UTC day
   and fresher than the staleness limit, every capped counter is below its cap, and an approved budget ceiling has
   headroom. Anything missing, malformed, stale or unknown halts. `shutdown-fixtures.v1.json` holds the expected
   decisions, written independently of this code, for a later Worker implementation to reuse.

Nothing here sets a budget, a lifecycle rule, a variable or an alert in any account.

    python3 infrastructure/cloudflare/intelligence/intel_limits.py validate --source-sha "$(git rev-parse HEAD)"
    python3 infrastructure/cloudflare/intelligence/intel_limits.py decide --state state.json   # prints the decision

Exit codes for `validate` as `intel_infra.py`; `decide` exits 0 for run and 4 for halt.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import intel_identities as identities  # noqa: E402
import intel_infra as infra  # noqa: E402

LIMITS_SCHEMA = "gefi.intel-infra.limits.v1"
STATE_SCHEMA = "gefi.intel-infra.runtime-state.v1"
DEFAULT_SPEC = HERE / "limits.v1.json"
FIXTURES = HERE / "shutdown-fixtures.v1.json"

WORKER_METRICS = {"requests", "cpu_ms"}
RESOURCE_METRICS = {
    "d1": {"rows_read", "rows_written", "storage_bytes"},
    "r2": {"class_a_operations", "class_b_operations", "storage_bytes"},
    "queue": {"messages"},
}
REQUIRED_METRICS = {"worker": {"requests", "cpu_ms"}, "d1": {"rows_written", "storage_bytes"},
                    "r2": {"class_a_operations", "storage_bytes"}, "queue": {"messages"}}
CURRENT_METRICS = {"storage_bytes"}  # a level, not a daily count
MAX_LIMIT = 10 ** 15
RETENTION = {  # store type -> (allowed mechanisms, max age days)
    "d1": ({"scheduled_purge"}, 365),
    "r2": ({"r2_lifecycle_rule"}, 365),
    "queue": ({"queue_message_retention"}, 14),
    "logs": ({"platform_log_retention"}, 30),
}
DATA_CLASSES = {"ci_metadata", "ci_artifacts", "public_repository_content"}
FORBIDDEN_DATA = {"customer_data", "partner_data", "personal_data", "secrets", "credentials", "financial_records"}
CURRENCIES = {"USD": 2, "EUR": 2, "GBP": 2, "CAD": 2, "CHF": 2}
BUDGET_STATUSES = {"owner_decision_required", "approved"}
# Offline actions and the Cloudflare permission group each one needs (None: outside Cloudflare).
ACTIONS = {
    "revoke_access_sessions": "Access: Apps and Policies Revoke",
    "detach_route": "Workers Routes Write",
    "pause_queue_delivery": "Queues Write",
    "engage_kill_switch": "Individual Workers Editor",
    "revoke_runtime_credential": None,
}
FIRST_ACTIONS = {"revoke_access_sessions", "detach_route"}  # close human access before anything else
TIME_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
REFERENCE_RE = re.compile(r"https://github\.com/GenerativeFinance/gefi/(issues|pull)/[0-9]+(#[A-Za-z0-9_-]+)?")
MAX_STALENESS_MINUTES = 1440

TOP_KEYS = {"schema", "budget", "usage_caps", "caps_status", "retention", "retention_status", "kill_switch",
            "shutdown_runbook"}
BUDGET_KEYS = {"currency", "minor_unit_exponent", "period", "monthly_ceiling_minor", "warn_at_percent",
               "halt_at_percent", "status", "approval"}
APPROVAL_KEYS = {"role", "date", "reference"}
CAP_KEYS = {"metric", "period", "limit"}
RETENTION_KEYS = {"store", "max_age_days", "mechanism", "data_classes"}
SWITCH_KEYS = {"variable", "default", "release_value", "max_usage_staleness_minutes", "applies_to"}
STEP_KEYS = {"step", "action", "identity", "verify", "reverse"}


def f(code, path, detail):
    return infra.finding(code, path, detail)


def _int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_limits(spec, isolation, idents):
    """Findings for a limits spec against the (separately validated) isolation and identities specs."""
    out = []
    try:
        return _validate_limits(spec, isolation, idents, out)
    except (TypeError, KeyError):  # a list or object where a name belongs, or a store type that does not exist
        return out + [f("malformed", "$", "a value has the wrong JSON type")]


def _validate_limits(spec, isolation, idents, out):
    if not infra._keys(spec, TOP_KEYS, "$", out):
        return out
    if spec.get("schema") != LIMITS_SCHEMA:
        out.append(f("schema_mismatch", "$.schema", f"expected {LIMITS_SCHEMA!r}"))
    iso = isolation if isinstance(isolation, dict) else {}
    workers = {w.get("id") for w in iso.get("workers") or [] if isinstance(w, dict)}
    stores = {r.get("id"): r.get("type") for r in iso.get("resources") or [] if isinstance(r, dict)}
    _budget(spec.get("budget"), out)
    _caps(spec, workers, stores, out)
    _retention(spec, stores, out)
    for key in ("caps_status", "retention_status"):
        if spec.get(key) not in ("proposed", "approved"):
            out.append(f("malformed", f"$.{key}", "expected 'proposed' or 'approved'"))
    _switch(spec.get("kill_switch"), iso, workers, out)
    _runbook(spec, idents, out)
    return out


def _date(value):
    if not isinstance(value, str) or not DATE_RE.fullmatch(value):
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        return None


def _budget(budget, out):
    path = "$.budget"
    if not infra._keys(budget, BUDGET_KEYS, path, out):
        return
    currency = budget.get("currency")
    if currency not in CURRENCIES:
        out.append(f("money", f"{path}.currency", f"expected one of {sorted(CURRENCIES)}"))
    elif budget.get("minor_unit_exponent") != CURRENCIES[currency] or not _int(budget.get("minor_unit_exponent")):
        out.append(f("money", f"{path}.minor_unit_exponent", f"{currency} has {CURRENCIES[currency]} minor-unit digits"))
    if budget.get("period") != "calendar_month_utc":
        out.append(f("malformed", f"{path}.period", "expected 'calendar_month_utc'"))
    ceiling, status = budget.get("monthly_ceiling_minor"), budget.get("status")
    if status not in BUDGET_STATUSES:
        out.append(f("budget_status", f"{path}.status", f"expected one of {sorted(BUDGET_STATUSES)}"))
    if ceiling is None:
        if status != "owner_decision_required":
            out.append(f("budget_status", f"{path}.status", "an unset ceiling reads 'owner_decision_required'"))
        if budget.get("approval") is not None:
            out.append(f("budget_status", f"{path}.approval", "nothing to approve while the ceiling is unset"))
    elif not _int(ceiling) or ceiling <= 0 or ceiling > MAX_LIMIT:
        out.append(f("money", f"{path}.monthly_ceiling_minor",
                     "a positive whole number of minor units (no float, no decimal string)"))
    else:
        if status != "approved":
            out.append(f("budget_status", f"{path}.status", "a set ceiling must be 'approved' with an approval record"))
        approval = budget.get("approval")
        if infra._keys(approval, APPROVAL_KEYS, f"{path}.approval", out):
            if not isinstance(approval.get("role"), str) or not identities.ROLE_NAME_RE.match(approval.get("role") or ""):
                out.append(f("budget_approval", f"{path}.approval.role", "expected an intelligence-* approver role"))
            if _date(approval.get("date")) is None:
                out.append(f("budget_approval", f"{path}.approval.date", "expected YYYY-MM-DD"))
            ref = approval.get("reference")
            if not isinstance(ref, str) or not REFERENCE_RE.fullmatch(ref):
                out.append(f("budget_approval", f"{path}.approval.reference", "link the issue or PR comment that records it"))
    warn, halt = budget.get("warn_at_percent"), budget.get("halt_at_percent")
    if not _int(warn) or not _int(halt) or not 1 <= warn < halt <= 100:
        out.append(f("budget_thresholds", path, "whole percentages with 1 <= warn < halt <= 100"))


def _caps(spec, workers, stores, out):
    seen = {}
    for i, cap in enumerate(infra._list(spec, "usage_caps", "$", out)):
        path = f"$.usage_caps[{i}]"
        if not infra._keys(cap, CAP_KEYS, path, out):
            continue
        metric = cap.get("metric")
        subject, _, name = metric.partition(".") if isinstance(metric, str) else ("", "", "")
        allowed = WORKER_METRICS if subject in workers else RESOURCE_METRICS.get(stores.get(subject), set())
        if subject not in workers and subject not in stores:
            out.append(f("cap_subject", f"{path}.metric", f"{subject!r} is not an isolation Worker or store"))
        elif name not in allowed:
            out.append(f("cap_metric", f"{path}.metric", f"{name!r} is not one of {sorted(allowed)}"))
        expected = "current" if name in CURRENT_METRICS else "utc_day"
        if cap.get("period") != expected:
            out.append(f("cap_period", f"{path}.period", f"{name!r} is measured per {expected!r}"))
        limit = cap.get("limit")
        if not _int(limit) or not 1 <= limit <= MAX_LIMIT:
            out.append(f("cap_limit", f"{path}.limit", "a positive whole number in native units"))
        if metric in seen:
            out.append(f("duplicate", f"{path}.metric", f"{metric!r} repeats"))
        seen[metric] = path
    for wid in sorted(w for w in workers if isinstance(w, str)):
        for name in sorted(REQUIRED_METRICS["worker"]):
            if f"{wid}.{name}" not in seen:
                out.append(f("cap_missing", "$.usage_caps", f"Worker {wid!r} has no {name!r} cap"))
    for rid, rtype in sorted((k, v) for k, v in stores.items() if isinstance(k, str)):
        for name in sorted(REQUIRED_METRICS.get(rtype, set())):
            if f"{rid}.{name}" not in seen:
                out.append(f("cap_missing", "$.usage_caps", f"store {rid!r} has no {name!r} cap"))


def _retention(spec, stores, out):
    covered = {}
    for i, row in enumerate(infra._list(spec, "retention", "$", out)):
        path = f"$.retention[{i}]"
        if not infra._keys(row, RETENTION_KEYS, path, out):
            continue
        store = row.get("store")
        rtype = "logs" if store == "logs" else stores.get(store)
        if rtype is None:
            out.append(f("retention_store", f"{path}.store", f"{store!r} is not an isolation store or 'logs'"))
            continue
        if store in covered:
            out.append(f("duplicate", f"{path}.store", f"{store!r} already has a row at {covered[store]}"))
        covered[store] = path
        mechanisms, max_days = RETENTION[rtype]
        if row.get("mechanism") not in mechanisms:
            out.append(f("retention_mechanism", f"{path}.mechanism", f"a {rtype} store expires by {sorted(mechanisms)}"))
        age = row.get("max_age_days")
        if not _int(age) or not 1 <= age <= max_days:
            out.append(f("retention_age", f"{path}.max_age_days", f"whole days, 1 to {max_days} for {rtype}"))
        classes = row.get("data_classes")
        if not isinstance(classes, list) or not classes:
            out.append(f("data_class", f"{path}.data_classes", "name the data classes kept"))
            continue
        for cls in classes:
            if cls in FORBIDDEN_DATA:
                out.append(f("data_class_forbidden", f"{path}.data_classes", f"{cls!r} may not enter the intelligence system"))
            elif cls not in DATA_CLASSES:
                out.append(f("data_class", f"{path}.data_classes", f"{cls!r} is not one of {sorted(DATA_CLASSES)}"))
    for store in sorted([s for s in stores if isinstance(s, str)] + ["logs"]):
        if store not in covered:
            out.append(f("retention_missing", "$.retention", f"{store!r} has no retention row"))


def _switch_values(switch, path, out):
    if switch.get("default") != "engaged":
        out.append(f("kill_switch_default", f"{path}.default", "the switch is engaged until a reviewed change releases it"))
    if switch.get("release_value") != "released":
        out.append(f("kill_switch", f"{path}.release_value", "expected 'released'"))
    stale = switch.get("max_usage_staleness_minutes")
    if not _int(stale) or not 1 <= stale <= MAX_STALENESS_MINUTES:
        out.append(f("kill_switch", f"{path}.max_usage_staleness_minutes", f"whole minutes, 1 to {MAX_STALENESS_MINUTES}"))


def _switch(switch, iso, workers, out):
    path = "$.kill_switch"
    if not infra._keys(switch, SWITCH_KEYS, path, out):
        return
    name = switch.get("variable")
    if not isinstance(name, str) or not infra.BINDING_NAME_RE.match(name):
        out.append(f("kill_switch", f"{path}.variable", "expected an INTEL_* variable name"))
    else:
        clashes = [w.get("id") for w in iso.get("workers") or [] if isinstance(w, dict)
                   and (name in (w.get("secrets") or []) or name in [b.get("binding") for b in w.get("bindings") or []
                                                                     if isinstance(b, dict)])]
        if clashes:
            out.append(f("kill_switch", f"{path}.variable", f"{name!r} is already a binding or secret of {clashes}"))
    _switch_values(switch, path, out)
    applies = switch.get("applies_to")
    if not isinstance(applies, list) or set(applies) != {w for w in workers if isinstance(w, str)} or len(set(applies)) != len(applies):
        out.append(f("kill_switch_coverage", f"{path}.applies_to", f"must list every intelligence Worker once: {sorted(workers, key=str)}"))


def _runbook(spec, idents, out):
    tokens = {}
    for tok in (idents or {}).get("cloudflare_tokens") or [] if isinstance(idents, dict) else []:
        if isinstance(tok, dict):
            groups = {p.get("group") for p in tok.get("permissions") or [] if isinstance(p, dict)}
            tokens[tok.get("id")] = groups
    steps = infra._list(spec, "shutdown_runbook", "$", out)
    seen = {}
    for i, step in enumerate(steps):
        path = f"$.shutdown_runbook[{i}]"
        if not infra._keys(step, STEP_KEYS, path, out):
            continue
        if step.get("step") != i + 1:
            out.append(f("runbook_order", f"{path}.step", f"expected step {i + 1}"))
        action = step.get("action")
        if action not in ACTIONS:
            out.append(f("runbook_action", f"{path}.action", f"{action!r} is not one of {sorted(ACTIONS)}"))
            continue
        if action in seen:
            out.append(f("duplicate", f"{path}.action", f"{action!r} already at {seen[action]}"))
        seen[action] = path
        identity, needed = step.get("identity"), ACTIONS[action]
        if needed is None:
            if not isinstance(identity, str) or not identity.startswith("external:"):
                out.append(f("runbook_identity", f"{path}.identity", f"{action!r} is done outside Cloudflare (external:<role>)"))
        elif identity not in tokens:
            out.append(f("runbook_identity", f"{path}.identity", f"{identity!r} is not a token of the identities contract"))
        elif needed not in tokens[identity]:
            out.append(f("runbook_permission", f"{path}.identity", f"{identity!r} lacks {needed!r} needed to {action}"))
        for key in ("verify", "reverse"):
            if not isinstance(step.get(key), str) or len(step.get(key) or "") < 10:
                out.append(f("runbook_text", f"{path}.{key}", f"state how to {key} this step"))
    for action in sorted(set(ACTIONS) - set(seen)):
        out.append(f("runbook_missing", "$.shutdown_runbook", f"no step for {action!r}"))
    if steps and isinstance(steps[0], dict) and steps[0].get("action") not in FIRST_ACTIONS:
        out.append(f("runbook_order", "$.shutdown_runbook[0]", f"close human access first: one of {sorted(FIRST_ACTIONS)}"))


# ---------------------------------------------------------------------------------------------------------------
# Run-or-halt gate
# ---------------------------------------------------------------------------------------------------------------

STATE_KEYS = {"schema", "kill_switch", "evaluated_at", "usage"}
USAGE_KEYS = {"observed_at", "counters", "spend_minor"}


def _time(value):
    if not isinstance(value, str) or not TIME_RE.match(value):
        return None
    try:
        return dt.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None


def policy_findings(limits):
    """Findings for the parts of a limits policy that `decide` relies on.

    `validate_limits` checks the whole contract against the isolation and identities contracts before release. A Worker
    only holds the policy it was given, so the gate checks again that this policy can stop it.
    """
    out = []
    if not isinstance(limits, dict) or limits.get("schema") != LIMITS_SCHEMA:
        return [f("schema_mismatch", "$.schema", f"expected {LIMITS_SCHEMA!r}")]
    try:
        infra._keys(limits, TOP_KEYS, "$", out, required={"budget", "usage_caps", "kill_switch"})
        _budget(limits.get("budget"), out)
        switch = limits.get("kill_switch")
        if infra._keys(switch, SWITCH_KEYS, "$.kill_switch", out):
            _switch_values(switch, "$.kill_switch", out)
        caps = infra._list(limits, "usage_caps", "$", out)
        if not caps:
            out.append(f("cap_missing", "$.usage_caps", "a policy without caps cannot stop anything"))
        seen = set()
        for i, cap in enumerate(caps):
            path = f"$.usage_caps[{i}]"
            if not infra._keys(cap, CAP_KEYS, path, out):
                continue
            metric, limit = cap.get("metric"), cap.get("limit")
            if not isinstance(metric, str) or not metric:
                out.append(f("cap_metric", f"{path}.metric", "expected a metric name"))
            elif metric in seen:
                out.append(f("duplicate", f"{path}.metric", f"{metric!r} repeats"))
            else:
                seen.add(metric)
                expected = "current" if metric.rpartition(".")[2] in CURRENT_METRICS else "utc_day"
                if cap.get("period") != expected:
                    out.append(f("cap_period", f"{path}.period", f"{metric!r} is measured per {expected!r}"))
            if not _int(limit) or not 1 <= limit <= MAX_LIMIT:
                out.append(f("cap_limit", f"{path}.limit", "a positive whole number in native units"))
    except TypeError:
        out.append(f("malformed", "$", "a value has the wrong JSON type"))
    return out


def decide(state, limits):
    """{"decision": "run" | "halt", "reasons": [...], "warnings": [...]}; halts on anything not shown to be safe."""
    reasons, warnings = set(), set()
    if policy_findings(limits):
        return {"decision": "halt", "reasons": ["limits_malformed"], "warnings": []}
    switch, budget = limits["kill_switch"], limits["budget"]
    if not isinstance(state, dict) or set(state) - STATE_KEYS or state.get("schema") != STATE_SCHEMA:
        return {"decision": "halt", "reasons": ["state_malformed"], "warnings": []}
    if state.get("kill_switch", switch["default"]) != switch["release_value"]:
        reasons.add("kill_switch_engaged")
    now = _time(state.get("evaluated_at"))
    if now is None:
        reasons.add("state_malformed")
    elif budget["status"] == "approved" and _date(budget["approval"]["date"]) > now.date():
        reasons.add("budget_approval_from_future")
    usage = state.get("usage")
    if usage is None:
        reasons.add("usage_missing")
    elif not isinstance(usage, dict) or set(usage) - USAGE_KEYS:
        reasons.add("usage_malformed")
    else:
        observed = _time(usage.get("observed_at"))
        if observed is None:
            reasons.add("usage_malformed")
        elif now is not None:
            if observed > now:
                reasons.add("usage_from_future")
            elif (observed.date() != now.date()
                  or now - observed > dt.timedelta(minutes=switch["max_usage_staleness_minutes"])):
                reasons.add("usage_stale")
        counters = usage.get("counters")
        if not isinstance(counters, dict):
            reasons.add("usage_malformed")
            counters = {}
        caps = {cap["metric"]: cap["limit"] for cap in limits["usage_caps"]}
        for name in sorted(set(counters) - set(caps)):
            reasons.add(f"usage_unknown_metric:{name}")
        for metric, limit in caps.items():
            value = counters.get(metric)
            if metric not in counters:
                reasons.add(f"usage_missing:{metric}")
            elif not _int(value) or value < 0:
                reasons.add(f"usage_malformed:{metric}")
            elif value >= limit:
                reasons.add(f"cap_reached:{metric}")
        if budget["status"] != "approved":
            reasons.add("budget_unapproved")
        else:
            ceiling, spend = budget["monthly_ceiling_minor"], usage.get("spend_minor")
            if not _int(spend) or spend < 0:
                reasons.add("spend_missing")
            elif spend * 100 >= ceiling * budget["halt_at_percent"]:
                reasons.add("budget_reached")
            elif spend * 100 >= ceiling * budget["warn_at_percent"]:
                warnings.add("budget_warning")
    return {"decision": "halt" if reasons else "run", "reasons": sorted(reasons), "warnings": sorted(warnings)}


def check_fixtures(fixtures):
    """Findings for the shutdown fixtures: each case's expected decision and reasons must match `decide`."""
    out = []
    if not infra._keys(fixtures, {"schema", "limits", "cases"}, "fixtures", out):
        return out
    if fixtures.get("schema") != "gefi.intel-infra.shutdown-fixtures.v1":
        out.append(f("schema_mismatch", "fixtures.schema", "expected gefi.intel-infra.shutdown-fixtures.v1"))
    names = set()
    for i, case in enumerate(infra._list(fixtures, "cases", "fixtures", out)):
        path = f"fixtures.cases[{i}]"
        if not infra._keys(case, {"name", "state", "expect"}, path, out):
            continue
        if case.get("name") in names:
            out.append(f("duplicate", f"{path}.name", f"{case.get('name')!r} repeats"))
        names.add(case.get("name"))
        got = decide(case.get("state"), fixtures.get("limits"))
        if got != case.get("expect"):
            out.append(f("fixture_mismatch", path, f"{case.get('name')!r}: expected {case.get('expect')}, got {got}"))
    if not names:
        out.append(f("missing_key", "fixtures.cases", "no cases"))
    return out


def evidence(spec_path=DEFAULT_SPEC, root=infra.REPO, source_sha=None, isolation_path=infra.DEFAULT_SPEC,
             identities_path=identities.DEFAULT_SPEC, fixtures_path=FIXTURES):
    return checked_snapshot(spec_path, root, source_sha, isolation_path, identities_path, fixtures_path)[0]


def checked_snapshot(spec_path, root, source_sha, isolation_path, identities_path, fixtures_path, *, tools=()):
    """Return evidence with its inspected declarations and inventory for the dry-run planner."""
    iso_subject, iso_findings, inv = infra.load_isolation(root, isolation_path)
    findings = [f("isolation_invalid", "isolation", f"{len(iso_findings)} isolation finding(s)")] + iso_findings if iso_findings else []
    id_rel, id_data, id_spec, own = infra.subject(identities_path, root)
    findings += own
    if id_spec is not None:
        id_findings = identities.validate_identities(id_spec, iso_subject[2])
        if id_findings:
            findings += [f("identities_invalid", "identities", f"{len(id_findings)} identities finding(s)")] + id_findings
    rel, data, spec, own = infra.subject(spec_path, root)
    findings += own
    if spec is not None:
        findings += validate_limits(spec, iso_subject[2], id_spec)
    fx_rel, fx_data, fixtures, own = infra.subject(fixtures_path, root)
    findings += own
    if fixtures is not None:
        findings += check_fixtures(fixtures)
    subjects = [iso_subject, (id_rel, id_data, id_spec), (rel, data, spec), (fx_rel, fx_data, fixtures)]
    report = infra.build_evidence("limits", root, subjects, findings, source_sha,
                                  tools=[Path(identities.__file__), Path(__file__), *tools],
                                  extra={"production_inventory": inv.summary()})
    return report, (iso_subject[2], id_spec, spec), inv


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = parser.add_subparsers(dest="command", required=True)
    val = sub.add_parser("validate", help="validate the limits contract and fixtures; print evidence JSON")
    val.add_argument("--spec", type=Path, default=DEFAULT_SPEC)
    val.add_argument("--isolation", type=Path, default=infra.DEFAULT_SPEC)
    val.add_argument("--identities", type=Path, default=identities.DEFAULT_SPEC)
    val.add_argument("--fixtures", type=Path, default=FIXTURES)
    val.add_argument("--root", type=Path, default=infra.REPO)
    val.add_argument("--source-sha")
    val.add_argument("--out", type=Path)
    gate = sub.add_parser("decide", help="evaluate a runtime state against the limits; print the decision")
    gate.add_argument("--state", type=Path, required=True)
    gate.add_argument("--spec", type=Path, default=DEFAULT_SPEC)
    args = parser.parse_args(argv)
    if args.command == "decide":
        try:
            state = infra.loads_strict(args.state.read_text(encoding="utf-8"))
            limits = infra.loads_strict(args.spec.read_text(encoding="utf-8"))
            result = decide(state, limits)
        except (OSError, UnicodeDecodeError, infra.InputError):
            result = {"decision": "halt", "reasons": ["state_unreadable"], "warnings": []}
        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
        return 0 if result["decision"] == "run" else 4
    report = evidence(args.spec, args.root, args.source_sha, args.isolation, args.identities, args.fixtures)
    text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    sys.stdout.write(text)
    return infra.EXIT[report["result"]]


if __name__ == "__main__":
    sys.exit(main())
