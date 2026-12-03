"""Tamper the real normal-service inspection artifact; no fake proof/binary passes."""
from copy import deepcopy
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import unittest
from package import scanner, tar_bytes, verify, sha


class ExactPackageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out=Path(os.environ['GEFI_SERVICE_DISTRIBUTION_EVIDENCE'])
        cls.contracts=Path(os.environ['GEFI_COMPONENTS_CHECKOUT'])
        cls.reader=scanner(cls.contracts)
        cls.archive=(cls.out/'inspection-only.tar').read_bytes()
        cls.inventory=json.loads((cls.out/'inventory.json').read_text())
        cls.expected=json.loads((cls.out/'expected-build.json').read_text())
        with tarfile.open(fileobj=io.BytesIO(cls.archive),mode='r:') as bundle:
            cls.files={m.name:bundle.extractfile(m).read() for m in bundle}

    def check_rejected(self,reason,files=None,inventory=None):
        with self.assertRaisesRegex(ValueError,reason):
            verify(tar_bytes(self.files if files is None else files),inventory or self.inventory,self.expected,self.reader)

    def test_exact_built_normal_service_and_worker_integrity(self):
        result=verify(self.archive,self.inventory,self.expected,self.reader)
        self.assertEqual(result['artifactDigest'],self.inventory['candidate']['sha256'])
        self.assertEqual(sha(self.files['bin/gefi-zk-verifier']),self.expected['normalBinarySha256'])

    def test_missing_required_notice(self):
        files=dict(self.files);name=next(n for n in files if n.startswith('notices/'));del files[name]
        self.check_rejected('package_file_coverage_mismatch',files)

    def test_unlisted_locked_component(self):
        inventory=deepcopy(self.inventory);inventory['components'].pop()
        self.check_rejected('build_component_closure_mismatch',inventory=inventory)

    def test_mismatched_build_identity(self):
        inventory=deepcopy(self.inventory);inventory['sourceRevision']='0'*40
        self.check_rejected('build_source_identity_mismatch',inventory=inventory)

    def test_changed_normal_binary(self):
        files=dict(self.files);files['bin/gefi-zk-verifier']+=b'changed'
        self.check_rejected('normal_binary_build_mismatch',files)

    def test_private_key_disguised_as_notice(self):
        files=dict(self.files);name=next(n for n in files if n.startswith('notices/'))
        files[name]=b'-----BEGIN PRIVATE KEY-----\nPUBLIC TEST MARKER ONLY\n'
        self.check_rejected('private_key_material',files)

    def test_witness_inclusion(self):
        self.check_rejected('restricted_payload_path',{**self.files,'witness.json':b'{}'})

    def test_restricted_input_inclusion(self):
        self.check_rejected('restricted_payload_path',{**self.files,'restricted/customer.bin':b'PUBLIC TEST MARKER'})

    def test_unknown_packaged_file(self):
        self.check_rejected('package_file_coverage_mismatch',{**self.files,'extra.bin':b'unknown'})

    def test_required_release_gate_fails_unresolved_real_distribution(self):
        process=subprocess.run([sys.executable,str(Path(__file__).with_name('release_gate.py')),
            '--contracts',str(self.contracts),'--out',str(self.out)],capture_output=True,text=True,timeout=30)
        self.assertEqual(process.returncode,2,process.stderr)
        report=json.loads((self.out/'release-gate.json').read_text())
        self.assertFalse(report['requiredGateSatisfied'])
        self.assertEqual(report['status'],'blocked')


if __name__=='__main__':unittest.main()
