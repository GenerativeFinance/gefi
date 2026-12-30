#!/usr/bin/env python3
"""What evidence stands behind each API route, at two exact revisions? (#2315)

Offline and read only. It reads files from git objects or from a folder and writes only the reports you name. It activates
nothing, changes no register or check, and never says that a route may be used.

    python3 scripts/route_evidence_report.py --before SHA --after SHA [--json out.json] [--markdown out.md]
    python3 scripts/route_evidence_report.py --before /path/to/checkout/platform --after SHA --after-register regenerated.json

Three rules hold everywhere:

- A route is matched by definition, exact tag, declaration digest and source revision, as its own revision states them. An id
  is never rebuilt from another one, and a title or a "latest version" never decides.
- What could not be read is `unknown`. It is never counted as good evidence.
- An experiment result counts for a route only if the register says that it measured that very declaration. A passing
  reference study, another version or another producer never stands in for it.

See docs/operations/route-evidence-report.md. Stdlib only.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

SNAPSHOT, REPORT = "gefi.route-evidence-snapshot.v1", "gefi.route-evidence-report.v1"
PRODUCERS = "apps/api/src/valuation-producer.ts"
REGISTER = "docs/financial/model-evidence-register.json"
DECLARATIONS = "services/quant-engine/declarations"
MODULES = "services/quant-engine/gefi_quant"
PROTOCOLS = "evaluation/gfm_protocols"
STATEMENT = ("This report lists recorded evidence. It is not a review, an approval, an activation or a statement that a route is "
             "deployed or fit for use.")
# The issues that own each kind of gap. The report points at them and settles nothing.
FOLLOW_UP = {"dependency_closure_incomplete": 1240, "dependency_closure_not_pinned": 1240, "study_outcome_differs": 1541,
             "register_owner_unassigned": 1278, "version_owner_missing": 1278}
FOLLOW_UP_BY_EXPERIMENT = {("GF-M38", "dependency_closure_incomplete"): 2260}


class Unreadable(ValueError):
    """The producer table has a form that this reader does not know."""


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# --- Reading one revision -------------------------------------------------------------------------------------------------

class GitSource:
    """Files of one commit, read from git objects. Paths are relative to platform/."""

    def __init__(self, repo: Path, revision: str):
        self.repo = repo
        self.revision = self._git("rev-parse", "--verify", f"{revision}^{{commit}}").decode().strip()

    def _git(self, *args: str, data: bytes | None = None) -> bytes:
        done = subprocess.run(["git", "-C", str(self.repo), *args], input=data, capture_output=True)
        if done.returncode:
            raise OSError(f"git {args[0]} failed: {done.stderr.decode(errors='replace').strip()[:300]}")
        return done.stdout

    def names(self, folder: str) -> list[str]:
        out = self._git("ls-tree", "--name-only", self.revision, f"platform/{folder}/").decode()
        return sorted(line.rsplit("/", 1)[-1] for line in out.splitlines())

    def read(self, paths: list[str]) -> dict[str, bytes | None]:
        return {path: data for (_, path), data in self.read_at([(self.revision, path) for path in paths]).items()}

    def read_at(self, wanted: list[tuple[str, str]]) -> dict[tuple[str, str], bytes | None]:
        wanted = sorted(set(wanted))
        out = self._git("cat-file", "--batch", data="".join(f"{rev}:platform/{path}\n" for rev, path in wanted).encode())
        found, at = {}, 0
        for key in wanted:
            end = out.index(b"\n", at)
            head = out[at:end].split(b" ")
            if head[-1] == b"missing":
                found[key], at = None, end + 1
            else:
                size = int(head[-1])
                found[key], at = out[end + 1:end + 1 + size], end + 2 + size
        return found

    def has_commit(self, revision: str) -> bool:
        return subprocess.run(["git", "-C", str(self.repo), "cat-file", "-e", f"{revision}^{{commit}}"], capture_output=True).returncode == 0


class FolderSource(GitSource):
    """Files of a platform/ folder, for a checkout in which evidence was regenerated. Earlier commits still come from git."""

    def __init__(self, folder: Path, repo: Path):
        self.folder, self.repo, self.revision = folder, repo, None

    def names(self, folder: str) -> list[str]:
        path = self.folder / folder
        return sorted(item.name for item in path.iterdir()) if path.is_dir() else []

    def read(self, paths: list[str]) -> dict[str, bytes | None]:
        return {path: (self.folder / path).read_bytes() if (self.folder / path).is_file() else None for path in paths}


# --- The producer table (TypeScript, read without running it) ----------------------------------------------------------------

TOKEN = re.compile(r"""\s+|//[^\n]*|/\*.*?\*/|(?P<text>"(?:[^"\\\n])*")|(?P<dots>\.\.\.)|(?P<arrow>=>)|(?P<name>[A-Za-z_$][\w$]*)|(?P<sign>[{}\[\]():,.!])""", re.S)


