#!/usr/bin/env python3
"""Isolation boundary and binding allowlist for the GeFi engineering intelligence system (GEFI-INT-01.01, #1605).

This module checks a declaration. It provisions nothing, deploys nothing and calls no Cloudflare API. It reads:

- the intelligence isolation spec (`isolation.v1.json`, schema `gefi.intel-infra.isolation.v1`);
- every wrangler configuration in the repository outside this folder, to learn which Worker, database, bucket, KV
  namespace, Vectorize index, queue, route, host and zone names belong to the existing product. The spec may not
  name, bind, route to or call any of them.

Results are findings, never exceptions. Malformed input, an unreadable production config, an empty production
inventory or an unknown key is a finding, so the result is `failed`, never a silent pass. A clean spec reads `passed`
only when its bytes are attributed to an exact git revision; otherwise the evidence reads `inconclusive`.

Usage, from the repository root:

    python3 infrastructure/cloudflare/intelligence/intel_infra.py validate
    python3 infrastructure/cloudflare/intelligence/intel_infra.py validate --source-sha "$(git rev-parse HEAD)" --out evidence.json

Exit codes: 0 passed, 1 failed, 2 usage error, 3 inconclusive (clean spec, unverified attribution).
Standard library only; Python 3.11 or later (`tomllib`).
"""
from __future__ import annotations

import argparse
import hashlib
import ipaddress
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
INTEL_DIR = "infrastructure/cloudflare/intelligence"
DEFAULT_SPEC = HERE / "isolation.v1.json"

ISOLATION_SCHEMA = "gefi.intel-infra.isolation.v1"
EVIDENCE_SCHEMA = "gefi.intel-infra.evidence.v1"
NAME_PREFIX = "gefi-intel-"
RESERVED_ACCOUNT_REFS = frozenset({"production", "prod", "staging", "preview", "default", "gefi", "main"})

# Bindings an intelligence Worker may declare, and the resource type each one reaches. Everything else is refused:
# service bindings and dispatch namespaces could reach a production Worker; KV, Vectorize, Durable Objects,
# Hyperdrive, AI, browser, analytics, mTLS and email bindings are not part of the v1 boundary.
BINDING_TYPES = {"d1": "d1", "r2": "r2", "queue_producer": "queue", "queue_consumer": "queue"}
RESOURCE_TYPES = frozenset({"d1", "r2", "queue"})

ID_RE = re.compile(r"^[a-z][a-z0-9-]{0,39}$")
RESOURCE_NAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")  # 1 to 63 characters
BINDING_NAME_RE = re.compile(r"^INTEL_[A-Z0-9_]{1,58}$")  # 7 to 64 characters
SECRET_NAME_RE = BINDING_NAME_RE
INTEL_PLACEHOLDER_RE = re.compile(r"^REPLACE_WITH_INTEL_[A-Z0-9_]{1,64}$")
SUBDOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
ROUTE_PATH_RE = re.compile(r"^/[A-Za-z0-9._~/-]*\*?$")
DNS_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
# Placeholders in production configs are not real names; they are skipped rather than treated as resources.
PRODUCTION_PLACEHOLDER_RE = re.compile(
    r"^(?:REPLACE_WITH_[A-Z0-9_]+|0+|0{8}-0{4}-0{4}-0{4}-0{12}|local-dev-placeholder|)$")
LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "0.0.0.0", "::1"})
WRANGLER_FILES = ("wrangler.toml", "wrangler.json", "wrangler.jsonc")

TOP_KEYS = {"schema", "owner", "provisioning_state", "account", "name_prefix", "zone", "resources", "workers"}
ACCOUNT_KEYS = {"ref", "shared_with_production"}
ZONE_KEYS = {"name"}
RESOURCE_KEYS = {"id", "type", "name", "allowed_workers"}
D1_KEYS = RESOURCE_KEYS | {"resource_id"}
WORKER_KEYS = {"id", "name", "workers_dev", "routes", "bindings", "egress_hosts", "secrets"}
ROUTE_KEYS = {"subdomain", "path"}
BINDING_KEYS = {"type", "binding", "resource"}


