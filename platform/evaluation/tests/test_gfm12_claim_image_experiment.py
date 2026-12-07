"""PR-tier checks of the GF-M12 (#125) claim-photo reuse experiment pipeline.

The full stages run with `gfm12_claim_image_experiment.py --stage ...` (about 11 s each). These tests
use hand-built inputs, a small development-seed population and the stored attempt files; they never
generate the final seed.
"""
import io
import json
import subprocess
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

from PIL import Image  # noqa: E402

import gfm12_claim_image_experiment as x  # noqa: E402
import synthetic_claim_image_dgp as dgp  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
START = datetime(2027, 1, 1, tzinfo=timezone.utc)


def pair(a, b):
    return frozenset((a, b))


class CallerHash(unittest.TestCase):
    def png(self, img):
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    def test_format_and_determinism(self):
        img = Image.new("RGB", dgp.SIZE)
        for i in range(0, dgp.SIZE[0], 20):
            img.paste((i, 255 - i, 80), (i, 0, i + 10, dgp.SIZE[1]))
        h = x.phash(self.png(img))
        self.assertRegex(h, r"^[0-9a-f]{16}$")
        self.assertEqual(h, x.phash(self.png(img)))

    def test_exact_copy_is_distance_zero_and_transforms_decode(self):
        import random
        pop = dgp.population("t", 1, 40, START)
        src = next(iter(pop["payloads"].values()))
        rng = random.Random(0)
        self.assertEqual(x.phash(dgp.transform(src, "exact_copy", rng)), x.phash(src))
        for kind in dgp.PARAMS["transforms"]:
            self.assertRegex(x.phash(dgp.transform(src, kind, rng)), r"^[0-9a-f]{16}$", kind)


class Pairs(unittest.TestCase):
    def test_labelled_pairs_are_cross_claim_group_members(self):
        pop = {"images": [{"id": i, "claimId": c} for i, c in
                          (("a", "C1"), ("b", "C2"), ("c", "C3"), ("d", "C3"), ("e", "C4"))],
               "truth": {"reuse": {"b": {"source": "a"}, "c": {"source": "b"}, "d": {"source": "a"}}}}
        # a, b, c, d form one group; c and d share claim C3 so that pair is not cross-claim; e is alone
        self.assertEqual(x.labelled_pairs(pop), {pair("a", "b"), pair("a", "c"), pair("a", "d"),
                                                 pair("b", "c"), pair("b", "d")})

    def test_baseline_keeps_distance_zero_and_counts(self):
        res = {"reusePairs": [{"imageIds": ["a", "b"], "hammingDistance": 0},
                              {"imageIds": ["a", "c"], "hammingDistance": 2},
                              {"imageIds": ["x", "y"], "hammingDistance": 0}]}
        self.assertEqual(x.detected_pairs(res, exact_only=True), {pair("a", "b"), pair("x", "y")})
        e = x.evaluate_pairs(x.detected_pairs(res), {pair("a", "b"), pair("a", "c"), pair("b", "c")})
        self.assertEqual((e["truePositives"], e["falsePositives"], e["falseNegatives"]), (2, 1, 1))
        self.assertAlmostEqual(e["f1"], 4 / 6)
        self.assertIsNone(x.f1(0, 0, 0))

    def test_screened_ids_apply_as_of_and_size_limit(self):
        limit = PROTOCOL["screening"]["maxImageBytes"]
        pop = {"claims": [{"id": "C1", "reportedAt": "2027-01-02T00:00:00Z"},
                          {"id": "C2", "reportedAt": "2027-02-02T00:00:00Z"}]}
        imgs = [{"id": "a", "claimId": "C1", "uploadedAt": "2027-01-03T00:00:00Z", "byteSize": limit},
                {"id": "b", "claimId": "C1", "uploadedAt": "2027-01-03T00:00:00Z", "byteSize": limit + 1},
                {"id": "c", "claimId": "C1", "uploadedAt": "2027-03-01T00:00:00Z", "byteSize": 10},
                {"id": "d", "claimId": "C2", "uploadedAt": "2027-02-03T00:00:00Z", "byteSize": 10}]
        self.assertEqual(x.screened_ids(PROTOCOL, pop, imgs, "2027-02-01T00:00:00Z"), {"a"})