class Table:
    """Reads the object literals of `catalogue` and `moduleHashes`. Any form it does not know raises Unreadable."""

    def __init__(self, source: str, bindings: dict[str, dict]):
        self.source, self.bindings = source, bindings
        self.constants = dict(re.findall(r'^const (\w+) = "([^"\n]*)";', source, re.M))

    def literal(self, name: str) -> tuple[list[tuple[str, object]], dict[str, list[str]]]:
        """The entries of `const <name>... = {`, in order and with repeats, and the binding files each entry uses."""
        start = re.search(rf"^const {name}\b[^=\n]*= (?=\{{)", self.source, re.M)
        if not start:
            raise Unreadable(f"{name}_not_found")
        self.at, self.used = start.end(), []
        self._next()
        self._take("{")
        entries, used = [], {}
        while self.value != "}":
            self.used = []
            if self.kind == "dots":
                self._next()
                spread = self._value()
                if not isinstance(spread, dict):
                    raise Unreadable("spread_of_unknown_value")
                entries += spread.items()
            else:
                key = self._key()
                entries.append((key, self._value()))
                used[key] = sorted(set(self.used))
            if self.value != "}":
                self._take(",")
        return entries, used

    def _next(self):
        while True:
            match = TOKEN.match(self.source, self.at)
            if not match:
                raise Unreadable(f"unknown_syntax:{self.source[self.at:self.at + 20]!r}")
            self.at = match.end()
            if match.lastgroup:
                self.kind, self.value = match.lastgroup, match[0]
                return

    def _take(self, *values: str):
        for value in values:
            if self.value != value:
                raise Unreadable(f"expected {value!r}, found {self.value!r}")
            self._next()

    def _key(self) -> str:
        if self.kind not in ("text", "name"):
            raise Unreadable(f"unknown_key:{self.value!r}")
        key = self.value.strip('"')
        self._next()
        self._take(":")
        return key

    def _value(self):
        if self.kind == "text":
            value = self.value[1:-1]
            self._next()
            return value
        if self.value == "[":
            self._next()
            items = []
            while self.value != "]":
                items.append(self._value())
                if self.value != "]":
                    self._take(",")
            self._next()
            return items
        if self.value == "{":
            self._next()
            fields = {}
            while self.value != "}":
                key = self._key()
                if key in fields:
                    raise Unreadable(f"field_repeated:{key}")
                fields[key] = self._value()
                if self.value != "}":
                    self._take(",")
            self._next()
            return fields
        if self.kind == "name" and self.value == "Object":
            # The one computed list: Object.keys(<object>).filter(name => ![<names>].includes(name))
            self._next()
            self._take(".", "keys", "(")
            keys = self._value()
            self._take(")", ".", "filter", "(")
            name = self.value
            self._next()
            self._take("=>", "!")
            without = self._value()
            self._take(".", "includes", "(", name, ")", ")")
            if not isinstance(keys, dict) or not isinstance(without, list):
                raise Unreadable("computed_list_of_unknown_value")
            return [key for key in keys if key not in without]
        if self.kind == "name":
            name = self.value
            self._next()
            if name in self.constants:
                return self.constants[name]
            if name not in self.bindings:
                raise Unreadable(f"unknown_name:{name}")
            self.used.append(self.bindings[name]["file"])
            value = self.bindings[name]["value"]
            while self.value == ".":
                self._next()
                if not isinstance(value, dict) or self.value not in value:
                    raise Unreadable(f"binding_field_missing:{name}.{self.value}")
                value = value[self.value]
                self._next()
            return value
        raise Unreadable(f"unknown_value:{self.value!r}")


def binding_files(source: str) -> dict[str, str]:
    """Imported JSON files: local name -> path relative to platform/."""
    return {name: f"apps/api/src/{file}" for name, file in re.findall(r'^import (\w+) from "\./([\w.-]+\.json)"', source, re.M)}


