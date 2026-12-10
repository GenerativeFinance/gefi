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
from package import ATTRIBUTIONS, SLASH_INTERPRETATION, slash_as_or, FIRST_PARTY_LICENSE, HERE, RECOVERED, crate_attributions, TOOLCHAIN_LIBRARY_LICENSE, TOOLCHAIN_LIBRARY_TEXTS, first_party_texts, toolchain_library_texts, recovered_notice, scanner, tar_bytes, verify, sha
import tempfile

APACHE_2_0_SHA256 = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'  # apache.org LICENSE-2.0.txt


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

    def test_first_party_components_ship_only_their_own_committed_apache_texts(self):
        # #92 owner decision: GeFi's own crates are Apache-2.0. Each ships exactly its root LICENSE and
        # NOTICE from GeFi source: no recovered third-party text and no other file matched by name.
        evidence={e['name']:e for e in json.loads((self.out/'license-evidence.json').read_text())}
        roots={'GeFi verifier and resident worker':HERE.parent,'gefi-zk-verifier':HERE.parent,
               'gefi-service-contracts':HERE.parents[2]/'packages/service-contracts'}
        for name,root in roots.items():
            record=evidence[name]
            self.assertEqual(record['declaredLicense'],FIRST_PARTY_LICENSE,name)
            self.assertEqual(record['unresolvedInterpretation'],[],name)
            shipped=record['shippedEvidence']
            self.assertEqual([(Path(t['path']).name,t['role'],t['origin']) for t in shipped],
                             [('LICENSE','license','gefi_source'),('NOTICE','notice','gefi_source')],name)
            for text in shipped:
                self.assertEqual(text['sha256'],sha((root/Path(text['path']).name).read_bytes()),name)
                self.assertEqual(sha(self.files[text['path']]),text['sha256'],name)
            self.assertEqual(shipped[0]['sha256'],APACHE_2_0_SHA256,name)
        self.assertFalse(RECOVERED.resolve().is_relative_to(Path(__file__).resolve().parents[1]))

    def test_slash_license_syntax_is_recorded_as_or_and_the_declared_string_kept(self):
        # #656 owner decision: Cargo's legacy `A/B` means either license.
        self.assertEqual(slash_as_or('MIT/Apache-2.0'),('MIT OR Apache-2.0',SLASH_INTERPRETATION))
        self.assertEqual(slash_as_or('Apache-2.0 / MIT'),('Apache-2.0 OR MIT',SLASH_INTERPRETATION))
        for unchanged in ('MIT OR Apache-2.0','MIT','',None,'MIT/','MIT/MIT','(MIT/Apache-2.0) AND Unicode-3.0'):
            self.assertEqual(slash_as_or(unchanged),(unchanged,None),unchanged)
        evidence={e['componentId']:e for e in json.loads((self.out/'license-evidence.json').read_text())}
        read=[c for c in self.inventory['components'] if evidence[c['id']].get('interpretation')]
        self.assertEqual(len(read),16)
        for component in read:
            record=evidence[component['id']]
            self.assertEqual(record['interpretation'],SLASH_INTERPRETATION)
            self.assertIn('/',record['declaredLicense'])
            self.assertEqual(component['softwareLicenseExpression'],record['recordedExpression'])
            self.assertEqual(record['recordedExpression'],' OR '.join(p.strip() for p in record['declaredLicense'].split('/')))
        self.assertFalse([c['id'] for c in self.inventory['components'] if '/' in (c['softwareLicenseExpression'] or '')])

    def test_apache_crates_name_the_owner_as_copyright_holder(self):
        # #656 owner decision: exactly three first-party crates are Apache-2.0, held by Guillaume Lauzier.
        crates={'zk-verifier':HERE.parent,'service-contracts':HERE.parents[2]/'packages/service-contracts',
                'fzkml-context-gate':HERE.parent/'fzkml-context-gate'}
        for name,root in crates.items():
            self.assertIn('license = "Apache-2.0"',(root/'Cargo.toml').read_text(),name)
            self.assertEqual(sha((root/'LICENSE').read_bytes()),APACHE_2_0_SHA256,name)
            self.assertEqual((root/'NOTICE').read_text().splitlines()[1],'Copyright © 2026 Guillaume Lauzier',name)

    def test_first_party_texts_ignore_other_files_and_refuse_uncommitted_text(self):
        root=Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=HERE,text=True).strip())
        self.assertEqual([n for n,_,_ in first_party_texts(HERE.parent,root)],['LICENSE','NOTICE'])
        self.assertEqual(first_party_texts(HERE,root),[])  # distribution/evidence/*/license-evidence.json is not a notice
        with tempfile.TemporaryDirectory() as tmp:
            repo=Path(tmp);subprocess.run(['git','init','-q',tmp],check=True)
            (repo/'LICENSE').write_text('uncommitted')
            with self.assertRaisesRegex(ValueError,'first_party_notice_not_committed'):
                first_party_texts(repo,repo)

    def test_toolchain_ships_only_the_selected_standard_library_notices(self):
        # #92 owner decision: the standard library's notices, not the compiler's.
        component=next(c for c in self.inventory['components'] if c['id']=='rust-toolchain-notices')
        self.assertEqual(component['softwareLicenseExpression'],TOOLCHAIN_LIBRARY_LICENSE)
        shipped=[t['path'] for t in component['requiredTexts']]
        self.assertEqual(shipped,['notices/rust-toolchain-notices/'+r for r in TOOLCHAIN_LIBRARY_TEXTS])
        self.assertEqual([t['role'] for t in component['requiredTexts']],['notice','license','license','license'])
        docs=Path(subprocess.check_output(['rustc','+'+json.loads((self.out/'report.json').read_text())['rustc'].split()[1],'--print','sysroot'],text=True).strip())/'share/doc/rust'
        for relative,text in zip(TOOLCHAIN_LIBRARY_TEXTS,component['requiredTexts']):
            self.assertEqual(text['sha256'],sha((docs/relative).read_bytes()),relative)
            self.assertEqual(sha(self.files[text['path']]),text['sha256'],relative)
        compiler_only=[n for n in self.files if n.startswith('notices/rust-toolchain-notices/') and n not in shipped]
        self.assertEqual(compiler_only,[])
        record=next(e for e in json.loads((self.out/'license-evidence.json').read_text()) if e['componentId']=='rust-toolchain-notices')
        self.assertEqual(record['unresolvedInterpretation'],[])
        self.assertNotIn('exact_toolchain_notice_selection_requires_review',[f['reason'] for f in json.loads((self.out/'report.json').read_text())['blockingFindings']])

    def test_toolchain_notice_selection_refuses_a_missing_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            docs=Path(tmp);(docs/'licenses').mkdir()
            for relative in TOOLCHAIN_LIBRARY_TEXTS[:-1]:(docs/relative).write_text(relative)
            with self.assertRaisesRegex(ValueError,'toolchain_library_notice_missing:licenses/Unicode-3.0.txt'):
                toolchain_library_texts(docs)
            (docs/TOOLCHAIN_LIBRARY_TEXTS[-1]).write_text('u')
            self.assertEqual([r for r,_,_ in toolchain_library_texts(docs)],list(TOOLCHAIN_LIBRARY_TEXTS))

    def test_webpki_roots_ships_the_ccadb_attribution_beside_its_cdla_license(self):
        # Owner decision on #656: CCADB's data usage terms require attribution; the crate archive carries none.
        component=next(c for c in self.inventory['components'] if c['name']=='webpki-roots')
        self.assertEqual((component['version'],component['softwareLicenseExpression']),('1.0.12','CDLA-Permissive-2.0'))
        record=next(e for e in json.loads((self.out/'license-evidence.json').read_text()) if e['componentId']==component['id'])
        shipped={Path(t['path']).name:t for t in record['shippedEvidence']}
        self.assertEqual(sorted(shipped),['CCADB-ATTRIBUTION','LICENSE'])
        self.assertEqual(shipped['LICENSE']['origin'],'crate_source_archive')
        self.assertIn(b'Community Data License Agreement - Permissive - Version 2.0',self.files[shipped['LICENSE']['path']])
        attribution=shipped['CCADB-ATTRIBUTION']
        self.assertEqual(attribution['origin'],'gefi_attribution:https://www.ccadb.org/rootstores/usage#ccadb-data-usage-terms')
        self.assertEqual(attribution['role'],'notice')
        committed=(ATTRIBUTIONS.parent/'crate-attributions/webpki-roots-ccadb.txt').read_bytes()
        self.assertEqual(self.files[attribution['path']],committed)
        self.assertIn(b'Common CA Database (CCADB)',committed)
        self.assertEqual(sha(committed),attribution['sha256'])
        self.assertEqual(record['unresolvedInterpretation'],[])
        report=json.loads((self.out/'report.json').read_text())
        self.assertEqual(report['crateAttributions'],['webpki-roots@1.0.12'])
        self.assertEqual(report['crateAttributionManifestSha256'],sha(ATTRIBUTIONS.read_bytes()))
        mentions=[n for n,data in self.files.items() if n.startswith('notices/') and b'CCADB' in data]
        self.assertEqual(mentions,[attribution['path']])

    def test_ccadb_attribution_is_not_a_rights_decision(self):
        # Shipping a required attribution satisfies a notice obligation only: webpki-roots stays undecided
        # and blocked exactly like every other component until the owner records a rights decision.
        component=next(c for c in self.inventory['components'] if c['name']=='webpki-roots')
        self.assertIsNone(component['rightsDecisionId'])
        assessment=json.loads((self.out/'owner-assessment.json').read_text())
        self.assertEqual(assessment['status'],'blocked')
        reasons=[f['reason'] for f in assessment['failures'] if f['componentId']==component['id']]
        self.assertEqual(reasons,['exact_component_rights_unresolved_or_prohibited'],component['id'])
        self.assertEqual({f['componentId'] for f in assessment['failures']},{c['id'] for c in self.inventory['components']})

    def test_missing_ccadb_attribution_in_archive_and_inventory(self):
        component=next(c for c in self.inventory['components'] if c['name']=='webpki-roots')
        path=next(t['path'] for t in component['requiredTexts'] if t['path'].endswith('/CCADB-ATTRIBUTION'))
        files=dict(self.files);del files[path]
        self.check_rejected('package_file_coverage_mismatch',files)
        inventory=deepcopy(self.inventory);inventory['files']=[f for f in inventory['files'] if f['path']!=path]
        self.check_rejected('required_notice_missing_or_changed',files,inventory)

    def test_crate_attribution_must_match_pinned_crate_and_text(self):
        manifest=json.loads(ATTRIBUTIONS.read_text());entry=manifest['entries'][0]
        text=(ATTRIBUTIONS.parent/entry['file']).read_bytes()
        self.assertEqual([d for _,d in crate_attributions('webpki-roots','1.0.12',entry['crateChecksum'])],[text])
        self.assertEqual(crate_attributions('webpki-roots','1.0.11',entry['crateChecksum']),[])
        with self.assertRaisesRegex(ValueError,'crate_attribution_crate_mismatch'):
            crate_attributions('webpki-roots','1.0.12','0'*64)
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);copy=base/'attributions.json';copy.write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError,'crate_attribution_missing:'+entry['file']):
                crate_attributions('webpki-roots','1.0.12',entry['crateChecksum'],copy)
            (base/entry['file']).parent.mkdir(parents=True);(base/entry['file']).write_bytes(text.replace(b'CCADB',b'CA DB'))
            with self.assertRaisesRegex(ValueError,'crate_attribution_hash_mismatch'):
                crate_attributions('webpki-roots','1.0.12',entry['crateChecksum'],copy)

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