def finding(code, path, detail):
    return {"code": code, "path": path, "detail": detail}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---------------------------------------------------------------------------------------------------------------
# Strict input parsing
# ---------------------------------------------------------------------------------------------------------------

class InputError(ValueError):
    """Malformed input; reported as a finding by callers, never raised to the command line."""


def _no_duplicates(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise InputError(f"duplicate key {key!r}")
        out[key] = value
    return out


def _no_constants(token):
    raise InputError(f"non-finite number {token}")


def loads_strict(text: str):
    """JSON with no duplicate keys and no NaN or Infinity."""
    try:
        return json.loads(text, object_pairs_hook=_no_duplicates, parse_constant=_no_constants)
    except json.JSONDecodeError as exc:
        raise InputError(f"invalid JSON: {exc.msg} at line {exc.lineno} column {exc.colno}") from None
    except RecursionError:
        raise InputError("JSON is nested too deeply") from None
    except InputError:
        raise
    except ValueError:  # an integer beyond the interpreter's digit limit
        raise InputError("a number is too long") from None


def strip_jsonc(text: str) -> str:
    """Remove // and /* */ comments outside strings and trailing commas before `}` or `]` (wrangler.jsonc)."""
    out, i, n = [], 0, len(text)
    in_string = False
    while i < n:
        ch = text[i]
        if in_string:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if ch == '"':
                in_string = False
            i += 1
        elif ch == '"':
            in_string = True
            out.append(ch)
            i += 1
        elif text.startswith("//", i):
            end = text.find("\n", i)
            i = n if end < 0 else end
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            if end < 0:
                raise InputError("unterminated block comment")
            i = end + 2
        else:
            out.append(ch)
            i += 1
    if in_string:
        raise InputError("unterminated string")
    stripped = "".join(out)
    return re.sub(r",(\s*[}\]])", r"\1", stripped)


def parse_wrangler(path: Path, data: bytes | None = None):
    text = (path.read_bytes() if data is None else data).decode("utf-8")
    if path.suffix == ".toml":
        try:
            return tomllib.loads(text)
        except tomllib.TOMLDecodeError as exc:
            raise InputError(f"invalid TOML: {exc}") from None
    return loads_strict(strip_jsonc(text))


# ---------------------------------------------------------------------------------------------------------------
# Production inventory: what the intelligence system must never name, bind, route to or call
# ---------------------------------------------------------------------------------------------------------------

def wrangler_configs(root: Path):
    """Every wrangler config tracked under `root`, outside this folder and outside node_modules.

    Uses `git ls-files` when `root` is a git work tree (so the inventory is the tracked tree, not stray local
    files); otherwise walks the directory."""
    root = Path(root)
    found = None
    try:
        out = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--", *(f"*{n}" for n in WRANGLER_FILES)],
                             capture_output=True, check=True)
        found = [p for p in out.stdout.decode("utf-8").split("\0") if p]
    except (OSError, subprocess.CalledProcessError):
        found = None
    if found is None:
        found = [p.relative_to(root).as_posix() for p in root.rglob("*")
                 if p.name in WRANGLER_FILES and p.is_file()]
    return sorted(_production_config_paths(found))


def _production_config_paths(paths):
    return {rel for rel in paths if Path(rel).name in WRANGLER_FILES
            and "node_modules" not in Path(rel).parts and not rel.startswith(INTEL_DIR + "/")}


def _host_of(value: str):
    """The lowercase host of a route pattern (`api.gefi.io/*`, `*.gefi.io/x`) or URL, or None."""
    if not isinstance(value, str) or not value:
        return None
    rest = value.strip().lower()
    if "://" in rest:
        rest = rest.split("://", 1)[1]
    rest = rest.split("/", 1)[0].split("?", 1)[0]
    if "@" in rest:
        rest = rest.rsplit("@", 1)[1]
    if rest.startswith("[") and "]" in rest:
        rest = rest[1:rest.index("]")]
    elif rest.count(":") == 1:
        rest = rest.split(":", 1)[0]
    if rest.startswith("*."):
        rest = rest[2:]
    rest = rest.lstrip("*").strip(".")
    return rest or None