def routes_of(source: str, bindings: dict[str, dict]) -> tuple[list[dict], str | None]:
    """One entry per route, exactly as this revision binds it. A field that could not be read stays out and is named."""
    table = Table(source, bindings)
    try:
        entries, used = table.literal("catalogue")
        hashes = dict(table.literal("moduleHashes")[0])
    except Unreadable as error:
        return [], str(error)
    routes = []
    for route, spec in entries:
        needed = ("definitionId", "module", "tag", "declarationDigest", "dependencies", "sourceRevision")
        missing = [field for field in needed if not isinstance(spec, dict) or field not in spec]
        if missing:
            routes.append({"routeId": route, "unreadable": missing})
            continue
        # The API loads these files. A fund route always loads `debt`.
        names = ["__init__", "cash", *(["debt"] if spec.get("contract") == "fund" else []), spec["module"], *spec["dependencies"]]
        routes.append({"routeId": route, "definitionId": spec["definitionId"], "tag": spec["tag"], "module": spec["module"],
                       "entry": spec.get("entry", spec["module"]), "declarationFile": f"{spec.get('declaration', spec['tag'])}.json",
                       "declarationDigest": spec["declarationDigest"], "sourceRevision": spec["sourceRevision"],
                       "modules": {name: hashes.get(name) for name in names}, "bindingFiles": used[route], "unreadable": []})
    return routes, None


def declaration_facts(data: bytes) -> dict | None:
    """What one declaration file says of its version. None: an example or another kind of file."""
    try:
        value = json.loads(data)
    except ValueError:
        return {"sha256": sha256(data), "unreadable": True}
    if not isinstance(value, dict) or "producer" not in value:
        return None
    producer = value["producer"] if isinstance(value["producer"], dict) else {}
    pins = {item["path"].rsplit("/", 1)[-1].removesuffix(".py"): item.get("sha256")
            for item in [producer, *(producer.get("dependencies") or [])] if isinstance(item, dict) and isinstance(item.get("path"), str)}
    return {"sha256": sha256(data), "definitionId": value.get("modelDefinitionId"), "version": producer.get("version") or value.get("modelVersion"),
            "modelVersionId": producer.get("modelVersionId") or value.get("modelVersionId"), "module": producer.get("module"),
            "pins": pins, "owner": value.get("owner")}


def protocol_facts(content: bytes, files: dict[str, bytes | None]) -> dict:
    """The experiment and the producer module that one protocol names: itself, or through the file that it pins by digest.

    A closed protocol pins its plan (`cataloguePlan`). A later version pins the version that it supersedes and changes only what it says.
    """
    value, first, seen = json.loads(content), None, set()
    while isinstance(value, dict):
        first = first or value
        pin = value.get("cataloguePlan") or (value.get("catalogueRevision") or {}).get("supersedes")
        if value.get("engine") or not isinstance(pin, dict) or pin.get("sha256") in seen:
            return {"experimentId": first.get("experimentId"), "engine": value.get("engine")}
        seen.add(pin.get("sha256"))
        pinned = files.get(pin.get("path", ""))
        value = json.loads(pinned) if pinned and sha256(pinned) == pin.get("sha256") else None
    return {"experimentId": (first or {}).get("experimentId"), "engine": None}