class Bootstrap(unittest.TestCase):
    def sets(self, n):
        labelled = {pair(f"a{i}", f"b{i}") for i in range(n)}
        model = {pair(f"a{i}", f"b{i}") for i in range(n) if i % 2 == 0} | {pair("z0", "z1")}
        base = {pair(f"a{i}", f"b{i}") for i in range(n) if i % 3 == 0}
        return model, base, labelled

    def test_deterministic_and_ordered(self):
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        a = x.bootstrap(*self.sets(30), spec)
        self.assertEqual(a, x.bootstrap(*self.sets(30), spec))
        self.assertEqual(a[1], 31)
        self.assertLessEqual(a[0]["lower"], a[0]["upper"])

    def test_identical_methods_give_zero_interval(self):
        model, _, labelled = self.sets(30)
        iv, _ = x.bootstrap(model, set(model), labelled, {**PROTOCOL["bootstrap"], "replications": 100})
        self.assertEqual((iv["lower"], iv["upper"]), (0.0, 0.0))

    def test_too_few_clusters(self):
        self.assertEqual(x.bootstrap(*self.sets(18), PROTOCOL["bootstrap"]), (None, 19))


GEN = """
import hashlib, json, sys; from datetime import datetime, timezone
sys.path.insert(0, sys.argv[1])
import synthetic_claim_image_dgp as dgp
pop = dgp.population("t", int(sys.argv[2]), 120, datetime(2027, 1, 1, tzinfo=timezone.utc))
h = hashlib.sha256(json.dumps(pop["images"], sort_keys=True).encode())
for i in sorted(pop["payloads"]):
    h.update(i.encode() + pop["payloads"][i])
print(h.hexdigest())
"""


class Population(unittest.TestCase):
    def test_labels_and_timeline_are_deterministic_in_process(self):
        a = dgp.population("t", PROTOCOL["dgp"]["seeds"]["development"], 120, START)
        b = dgp.population("t", PROTOCOL["dgp"]["seeds"]["development"], 120, START)
        self.assertEqual((a["claims"], a["truth"]), (b["claims"], b["truth"]))
        ids = {m["id"] for m in a["images"]}
        for r, info in a["truth"]["reuse"].items():
            self.assertIn(info["source"], ids)
            self.assertLess(info["source"], r)  # sources are earlier uploads (ids sort by claim number)
        reported = {k["id"]: k["reportedAt"] for k in a["claims"]}
        self.assertTrue(all(m["uploadedAt"] > reported[m["claimId"]] for m in a["images"]))

    def test_photo_bytes_reproduce_in_a_fresh_process(self):
        # Pillow's effect_noise draws from the C library rand(), not from the seeded generator, so bytes
        # reproduce only in a fresh process with the same call order (see GFM12-CLAIM-IMAGE-REUSE.md).
        here = str(Path(x.__file__).resolve().parent)
        seed = str(PROTOCOL["dgp"]["seeds"]["development"])
        runs = {subprocess.run([sys.executable, "-c", GEN, here, seed], capture_output=True, text=True,
                               check=True, env={}).stdout for _ in range(2)}
        self.assertEqual(len(runs), 1)


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        self.assertTrue(all(c["operator"] in ("gte", "lte", "eq") for c in PROTOCOL["criteria"]))
        primary = PROTOCOL["criteria"][0]
        m = {"id": primary["metricId"], "value": 0.0, "unit": primary["unit"], "interval": [-0.1, 0.1]}
        self.assertEqual(x.criterion_outcome(primary, m), "inconclusive")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [0.01, 0.1]}), "passed")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [0.0, 0.0]}), "failed")

    def test_stored_attempts_are_consistent(self):
        files = sorted(x.RESULTS.glob("*-attempt-*.json"))
        self.assertTrue(files)
        for f in files:
            r = json.loads(f.read_text())
            c = r["contract"]
            self.assertEqual(c["states"]["proof"], "not_run")
            self.assertEqual(c["states"]["computation"], x.contract_status(c["criteria"], c["metrics"]))
            self.assertEqual(r["seed"], PROTOCOL["dgp"]["seeds"][r["stage"]])
            self.assertEqual(r["protocolSha256"], x.sha256(x.canonical(PROTOCOL)))
            h = r["holdout"]
            self.assertEqual(h["model"]["truePositives"] + h["model"]["falseNegatives"], h["labelledPairsScreened"])
            self.assertEqual(sum(t["pairs"] for t in h["byTransform"].values()), h["labelledPairsScreened"])
            grid = r["selection"]["grid"]
            best = max(range(len(grid)), key=lambda i: (grid[i]["f1"] or 0.0, -i))
            self.assertEqual(r["selection"]["chosenThreshold"], grid[best]["threshold"])
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertEqual(r["producerVersions"], PROTOCOL["engine"]["modules"])


if __name__ == "__main__":
    unittest.main()