def _zone_of(host: str):
    labels = host.split(".")
    return ".".join(labels[-2:]) if len(labels) >= 2 else None


class Inventory:
    def __init__(self):
        self.sources = []  # [{"path", "sha256"}]
        self.names = set()  # Worker, database, bucket, index and queue names
        self.resource_ids = set()  # D1, KV and Hyperdrive IDs
        self.hosts = set()  # route and URL hosts
        self.zones = set()  # zone names, given or derived from hosts
        self.findings = []

    def summary(self):
        return {"sources": self.sources, "counts": {"names": len(self.names), "resource_ids": len(self.resource_ids),
                                                     "hosts": len(self.hosts), "zones": len(self.zones)}}

    def host_conflict(self, host: str):
        """The production host or zone `host` equals or sits under, or None."""
        if host in self.hosts:
            return host
        for zone in sorted(self.zones):
            if host == zone or host.endswith("." + zone):
                return zone
        return None

    def _name(self, value):
        if isinstance(value, str) and not PRODUCTION_PLACEHOLDER_RE.match(value):
            self.names.add(value.lower())

    def _rid(self, value):
        if isinstance(value, str) and not PRODUCTION_PLACEHOLDER_RE.match(value):
            self.resource_ids.add(value.lower())

    def _host(self, value, zone=None):
        host = _host_of(value)
        if host and host not in LOCAL_HOSTS and not _is_ip(host):
            self.hosts.add(host)
            derived = _zone_of(host)
            if derived:
                self.zones.add(derived)
        if isinstance(zone, str) and zone and not PRODUCTION_PLACEHOLDER_RE.match(zone):
            self.zones.add(zone.lower())

    def add_config(self, config):
        self._visit(config)
        env = config.get("env") if isinstance(config, dict) else None
        if isinstance(env, dict):
            for value in env.values():
                if isinstance(value, dict):
                    self._visit(value)

    def _visit(self, cfg):
        if not isinstance(cfg, dict):
            return
        self._name(cfg.get("name"))
        routes = list(cfg.get("routes") or []) if isinstance(cfg.get("routes"), list) else []
        if cfg.get("route") is not None:
            routes.append(cfg.get("route"))
        for route in routes:
            if isinstance(route, dict):
                self._host(route.get("pattern"), route.get("zone_name"))
            else:
                self._host(route)
        for item in _items(cfg.get("services")):
            self._name(item.get("service"))
        for item in _items(cfg.get("d1_databases")):
            self._name(item.get("database_name"))
            self._rid(item.get("database_id"))
            self._rid(item.get("preview_database_id"))
        for item in _items(cfg.get("r2_buckets")):
            self._name(item.get("bucket_name"))
            self._name(item.get("preview_bucket_name"))
        for item in _items(cfg.get("kv_namespaces")):
            self._rid(item.get("id"))
            self._rid(item.get("preview_id"))
        for item in _items(cfg.get("vectorize")):
            self._name(item.get("index_name"))
        for item in _items(cfg.get("hyperdrive")):
            self._rid(item.get("id"))
        queues = cfg.get("queues") if isinstance(cfg.get("queues"), dict) else {}
        for item in _items(queues.get("producers")) + _items(queues.get("consumers")):
            self._name(item.get("queue"))
            self._name(item.get("dead_letter_queue"))
        durable = cfg.get("durable_objects") if isinstance(cfg.get("durable_objects"), dict) else {}
        for item in _items(durable.get("bindings")):
            self._name(item.get("script_name"))
        variables = cfg.get("vars") if isinstance(cfg.get("vars"), dict) else {}
        for value in variables.values():
            if isinstance(value, str) and re.match(r"^https?://", value.strip(), re.I):
                self._host(value)