def snapshot(source: GitSource, label: str, register: Path | None = None) -> dict:
    """Everything the report needs of one revision. Every file comes from that revision, unless `register` replaces one."""
    producer = source.read([PRODUCERS])[PRODUCERS]
    text = producer.decode() if producer is not None else ""
    files = binding_files(text)
    data = source.read([*files.values(), REGISTER])
    bindings = {name: {"file": file.rsplit("/", 1)[-1], "value": json.loads(data[file])} for name, file in files.items() if data[file]}
    routes, problem = routes_of(text, bindings) if producer is not None else ([], "producer_table_missing")

    names = [name for name in source.names(DECLARATIONS) if name.endswith(".json")]
    declarations = {}
    for path, content in source.read([f"{DECLARATIONS}/{name}" for name in names]).items():
        facts = declaration_facts(content or b"")
        if facts:
            declarations[path.rsplit("/", 1)[-1]] = facts
    accountability = {}
    companions = [f"{DECLARATIONS}/accountability/{name}" for name in source.names(f"{DECLARATIONS}/accountability") if name != "pending.json"]
    for path, content in source.read(companions).items():
        record = json.loads(content or b"{}")
        accountability[path.rsplit("/", 1)[-1].removesuffix(".json")] = {key: record.get(key) for key in ("declarationSha256", "owner")}
    names = [f"{PROTOCOLS}{folder}/{name}" for folder in ("", "/plans") for name in source.names(PROTOCOLS + folder) if name.endswith(".json")]
    files = source.read(names)
    # Several files can name one experiment, so the digest is the key.
    protocols = {sha256(content): protocol_facts(content, files) for path, content in files.items() if content}

    readable = [route for route in routes if not route["unreadable"]]
    modules = {name for route in readable for name in route["modules"]}
    current = source.read([f"{MODULES}/{name}.py" for name in sorted(modules)])
    commits = {route["sourceRevision"] for route in readable}
    known = {commit for commit in commits if re.fullmatch(r"[0-9a-f]{40}", commit) and source.has_commit(commit)}
    wanted = [(route["sourceRevision"], path) for route in readable if route["sourceRevision"] in known
              for path in (f"{DECLARATIONS}/{route['declarationFile']}", f"{MODULES}/{route['module']}.py")]
    earlier = source.read_at(wanted) if wanted else {}
    at_source = {}
    for revision, path in wanted:
        content = earlier[revision, path]
        at_source.setdefault(revision, {})[path] = None if content is None else sha256(content)

    stored = register.read_bytes() if register else data[REGISTER]
    return {"schema": SNAPSHOT, "label": label, "revision": source.revision, "routes": routes, "producerProblem": problem,
            "bindingFiles": sorted(item["file"] for item in bindings.values()), "declarations": declarations, "accountability": accountability,
            "protocols": protocols, "modules": {name: (None if current[f"{MODULES}/{name}.py"] is None else sha256(current[f"{MODULES}/{name}.py"]))
                                                for name in sorted(modules)},
            "atSource": at_source, "registerEvidence": "missing" if stored is None else "regenerated" if register else "stored",
            "registerSha256": None if stored is None else sha256(stored),
            "register": None if stored is None else [
                {key: model.get(key) for key in ("definitionId", "experimentId", "experiment", "referenceStudies", "declaredVersions",
                                                 "registeredStudies", "disagreements", "routedApiVersions", "issue", "owner")}
                for model in json.loads(stored)["models"]]}


# --- One revision ------------------------------------------------------------------------------------------------------------

def reason(code: str, **detail) -> dict:
    return {"code": code, **detail}


def resolve(route: dict, snap: dict) -> tuple[str | None, list[dict]]:
    """The declaration file that a route is bound to, by digest, and every way in which the binding does not hold."""
    declarations, digest, found = snap["declarations"], route["declarationDigest"], []
    same_digest = sorted(file for file, item in declarations.items() if item["sha256"] == digest)
    named = declarations.get(route["declarationFile"])
    if route["declarationFile"] in same_digest:
        file = route["declarationFile"]
    elif same_digest:
        # The digest is real but belongs to another file: two bindings were mixed up.
        found.append(reason("digest_belongs_to_other_declaration", expectedFile=route["declarationFile"], files=same_digest))
        return None, found
    elif named:
        found.append(reason("declaration_digest_differs", file=route["declarationFile"], bound=digest, actual=named["sha256"]))
        return None, found
    else:
        found.append(reason("declaration_missing", file=route["declarationFile"], bound=digest))
        return None, found
    facts = declarations[file]
    for code, bound, actual in (("definition_differs", route["definitionId"], facts.get("definitionId")),
                                ("tag_differs", route["tag"], facts.get("version")),
                                ("version_id_differs", route["routeId"], facts.get("modelVersionId")),
                                ("module_differs", f"gefi_quant.{route['module']}", facts.get("module"))):
        if bound != actual:
            found.append(reason(code, bound=bound, declared=actual))
    return file, found


