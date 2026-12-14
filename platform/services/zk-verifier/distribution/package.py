"""Exact normal-service inspection bundle, using Session02's flat-tar scanner.

This is not a redistribution authorization. Unknown terms/rights block release.
"""
import argparse
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tomllib

SCANNER_PATH = 'platform/ci/scan_release.py'
UPSTREAM = '1a8192fb1552ae4e124ef305841e81f540079d43'
HERE = Path(__file__).resolve().parent
SCOPE = {'tenantId': 'service-release', 'projectId': 'native-service'}
ATTRIBUTIONS = HERE.parents[2]/'compliance/crate-attributions.json'
RECOVERED = HERE.parents[2]/'compliance/recovered-crate-notices.json'  # outside every crate tree, so no crate scan adopts it


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def command(argv, cwd=HERE):
    return subprocess.check_output(argv, cwd=cwd, text=True, timeout=120).strip()


def repository_root():
    return Path(command(['git', 'rev-parse', '--show-toplevel']))


def scanner(checkout, revision):
    """The candidate's own flat-tar scanner: the checkout at the candidate revision, file unmodified (#92)."""
    if command(['git', 'rev-parse', 'HEAD'], checkout) != revision:
        raise ValueError('shared_scanner_source_mismatch')
    path = checkout/SCANNER_PATH
    original = subprocess.check_output(['git','show',revision+':'+SCANNER_PATH],cwd=checkout)
    if path.read_bytes() != original:
        raise ValueError('shared_scanner_modified')
    spec = importlib.util.spec_from_file_location('owner_release_scanner',path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def recovered_notice(name, version, checksum, base, manifest=RECOVERED):
    """Declared-license text omitted from a crate archive, recovered from that crate's own pinned VCS commit."""
    entry = next((e for e in json.loads(manifest.read_text())['entries'] if e['crate'] == name and e['version'] == version), None)
    if entry is None:
        return None
    if entry['crateChecksum'] != checksum:
        raise ValueError('recovered_notice_crate_mismatch')
    vcs = json.loads((base/'.cargo_vcs_info.json').read_text())
    if vcs['git']['sha1'] != entry['vcsCommit'] or vcs.get('path_in_vcs') != entry['pathInVcs']:
        raise ValueError('recovered_notice_vcs_mismatch')
    data = (manifest.parent/entry['file']).read_bytes()
    if sha(data) != entry['sha256']:
        raise ValueError('recovered_notice_hash_mismatch')
    return entry, data


def crate_attributions(name, version, checksum, manifest=ATTRIBUTIONS):
    """GeFi-committed attribution a crate's data terms require but its archive omits, pinned to the locked crate."""
    found = []
    for entry in json.loads(manifest.read_text())['entries']:
        if entry['crate'] != name or entry['version'] != version:
            continue
        if entry['crateChecksum'] != checksum:
            raise ValueError('crate_attribution_crate_mismatch')
        path = manifest.parent/entry['file']
        if not path.is_file():
            raise ValueError('crate_attribution_missing:'+entry['file'])
        data = path.read_bytes()
        if sha(data) != entry['sha256']:
            raise ValueError('crate_attribution_hash_mismatch')
        found.append((entry, data))
    return found


SLASH_INTERPRETATION = 'cargo_legacy_slash_read_as_or'
_SPDX_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9.+-]*')


def slash_as_or(declared):
    """Owner decision (#656): Cargo's legacy `A/B` license syntax means either license, recorded as `A OR B`.

    Only a plain list of license ids joined by `/` is rewritten; anything else is returned unchanged."""
    if not declared or '/' not in declared:
        return declared, None
    parts = [part.strip() for part in declared.split('/')]
    if not all(_SPDX_ID.fullmatch(part) for part in parts) or len(set(parts)) != len(parts):
        return declared, None
    return ' OR '.join(parts), SLASH_INTERPRETATION


FIRST_PARTY_LICENSE = 'Apache-2.0'
FIRST_PARTY_TEXTS = ('LICENSE', 'NOTICE')


