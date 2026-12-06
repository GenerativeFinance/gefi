"""Calibration of reported hardware fields, not a hardware benchmark."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'resource-conformance'))
from runtime_identity import hardware


class RuntimeIdentity(unittest.TestCase):
    def test_reported_guest_fields_and_visible_cgroup_limits_have_explicit_scope(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'cpuinfo').write_text('vendor_id : FixtureVendor\nmodel name : Fixture CPU\ncpu family : 6\nmodel : 85\nstepping : 7\n')
            (root/'meminfo').write_text('MemTotal: 12345 kB\nMemFree: 1 kB\n')
            (root/'cpu.max').write_text('200000 100000\n')
            (root/'cpuset.cpus.effective').write_text('0-1,4\n')
            (root/'memory.max').write_text('1073741824\n')
            observed = hardware(root, root)
        self.assertEqual(observed['cpuModel'], 'Fixture CPU')
        self.assertEqual(observed['cpuVendor'], 'FixtureVendor')
        self.assertEqual(observed['guestMemoryTotalBytes'], 12345*1024)
        self.assertEqual(observed['visibleCgroupV2']['memoryMax'], 1073741824)
        self.assertEqual(observed['visibleCgroupV2']['cpuMax'], '200000 100000')
        self.assertEqual(observed['visibleCgroupV2']['cpusetCpusEffective'], '0-1,4')
        self.assertIn('not_proven_effective_job_limits', observed['visibleCgroupV2']['scope'])
        self.assertIsNone(observed['perJobCpuSeconds'])
        self.assertIsNone(observed['costMicros'])

    def test_missing_or_malformed_observations_stay_unavailable(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            absent = hardware(root, root)
            (root/'meminfo').write_text('MemTotal: 9 MB\n')
            (root/'cpu.max').write_text('-1 100000\n')
            (root/'memory.max').write_text('true\n')
            (root/'cpuset.cpus.effective').write_text('unavailable\n')
            malformed = hardware(root, root)
        for observed in (absent, malformed):
            self.assertIsNone(observed['cpuModel'])
            self.assertIsNone(observed['guestMemoryTotalBytes'])
            self.assertIsNone(observed['visibleCgroupV2']['cpuMax'])
            self.assertIsNone(observed['visibleCgroupV2']['memoryMax'])
            self.assertIsNone(observed['visibleCgroupV2']['cpusetCpusEffective'])

    def test_unlimited_cgroup_is_not_reported_as_zero_or_a_memory_cap(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'cpu.max').write_text('max 100000\n')
            (root/'memory.max').write_text('max\n')
            observed = hardware(root, root)
        self.assertEqual(observed['visibleCgroupV2']['cpuMax'], 'max 100000')
        self.assertEqual(observed['visibleCgroupV2']['memoryMax'], 'max')


if __name__ == '__main__':
    unittest.main()