def source_reasons(route: dict, snap: dict) -> tuple[list[dict], list[dict], list[dict]]:
    """Whether the files the route pins are the files of this revision, and those of the source revision it names."""
    wrong, then_wrong, unknown = [], [], []
    for name, pinned in sorted(route["modules"].items()):
        actual = snap["modules"].get(name)
        if pinned is None:
            wrong.append(reason("module_not_pinned", module=name))
        elif actual is None:
            wrong.append(reason("module_missing", module=name))
        elif actual != pinned:
            wrong.append(reason("module_digest_differs", module=name, bound=pinned, actual=actual))
    then = snap["atSource"].get(route["sourceRevision"])
    if then is None:
        unknown.append(reason("source_revision_not_available", sourceRevision=route["sourceRevision"]))
        return wrong, then_wrong, unknown
    for path, pinned in ((f"{DECLARATIONS}/{route['declarationFile']}", route["declarationDigest"]),
                         (f"{MODULES}/{route['module']}.py", route["modules"][route["module"]])):
        if path not in then:
            unknown.append(reason("source_file_not_read", path=path))
        elif then[path] is None:
            then_wrong.append(reason("source_revision_lacks_file", path=path, sourceRevision=route["sourceRevision"]))
        elif then[path] != pinned:
            then_wrong.append(reason("source_revision_has_other_bytes", path=path, bound=pinned, atSource=then[path]))
    return wrong, then_wrong, unknown


def route_row(route: dict, snap: dict) -> dict:
    if route["unreadable"]:
        return {"routeId": route["routeId"], "kind": "route", "resolution": "unknown", "reasons": [reason("route_unreadable", fields=route["unreadable"])],
                "missing": ["route_unreadable"]}
    file, wrong = resolve(route, snap)
    module_wrong, source_wrong, unknown = source_reasons(route, snap)
    wrong += module_wrong
    facts = snap["declarations"].get(file) if file else None
    notes = []
    shared = sorted(name for name, item in snap["declarations"].items() if item.get("version") == route["tag"] and name != file)
    if file and shared:
        notes.append(reason("tag_shared_with_other_declarations", files=shared))  # The digest decided, so this is not a fault.

    missing: list[str] = []
    rows = [row for row in snap["register"] or [] if row["definitionId"] == route["definitionId"]]
    row = rows[0] if len(rows) == 1 else None
    if snap["register"] is None:
        unknown.append(reason("register_not_available"))
    elif len(rows) > 1:
        wrong.append(reason("register_definition_repeated", count=len(rows)))
    elif row is None:
        wrong.append(reason("register_definition_missing", definitionId=route["definitionId"]))
    entry = None
    if row:
        if route["routeId"] not in row["routedApiVersions"]:
            wrong.append(reason("register_route_missing", listed=row["routedApiVersions"]))
        entries = [item for item in row["declaredVersions"] if item["sha256"] == route["declarationDigest"] and item["file"] == route["declarationFile"]]
        entry = entries[0] if len(entries) == 1 else None
        if entry is None:
            wrong.append(reason("register_declaration_missing", file=route["declarationFile"], bound=route["declarationDigest"]))

    # Reproducibility: the stored closure state, and which loaded files the declaration does not name.
    closure = entry["importClosure"] if entry else "unknown"
    if closure != "complete":
        missing.append(f"dependency_closure_{closure}")
    undeclared = sorted(set(route["modules"]) - set(facts["pins"])) if facts else None

    # The experiment, for this exact declaration only.
    recorded = row["experiment"] if row else None
    relation = entry["relation"] if entry else "unknown"
    if recorded and relation == "admitted_version":
        protocol = snap["protocols"].get(recorded["protocolSha256"])
        if protocol is None or protocol["experimentId"] != row["experimentId"]:
            wrong.append(reason("experiment_protocol_missing", experimentId=row["experimentId"], recorded=recorded["protocolSha256"]))
        elif protocol["engine"] is None:
            unknown.append(reason("experiment_protocol_engine_unknown", experimentId=row["experimentId"]))
        elif protocol["engine"] != f"gefi_quant.{route['module']}":
            wrong.append(reason("experiment_protocol_engine_differs", protocol=protocol["engine"], bound=f"gefi_quant.{route['module']}"))
    # The result stands only on a binding that holds. A wrong source revision is reported beside it: the bytes were still measured.
    own = recorded["status"] if recorded and relation == "admitted_version" and file and not wrong else None
    if own is None:
        missing.append("experiment_unknown" if row is None or entry is None or wrong else
                       "experiment_none" if recorded is None else "experiment_measured_another_version")
        if recorded and recorded["status"] != "passed":
            missing.append(f"definition_experiment_{recorded['status']}")
    elif own != "passed":
        missing.append(f"experiment_{own}")
    if own and recorded["replay"] != "exact_reproduction":
        missing.append("experiment_not_reproduced_exactly")

    wrong += source_wrong
    disagreements = [{key: item[key] for key in ("studyId", "studyExperimentId", "studyProtocolSha256", "studyStatus", "experimentStatus", "direction")}
                     for item in (row["disagreements"] if row else [])]
    if disagreements:
        missing.append("study_outcome_differs")
    if row and any(study["discovery"] == "results_unread" for study in row["registeredStudies"]):
        missing.append("study_results_unread")

    companion = snap["accountability"].get(route["tag"])
    owner = facts.get("owner") if facts else None
    if owner is None and companion and companion["declarationSha256"] == route["declarationDigest"]:
        owner = companion["owner"]
    if row is None or row["owner"] in (None, "unassigned"):
        missing.append("register_owner_unassigned")
    if owner is None:
        missing.append("version_owner_missing")
    # No file in the repository records these two, so nothing here can answer them.
    missing += ["independent_review_unknown", "deployment_unknown"]

    return {
        "routeId": route["routeId"], "kind": "route", "definitionId": route["definitionId"], "experimentId": row["experimentId"] if row else None,
        "tag": route["tag"], "issue": row["issue"] if row else None,
        "resolution": "mismatch" if wrong else "unknown" if unknown else "exact",
        "reasons": wrong + unknown, "notes": notes,
        "routing": {"declaration": route["declarationFile"], "declarationSha256": route["declarationDigest"], "sourceRevision": route["sourceRevision"],
                    "module": route["module"], "entry": route["entry"], "bindingFiles": route["bindingFiles"], "modules": route["modules"]},
        "reproducibility": {"dependencyClosure": closure, "loadedButNotDeclared": undeclared},
        "experiment": {"relation": relation, "result": own, "protocolVersion": recorded["protocolVersion"] if recorded else None,
                       "protocolSha256": recorded["protocolSha256"] if recorded else None, "attempts": recorded["attemptStatuses"] if recorded else [],
                       "replay": recorded["replay"] if own else None, "definitionResult": recorded["status"] if recorded else None},
        # Arithmetic checks of the definition. They never change `experiment` or `missing`.
        "referenceStudies": row["referenceStudies"] if row else [],
        "studies": [{"studyId": study["studyId"], "protocolSha256": study["protocolSha256"], "outcome": study["outcome"]} for study in row["registeredStudies"]] if row else [],
        "disagreements": disagreements,
        "owner": {"register": row["owner"] if row else None, "version": owner},
        "independentReview": "unknown", "deployment": "unknown",
        "missing": sorted(set(missing)),
        "followUp": sorted({number for code in missing
                            for number in [FOLLOW_UP_BY_EXPERIMENT.get((row["experimentId"] if row else None, code), FOLLOW_UP.get(code))] if number}),
    }


