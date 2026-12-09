"""Tamper the real normal-service inspection artifact; no fake proof/binary passes."""
from copy import deepcopy
import importlib.util
import io
import json
import os
import package as producer
from pathlib import Path
import subprocess
import sys
import tarfile
import unittest
from package import RECOVERED, recovered_notice, scanner, tar_bytes, verify, sha
import tempfile


class ExactPackageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out=Path(os.environ['GEFI_SERVICE_DISTRIBUTION_EVIDENCE'])
        cls.contracts=Path(os.environ.get('GEFI_COMPONENTS_CHECKOUT') or producer.repository_root())
        cls.reader=scanner(cls.contracts,json.loads((cls.out/'expected-build.json').read_text())['sourceRevision'])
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

    def recovered_component(self,name):
        return next(c for c in self.inventory['components'] if c['name']==name and c['version']=='0.8.0')

    def test_crates_missing_license_text_ship_the_recovered_upstream_text(self):
        evidence={e['componentId']:e for e in json.loads((self.out/'license-evidence.json').read_text())}
        for name in ('uuid-simd','vsimd'):
            component=self.recovered_component(name)
            self.assertEqual([t['role'] for t in component['requiredTexts']],['license'])
            text=component['requiredTexts'][0]
            self.assertEqual(sha(self.files[text['path']]),text['sha256'])
            record=evidence[component['id']]
            self.assertEqual(record['declaredLicense'],'MIT')
            self.assertEqual(record['unresolvedInterpretation'],[])
            self.assertTrue(record['shippedEvidence'][0]['origin'].startswith('recovered_upstream_vcs:https://github.com/Nugine/simd@d74c030'))

    def test_first_party_components_do_not_adopt_recovered_third_party_text(self):
        evidence=json.loads((self.out/'license-evidence.json').read_text())
        for record in evidence:
            if record['name'] in ('gefi-zk-verifier','gefi-service-contracts','GeFi verifier and resident worker'):
                self.assertEqual(record['shippedEvidence'],[],record['name'])
                self.assertIsNone(record['declaredLicense'])
                self.assertIn('required_notice_unavailable',record['unresolvedInterpretation'])
        self.assertFalse(RECOVERED.resolve().is_relative_to(Path(__file__).resolve().parents[1]))

    def test_missing_recovered_notice_in_archive_and_inventory(self):
        # The package and its own file list agree, but vsimd's declared MIT text is absent.
        path=self.recovered_component('vsimd')['requiredTexts'][0]['path']
        files=dict(self.files);del files[path]
        inventory=deepcopy(self.inventory);inventory['files']=[f for f in inventory['files'] if f['path']!=path]
        self.check_rejected('required_notice_missing_or_changed',files,inventory)

    def test_recovered_notice_must_match_pinned_crate_commit_and_text(self):
        base=Path(tempfile.mkdtemp());crate=base/'crate';crate.mkdir()
        entries=json.loads(RECOVERED.read_text())
        entry=next(e for e in entries['entries'] if e['crate']=='vsimd')
        (crate/'.cargo_vcs_info.json').write_text(json.dumps({'git':{'sha1':entry['vcsCommit']},'path_in_vcs':entry['pathInVcs']}))
        manifest=base/'recovered.json';(base/entry['file']).parent.mkdir(parents=True)
        text=(RECOVERED.parent/entry['file']).read_bytes();(base/entry['file']).write_bytes(text);manifest.write_text(json.dumps(entries))
        self.assertEqual(recovered_notice('vsimd','0.8.0',entry['crateChecksum'],crate,manifest)[1],text)
        self.assertIsNone(recovered_notice('vsimd','0.9.0',entry['crateChecksum'],crate,manifest))
        with self.assertRaisesRegex(ValueError,'recovered_notice_crate_mismatch'):
            recovered_notice('vsimd','0.8.0','0'*64,crate,manifest)
        (base/entry['file']).write_bytes(text.replace(b'Nugine',b'Someone'))
        with self.assertRaisesRegex(ValueError,'recovered_notice_hash_mismatch'):
            recovered_notice('vsimd','0.8.0',entry['crateChecksum'],crate,manifest)
        (crate/'.cargo_vcs_info.json').write_text(json.dumps({'git':{'sha1':'0'*40},'path_in_vcs':entry['pathInVcs']}))
        with self.assertRaisesRegex(ValueError,'recovered_notice_vcs_mismatch'):
            recovered_notice('vsimd','0.8.0',entry['crateChecksum'],crate,manifest)

    def test_prohibited_dataset_fixture_even_when_declared(self):
        # Listed in the inventory with a correct digest: coverage alone would pass; the restricted path still refuses.
        data=b'PUBLIC TEST MARKER, synthetic row\n';path='fixtures/dataset/sample.csv'
        inventory=deepcopy(self.inventory);inventory['files']=sorted(inventory['files']+[{'path':path,'sha256':sha(data),'bytes':len(data),'componentIds':['normal-service']}],key=lambda f:f['path'])
        self.check_rejected('restricted_payload_path',{**self.files,path:data},inventory)

    def test_prohibited_model_checkpoint_fixture(self):
        self.check_rejected('restricted_payload_path',{**self.files,'model/checkpoint.safetensors':b'PUBLIC TEST MARKER'})

    def test_required_release_gate_fails_unresolved_real_distribution(self):
        process=subprocess.run([sys.executable,str(Path(__file__).with_name('release_gate.py')),
            '--contracts',str(self.contracts),'--out',str(self.out)],capture_output=True,text=True,timeout=30)
        self.assertEqual(process.returncode,2,process.stderr)
        report=json.loads((self.out/'release-gate.json').read_text())
        self.assertFalse(report['requiredGateSatisfied'])
        self.assertEqual(report['status'],'blocked')


