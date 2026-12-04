"""GF-M20 versioned Session 02 reference study: exact controlled outcomes, declared tolerances for lattice floats."""
from hashlib import sha256
import json
from pathlib import Path
import unittest
from reference_study import execute

STUDIES = Path(__file__).parent / 'reference_studies'
PROFILE = 'real-options-2026-12-04'


def load():
    source = (STUDIES / f'{PROFILE}-inputs.json').read_bytes()
    archive = json.loads((STUDIES / f'{PROFILE}-observed.json').read_text())
    return source, archive


class RealOptionsReferenceStudyTests(unittest.TestCase):
    def test_versioned_tolerance_reference_study(self):
        source, archive = load()
        self.assertEqual(sha256(source).hexdigest(), archive['inputSha256'])
        rows = execute(json.loads(source))
        self.assertEqual([row['id'] for row in rows], [row['id'] for row in archive['cases']])
        self.assertEqual(sum(len(row['checks']) for row in rows), 37)

    def test_controlled_outcomes_match_archive_exactly(self):
        # Binary64 lattice values depend on the platform libm, so they are compared by declared
        # tolerances; rejections, tags and the declared checks must match the archive exactly.
        source, archive = load()
        for fresh, archived in zip(execute(json.loads(source)), archive['cases']):
            if 'errorCode' in archived['observed']:
                self.assertEqual(fresh['observed'], archived['observed'])
            else:
                for key in ('rootAction', 'method', 'restrictedComparisonStatus', 'physicalProbability'):
                    self.assertEqual(fresh['observed'][key], archived['observed'][key])
            self.assertEqual(fresh['checks'], archived['checks'])
        self.assertEqual(sum('errorCode' in row['observed'] for row in archive['cases']), 3)


if __name__ == '__main__':
    unittest.main()
