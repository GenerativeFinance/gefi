#!/usr/bin/env python3
"""Least-privilege identities and Access contract for the GeFi engineering intelligence system (GEFI-INT-01.02, #1606).

Checks `identities.v1.json` (schema `gefi.intel-infra.identities.v1`) against the isolation spec of #1605. It creates
no token, reads no secret and calls no Cloudflare or GitHub API. Secrets appear by NAME and store only.

What it enforces, each rule with its own finding code:

- Cloudflare API tokens: every permission group is in a closed catalogue with a fixed scope kind
  (account, zone, or named intelligence Workers); account-wide Worker write, token, member, billing, DNS, zone,
  certificate, firewall, KV, log and Access-organisation permissions are refused.
- Roles: `audit` is read-only; `provision` and `deploy` are just-in-time (not standing, at most 8 hours);
  `emergency` may only take the system offline (routes, queue delivery, Access sessions); no token can both change
  Worker code and change Access; holders never approve, approvers never hold.
- Secret references: an `intelligence-*` store environment per token, `INTEL_*` names, no reuse.
- Runtime credentials: one per secret the isolation spec gives a Worker, GitHub App installation tokens of at most
  one hour, read-only permissions on repositories of the GenerativeFinance organisation only.
- Access: deny by default; every route of the isolation spec has exactly one application; policies allow named
  identity-provider groups only and require MFA; no bypass, everyone or service-auth rule; sessions of 1 to 24 hours.

Usage, from the repository root:

    python3 infrastructure/cloudflare/intelligence/intel_identities.py validate --source-sha "$(git rev-parse HEAD)"

Exit codes as `intel_infra.py`: 0 passed, 1 failed, 2 usage error, 3 inconclusive.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import intel_infra as infra  # noqa: E402

IDENTITIES_SCHEMA = "gefi.intel-infra.identities.v1"
DEFAULT_SPEC = HERE / "identities.v1.json"

# Closed catalogue of Cloudflare permission groups the intelligence system may hold: name -> (scope kind, writes).
# Names follow Cloudflare's API token permissions reference; the operator confirms each against the live list when
# a token is created (a #1607 plan step), and a renamed group fails here until this catalogue is reviewed.
CATALOGUE = {
    "Individual Workers Editor": ("workers", True),
    "Individual Workers Metadata Read-Only": ("workers", False),
    "D1 Write": ("account", True),
    "D1 Read": ("account", False),
    "Workers R2 Storage Write": ("account", True),
    "Workers R2 Storage Read": ("account", False),
    "Queues Write": ("account", True),
    "Queues Read": ("account", False),
    "Access: Apps and Policies Write": ("account", True),
    "Access: Apps and Policies Read": ("account", False),
    "Access: Apps and Policies Revoke": ("account", True),
    "Account Analytics Read": ("account", False),
    "Workers Routes Write": ("zone", True),
    "Workers Routes Read": ("zone", False),
    "Zone Read": ("zone", False),
}
# Named refusals, so a reviewer sees why rather than "unknown".
FORBIDDEN = {
    "Workers Scripts Write": "account-wide Worker write; use Individual Workers Editor on named Workers",
    "Workers Admin": "account-wide Worker administration",
    "Workers Editor": "account-wide Worker write; use Individual Workers Editor on named Workers",
    "Workers Tail Read": "live request logs may carry collected content",
    "Workers KV Storage Write": "KV is outside the isolation boundary",
    "Account Settings Write": "account administration",
    "API Tokens Write": "can mint further tokens",
    "Billing Write": "billing administration",
    "Billing Read": "billing data is the owner's, not a system identity's",
    "Memberships Write": "user administration",
    "User Details Write": "user administration",
    "DNS Write": "zone DNS control",
    "Zone Write": "zone administration",
    "Zone Settings Write": "zone-wide settings",
    "SSL and Certificates Write": "certificate control",
    "Firewall Services Write": "zone security rules",
    "Access: Organizations, Identity Providers, and Groups Write": "identity provider and group administration",
    "Access: Service Tokens Write": "service tokens bypass human sign-in",
    "Logs Write": "log destinations can export data",
    "Cache Purge": "not needed by any role",
    "Page Rules Write": "zone traffic rules",
}
CODE_GROUPS = {"Individual Workers Editor"}
ACCESS_WRITE_GROUPS = {"Access: Apps and Policies Write"}
EMERGENCY_GROUPS = {"Workers Routes Write", "Queues Write", "Access: Apps and Policies Revoke", "Individual Workers Editor"}
ROLES = {"provision", "deploy", "emergency", "audit"}
JIT_MAX_TTL_HOURS = 8
STANDING_MAX_TTL_HOURS = 2160  # 90 days
SECRET_STORES = {"github_environment", "operator_vault"}
ENV_RE = re.compile(r"^intelligence-[a-z0-9-]{1,40}$")
ROLE_NAME_RE = re.compile(r"^intelligence-[a-z0-9-]{1,40}$")
REPO_RE = re.compile(r"^GenerativeFinance/[A-Za-z0-9._-]{1,100}$")
GITHUB_READ_PERMISSIONS = {"actions", "checks", "contents", "metadata", "pull_requests", "issues", "statuses"}
RUNTIME_MAX_TTL_HOURS = 1
SESSION_HOURS = (1, 24)
RESERVED_GROUPS = {"everyone", "all", "any", "public", "anonymous"}

TOP_KEYS = {"schema", "account_ref", "cloudflare_tokens", "runtime_credentials", "access"}
TOKEN_KEYS = {"id", "role", "purpose", "holder_role", "approver_role", "standing", "max_ttl_hours", "secret_ref", "permissions"}
SECRET_REF_KEYS = {"store", "environment", "name"}
PERMISSION_KEYS = {"group", "scope"}
WORKERS_PERMISSION_KEYS = PERMISSION_KEYS | {"workers"}
RUNTIME_KEYS = {"id", "worker", "secret", "kind", "max_ttl_hours", "repositories", "permissions"}
ACCESS_KEYS = {"default_decision", "groups", "applications"}
GROUP_KEYS = {"id", "source"}
APP_KEYS = {"id", "worker", "subdomain", "path", "session_duration_hours", "policies"}
POLICY_KEYS = {"decision", "include_groups", "require_mfa"}


def f(code, path, detail):
    return infra.finding(code, path, detail)


def _int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_identities(spec, isolation):
    """Findings for an identities spec against a (separately validated) isolation spec."""
    out = []
    try:
        return _validate_identities(spec, isolation, out)
    except TypeError:  # a list or object where a name belongs, such as a token ID or a permission group
        return out + [f("malformed", "$", "a value has the wrong JSON type")]


def _validate_identities(spec, isolation, out):
    if not infra._keys(spec, TOP_KEYS, "$", out):
        return out
    if spec.get("schema") != IDENTITIES_SCHEMA:
        out.append(f("schema_mismatch", "$.schema", f"expected {IDENTITIES_SCHEMA!r}"))
    iso = isolation if isinstance(isolation, dict) else {}
    iso_account = (iso.get("account") or {}).get("ref") if isinstance(iso.get("account"), dict) else None
    if spec.get("account_ref") != iso_account or iso_account is None:
        out.append(f("account_mismatch", "$.account_ref", f"must equal the isolation spec's account ref {iso_account!r}"))
    workers = {w.get("id"): w for w in iso.get("workers") or [] if isinstance(w, dict)}

    holders, approvers, secret_names, environments, token_ids = {}, {}, {}, {}, set()
    for i, tok in enumerate(infra._list(spec, "cloudflare_tokens", "$", out)):
        path = f"$.cloudflare_tokens[{i}]"
        if not infra._keys(tok, TOKEN_KEYS, path, out):
            continue
        tid = tok.get("id")
        if not isinstance(tid, str) or not infra.ID_RE.match(tid):
            out.append(f("malformed", f"{path}.id", "expected a lowercase id"))
        elif tid in token_ids:
            out.append(f("duplicate", f"{path}.id", f"token id {tid!r} repeats"))
        token_ids.add(tid)
        role = tok.get("role")
        if role not in ROLES:
            out.append(f("role_unknown", f"{path}.role", f"{role!r} is not one of {sorted(ROLES)}"))
        if not isinstance(tok.get("purpose"), str) or len(tok.get("purpose") or "") < 10:
            out.append(f("malformed", f"{path}.purpose", "state what the token is for"))
        for key, seen in (("holder_role", holders), ("approver_role", approvers)):
            value = tok.get(key)
            if not isinstance(value, str) or not ROLE_NAME_RE.match(value):
                out.append(f("malformed", f"{path}.{key}", "expected an intelligence-* role name (never a person)"))
            else:
                seen.setdefault(value, []).append(path)
        if tok.get("holder_role") == tok.get("approver_role"):
            out.append(f("separation_of_duties", path, "the holder cannot approve its own token"))
        standing = tok.get("standing")
        ttl = tok.get("max_ttl_hours")
        if not isinstance(standing, bool):
            out.append(f("malformed", f"{path}.standing", "expected true or false"))
        if not _int(ttl) or ttl < 1:
            out.append(f("ttl", f"{path}.max_ttl_hours", "expected a positive whole number of hours"))
        elif standing is False and ttl > JIT_MAX_TTL_HOURS:
            out.append(f("ttl", f"{path}.max_ttl_hours", f"just-in-time tokens live at most {JIT_MAX_TTL_HOURS} hours"))
        elif standing is True and ttl > STANDING_MAX_TTL_HOURS:
            out.append(f("ttl", f"{path}.max_ttl_hours", f"standing tokens rotate within {STANDING_MAX_TTL_HOURS} hours"))
        if role in ("provision", "deploy") and standing is not False:
            out.append(f("standing_write", f"{path}.standing", f"a {role} token is issued just in time, never standing"))
        _secret_ref(tok.get("secret_ref"), f"{path}.secret_ref", secret_names, environments, out)
        groups = _permissions(tok, path, workers, out)
        writes = [g for g in groups if CATALOGUE[g][1]]
        if not groups:
            out.append(f("missing_key", f"{path}.permissions", "a token holds at least one permission"))
        if role == "audit" and writes:
            out.append(f("audit_writes", f"{path}.permissions", f"an audit token is read-only; found {sorted(writes)}"))
        if role == "emergency":
            extra = sorted(set(groups) - EMERGENCY_GROUPS)
            if extra:
                out.append(f("emergency_scope", f"{path}.permissions", f"an emergency token only takes the system offline; found {extra}"))
        if CODE_GROUPS & set(groups) and ACCESS_WRITE_GROUPS & set(groups):
            out.append(f("separation_of_duties", f"{path}.permissions",
                         "one token cannot both change Worker code and change Access policy"))
    for role in sorted(set(holders) & set(approvers)):
        out.append(f("separation_of_duties", "$.cloudflare_tokens", f"{role!r} both holds and approves tokens"))
    if not token_ids:
        out.append(f("missing_key", "$.cloudflare_tokens", "at least one token is required"))

    # Runtime credentials: exactly one per secret the isolation spec gives a Worker.
    declared = {(wid, s) for wid, w in workers.items() for s in (w.get("secrets") or []) if isinstance(s, str)}
    covered = {}
    for i, cred in enumerate(infra._list(spec, "runtime_credentials", "$", out)):
        path = f"$.runtime_credentials[{i}]"
        if not infra._keys(cred, RUNTIME_KEYS, path, out):
            continue
        if not isinstance(cred.get("id"), str) or not infra.ID_RE.match(cred.get("id")):
            out.append(f("malformed", f"{path}.id", "expected a lowercase id"))
        key = (cred.get("worker"), cred.get("secret"))
        if cred.get("worker") not in workers:
            out.append(f("unknown_worker", f"{path}.worker", f"{cred.get('worker')!r} is not an isolation Worker"))
        elif key not in declared:
            out.append(f("secret_undeclared", f"{path}.secret", f"{key[1]!r} is not a secret of Worker {key[0]!r} in the isolation spec"))
        if key in covered:
            out.append(f("duplicate", path, f"{key} is already covered at {covered[key]}"))
        covered[key] = path
        if cred.get("kind") != "github_app_installation":
            out.append(f("credential_kind", f"{path}.kind", "v1 accepts GitHub App installation tokens only"))
        ttl = cred.get("max_ttl_hours")
        if not _int(ttl) or not 1 <= ttl <= RUNTIME_MAX_TTL_HOURS:
            out.append(f("ttl", f"{path}.max_ttl_hours", f"runtime credentials live at most {RUNTIME_MAX_TTL_HOURS} hour"))
        repos = cred.get("repositories")
        if not isinstance(repos, list) or not repos:
            out.append(f("malformed", f"{path}.repositories", "expected a non-empty list"))
        else:
            for j, repo in enumerate(repos):
                if not isinstance(repo, str) or not REPO_RE.match(repo):
                    out.append(f("repository_scope", f"{path}.repositories[{j}]", "only GenerativeFinance repositories, by exact name"))
            if len(set(map(str, repos))) != len(repos):
                out.append(f("duplicate", f"{path}.repositories", "a repository repeats"))
        perms = cred.get("permissions")
        if not isinstance(perms, dict) or not perms:
            out.append(f("malformed", f"{path}.permissions", "expected a non-empty object"))
        else:
            for name, level in sorted(perms.items()):
                if name not in GITHUB_READ_PERMISSIONS:
                    out.append(f("permission_forbidden", f"{path}.permissions.{name}", "not in the read-only GitHub permission allowlist"))
                elif level != "read":
                    out.append(f("permission_write", f"{path}.permissions.{name}", f"{level!r}: runtime credentials are read-only"))
    for key in sorted(declared - set(covered)):
        out.append(f("secret_uncovered", "$.runtime_credentials", f"Worker {key[0]!r} secret {key[1]!r} has no credential contract"))

    _access(spec.get("access"), workers, out)
    return out


def _secret_ref(ref, path, names, environments, out):
    if not infra._keys(ref, SECRET_REF_KEYS, path, out):
        return
    if ref.get("store") not in SECRET_STORES:
        out.append(f("secret_store", f"{path}.store", f"expected one of {sorted(SECRET_STORES)}"))
    env = ref.get("environment")
    if not isinstance(env, str) or not ENV_RE.match(env):
        out.append(f("secret_store", f"{path}.environment",
                     "expected an intelligence-* environment; product environments such as cloudflare-prod are refused"))
    elif env in environments:
        out.append(f("duplicate", f"{path}.environment", f"{env!r} also holds {environments[env]}: one token per environment"))
    else:
        environments[env] = path
    name = ref.get("name")
    if not isinstance(name, str) or not infra.SECRET_NAME_RE.match(name):
        out.append(f("secret_name", f"{path}.name", "expected an INTEL_* secret name (never a value)"))
    elif name in names:
        out.append(f("duplicate", f"{path}.name", f"{name!r} is also used at {names[name]}"))
    else:
        names[name] = path


def _permissions(tok, path, workers, out):
    groups = []
    for j, perm in enumerate(infra._list(tok, "permissions", path, out)):
        ppath = f"{path}.permissions[{j}]"
        group = perm.get("group") if isinstance(perm, dict) else None
        if group in FORBIDDEN:
            out.append(f("permission_forbidden", f"{ppath}.group", f"{group!r}: {FORBIDDEN[group]}"))
            continue
        if group not in CATALOGUE:
            out.append(f("permission_unknown", f"{ppath}.group", f"{group!r} is not in the reviewed catalogue"))
            continue
        kind = CATALOGUE[group][0]
        infra._keys(perm, WORKERS_PERMISSION_KEYS if kind == "workers" else PERMISSION_KEYS, ppath, out)
        if perm.get("scope") != kind:
            out.append(f("permission_scope", f"{ppath}.scope", f"{group!r} is scoped to {kind!r}, not {perm.get('scope')!r}"))
        if kind == "workers":
            named = perm.get("workers")
            if not isinstance(named, list) or not named:
                out.append(f("permission_scope", f"{ppath}.workers", "name the intelligence Workers; never all Workers"))
            else:
                for w in named:
                    if w not in workers:
                        out.append(f("unknown_worker", f"{ppath}.workers", f"{w!r} is not an isolation Worker"))
                if len(set(map(str, named))) != len(named):
                    out.append(f("duplicate", f"{ppath}.workers", "a Worker repeats"))
        if group in groups:
            out.append(f("duplicate", f"{ppath}.group", f"{group!r} repeats"))
        groups.append(group)
    return groups


def _access(access, workers, out):
    path = "$.access"
    if not infra._keys(access, ACCESS_KEYS, path, out):
        return
    if access.get("default_decision") != "deny":
        out.append(f("access_default", f"{path}.default_decision", "must be 'deny'"))
    groups = set()
    for i, g in enumerate(infra._list(access, "groups", path, out)):
        gpath = f"{path}.groups[{i}]"
        if not infra._keys(g, GROUP_KEYS, gpath, out):
            continue
        gid = g.get("id")
        if not isinstance(gid, str) or not ROLE_NAME_RE.match(gid):
            out.append(f("access_group", f"{gpath}.id", "expected an intelligence-* group name"))
        if g.get("source") != "identity_provider_group":
            out.append(f("access_group", f"{gpath}.source", "groups come from the identity provider; no email, domain or IP lists"))
        if gid in groups:
            out.append(f("duplicate", f"{gpath}.id", f"{gid!r} repeats"))
        groups.add(gid)
    routes = {(wid, r.get("subdomain"), r.get("path")) for wid, w in workers.items()
              for r in (w.get("routes") or []) if isinstance(r, dict)}
    covered = {}
    for i, app in enumerate(infra._list(access, "applications", path, out)):
        apath = f"{path}.applications[{i}]"
        if not infra._keys(app, APP_KEYS, apath, out):
            continue
        if not isinstance(app.get("id"), str) or not infra.ID_RE.match(app["id"]):
            out.append(f("malformed", f"{apath}.id", "expected a lowercase id"))
        key = (app.get("worker"), app.get("subdomain"), app.get("path"))
        if key not in routes:
            out.append(f("access_route", apath, f"{key} is not a route of the isolation spec"))
        if key in covered:
            out.append(f("duplicate", apath, f"{key} already has an application at {covered[key]}"))
        covered[key] = apath
        hours = app.get("session_duration_hours")
        if not _int(hours) or not SESSION_HOURS[0] <= hours <= SESSION_HOURS[1]:
            out.append(f("access_session", f"{apath}.session_duration_hours", f"expected {SESSION_HOURS[0]} to {SESSION_HOURS[1]} hours"))
        policies = app.get("policies")
        if not isinstance(policies, list) or not policies:
            out.append(f("access_policy", f"{apath}.policies", "at least one policy is required"))
            continue
        allows = 0
        for j, pol in enumerate(policies):
            ppath = f"{apath}.policies[{j}]"
            if not infra._keys(pol, POLICY_KEYS, ppath, out):
                continue
            decision = pol.get("decision")
            if decision in ("bypass", "non_identity", "service_auth"):
                out.append(f("access_bypass", f"{ppath}.decision", f"{decision!r} skips identity and MFA"))
                continue
            if decision not in ("allow", "deny"):
                out.append(f("access_policy", f"{ppath}.decision", f"{decision!r} is not allow or deny"))
                continue
            include = pol.get("include_groups")
            if not isinstance(include, list) or not include:
                out.append(f("access_policy", f"{ppath}.include_groups", "name at least one group"))
            else:
                for g in include:
                    if isinstance(g, str) and g.lower() in RESERVED_GROUPS:
                        out.append(f("access_everyone", f"{ppath}.include_groups", f"{g!r} admits anyone"))
                    elif g not in groups:
                        out.append(f("access_group", f"{ppath}.include_groups", f"{g!r} is not a declared group"))
            if decision == "allow":
                allows += 1
                if pol.get("require_mfa") is not True:
                    out.append(f("access_mfa", f"{ppath}.require_mfa", "an allow policy requires MFA (literal true)"))
        if not allows:
            out.append(f("access_policy", apath, "no allow policy: the application would admit no one, state that as no route"))
    for key in sorted(routes - set(covered), key=str):
        out.append(f("access_uncovered", path, f"route {key} has no Access application"))


def evidence(spec_path=DEFAULT_SPEC, root=infra.REPO, source_sha=None, isolation_path=infra.DEFAULT_SPEC):
    iso_subject, findings, inv = infra.load_isolation(root, isolation_path)
    if findings:
        findings = [f("isolation_invalid", "isolation", f"{len(findings)} isolation finding(s); fix #1605 first")] + findings
    rel, data, spec, own = infra.subject(spec_path, root)
    findings = findings + own
    if spec is not None:
        findings += validate_identities(spec, iso_subject[2])
    return infra.build_evidence("identities", root, [iso_subject, (rel, data, spec)], findings, source_sha,
                                tools=[Path(__file__)], extra={"production_inventory": inv.summary()})


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = parser.add_subparsers(dest="command", required=True)
    val = sub.add_parser("validate", help="validate the identities spec and print evidence JSON")
    val.add_argument("--spec", type=Path, default=DEFAULT_SPEC)
    val.add_argument("--isolation", type=Path, default=infra.DEFAULT_SPEC)
    val.add_argument("--root", type=Path, default=infra.REPO)
    val.add_argument("--source-sha")
    val.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    report = evidence(args.spec, args.root, args.source_sha, args.isolation)
    text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    sys.stdout.write(text)
    return infra.EXIT[report["result"]]


if __name__ == "__main__":
    sys.exit(main())
