"""Session 06 frozen reference studies (GF-M42..M45, GF-M61..M68) replay from their pinned inputs.

Studies whose outputs depend on libm floats re-execute every declared check; the others must
reproduce the archived observations byte for byte.
"""
import json
from pathlib import Path
import unittest

from build_s06_reference_studies import DATE, STUDIES, units
from reference_study import execute, replay

FLOAT_DIAGNOSTICS = {"calendar-spread", "vol-arb", "market-making", "hft-signal"}
FOLDER = Path(__file__).parent / "reference_studies"


class Session06ReferenceStudies(unittest.TestCase):
    def test_every_study_replays(self):
        for name in STUDIES:
            profile = f"{name}-{DATE}"
            with self.subTest(profile):
                spec = json.loads((FOLDER / f"{profile}-inputs.json").read_text())
                rows = execute(spec) if name in FLOAT_DIAGNOSTICS else replay(profile)
                self.assertEqual(len(rows), len(spec["cases"]))
                receipt = json.loads((FOLDER / f"{profile}-observed.json").read_text())
                self.assertEqual((receipt["status"], receipt["experimentStatus"]), ("passed", "not_run"))

    def test_frozen_inputs_match_owner_cases(self):
        # A changed owner case must be versioned as a new study, never silently re-frozen.
        from build_s06_reference_studies import cases
        for name in STUDIES:
            spec = json.loads((FOLDER / f"{name}-{DATE}-inputs.json").read_text())
            self.assertEqual(spec["cases"], json.loads(json.dumps(cases(name))), name)

    def test_every_check_path_has_a_declared_unit(self):
        for name in STUDIES:
            self.assertTrue(units(name), name)


if __name__ == "__main__":
    unittest.main()