def _items(value):
    return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def production_inventory(root: Path) -> Inventory:
    inv = Inventory()
    root = Path(root)
    configs = wrangler_configs(root)
    for rel in configs:
        path = root / rel
        try:
            data = path.read_bytes()
            config = parse_wrangler(path, data)
        except (OSError, UnicodeDecodeError, InputError) as exc:
            inv.findings.append(finding("production_inventory_unreadable", rel, str(exc)))
            continue
        if not isinstance(config, dict):
            inv.findings.append(finding("production_inventory_unreadable", rel, "top level is not an object"))
            continue
        inv.sources.append({"path": rel, "sha256": sha256(data)})
        inv.add_config(config)
    if not inv.sources:
        inv.findings.append(finding("production_inventory_empty", ".",
                                    "no readable wrangler config found; separation from production cannot be shown"))
    return inv


# ---------------------------------------------------------------------------------------------------------------
# Isolation spec validation
# ---------------------------------------------------------------------------------------------------------------

def _keys(obj, allowed, path, out, required=None):
    if not isinstance(obj, dict):
        out.append(finding("malformed", path, "expected an object"))
        return False
    for key in sorted(set(obj) - allowed):
        out.append(finding("unknown_key", f"{path}.{key}", "key is not part of the schema"))
    for key in sorted((required if required is not None else allowed) - set(obj)):
        out.append(finding("missing_key", f"{path}.{key}", "required key is absent"))
    return True


def _list(obj, key, path, out):
    value = obj.get(key) if isinstance(obj, dict) else None
    if key in obj and not isinstance(value, list):
        out.append(finding("malformed", f"{path}.{key}", "expected a list"))
        return []
    return value or []


def check_host(host, path, inv: Inventory, out, code_prefix="egress"):
    """An exact lowercase DNS name, not an IP, not local, not a wildcard, not a production host or zone."""
    if not isinstance(host, str) or not host:
        out.append(finding(f"{code_prefix}_malformed", path, "expected a host name"))
        return
    if "*" in host:
        out.append(finding(f"{code_prefix}_wildcard", path, f"{host!r}: wildcards are not allowed"))
        return
    bare = host.strip("[]")
    if _is_ip(bare):
        out.append(finding(f"{code_prefix}_ip_literal", path, f"{host!r}: IP literals are not allowed"))
        return
    labels = host.split(".")
    if host != host.lower() or len(host) > 253 or len(labels) < 2 or not all(DNS_LABEL_RE.match(l) for l in labels) \
            or labels[-1].isdigit():
        out.append(finding(f"{code_prefix}_malformed", path, f"{host!r} is not an exact lowercase DNS name"))
        return
    if host in LOCAL_HOSTS or host.endswith(".localhost") or host.endswith(".local"):
        out.append(finding(f"{code_prefix}_local", path, f"{host!r} is a local host"))
        return
    conflict = inv.host_conflict(host)
    if conflict:
        out.append(finding(f"{code_prefix}_production", path, f"{host!r} is or sits under production {conflict!r}"))