def first_party_texts(base, root):
    """A GeFi crate's own LICENSE and NOTICE at its root, as committed.

    Only these two names are read: a recursive search would adopt files such as
    distribution/evidence/*/license-evidence.json, or build output under target/.
    """
    texts = []
    for name in FIRST_PARTY_TEXTS:
        f = base/name
        if not f.is_file() or f.is_symlink():
            continue
        relative = str(f.relative_to(root))
        if command(['git', 'status', '--porcelain', '--', relative], root) or not command(['git', 'ls-files', '--', relative], root):
            raise ValueError('first_party_notice_not_committed')
        texts.append((name, f.read_bytes(), 'gefi_source'))
    return texts


# #92 owner decision: ship the notices for what the toolchain links into the binary (the standard
# library), not the compiler's own. COPYRIGHT-library.html is Rust's notice for the standard library and
# its 31 out-of-tree crates, with their notice texts embedded. The library is Apache-2.0 OR MIT, and
# core's unicode tables are Unicode-3.0. MPL-2.0 (fortanix-sgx-abi) and BSD-2-Clause (a Fuchsia mutex)
# apply only to other targets. COPYRIGHT.html and the GPL/GCC/LLVM/NCSA/OFL/CC-BY-SA/ISC texts cover
# the compiler, LLVM and documentation, none of which ships in the binary.
TOOLCHAIN_LIBRARY_LICENSE = '(Apache-2.0 OR MIT) AND Unicode-3.0'
TOOLCHAIN_LIBRARY_TEXTS = ('COPYRIGHT-library.html', 'licenses/Apache-2.0.txt', 'licenses/MIT.txt', 'licenses/Unicode-3.0.txt')


def toolchain_library_texts(docs):
    """Exactly the selected standard-library notices from the toolchain sysroot; any missing one refuses."""
    texts = []
    for relative in TOOLCHAIN_LIBRARY_TEXTS:
        f = docs/relative
        if not f.is_file() or f.is_symlink():
            raise ValueError('toolchain_library_notice_missing:'+relative)
        texts.append((relative, f.read_bytes(), 'rust_toolchain_sysroot'))
    return texts


def tar_bytes(files):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode='w', format=tarfile.USTAR_FORMAT) as bundle:
        for name, content in sorted(files.items()):
            info=tarfile.TarInfo(name); info.size=len(content); info.mode=0o755 if name.startswith('bin/') else 0o644
            bundle.addfile(info,io.BytesIO(content))
    return output.getvalue()


