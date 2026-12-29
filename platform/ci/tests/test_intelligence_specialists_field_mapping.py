"""Where each argument of a runway explanation came from (#2261). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_specialists_field_mapping
    python3 tests/test_intelligence_specialists_field_mapping.py --write    # rebuild the run and the expected mapping

The organization, project, amounts and digests are synthetic. The GF-M38 engine calculates the run in the shared vectors.
`packages/schemas/src/domain/specialist-field-mapping.test.ts` runs the same vectors in TypeScript.
"""
import copy
import json
import re
import sys
import unittest
from dataclasses import fields
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gefi_quant.runway import plan_runway

from intelligence.local_runtime.common import Refusal
from intelligence.specialists import field_mapping as fm

PATH = Path(fm.__file__).parent / "fixtures" / "field-mapping-v1.json"


def edit(value, changes, remove=()):
    out = copy.deepcopy(value)
    for path, new in [*changes.items(), *((path, None) for path in remove)]:
        *parents, last = [int(key) if key.isdigit() else key for key in path.split(".")]
        node = out
        for key in parents:
            node = node[key]
        if path in remove:
            del node[last]
        else:
            node[last] = new
    return out


def session(value):
    return fm.Session(value["organization"], value["project"], frozenset((m["model_id"], m["version"]) for m in value["models"]),
                      frozenset(value["states"]), value["max_age_days"],
                      None if value["revoked"] is None else frozenset(value["revoked"]), value["today"])


def moment(file, case):
    """The session and the records of one moment. A changed record is sealed again unless the case says otherwise."""
    record = edit(file["record"], case.get("record", {}), case.get("record_remove", ()))
    if not case.get("unsealed"):
        record = fm.seal({key: value for key, value in record.items() if key != "record_digest"})
    revoked = {"revoked": [record["record_digest"]]} if case.get("revoke_record") else {}
    return session({**file["session"], **case.get("session", {}), **revoked}), [record] * case.get("copies", 1)


def text_of(file, case):
    if "text" in case:
        return case["text"]
    request = edit(file["request"], case.get("request", {}), case.get("remove", ()))
    if case.get("reversed"):
        request["arguments"]["fields"].reverse()
    text = json.dumps(request, separators=(",", ":"), ensure_ascii=False)
    if "replace" in case:
        old, new = case["replace"]
        assert text.count(old) >= 1, case["name"]
        text = text.replace(old, new, 1)
    return text


def play(file, case, tool):
    moments = [moment(file, case), moment(file, {**case, **case.get("then", {})})]
    return fm.run(text_of(file, case), lambda: moments.pop(0), tool)


class FieldMapping(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.file = json.loads(PATH.read_text())

    def test_the_engine_calculates_the_recorded_run(self):
        self.assertEqual(plan_runway(self.file["record"]["input"]), self.file["record"]["output"])
        body = {key: value for key, value in self.file["record"].items() if key != "record_digest"}
        self.assertEqual(fm.seal(body), self.file["record"])

    def test_every_vector(self):
        names = [case["name"] for case in self.file["cases"]]
        self.assertEqual(len(set(names)), len(names))
        for case in self.file["cases"]:
            with self.subTest(case["name"]):
                calls = []
                answer = play(self.file, case, lambda mapping: calls.append(mapping) or "ran")
                if case["reason"] is None:
                    self.assertEqual((answer["status"], answer["reason"], answer["result"]), ("completed", None, "ran"))
                    self.assertEqual(calls, [answer["mapping"]])
                    expected = edit(self.file["mapping"], case.get("mapping", {}))
                    self.assertEqual({k: v for k, v in answer["mapping"].items() if k not in case.get("varies", ())},
                                     {k: v for k, v in expected.items() if k not in case.get("varies", ())})
                else:
                    self.assertEqual(answer, {"status": "refused", "reason": case["reason"], "mapping": None, "result": None})
                    self.assertEqual(calls, [])

    def test_the_vectors_cover_each_reason_field_and_session_limit(self):
        source = Path(fm.__file__).read_text()
        reasons = {case["reason"].split(":")[0] for case in self.file["cases"] if case["reason"]}
        self.assertEqual(reasons, set(re.findall(r'(?:Refusal\(f?|else |if held )"([a-z_]+)', source)) - {"finite"})
        mismatched = {case["reason"].split(":")[2] for case in self.file["cases"] if (case["reason"] or "").startswith("argument_mismatch")}
        self.assertEqual(mismatched, {"path", *fm.STATED})
        changed = {key for case in self.file["cases"] for key in {**case.get("session", {}), **case.get("then", {}).get("session", {})}}
        self.assertEqual(changed, {field.name for field in fields(fm.Session)})

    def test_a_refusal_does_not_repeat_the_request(self):
        secret = "synthetic-private-value"
        for text in (secret, text_of(self.file, {"request": {"arguments.fields.0.name": secret}}),
                     text_of(self.file, {"request": {"arguments.run": secret}}),
                     text_of(self.file, {"request": {"arguments.fields.0.value": secret}})):
            answer = fm.run(text, lambda: moment(self.file, {}), self.fail)
            self.assertNotIn(secret, json.dumps(answer))

    def test_a_tool_failure_is_not_a_refusal(self):
        def broken(_):
            raise RuntimeError("tool")
        with self.assertRaisesRegex(RuntimeError, "tool"):
            play(self.file, {}, broken)

    def test_text_that_is_not_valid_unicode_or_not_text_refuses(self):
        for text in (text_of(self.file, {}).replace("request-1", "\ud800"), None, b"{}"):
            self.assertEqual(fm.run(text, lambda: moment(self.file, {}), self.fail)["reason"], "json_not_exact")

    def test_bind_alone_raises(self):
        with self.assertRaises(Refusal):
            fm.bind("{}", *moment(self.file, {}))


def write():
    file = json.loads(PATH.read_text())
    file["record"]["output"] = plan_runway(file["record"]["input"])
    file["record"] = fm.seal({key: value for key, value in file["record"].items() if key != "record_digest"})
    file["mapping"] = fm.bind(text_of(file, {}), *moment(file, {}))
    PATH.write_text(json.dumps(file, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    write() if "--write" in sys.argv else unittest.main()