if __name__=='__main__':unittest.main()


class CandidateScannerBindingTests(unittest.TestCase):
    """Synthetic checkouts: the package, the gate and these tests load only the candidate's own scanner (#92)."""

    def checkout(self, tmp):
        repo=Path(tmp); (repo/'platform/ci').mkdir(parents=True)
        (repo/'platform/ci/scan_release.py').write_text('def scan_bytes(archive):\n    return {"synthetic": True}\n')
        git=['git','-c','user.email=fixture@example.invalid','-c','user.name=fixture']
        subprocess.run(['git','init','-q',tmp],check=True); subprocess.run(git+['add','.'],cwd=tmp,check=True)
        subprocess.run(git+['commit','-q','-m','candidate'],cwd=tmp,check=True)
        return repo,subprocess.check_output(['git','rev-parse','HEAD'],cwd=tmp,text=True).strip(),git

    def test_candidate_revision_scanner_loads(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo,revision,_=self.checkout(tmp)
            self.assertEqual(scanner(repo,revision).scan_bytes(b''),{'synthetic':True})

    def test_scanner_from_another_revision_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo,revision,git=self.checkout(tmp)
            with self.assertRaisesRegex(ValueError,'shared_scanner_source_mismatch'):
                scanner(repo,'0'*40)
            (repo/'platform/ci/scan_release.py').write_text('def scan_bytes(archive):\n    return {}\n')
            subprocess.run(git+['commit','-q','-am','newer scanner'],cwd=tmp,check=True)
            with self.assertRaisesRegex(ValueError,'shared_scanner_source_mismatch'):
                scanner(repo,revision)

    def test_modified_scanner_at_the_candidate_revision_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo,revision,_=self.checkout(tmp)
            (repo/'platform/ci/scan_release.py').write_text('def scan_bytes(archive):\n    return {"files": []}\n')
            with self.assertRaisesRegex(ValueError,'shared_scanner_modified'):
                scanner(repo,revision)
