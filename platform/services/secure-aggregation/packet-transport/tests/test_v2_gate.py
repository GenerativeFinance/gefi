"""A missing or substituted candidate cannot execute or satisfy the native gate."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
from build_v2 import PROFILE, PREFLIGHT_PROFILE, REVISION


class CandidateGate(unittest.TestCase):
    def invoke(self, root, opt_in=True, native_profile=PROFILE):
        return subprocess.run([sys.executable, str(HERE/'pilot_v2.py'),
                               *(['--allow-unreviewed-upstream'] if opt_in else []),
                               '--native-profile', native_profile,
                               '--bin', str(root/'bin'), '--out', str(root/'out')],
                              capture_output=True, text=True, timeout=5)

    def test_unreviewed_candidate_needs_explicit_opt_in(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            result = self.invoke(root, opt_in=False)
            self.assertEqual(result.returncode, 2)
            self.assertIn('explicit candidate opt-in', result.stderr)
            self.assertFalse((root/'out').exists())

    def test_actual_missing_backend_fails_before_creating_success_evidence(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            result = self.invoke(root)
            self.assertEqual(result.returncode, 2)
            self.assertIn('required exact native candidate unavailable', result.stderr)
            self.assertFalse((root/'out').exists())

    def test_substituted_binary_and_wrong_candidate_are_not_executed(self):
        for revision in (REVISION, '0'*40):
            with self.subTest(revision=revision), TemporaryDirectory() as temp:
                root = Path(temp); bins = root/'bin'; bins.mkdir()
                for name in ('fzkml-run', 'fzkml-verify'):
                    (bins/name).write_bytes(b'not-a-native-binary'); (bins/name).chmod(0o755)
                (bins/'provenance.json').write_text(json.dumps({'revision': revision, 'profile': PROFILE,
                    'binarySha256': {'fzkml-run': '0'*64, 'fzkml-verify': '0'*64}}))
                result = self.invoke(root)
                self.assertEqual(result.returncode, 2)
                self.assertIn('required exact native candidate unavailable', result.stderr)
                self.assertFalse((root/'out').exists())

    def test_preflight_profile_refuses_original_profile_or_changed_overlay(self):
        for profile in (PROFILE, PREFLIGHT_PROFILE):
            with self.subTest(profile=profile), TemporaryDirectory() as temp:
                root = Path(temp); bins = root/'bin'; bins.mkdir()
                (bins/'provenance.json').write_text(json.dumps({'revision': REVISION,
                    'profile': profile, 'overlaySha256': '0'*64}))
                result = self.invoke(root, native_profile=PREFLIGHT_PROFILE)
                self.assertEqual(result.returncode, 2)
                self.assertIn('required exact native candidate unavailable', result.stderr)
                self.assertFalse((root/'out').exists())


if __name__ == '__main__':
    unittest.main()