def revision_report(snap: dict) -> dict:
    """One row per route, then the rows that no single route explains. Depends on the content only, never on its order."""
    by_id: dict[str, list[dict]] = {}
    for route in snap["routes"]:
        by_id.setdefault(route["routeId"], []).append(route)
    rows, others = [], []
    for route_id, found in sorted(by_id.items()):
        if len(found) == 1:
            rows.append(route_row(found[0], snap))
        else:
            others.append({"routeId": route_id, "kind": "ambiguous", "reasons": [reason("route_bound_more_than_once", count=len(found),
                           digests=sorted(str(route.get("declarationDigest")) for route in found))]})
    for row in snap["register"] or []:
        for route_id in row["routedApiVersions"]:
            if route_id not in by_id:
                others.append({"routeId": route_id, "kind": "orphan", "definitionId": row["definitionId"],
                               "reasons": [reason("register_route_without_producer")]})
    used = {file for route in snap["routes"] for file in route.get("bindingFiles", [])}
    others += [{"routeId": None, "kind": "orphan", "file": file, "reasons": [reason("binding_file_without_route")]}
               for file in snap["bindingFiles"] if file not in used]
    if snap["producerProblem"]:
        others.append({"routeId": None, "kind": "unknown", "reasons": [reason("producer_table_unreadable", detail=snap["producerProblem"])]})
    routed = {row["definitionId"] for row in rows if "definitionId" in row}
    # Evidence without a route, so that a failed experiment does not vanish from the report. No route may borrow these.
    unrouted = [{"definitionId": row["definitionId"], "experimentId": row["experimentId"], "result": row["experiment"]["status"],
                 "measured": sorted(item["version"] for item in row["declaredVersions"] if item["relation"] == "admitted_version"),
                 "referenceStudies": sorted(study["status"] for study in row["referenceStudies"])}
                for row in snap["register"] or [] if row["experiment"] and row["definitionId"] not in routed]
    return {"label": snap["label"], "revision": snap["revision"], "registerEvidence": snap["registerEvidence"], "registerSha256": snap["registerSha256"],
            "routes": rows, "other": sorted(others, key=lambda item: json.dumps(item, sort_keys=True)),
            "routedWithDisagreement": sorted({row["definitionId"]: row["experimentId"] for row in rows if row.get("disagreements")}.items(), key=lambda x: x[1] or ""),
            "unroutedExperiments": sorted(unrouted, key=lambda item: item["experimentId"] or "")}


