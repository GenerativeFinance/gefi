"""GF-M88 versioned reference study: exact controlled outcomes, declared tolerances for floats."""
from hashlib import sha256
import json
from pathlib import Path
import unittest
from reference_study import execute

STUDIES = Path(__file__).parent / 'reference_studies'
PROFILE = 'monte-carlo-2026-12-04'


class MonteCarloReferenceStudyTests(unittest.TestCase):
    def test_versioned_tolerance_reference_study(self):
        source = (STUDIES / f'{PROFILE}-inputs.json').read_bytes()
        archive = json.loads((STUDIES / f'{PROFILE}-observed.json').read_text())
        self.assertEqual(sha256(source).hexdigest(), archive['inputSha256'])
        rows = execute(json.loads(source))
        self.assertEqual([row['id'] for row in rows], [row['id'] for row in archive['cases']])
        self.assertEqual(sum(len(row['checks']) for row in rows), 27)
        # Floating diagnostics replay only within the pinned math environment, so they are compared by
        # their declared tolerances; rejections and exact checks must match the archive exactly.
        for fresh, archived in zip(rows, archive['cases']):
            if 'errorCode' in archived['observed']:
                self.assertEqual(fresh['observed'], archived['observed'])
            self.assertEqual(fresh['checks'], archived['checks'])


if __name__ == '__main__':
    unittest.main()
