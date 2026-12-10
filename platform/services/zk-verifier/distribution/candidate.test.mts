// Synthetic fixtures only: a throwaway git checkout and a tiny tar, no real package (#92).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bindCandidate,CandidateRefused,RULE_PATHS} from './candidate.mts';

const git=(cwd:string,...args:string[])=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();

function fixture(){
  const root=mkdtempSync(join(tmpdir(),'candidate-'));
  const checkout=join(root,'checkout'),out=join(root,'out');
  mkdirSync(join(checkout,'platform/packages/schemas/src/domain'),{recursive:true});
  mkdirSync(join(checkout,'platform/ci'),{recursive:true});
  writeFileSync(join(checkout,'platform/packages/schemas/src/domain/components.ts'),'export const rules = 1;\n');
  writeFileSync(join(checkout,'platform/ci/scan_release.py'),'# synthetic scanner\n');
  git(checkout,'init','-q');
  git(checkout,'-c','user.email=fixture@example.invalid','-c','user.name=fixture','add','.');
  git(checkout,'-c','user.email=fixture@example.invalid','-c','user.name=fixture','commit','-q','-m','candidate');
  const revision=git(checkout,'rev-parse','HEAD');
  mkdirSync(out);
  const tar=Buffer.from('synthetic candidate bytes\n');
  const sha=createHash('sha256').update(tar).digest('hex');
  writeFileSync(join(out,'inspection-only.tar'),tar);
  writeFileSync(join(out,'inventory.json'),JSON.stringify({sourceRevision:revision,candidate:{sha256:sha,bytes:tar.length}}));
  writeFileSync(join(out,'expected-build.json'),JSON.stringify({sourceRevision:revision}));
  writeFileSync(join(out,'report.json'),JSON.stringify({sourceRevision:revision,artifactSha256:sha}));
  return {root,checkout,out,revision,sha,bytes:tar.length};
}

function refused(checkout:string,out:string,reason:string){
  assert.throws(()=>bindCandidate(checkout,out),(error:unknown)=>error instanceof CandidateRefused&&error.reason===reason);
}

function rewrite(path:string,change:(value:any)=>void){
  const value=JSON.parse(readFileSync(path,'utf8'));change(value);writeFileSync(path,JSON.stringify(value));
}

test('a matched candidate binds to its own revision and bytes',()=>{
  const f=fixture();
  try{
    assert.deepEqual(bindCandidate(f.checkout,f.out),{sourceRevision:f.revision,candidateSha256:f.sha,candidateBytes:f.bytes,ruleSource:f.revision});
    assert.deepEqual([...RULE_PATHS],['platform/packages/schemas/src/domain','platform/ci/scan_release.py']);
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('stale tar bytes beside an older inventory are refused',()=>{
  const f=fixture();
  try{
    writeFileSync(join(f.out,'inspection-only.tar'),'a later build\n');
    refused(f.checkout,f.out,'candidate_bytes_mismatch');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('same-length different tar bytes are refused',()=>{
  const f=fixture();
  try{
    const tar=readFileSync(join(f.out,'inspection-only.tar'));tar[0]^=1;
    writeFileSync(join(f.out,'inspection-only.tar'),tar);
    refused(f.checkout,f.out,'candidate_bytes_mismatch');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('an inventory from another build is refused even when the report matches the tar',()=>{
  const f=fixture();
  try{
    const tar=Buffer.from('a rebuilt candidate\n');
    writeFileSync(join(f.out,'inspection-only.tar'),tar);
    rewrite(join(f.out,'report.json'),(r)=>{r.artifactSha256=createHash('sha256').update(tar).digest('hex');});
    refused(f.checkout,f.out,'candidate_bytes_mismatch');
    rewrite(join(f.out,'inventory.json'),(r)=>{r.candidate={sha256:createHash('sha256').update(tar).digest('hex'),bytes:tar.length+1};});
    refused(f.checkout,f.out,'candidate_bytes_mismatch');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('a report from another candidate is refused',()=>{
  const f=fixture();
  try{
    rewrite(join(f.out,'report.json'),(r)=>{r.artifactSha256='0'.repeat(64);});
    refused(f.checkout,f.out,'candidate_bytes_mismatch');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('an inventory, build receipt or report naming another revision is refused',()=>{
  for(const name of ['expected-build.json','report.json']){
    const f=fixture();
    try{
      rewrite(join(f.out,name),(r)=>{r.sourceRevision='f'.repeat(40);});
      refused(f.checkout,f.out,'candidate_source_revision_mismatch');
    }finally{rmSync(f.root,{recursive:true,force:true});}
  }
  const f=fixture();
  try{
    rewrite(join(f.out,'inventory.json'),(r)=>{r.sourceRevision='main';});
    refused(f.checkout,f.out,'candidate_source_revision_invalid');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('rules from a different revision than the candidate are refused',()=>{
  const f=fixture();
  try{
    writeFileSync(join(f.checkout,'platform/ci/scan_release.py'),'# newer scanner\n');
    git(f.checkout,'-c','user.email=fixture@example.invalid','-c','user.name=fixture','commit','-q','-am','newer rules');
    refused(f.checkout,f.out,'assessment_rules_not_candidate_revision');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('modified, added or missing rule files are refused at the candidate revision',()=>{
  const cases:[string,(checkout:string)=>void][]=[
    ['assessment_rules_modified',(c)=>writeFileSync(join(c,'platform/packages/schemas/src/domain/components.ts'),'export const rules = 2;\n')],
    ['assessment_rules_modified',(c)=>writeFileSync(join(c,'platform/packages/schemas/src/domain/extra.ts'),'export {};\n')],
    ['assessment_rules_modified',(c)=>writeFileSync(join(c,'platform/ci/scan_release.py'),'# patched\n')],
  ];
  for(const [reason,change] of cases){
    const f=fixture();
    try{change(f.checkout);refused(f.checkout,f.out,reason);}
    finally{rmSync(f.root,{recursive:true,force:true});}
  }
  const f=fixture();
  try{
    git(f.checkout,'rm','-q','platform/ci/scan_release.py');
    git(f.checkout,'-c','user.email=fixture@example.invalid','-c','user.name=fixture','commit','-q','-m','drop scanner');
    const revision=git(f.checkout,'rev-parse','HEAD');
    for(const name of ['inventory.json','expected-build.json','report.json'])rewrite(join(f.out,name),(r)=>{r.sourceRevision=revision;});
    refused(f.checkout,f.out,'assessment_rules_missing');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('missing evidence is refused, not assessed',()=>{
  for(const name of ['inventory.json','expected-build.json','report.json','inspection-only.tar']){
    const f=fixture();
    try{rmSync(join(f.out,name));refused(f.checkout,f.out,'candidate_evidence_unreadable');}
    finally{rmSync(f.root,{recursive:true,force:true});}
  }
});
