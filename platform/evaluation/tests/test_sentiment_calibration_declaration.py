"""GF-M03 sentiment-calibration-1.0.0 declaration held to its producer and to seeded inputs (#116).

Synthetic values only: no corpus, reviewer agreement or classifier is approved.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import random
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator

from gefi_quant.cash import NumericalError
from gefi_quant.sentiment_calibration import VERSION, evaluate_sentiment_calibration

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
# The last two are calendar-invalid but match the schema pattern.
TIMES = ("0001-01-01T00:00:00Z", "2025-12-31T23:59:59Z", "2026-01-01T00:00:00Z", "2026-07-01T00:00:00Z", "9999-12-31T23:59:59Z",
         "0000-01-01T00:00:00Z", "2026-02-30T25:61:61Z")
TRIPLES = (("0", "0", "1"), ("1.000000000000", "0", "0.0"), ("0.25", "0.25", "0.5"), ("0.333333333333", "0.333333333333", "0.333333333334"),
           ("0.000000000001", "0.999999999999", "0"), ("1", "1", "1"), ("0", "0", "0"))


class SentimentCalibrationDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{VERSION}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{VERSION}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key]) for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key.endswith("Codes") for code in codes}

    def test_pins_match_the_files_and_the_import_closure(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{evaluate_sentiment_calibration.__module__}.{evaluate_sentiment_calibration.__name__}")
        for item in (producer, *producer["dependencies"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        engine = PLATFORM / "services/quant-engine"
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(engine), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})
        self.assertEqual(self.declaration["evidence"]["experimentStatus"], "not_run")

    def test_example_replays_and_is_too_small_to_pass(self):
        self.assertTrue(self.inputs.is_valid(self.example["input"]))
        self.assertTrue(self.outputs.is_valid(self.example["output"]))
        self.assertEqual(evaluate_sentiment_calibration(deepcopy(self.example["input"])), self.example["output"])
        self.assertEqual(self.example["output"]["calibrationVerdict"], "inconclusive")

    def test_every_verdict_conforms_and_every_refusal_is_declared(self):
        rng, seen, refused = random.Random(116), set(), set()

        def sometimes(chance, change):
            if rng.random() < chance:
                change()
        for _ in range(700):
            value = deepcopy(self.example["input"])
            value["minimumCounts"] = {key: rng.choice((1, 1, 1, 4, 50000)) if rng.random() < 0.2 else 1 for key in value["minimumCounts"]}
            value["minimumScoredShare"] = rng.choice(("0", "0.5", "1"))
            value["acceptance"] = {key: rng.choice(("0", "0.2", "1")) for key in value["acceptance"]}
            for row in value["holdout"]:
                sometimes(0.1, lambda: row.update(probabilities=None))
                sometimes(0.3, lambda: row.update(probabilities=dict(zip(("negative", "neutral", "positive"),
                                                                         rng.choice(TRIPLES if rng.random() < 0.1 else TRIPLES[:5])))))
            for row in value["training"] + value["holdout"]:
                sometimes(0.1, lambda: row.update(label=None))
                sometimes(0.01, lambda: row.update(documentId=f"doc-{rng.randint(1, 7)}"))
                sometimes(0.01, lambda: row.update(passageId=rng.choice(("t1", "h1"))))
                if row["label"]:
                    sometimes(0.2, lambda: row["label"].update(value=rng.choice(("negative", "neutral", "positive", "disputed", "ambiguous"))))
                    sometimes(0.01, lambda: row["label"].update(labelledAt=rng.choice(TIMES)))
            for row in value["documents"]:
                sometimes(0.02, lambda: row.update(publishedAt=rng.choice(TIMES)))
                sometimes(0.01, lambda: row.update(issuerId=rng.choice(("train-a", "test-a"))))
                sometimes(0.01, lambda: row.update(textSha256=f"{1:064x}"))
                sometimes(0.01, lambda: row.update(documentId="doc-1"))
            for key in ("registeredAt", "holdoutStart", "evaluationCutoff"):
                sometimes(0.02, lambda: value.update({key: rng.choice(TIMES)}))
            sometimes(0.02, lambda: value["classifier"].update(frozenAt=rng.choice(TIMES)))
            sometimes(0.3, lambda: value.update(binEdges=rng.choice((["0", "1"], ["0", "0.000000000001", "1.0"], ["0", "0.5"], ["1", "0"],
                                                                    [f"0.{i:02}" for i in range(100)] + ["1"]))))
            sometimes(0.05, lambda: value.update(holdout=[]))
            sometimes(0.05, lambda: value.update(training=[]))
            sometimes(0.02, lambda: value.update(documents=[]))
            sometimes(0.02, lambda: value.update(requestedAssurance="proof_required"))
            self.assertEqual([f"{list(e.path)} {e.message}" for e in self.inputs.iter_errors(value)], [])
            try:
                result = evaluate_sentiment_calibration(value)
            except NumericalError as error:
                refused.add(error.code)
                continue
            self.assertEqual([e.message for e in self.outputs.iter_errors(result)], [])
            seen.add(result.get("calibrationVerdict", result["computationStatus"]))
        self.assertEqual(seen, {"passed", "failed", "inconclusive", "blocked"})
        self.assertLessEqual(refused, self.codes)
        # These need a value that the schema already refuses. Every other model code was reached above.
        self.assertEqual(set(self.declaration["errors"]["modelCodes"]) - refused,
                         {"DOCUMENTS_RANGE", "INVALID_DIGEST", "INVALID_LABEL", "PASSAGES_RANGE", "PROBABILITY_RANGE", "SHARE_RANGE"})

    def test_wrong_types_anywhere_are_refused_with_a_declared_code(self):
        def places(value, path=()):
            yield path
            for key, child in (value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()):
                yield from places(child, (*path, key))
        for path in [p for p in places(self.example["input"]) if p]:
            for wrong in ([], {}, ["0"], {"a": []}, True, 0.5, float("nan"), 10**5000, "9" * 5000, "\ud800", "-1", "", None):
                value = deepcopy(self.example["input"])
                target = value
                for key in path[:-1]:
                    target = target[key]
                target[path[-1]] = wrong
                try:
                    evaluate_sentiment_calibration(value)
                except NumericalError as error:
                    self.assertIn(error.code, self.codes, (path, type(wrong)))

    def test_the_schemas_refuse_unknown_missing_and_inconsistent_values(self):
        for change in (lambda v: v.update(extra=1), lambda v: v.pop("holdout"), lambda v: v.update(binEdges=["0"]),
                       lambda v: v["minimumCounts"].update(issuers=0), lambda v: v["holdout"][0].pop("probabilities"),
                       lambda v: v["holdout"][0]["probabilities"].update(positive=0.25),
                       lambda v: v["holdout"][0]["probabilities"].update(positive="1.1"),
                       lambda v: v["holdout"][0]["label"].update(value="mixed"),
                       lambda v: v["training"][0].update(probabilities=None),
                       lambda v: v["documents"][0].pop("publishedAt")):
            value = deepcopy(self.example["input"])
            change(value)
            self.assertFalse(self.inputs.is_valid(value))
        for change in (lambda v: v.update(calibrationVerdict="passed"), lambda v: v.update(calibrationVerdict="failed"),
                       lambda v: v.update(verdictReasons=[]), lambda v: v.update(experimentStatus="passed"),
                       lambda v: v.update(permittedUse="return_prediction"), lambda v: v["counts"].pop("missingProbabilities"),
                       lambda v: v["forecast"]["classes"].reverse(), lambda v: v["forecast"]["classes"][0]["bins"][0].update(count=0)):
            value = deepcopy(self.example["output"])
            change(value)
            self.assertFalse(self.outputs.is_valid(value))


if __name__ == "__main__":
    unittest.main()