def validate_isolation(spec, inv: Inventory):
    """Findings for an isolation spec (already parsed) against a production inventory. Empty list means clean."""
    out = list(inv.findings)
    if not _keys(spec, TOP_KEYS, "$", out):
        return out
    if spec.get("schema") != ISOLATION_SCHEMA:
        out.append(finding("schema_mismatch", "$.schema", f"expected {ISOLATION_SCHEMA!r}"))
    owner = spec.get("owner")
    if not isinstance(owner, str) or not re.match(r"^[a-z][a-z0-9-]{2,63}$", owner or ""):
        out.append(finding("malformed", "$.owner", "expected a lowercase owner slug"))
    if spec.get("provisioning_state") != "unprovisioned":
        out.append(finding("provisioning_state", "$.provisioning_state",
                           "v1 accepts only 'unprovisioned'; provisioning needs a reviewed schema change and owner approval"))

    account = spec.get("account")
    if _keys(account, ACCOUNT_KEYS, "$.account", out):
        ref = account.get("ref")
        if not isinstance(ref, str) or not ID_RE.match(ref):
            out.append(finding("malformed", "$.account.ref", "expected a lowercase account reference (never an account ID)"))
        elif ref in RESERVED_ACCOUNT_REFS:
            out.append(finding("account_shared", "$.account.ref", f"{ref!r} names a product account"))
        if account.get("shared_with_production") is not False:
            out.append(finding("account_shared", "$.account.shared_with_production", "must be the literal false"))

    if spec.get("name_prefix") != NAME_PREFIX:
        out.append(finding("name_prefix", "$.name_prefix", f"v1 fixes the prefix to {NAME_PREFIX!r}"))

    zone_name = None
    zone = spec.get("zone")
    if _keys(zone, ZONE_KEYS, "$.zone", out):
        zone_name = zone.get("name")
        if isinstance(zone_name, str) and INTEL_PLACEHOLDER_RE.match(zone_name):
            pass
        else:
            before = len(out)
            check_host(zone_name, "$.zone.name", inv, out, code_prefix="zone")
            if len(out) != before:
                zone_name = None

    # Production names must not use the intelligence prefix, or the prefix stops meaning "not production".
    for name in sorted(inv.names):
        if name.startswith(NAME_PREFIX):
            out.append(finding("prefix_collision", "production", f"production name {name!r} uses {NAME_PREFIX!r}"))

    resources = {}
    seen_names = {}
    for i, res in enumerate(_list(spec, "resources", "$", out)):
        path = f"$.resources[{i}]"
        if not isinstance(res, dict):
            out.append(finding("malformed", path, "expected an object"))
            continue
        rtype = res.get("type")
        if not isinstance(rtype, str) or rtype not in RESOURCE_TYPES:
            out.append(finding("resource_type_forbidden", f"{path}.type", f"{rtype!r} is not one of {sorted(RESOURCE_TYPES)}"))
        _keys(res, D1_KEYS if rtype == "d1" else RESOURCE_KEYS, path, out)
        rid = res.get("id")
        if not isinstance(rid, str) or not ID_RE.match(rid):
            out.append(finding("malformed", f"{path}.id", "expected a lowercase id"))
            continue
        if rid in resources:
            out.append(finding("duplicate", f"{path}.id", f"resource id {rid!r} repeats"))
            continue
        resources[rid] = res
        _check_name(res.get("name"), f"{path}.name", inv, seen_names, out)
        if rtype == "d1":
            value = res.get("resource_id")
            if not isinstance(value, str) or not value:
                out.append(finding("malformed", f"{path}.resource_id", "expected a placeholder string"))
            elif not INTEL_PLACEHOLDER_RE.match(value):
                out.append(finding("resource_id_not_placeholder", f"{path}.resource_id",
                                   "an unprovisioned spec carries REPLACE_WITH_INTEL_* placeholders only"))
            elif value.lower() in inv.resource_ids:
                out.append(finding("production_resource_id", f"{path}.resource_id", "a production resource id"))
        allowed = res.get("allowed_workers")
        if not isinstance(allowed, list) or not allowed or not all(isinstance(w, str) for w in allowed):
            out.append(finding("malformed", f"{path}.allowed_workers", "expected a non-empty list of worker ids"))
        elif len(set(allowed)) != len(allowed):
            out.append(finding("duplicate", f"{path}.allowed_workers", "a worker id repeats"))
    if not resources:
        out.append(finding("missing_key", "$.resources", "at least one resource is required"))

    workers = {}
    bound = {}  # resource id -> set of worker ids that bind it
    consumers = {}  # queue resource id -> [worker ids]
    for i, wk in enumerate(_list(spec, "workers", "$", out)):
        path = f"$.workers[{i}]"
        if not _keys(wk, WORKER_KEYS, path, out):
            continue
        wid = wk.get("id")
        if not isinstance(wid, str) or not ID_RE.match(wid):
            out.append(finding("malformed", f"{path}.id", "expected a lowercase id"))
            continue
        if wid in workers:
            out.append(finding("duplicate", f"{path}.id", f"worker id {wid!r} repeats"))
            continue
        workers[wid] = wk
        _check_name(wk.get("name"), f"{path}.name", inv, seen_names, out)
        if wk.get("workers_dev") is not False:
            out.append(finding("workers_dev_enabled", f"{path}.workers_dev",
                               "must be the literal false: a workers.dev URL bypasses the zone and its Access policy"))
        for j, route in enumerate(_list(wk, "routes", path, out)):
            rpath = f"{path}.routes[{j}]"
            if not _keys(route, ROUTE_KEYS, rpath, out):
                continue
            sub, rp = route.get("subdomain"), route.get("path")
            if not isinstance(sub, str) or not SUBDOMAIN_RE.match(sub):
                out.append(finding("route_malformed", f"{rpath}.subdomain", "expected one lowercase DNS label"))
            elif zone_name and not INTEL_PLACEHOLDER_RE.match(zone_name):
                check_host(f"{sub}.{zone_name}", rpath, inv, out, code_prefix="route")
            if not isinstance(rp, str) or not ROUTE_PATH_RE.match(rp):
                out.append(finding("route_malformed", f"{rpath}.path", "expected an absolute path, '*' only at the end"))
        names_here = {}
        for j, b in enumerate(_list(wk, "bindings", path, out)):
            bpath = f"{path}.bindings[{j}]"
            if not _keys(b, BINDING_KEYS, bpath, out):
                continue
            btype, bname, target = b.get("type"), b.get("binding"), b.get("resource")
            if not isinstance(btype, str) or btype not in BINDING_TYPES:
                out.append(finding("binding_type_forbidden", f"{bpath}.type",
                                   f"{btype!r} is not in the allowlist {sorted(BINDING_TYPES)}"))
                continue
            if not isinstance(bname, str) or not BINDING_NAME_RE.match(bname):
                out.append(finding("binding_name", f"{bpath}.binding", "expected INTEL_[A-Z0-9_], 7 to 64 characters"))
            else:
                if bname in names_here:
                    out.append(finding("duplicate", f"{bpath}.binding", f"binding name {bname!r} repeats in this Worker"))
                names_here[bname] = bpath
            res = resources.get(target) if isinstance(target, str) else None
            if res is None:
                out.append(finding("unknown_resource", f"{bpath}.resource", f"{target!r} is not a declared resource"))
                continue
            if res.get("type") != BINDING_TYPES[btype]:
                out.append(finding("binding_type_mismatch", bpath,
                                   f"{btype!r} cannot bind {res.get('type')!r} resource {target!r}"))
                continue
            allowed = res.get("allowed_workers") if isinstance(res.get("allowed_workers"), list) else []
            if wid not in allowed:
                out.append(finding("binding_not_allowed", bpath, f"worker {wid!r} is not in {target!r}.allowed_workers"))
            bound.setdefault(target, set()).add(wid)
            if btype == "queue_consumer":
                consumers.setdefault(target, []).append(wid)
        for j, host in enumerate(_list(wk, "egress_hosts", path, out)):
            check_host(host, f"{path}.egress_hosts[{j}]", inv, out)
        hosts = [h for h in wk.get("egress_hosts") or [] if isinstance(h, str)] if isinstance(wk.get("egress_hosts"), list) else []
        if len(set(hosts)) != len(hosts):
            out.append(finding("duplicate", f"{path}.egress_hosts", "a host repeats"))
        secrets = _list(wk, "secrets", path, out)
        for j, name in enumerate(secrets):
            if not isinstance(name, str) or not SECRET_NAME_RE.match(name):
                out.append(finding("secret_name", f"{path}.secrets[{j}]",
                                   "expected a secret NAME matching INTEL_[A-Z0-9_]; values never appear here"))
            elif name in names_here:
                out.append(finding("duplicate", f"{path}.secrets[{j}]", f"{name!r} is also a binding name"))
        if len({s for s in secrets if isinstance(s, str)}) != len(secrets):
            out.append(finding("duplicate", f"{path}.secrets", "a secret name repeats"))
    if not workers:
        out.append(finding("missing_key", "$.workers", "at least one worker is required"))

    # Double entry: every grant on a resource is used by a binding, and every allowed worker exists.
    for rid, res in sorted(resources.items()):
        allowed = res.get("allowed_workers") if isinstance(res.get("allowed_workers"), list) else []
        for wid in allowed:
            if isinstance(wid, str) and wid not in workers:
                out.append(finding("unknown_worker", f"resource {rid}", f"allowed worker {wid!r} is not declared"))
            elif isinstance(wid, str) and wid not in bound.get(rid, set()):
                out.append(finding("grant_unused", f"resource {rid}", f"{wid!r} is allowed but declares no binding"))
    for rid, wids in sorted(consumers.items()):
        if len(wids) > 1:
            out.append(finding("queue_consumers", f"resource {rid}", f"one consumer allowed, found {sorted(wids)}"))
    return out


