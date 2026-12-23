"""INT-06.02 (#1631): dependency, call, route, schema and ownership edges.

The expected edge sets below are written by hand from the fixture. Comparisons are exact: an edge the
resolver produces that is not listed here fails the test, so no edge can be invented without notice.
"""
from __future__ import annotations

import json
import os
import tempfile
import unittest

from intelligence.repo_index import graph as G
from intelligence.repo_index import routes as R
from intelligence.repo_index.fixture_repo import make_repo

ROUTES_TS = """import { Hono } from "hono";
import { Account, type Id } from "@x/schemas/domain/accounts";
import { helper } from "./util.js";
import { missing } from "./nope";
import { ghost } from "@x/schemas/hidden";
import left from "left-pad";
import { alias } from "@/lib/alias";
import { readFileSync } from "node:fs";

const base = "/v1/accounts";
export function register(app: Hono) {
  app.get(base, c => c.json(Account.parse(helper(1))));
  app.post(`${base}/:id`, c => c.json(missing()));
  app.get(dynamicPath(), c => c.json({}));
}
const cache = new Map(); cache.get("/not-a-route");
export const later = () => import(name);
"""

FILES = {
    "package.json": json.dumps({"name": "root", "private": True, "devDependencies": {"typescript": "5"}}),
    "apps/api/package.json": json.dumps({"name": "@x/api", "dependencies": {"hono": "4", "@x/schemas": "workspace:*"}}),
    "apps/api/tsconfig.json": '// comments and trailing commas are allowed\n{"compilerOptions": {"paths": {"@/*": ["./src/*"],},},}\n',
    "apps/api/src/routes.ts": ROUTES_TS,
    "apps/api/src/util.ts": "export function helper(n: number) {\n  return n;\n}\n",
    "apps/api/src/lib/alias.ts": "export const alias = 1;\n",
    "packages/schemas/package.json": json.dumps({"name": "@x/schemas", "dependencies": {"zod": "4"},
                                                 "exports": {".": "./src/index.ts", "./domain/*": "./src/domain/*.ts"}}),
    "packages/schemas/src/index.ts": 'export * from "./domain/accounts";\n',
    "packages/schemas/src/domain/accounts.ts": 'import { z } from "zod";\nexport const Account = z.object({});\nexport type Id = string;\n',
    "py/pkg/__init__.py": "from .core import run\n",
    "py/pkg/core.py": "import json\nfrom collections import Counter\n\n\ndef run():\n    return 1\n",
    "py/app.py": ("from pkg import run\nfrom pkg import core\nimport numpy\nfrom pkg.core import Counter\n\n\n"
                  "def main():\n    run()\n    core.run()\n    Counter()\n    numpy.zeros(1)\n\n\n"
                  "def other():\n    from collections import OrderedDict as run\n    run()\n"),
    "rs/Cargo.toml": '[package]\nname = "demo"\n\n[dependencies]\nserde = "1"\nlocal = { path = "../local" }\n',
    "rs/src/lib.rs": "mod a;\nmod gone;\npub use crate::a::b::Thing;\nuse serde::Serialize;\nuse local::x;\nuse mystery::y;\n",
    "rs/src/a.rs": "pub mod b;\n",
    "rs/src/a/b.rs": "use super::*;\npub struct Thing;\n",
    "db/0001_init.sql": ("CREATE TABLE orgs (id int PRIMARY KEY);\n"
                         "CREATE TABLE users (id int, org int REFERENCES orgs(id));\n"
                         "ALTER TABLE users ADD CONSTRAINT fk_team FOREIGN KEY (org) REFERENCES teams(id);\n"),
}

API = "apps/api/src/"


def edge_rows(graph, kinds):
    return sorted((e["from"], e["line"], e["kind"], e["specifier"], e["status"], e.get("to") or e.get("reason"))
                  for e in graph["edges"] if e["kind"] in kinds)