def verify(archive, inventory, expected, reader):
    """Expected build receipt is independent trusted producer output, not package input."""
    scan=reader.scan_bytes(archive)
    if inventory['sourceRevision'] != expected['sourceRevision']:
        raise ValueError('build_source_identity_mismatch')
    if inventory['components'] != expected['components']:
        raise ValueError('build_component_closure_mismatch')
    with tarfile.open(fileobj=io.BytesIO(archive),mode='r:') as bundle:
        for member in bundle:
            name=member.name
            if re.search(r'(^|[/_.-])(private|witness|restricted|dataset|checkpoint|weights)([/_.-]|$)',name,re.I):
                raise ValueError('restricted_payload_path')
            data=bundle.extractfile(member).read()
            if re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----',data):
                raise ValueError('private_key_material')
            if name=='bin/gefi-zk-verifier' and sha(data)!=expected['normalBinarySha256']:
                raise ValueError('normal_binary_build_mismatch')
    observed={f['path']:f for f in scan['files']}
    declared={f['path']:{k:f[k] for k in ('path','sha256','bytes')} for f in inventory['files']}
    if observed!=declared:
        raise ValueError('package_file_coverage_mismatch')
    for component in inventory['components']:
        for text in component['requiredTexts']:
            if text['path'] not in observed or observed[text['path']]['sha256']!=text['sha256']:
                raise ValueError('required_notice_missing_or_changed')
    if inventory['candidate']['sha256']!=scan['artifactDigest'] or inventory['candidate']['bytes']!=scan['artifactBytes']:
        raise ValueError('candidate_artifact_mismatch')
    return scan


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--contracts',type=Path,default=None,help='candidate checkout holding the scanner; defaults to this repository')
    parser.add_argument('--upstream',type=Path,required=True)
    parser.add_argument('--toolchain',default='1.91.1')
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args(); out=args.out.resolve(); out.mkdir(parents=True,exist_ok=False)
    root=Path(command(['git','rev-parse','--show-toplevel'])); source=command(['git','rev-parse','HEAD'],root)
    if command(['git','status','--porcelain','--','platform/services/zk-verifier','platform/packages/service-contracts',SCANNER_PATH],root):
        raise SystemExit('commit service/packaging source before retaining evidence')
    contracts=(args.contracts or root).resolve(); upstream=args.upstream.resolve(); reader=scanner(contracts,source)
    if command(['git','rev-parse','HEAD'],upstream)!=UPSTREAM: raise ValueError('upstream_source_mismatch')
    manifest=HERE.parent/'Cargo.toml'; cargo=['cargo','+'+args.toolchain]
    # Default normal binary, no fault feature, no inherited feature selection.
    argv=cargo+['build','--release','--locked','--manifest-path',str(manifest),'--bin','gefi-zk-verifier','--message-format=json']
    build=subprocess.run(argv,cwd=root,capture_output=True,text=True,timeout=900)
    (out/'build.jsonl').write_text(build.stdout); (out/'build.stderr.txt').write_text(build.stderr); build.check_returncode()
    records=[json.loads(x) for x in build.stdout.splitlines() if x.startswith('{')]
    artifacts=[x for x in records if x.get('reason')=='compiler-artifact']
    actual=next(x for x in artifacts if x.get('executable') and x['target']['name']=='gefi-zk-verifier')
    if actual['features']: raise ValueError('normal_build_contains_unapproved_features')
    binary=Path(actual['executable']).read_bytes()
    rustc=command(['rustc','+'+args.toolchain,'-Vv'])
    host=next(line.split(': ',1)[1] for line in rustc.splitlines() if line.startswith('host: '))
    metadata=json.loads(command(cargo+['metadata','--locked','--format-version','1','--filter-platform',host,'--manifest-path',str(manifest)],root))
    locked=tomllib.loads((manifest.parent/'Cargo.lock').read_text())['package']
    compiled={x['package_id'] for x in artifacts}; problems=[]; files={'bin/gefi-zk-verifier':binary}; owners={'bin/gefi-zk-verifier':[]}; components=[]
    old=json.loads((upstream/'compliance/rust-dependencies.json').read_text())['dependencies']
    evidence=[]; recovered_used=[]; attributed=[]

    def add_component(identity,name,kind,version,license,origin,revision,digest,path,texts):
        component={'id':identity,'name':name,'kind':kind,'version':version,'scope':SCOPE,
          'source':{'repository':origin,'revision':revision,'artifactDigest':digest,'path':path},
          'payloadPaths':['bin/gefi-zk-verifier'],'embeddedIn':None if identity=='normal-service' else 'normal-service',
          'softwareLicenseExpression':license,'requiredTexts':[], 'intendedUses':['execute','redistribute_code'],
          'rightsDecisionId':None,'datasetPolicyDigest':None,
          'limitations':['Declared software metadata and preserved texts are not a trusted redistribution decision.']}
        owners['bin/gefi-zk-verifier'].append(identity); shipped=[]
        for relative,data,origin in texts:
            path='notices/'+identity+'/'+relative
            if len(path)>100: path='notices/'+identity+'/'+sha(relative.encode())[:12]+'-'+Path(relative).name[-40:]
            if path in files and files[path]!=data:raise ValueError('notice_path_collision')
            files[path]=data; owners.setdefault(path,[]).append(identity)
            component['requiredTexts'].append({'path':path,'sha256':sha(data),'role':'license' if 'licen' in relative.lower() or 'copying' in relative.lower() else 'notice'})
            shipped.append({**component['requiredTexts'][-1],'origin':origin})
        unresolved=[]
        if not license:unresolved.append('software_license_metadata_unavailable')
        if not texts:unresolved.append('required_notice_unavailable')
        problems.extend({'component':identity,'reason':r} for r in unresolved)
        # Three separate records: what the package declares, what text actually ships, what remains open.
        evidence.append({'componentId':identity,'name':name,'version':version,'declaredLicense':license,
                         'shippedEvidence':shipped,'unresolvedInterpretation':unresolved})
        components.append(component)

    add_component('normal-service','GeFi verifier and resident worker','native_package','0.1.0',FIRST_PARTY_LICENSE,
                  'https://github.com/GenerativeFinance/gefi',source,sha(binary),'platform/services/zk-verifier',
                  first_party_texts(HERE.parent,root))
    provenance=[]
    for package in sorted(metadata['packages'],key=lambda x:x['id']):
        identity='crate-'+sha(package['id'].encode())[:16]; base=Path(package['manifest_path']).parent
        match=next((x for x in locked if x['name']==package['name'] and x['version']==package['version'] and x.get('source')==package['source']),None)
        vendored = base.is_relative_to(manifest.parent/'vendor')
        local = package['source'] is None and not vendored
        source_hash=sha(encoded({str(f.relative_to(base)):sha(f.read_bytes()) for f in sorted(base.rglob('*.rs')) if 'target' not in f.parts}))
        checksum=match.get('checksum') if match else None
        if checksum:
            cache=base.parents[2]/'cache'/base.parent.name/(package['name']+'-'+package['version']+'.crate')
            if not cache.is_file() or sha(cache.read_bytes())!=checksum:problems.append({'component':identity,'reason':'registry_source_archive_unverified'})
        texts=[]
        preserved=next((x for x in old if x['name']==package['name'] and x['version']==package['version'] and x.get('sha256')==checksum),None)
        if preserved and not vendored:
            for notice in preserved['license_files']:
                data=(upstream/notice['path']).read_bytes()
                if sha(data)!=notice['sha256']:raise ValueError('upstream_notice_hash_mismatch')
                texts.append((notice['path'],data,'pinned_upstream_notice_inventory'))
        elif local:
            texts=first_party_texts(base,root)
        else:
            for f in sorted(base.rglob('*')):
                if f.is_file() and not f.is_symlink() and any(k in f.name.lower() for k in ['license','notice','copying','copyright']) and f.stat().st_size<=2**21:
                    texts.append((str(f.relative_to(base)),f.read_bytes(),'crate_source_archive'))
        if package['name']=='fzkml-core':texts=[('LICENSE',(upstream/'LICENSE').read_bytes(),'pinned_fzkml_checkout'),('LICENSE-MAP.md',(upstream/'LICENSE-MAP.md').read_bytes(),'pinned_fzkml_checkout')]
        if vendored:
            texts.append(('NOTICE-patches.md', (manifest.parent/'vendor/README.md').read_bytes(), 'gefi_dependency_patches'))
        if package.get('license_file'):
            f=base/package['license_file']
            if not any(data==f.read_bytes() for _,data,_ in texts):texts.append((f.name,f.read_bytes(),'cargo_license_file'))
        if not texts and checksum:
            found=recovered_notice(package['name'],package['version'],checksum,base)
            if found:
                entry,data=found; recovered_used.append(f"{entry['crate']}@{entry['version']}")
                texts.append((entry['upstreamPath'],data,'recovered_upstream_vcs:'+entry['repository']+'@'+entry['vcsCommit']))
        if checksum:
            for entry,data in crate_attributions(package['name'],package['version'],checksum):
                attributed.append(f"{entry['crate']}@{entry['version']}")
                texts.append((entry['shippedName'],data,'gefi_attribution:'+entry['requirement']))
        expression,interpretation=slash_as_or(package['license'])
        add_component(identity,package['name'],'code' if local else 'dependency',package['version'],expression,
          'https://github.com/GenerativeFinance/gefi' if local else 'https://github.com/FZKML/fzkml' if package['name']=='fzkml-core' else 'https://crates.io/crates/'+package['name'],
          source if local else UPSTREAM if package['name']=='fzkml-core' else None,checksum or source_hash,
          str(base.relative_to(root)) if local or vendored else package['name'],texts)
        if interpretation:
            # the record keeps the declared string; the inventory carries the owner's reading of it
            evidence[-1].update(declaredLicense=package['license'],recordedExpression=expression,interpretation=interpretation)
        provenance.append({'componentId':identity,'cargoPackageId':package['id'],'sourceChecksum':checksum,'sourceTreeRustSha256':source_hash,
                           'observedCompilerArtifact':package['id'] in compiled,'coverage':'Conservative target-resolved locked closure; includes build/test candidates, not a claim all are linked or other targets are covered.'})
    sysroot=Path(command(['rustc','+'+args.toolchain,'--print','sysroot']))
    docs=sysroot/'share/doc/rust'; texts=toolchain_library_texts(docs)
    add_component('rust-toolchain-notices','Rust standard library/runtime notices','dependency',args.toolchain,TOOLCHAIN_LIBRARY_LICENSE,
                  'https://github.com/rust-lang/rust',None,sha(encoded({n:sha(b) for n,b,_ in texts})),'library',texts)
    entries={f"{e['crate']}@{e['version']}" for e in json.loads(RECOVERED.read_text())['entries']}
    if entries-set(recovered_used):raise ValueError('recovered_notice_entry_unused')
    if {f"{e['crate']}@{e['version']}" for e in json.loads(ATTRIBUTIONS.read_text())['entries']}-set(attributed):raise ValueError('crate_attribution_entry_unused')
    archive=tar_bytes(files); scan=reader.scan_bytes(archive)
    inventory={'schemaVersion':'gefi.domain.v1','id':'normal-native-service','sourceRevision':source,
      'candidate':{'id':'normal-native-service-tar','sha256':scan['artifactDigest'],'bytes':scan['artifactBytes'],'mediaType':'application/x-tar'},
      'components':components,'files':[{**f,'componentIds':owners[f['path']]} for f in scan['files']]}
    expected={'sourceRevision':source,'normalBinarySha256':sha(binary),'components':components}
    verify(archive,inventory,expected,reader)
    (out/'inspection-only.tar').write_bytes(archive)
    for name,value in [('inventory.json',inventory),('expected-build.json',expected),('scan.json',scan),('cargo-provenance.json',provenance),('license-evidence.json',evidence)]:
        (out/name).write_text(json.dumps(value,indent=2)+'\n')
    report={'sourceRevision':source,'buildCommand':argv,'rustc':rustc,'target':host,
      'cargoLockSha256':sha((manifest.parent/'Cargo.lock').read_bytes()),'normalBinarySha256':sha(binary),'normalBinaryBytes':len(binary),
      'artifactSha256':sha(archive),'artifactBytes':len(archive),'componentCount':len(components),'packagedFiles':len(files),
      'compilerArtifactPackageCount':len(compiled),'recoveredNotices':sorted(recovered_used),
      'recoveredNoticeManifestSha256':sha(RECOVERED.read_bytes()),'sharedScannerSource':source,'upstreamSource':UPSTREAM,
      'integrity':'passed','releaseEligibility':'blocked','blockingFindings':problems,
      'rights':'No exact-candidate trusted software rights decisions supplied. Dataset/model permissions are separate; none are packaged.',
      'roles':['root verifier','resident native worker dispatched by the SAME normal executable'],
      'excluded':['resource-conformance binary','private keys','witnesses','datasets','model weights','container/OS base image'],
      'limitations':['Inspection bundle only; not approved for redistribution. No software license is assigned to GeFi source by this tool.',
                     'Host dynamic libraries are not bundled; this is not wheel, OCI or universal license compatibility evidence.']}
    report.update(crateAttributions=sorted(attributed),crateAttributionManifestSha256=sha(ATTRIBUTIONS.read_bytes()))
    (out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ['sourceRevision','componentCount','packagedFiles','integrity','releaseEligibility']}))


if __name__=='__main__':main()