def _check_name(name, path, inv, seen, out):
    if not isinstance(name, str) or not RESOURCE_NAME_RE.match(name):
        out.append(finding("malformed", path, "expected a lowercase name of 1 to 63 characters"))
        return
    if not name.startswith(NAME_PREFIX):
        out.append(finding("name_prefix", path, f"{name!r} does not start with {NAME_PREFIX!r}"))
    if name in inv.names:
        out.append(finding("production_name", path, f"{name!r} is a production resource name"))
    if name in seen:
        out.append(finding("duplicate", path, f"{name!r} is also used at {seen[name]}"))
    else:
        seen[name] = path


# ---------------------------------------------------------------------------------------------------------------
# Evidence bound to a revision and a digest
# ---------------------------------------------------------------------------------------------------------------

def _git(root, *args):
    try:
        out = subprocess.run(["git", "-C", str(root), *args], capture_output=True, check=True)
        return out.stdout
    except (OSError, subprocess.CalledProcessError):
        return None


def revision_paths(root, sha):
    """List all paths in the pinned commit, independent of the index and checkout."""
    if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{40}", sha):
        return None
    names = _git(root, "ls-tree", "-rz", "--name-only", sha)
    return set(names.decode("utf-8", errors="surrogateescape").split("\0")) - {""} if names is not None else None