# --- Two revisions -----------------------------------------------------------------------------------------------------------

def bound(row: dict) -> dict:
    routing = row.get("routing", {})
    return {"definitionId": row.get("definitionId"), "tag": row.get("tag"), **{key: value for key, value in routing.items() if key != "modules"},
            **{f"modules.{name}": digest for name, digest in routing.get("modules", {}).items()}}


def gaps(row: dict) -> set[str]:
    return set(row["missing"]) | {f"route:{item['code']}" for item in row["reasons"]}


def compare(before: dict, after: dict) -> dict:
    old, new = ({row["routeId"]: row for row in report["routes"]} for report in (before, after))
    changed, evidence = [], []
    for route in sorted(old.keys() & new.keys()):
        was, now = bound(old[route]), bound(new[route])
        fields = [{"field": key, "before": was.get(key), "after": now.get(key)} for key in sorted(was.keys() | now.keys()) if was.get(key) != now.get(key)]
        if fields:
            changed.append({"routeId": route, "fields": fields})
        worse, better = gaps(new[route]) - gaps(old[route]), gaps(old[route]) - gaps(new[route])
        if worse or better:
            evidence.append({"routeId": route, "kind": "regression" if worse else "improvement", "newGaps": sorted(worse), "closedGaps": sorted(better)})
    # Why a definition is in only one of the two lists of routed definitions with a study disagreement.
    drift = []
    lists = [dict(report["routedWithDisagreement"]) for report in (before, after)]
    for definition in sorted(lists[0].keys() ^ lists[1].keys(), key=lambda item: lists[0].get(item) or lists[1].get(item) or ""):
        states = [{"routed": any(row.get("definitionId") == definition for row in report["routes"])} for report in (before, after)]
        drift.append({"definitionId": definition, "experimentId": lists[0].get(definition) or lists[1].get(definition),
                      "change": "entered" if definition in lists[1] else "left",
                      "because": "routing_changed" if states[0] != states[1] else "disagreement_changed"})
    return {"added": sorted(new.keys() - old.keys()), "removed": sorted(old.keys() - new.keys()), "changed": changed, "evidence": evidence,
            "disagreementDrift": drift}


def build(before: dict, after: dict) -> dict:
    reports = [revision_report(before), revision_report(after)]
    return {"schema": REPORT, "statement": STATEMENT, "before": reports[0], "after": reports[1], "changes": compare(*reports)}


# --- Markdown ----------------------------------------------------------------------------------------------------------------