class KnownGraph(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.repo = os.path.join(cls.tmp.name, "repo")
        cls.c1, cls.c2 = make_repo(cls.repo, [FILES, {".github/CODEOWNERS": "* @example/all\n/apps/ @example/api\n*.sql @example/db\n"}])
        cls.graph = G.build_graph(cls.repo, cls.c1)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_typescript_import_edges(self):
        rows = edge_rows(self.graph, {"import", "dynamic-import", "reexport", "require"})
        self.assertEqual([r for r in rows if r[0].endswith(".ts")], sorted([
            (API + "routes.ts", 1, "import", "hono", "external", None),
            (API + "routes.ts", 2, "import", "@x/schemas/domain/accounts", "resolved", "packages/schemas/src/domain/accounts.ts"),
            (API + "routes.ts", 3, "import", "./util.js", "resolved", API + "util.ts"),
            (API + "routes.ts", 4, "import", "./nope", "unresolved", "relative_target_missing"),
            (API + "routes.ts", 5, "import", "@x/schemas/hidden", "unresolved", "not_exported_by_package"),
            (API + "routes.ts", 6, "import", "left-pad", "unresolved", "undeclared_package"),
            (API + "routes.ts", 7, "import", "@/lib/alias", "resolved", API + "lib/alias.ts"),
            (API + "routes.ts", 8, "import", "node:fs", "external", None),
            (API + "routes.ts", 17, "dynamic-import", None, "unresolved", "non_literal_specifier"),
            ("packages/schemas/src/domain/accounts.ts", 1, "import", "zod", "external", None),
            ("packages/schemas/src/index.ts", 1, "reexport", "./domain/accounts", "resolved", "packages/schemas/src/domain/accounts.ts"),
        ]))
        via = {e["line"]: e.get("via") for e in self.graph["edges"] if e["from"] == API + "routes.ts" and e["kind"] == "import"}
        self.assertEqual(via[2], "workspace-package:packages/schemas/package.json")
        self.assertEqual(via[7], "tsconfig-paths:apps/api/tsconfig.json")

    def test_python_import_edges(self):
        self.assertEqual([r for r in edge_rows(self.graph, {"import"}) if r[0].endswith(".py")], sorted([
            ("py/app.py", 1, "import", "pkg", "resolved", "py/pkg/__init__.py"),
            ("py/app.py", 2, "import", "pkg.core", "resolved", "py/pkg/core.py"),
            ("py/app.py", 3, "import", "numpy", "unresolved", "module_not_found_in_repo"),
            ("py/app.py", 4, "import", "pkg.core", "resolved", "py/pkg/core.py"),
            ("py/app.py", 15, "import", "collections", "external", None),
            ("py/pkg/__init__.py", 1, "import", ".core", "resolved", "py/pkg/core.py"),
            ("py/pkg/core.py", 1, "import", "json", "external", None),
            ("py/pkg/core.py", 2, "import", "collections", "external", None),
        ]))

    def test_rust_module_edges(self):
        self.assertEqual(edge_rows(self.graph, {"mod", "use"}), sorted([
            ("rs/src/lib.rs", 1, "mod", "a", "resolved", "rs/src/a.rs"),
            ("rs/src/lib.rs", 2, "mod", "gone", "unresolved", "module_file_missing"),
            ("rs/src/lib.rs", 3, "use", "crate::a::b::Thing", "resolved", "rs/src/a/b.rs"),
            ("rs/src/lib.rs", 4, "use", "serde::Serialize", "external", None),
            ("rs/src/lib.rs", 5, "use", "local::x", "unresolved", "path_dependency_missing"),
            ("rs/src/lib.rs", 6, "use", "mystery::y", "unresolved", "unknown_crate_or_module"),
            ("rs/src/a.rs", 1, "mod", "b", "resolved", "rs/src/a/b.rs"),
            ("rs/src/a/b.rs", 1, "use", "super::*", "resolved", "rs/src/a.rs"),
        ]))

    def test_schema_foreign_keys(self):
        self.assertEqual(edge_rows(self.graph, {"foreign-key"}), [
            ("db/0001_init.sql", 2, "foreign-key", "orgs", "resolved", "db/0001_init.sql"),
            ("db/0001_init.sql", 3, "foreign-key", "teams", "unresolved", "table_not_defined_in_directory"),
        ])

    def test_call_edges_only_for_imported_and_defined_names(self):
        rows = sorted((e["from"], tuple(e["lines"]), e["names"][0]["imported"], e["status"],
                       e.get("toSymbol") or e.get("reason") or e.get("via"), e["caller"])
                      for e in self.graph["edges"] if e["kind"] == "call")
        register, main, other = API + "routes.ts#register@function", "py/app.py#main@function", "py/app.py#other@function"
        self.assertEqual(rows, sorted([
            (API + "routes.ts", (12,), "Account", "resolved", "packages/schemas/src/domain/accounts.ts#Account@constant", register),
            (API + "routes.ts", (12,), "helper", "resolved", API + "util.ts#helper@function", register),
            (API + "routes.ts", (13,), "missing", "unresolved", "import_unresolved", register),
            ("packages/schemas/src/domain/accounts.ts", (2,), "z", "external", "declared-dependency", "packages/schemas/src/domain/accounts.ts#Account@constant"),
            # `run` reaches core.run through the package __init__ re-import.
            ("py/app.py", (8,), "run", "resolved", "py/pkg/core.py#run@function", main),
            ("py/app.py", (9,), "run", "resolved", "py/pkg/core.py#run@function", main),
            ("py/app.py", (10,), "Counter", "unresolved", "reexported_from_external", main),
            ("py/app.py", (11,), "zeros", "unresolved", "import_unresolved", main),
            # Inside other(), `run` is bound by the local import, not the module-level function.
            ("py/app.py", (16,), "OrderedDict", "external", "python-stdlib", other),
        ]))

    def test_unresolved_edges_never_carry_a_target(self):
        for e in self.graph["edges"]:
            if e["status"] != "resolved":
                self.assertNotIn("to", e, e)
                self.assertNotIn("toSymbol", e, e)
            if e["status"] == "unresolved":
                self.assertTrue(e["reason"], e)
            else:
                self.assertTrue(e["via"], e)

    def test_attribution_and_determinism(self):
        self.assertEqual(self.graph["commit"], self.c1)
        self.assertEqual(G.build_graph(self.repo, self.c1)["digest"], self.graph["digest"])
        self.assertEqual(self.graph["ownership"]["status"], "no_codeowners_file")

    def test_ownership_edges_follow_codeowners_last_match(self):
        graph = G.build_graph(self.repo, self.c2)
        owners = {o["path"]: (o["owners"], o["line"]) for o in graph["ownership"]["edges"]}
        self.assertEqual(graph["ownership"]["file"], ".github/CODEOWNERS")
        self.assertEqual(owners[API + "routes.ts"], (["@example/api"], 2))
        self.assertEqual(owners["db/0001_init.sql"], (["@example/db"], 3))
        self.assertEqual(owners["py/app.py"], (["@example/all"], 1))

    def test_routes_and_contracts(self):
        result = R.build_routes(self.repo, self.c1, graph=self.graph)
        rows = [(r["file"], r["line"], r["method"], r["path"], r["pathStatus"], [c["imported"] for c in r["contracts"]])
                for r in result["routes"]]
        self.assertEqual(rows, [
            (API + "routes.ts", 12, "GET", "/v1/accounts", "constant", []),
            (API + "routes.ts", 13, "POST", "/v1/accounts/:id", "template", []),
            (API + "routes.ts", 14, "GET", None, "unresolved", []),
        ])
        self.assertEqual(result["routes"][2]["pathExpression"], "dynamicPath()")
        with_contracts = R.build_routes(self.repo, self.c1, graph=self.graph, contract_modules=("@x/schemas",))
        [contract] = with_contracts["routes"][0]["contracts"]
        self.assertEqual((contract["imported"], contract["status"], contract["to"]),
                         ("Account", "resolved", "packages/schemas/src/domain/accounts.ts"))
        self.assertEqual(result["graph"], self.graph["digest"])

    def test_routes_do_not_relabel_a_graph_from_another_commit(self):
        with self.assertRaisesRegex(ValueError, "graph is not bound"):
            R.build_routes(self.repo, self.c2, graph=self.graph)


class MissingImport(unittest.TestCase):
    def test_deleting_a_target_turns_its_edges_unresolved(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, "repo")
            c1, c2 = make_repo(repo, [
                {"a.ts": 'import { f } from "./b";\nexport const x = f();\n', "b.ts": "export function f() {\n  return 1;\n}\n"},
                {"b.ts": None},
            ])
            before = {(e["kind"], e["status"]) for e in G.build_graph(repo, c1)["edges"]}
            after = G.build_graph(repo, c2)["edges"]
            self.assertEqual(before, {("import", "resolved"), ("call", "resolved")})
            self.assertEqual(sorted((e["kind"], e["status"], e.get("reason")) for e in after),
                             [("call", "unresolved", "import_unresolved"), ("import", "unresolved", "relative_target_missing")])


class ThisRepository(unittest.TestCase):
    """The graph of this package at HEAD: graph.py's call to build_index resolves to the definition an independent
    text search finds in index.py."""

    def test_own_package_edges(self):
        import subprocess
        here = os.path.dirname(os.path.abspath(__file__))
        top = subprocess.run(["git", "-C", here, "rev-parse", "--show-toplevel"], capture_output=True, text=True,
                             check=True).stdout.strip()
        head = subprocess.run(["git", "-C", top, "rev-parse", "HEAD"], capture_output=True, text=True,
                              check=True).stdout.strip()
        prefix = "platform/ci/intelligence/repo_index/"
        graph = G.build_graph(top, head, include=(prefix,))
        imports = {(e["specifier"], e["status"], e.get("to")) for e in graph["edges"]
                   if e["from"] == prefix + "graph.py" and e["kind"] == "import"}
        self.assertIn((".source", "resolved", prefix + "source.py"), imports)
        text = subprocess.run(["git", "-C", top, "show", f"{head}:{prefix}index.py"], capture_output=True, text=True,
                              check=True).stdout.split("\n")
        line = next(n for n, t in enumerate(text, 1) if t.startswith("def build_index("))
        calls = [e for e in graph["edges"] if e["from"] == prefix + "graph.py" and e["kind"] == "call"
                 and e["names"][0]["imported"] == "build_index"]
        self.assertEqual({e["toSymbol"] for e in calls}, {prefix + "index.py#build_index@function"})
        record = next(f for f in G.build_index(top, head, include=(prefix,))["files"] if f["path"] == prefix + "index.py")
        self.assertEqual(next(s["startLine"] for s in record["symbols"] if s["name"] == "build_index"), line)


if __name__ == "__main__":
    unittest.main()