def file_attribution_reasons(root, sha, sources, kind):
    reasons = []
    for source in sources:
        blob = _git(root, "cat-file", "blob", f"{sha}:{source['path']}") if isinstance(sha, str) else None
        if blob is None or sha256(blob) != source["sha256"]:
            reasons.append(f"{kind} {source['path']} is not the blob in revision {sha}")
    return reasons


def attribution(root: Path, rel: str, data: bytes, source_sha=None):
    """(sha, verified, reason): whether `data` is exactly the blob at `rel` in revision `source_sha` (or HEAD)."""
    sha = source_sha
    if sha is None:
        head = _git(root, "rev-parse", "--verify", "HEAD^{commit}")
        if head is None:
            return None, False, "no git revision available"
        sha = head.decode().strip()
    if not isinstance(sha, str) or not re.match(r"^[0-9a-f]{40}$", sha):
        return sha, False, "source sha is not a full 40-character commit id"
    if _git(root, "cat-file", "-t", sha) != b"commit\n":
        return sha, False, f"{sha} is not a commit"
    blob = _git(root, "cat-file", "blob", f"{sha}:{rel}")
    if blob is None:
        return sha, False, f"{rel} is not in revision {sha}"
    if blob != data:
        return sha, False, f"{rel} differs from revision {sha}"
    return sha, True, None


def subject(path: Path, root: Path):
    """Read a spec; return (relative path, bytes, parsed or None, findings)."""
    path = Path(path)
    try:
        rel = path.resolve().relative_to(Path(root).resolve()).as_posix()
    except ValueError:
        rel = path.as_posix()
    try:
        data = path.read_bytes()
    except OSError as exc:
        return rel, b"", None, [finding("subject_unreadable", rel, str(exc))]
    try:
        return rel, data, loads_strict(data.decode("utf-8")), []
    except (UnicodeDecodeError, InputError) as exc:
        return rel, data, None, [finding("malformed", rel, str(exc))]