def markdown(report: dict, github: str) -> str:
    def commit(sha):
        return f"[`{sha[:10]}`](https://github.com/{github}/commit/{sha})" if sha else "a folder, no commit"

    def issues(numbers):
        return ", ".join(f"[#{n}](https://github.com/{github}/issues/{n})" for n in numbers) or "none"

    def codes(items):
        return ", ".join(f"`{item}`" for item in items) or "none"

    changes, lines = report["changes"], ["# Evidence behind each API route", "", report["statement"], ""]
    lines += ["| | Before | After |", "|---|---|---|"]
    both = [report["before"], report["after"]]
    for title, value in (("Revision", lambda r: commit(r["revision"])), ("Register", lambda r: r["registerEvidence"]),
                         ("Routes", lambda r: len(r["routes"])),
                         ("Routes that match exactly", lambda r: sum(row["resolution"] == "exact" for row in r["routes"])),
                         ("Orphan, ambiguous or unreadable entries", lambda r: len(r["other"])),
                         ("Routed definitions with a study that disagrees", lambda r: ", ".join(str(item[1]) for item in r["routedWithDisagreement"]) or "none")):
        lines.append(f"| {title} | {value(both[0])} | {value(both[1])} |")
    rows = report["after"]["routes"]
    shared = set.intersection(*(set(row["missing"]) for row in rows)) if rows else set()  # Said once, not in every line.
    lines += ["", "## Changes", ""]
    for title, key in (("Added", "added"), ("Removed", "removed")):
        lines += [f"**{title}:** {codes(changes[key])}", ""]
    for item in changes["changed"]:
        lines.append(f"- `{item['routeId']}` is bound differently: " + "; ".join(f"{f['field']} {json.dumps(f['before'])} → {json.dumps(f['after'])}" for f in item["fields"]))
    for item in changes["evidence"]:
        lines.append(f"- `{item['routeId']}` {item['kind']}: new gaps {codes(item['newGaps'])}; closed gaps {codes(item['closedGaps'])}")
    if not changes["changed"] and not changes["evidence"]:
        lines.append("No route that is in both revisions changed its binding or its evidence.")
    if changes["disagreementDrift"]:
        lines += ["", "The list of routed definitions with a disagreeing study changed:", ""]
        lines += [f"- {item['experimentId']} {item['change']} because the {item['because'].replace('_changed', '')} changed" for item in changes["disagreementDrift"]]
    lines += ["", "## Routes after", "", f"Missing for every route: {codes(sorted(shared))}. The table leaves these out.", "", "| Route | Model | Match | Experiment for this version | Dependencies | Missing | Follow-up | Source |", "|---|---|---|---|---|---|---|---|"]
    for row in rows:
        if "routing" not in row:
            lines.append(f"| `{row['routeId']}` | unknown | {row['resolution']} | unknown | unknown | {codes(sorted(set(row['missing']) - shared))} | none | unknown |")
            continue
        match = row["resolution"] + (": " + codes(sorted({item["code"] for item in row["reasons"]})) if row["reasons"] else "")
        lines.append(f"| `{row['routeId']}` | {row['experimentId'] or row['definitionId']} | {match} | {row['experiment']['result'] or 'none'} | "
                     f"{row['reproducibility']['dependencyClosure']} | {codes(sorted(set(row['missing']) - shared))} | {issues(row['followUp'])} | {commit(row['routing']['sourceRevision'])} |")
    for name, side in (("before", both[0]), ("after", both[1])):
        if side["other"]:
            lines += ["", f"## Orphan, ambiguous or unreadable entries {name}", ""]
            lines += [f"- {item['kind']}: `{item['routeId'] or item.get('file') or 'producer table'}`: {codes(sorted({r['code'] for r in item['reasons']}))}" for item in side["other"]]
    not_passed = [item for item in both[1]["unroutedExperiments"] if item["result"] != "passed"]
    if not_passed:
        lines += ["", "## Experiments that did not pass and have no route", ""]
        lines += [f"- {item['experimentId']}: {item['result']}, measured on {codes(item['measured'])}" for item in not_passed]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[2], help="the clone to read git objects from")
    for side in ("before", "after"):
        parser.add_argument(f"--{side}", required=True, help="a commit, a platform/ folder, or a saved snapshot (.json)")
        parser.add_argument(f"--{side}-register", type=Path, help="a regenerated register to read in place of the stored one")
        parser.add_argument(f"--save-{side}", type=Path, help="write what was read, for a later run")
    parser.add_argument("--json", type=Path)
    parser.add_argument("--markdown", type=Path)
    parser.add_argument("--github", default="GenerativeFinance/gefi", help="owner/name for links; nothing is requested from it")
    args = parser.parse_args(argv)
    snaps = []
    try:
        for side in ("before", "after"):
            name, register = getattr(args, side), getattr(args, f"{side}_register")
            if name.endswith(".json"):
                if register:
                    parser.error(f"--{side}-register cannot change a saved snapshot")
                snap = json.loads(Path(name).read_text())
                if snap.get("schema") != SNAPSHOT:
                    raise ValueError(f"{name} is not a {SNAPSHOT} file")
            else:
                source = FolderSource(Path(name), args.repo) if Path(name).is_dir() else GitSource(args.repo, name)
                snap = snapshot(source, side, register)
            snaps.append(snap)
            if save := getattr(args, f"save_{side}"):
                save.write_text(json.dumps(snap, indent=1, sort_keys=True) + "\n")
    except (OSError, ValueError, KeyError) as error:
        print(f"route_evidence_unreadable: {error}", file=sys.stderr)
        return 2
    report = build(*snaps)
    if args.json:
        args.json.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    text = markdown(report, args.github)
    if args.markdown:
        args.markdown.write_text(text)
    else:
        print(text, end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