def build_evidence(check, root, subjects, findings, source_sha=None, tools=(), extra=None):
    """Evidence for `check` over `subjects` [(rel, bytes, parsed)], shared by every intelligence contract.

    `passed` needs no finding AND every byte the result depends on to equal its blob at one exact commit:
    - every subject (the specs);
    - every tool that produced the result (this module and `tools`), at `infrastructure/cloudflare/intelligence/<name>`;
    - every production config the inventory read (`extra["production_inventory"]["sources"]`), by digest.
    A clean result that cannot be attributed reads `inconclusive`."""
    root = Path(root)
    sha, verified, reasons = source_sha, bool(subjects), []

    def pin(rel, data, what):
        nonlocal sha, verified
        got, ok, reason = attribution(root, rel, data, sha) if data else (sha, False, f"{rel}: no {what} bytes")
        sha = got if sha is None else sha
        if not ok:
            verified = False
            reasons.append(f"{what} {reason}")

    for rel, data, _ in subjects:
        pin(rel, data, "subject")
    if not subjects:
        reasons.append("no subject")
    tool_paths = [Path(__file__).resolve(), *(Path(t).resolve() for t in tools)]
    tool_entries = [{"path": f"{INTEL_DIR}/{t.name}", "sha256": sha256(t.read_bytes())} for t in tool_paths]
    for entry, t in zip(tool_entries, tool_paths):
        pin(entry["path"], t.read_bytes(), "tool")
    inventory = (extra or {}).get("production_inventory")
    if inventory is not None:
        sources = inventory["sources"]
        names = revision_paths(root, sha)
        if names is None or _production_config_paths(names) != {source["path"] for source in sources}:
            verified = False
            reasons.append(f"production inventory path set differs from revision {sha}")
        mismatches = file_attribution_reasons(root, sha, sources, "inventory")
        if mismatches:
            verified = False
            reasons.extend(mismatches)
    result = "failed" if findings else ("passed" if verified else "inconclusive")
    report = {
        "schema": EVIDENCE_SCHEMA,
        "check": check,
        "result": result,
        "subjects": [{"path": rel, "sha256": sha256(data), "schema": parsed.get("schema") if isinstance(parsed, dict) else None}
                     for rel, data, parsed in subjects],
        "source": {"sha": sha, "attribution": "verified" if verified else "unverified",
                   "reason": "; ".join(reasons) if reasons else None},
        "tools": tool_entries,
        "findings": sorted(_unique(findings), key=lambda f: (f["path"], f["code"], f["detail"])),
    }
    if extra:
        report.update(extra)
    return report


def load_isolation(root=REPO, spec_path=DEFAULT_SPEC):
    """(subject tuple, findings, inventory) for the isolation spec: what later contracts build on."""
    rel, data, spec, findings = subject(spec_path, root)
    inv = production_inventory(root)
    findings = findings + (validate_isolation(spec, inv) if spec is not None else inv.findings)
    return (rel, data, spec), findings, inv


def evidence(spec_path=DEFAULT_SPEC, root=REPO, source_sha=None):
    subj, findings, inv = load_isolation(root, spec_path)
    return build_evidence("isolation", root, [subj], findings, source_sha,
                          extra={"production_inventory": inv.summary()})


def _unique(items):
    seen, out = set(), []
    for item in items:
        key = (item["code"], item["path"], item["detail"])
        if key not in seen:
            seen.add(key)
            out.append(item)
    return out


EXIT = {"passed": 0, "failed": 1, "inconclusive": 3}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = parser.add_subparsers(dest="command", required=True)
    val = sub.add_parser("validate", help="validate the isolation spec and print evidence JSON")
    val.add_argument("--spec", type=Path, default=DEFAULT_SPEC)
    val.add_argument("--root", type=Path, default=REPO, help="repository root holding the production wrangler configs")
    val.add_argument("--source-sha", help="the exact commit the spec bytes must match (default: HEAD)")
    val.add_argument("--out", type=Path, help="also write the evidence JSON here")
    args = parser.parse_args(argv)
    report = evidence(args.spec, args.root, args.source_sha)
    text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    sys.stdout.write(text)
    return EXIT[report["result"]]


if __name__ == "__main__":
    sys.exit(main())
