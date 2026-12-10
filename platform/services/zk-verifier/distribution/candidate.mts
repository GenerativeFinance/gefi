// The exact candidate's own assessment rules (#92): before any rule runs, the evidence
// directory, the tar bytes and the rule checkout must all name one source revision and
// one candidate digest. A stale or mismatched candidate is refused, never assessed.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Every file the assessment executes: the component rules with the domain modules they
// import, and the flat-tar scanner the reader runs on the actual bytes.
export const RULE_PATHS=['platform/packages/schemas/src/domain','platform/ci/scan_release.py'] as const;

export class CandidateRefused extends Error{
  constructor(readonly reason:string,detail:string){super(`${reason}: ${detail}`);}
}

const git=(checkout:string,args:string[])=>execFileSync('git',args,{cwd:checkout,encoding:'utf8'}).trim();
const json=(out:string,name:string)=>{
  try{return JSON.parse(readFileSync(join(out,name),'utf8'));}
  catch(error){throw new CandidateRefused('candidate_evidence_unreadable',`${name}: ${(error as Error).message}`);}
};

export type CandidateBinding={sourceRevision:string;candidateSha256:string;candidateBytes:number;ruleSource:string};

export function bindCandidate(checkout:string,out:string):CandidateBinding{
  const inventory=json(out,'inventory.json'),expected=json(out,'expected-build.json'),report=json(out,'report.json');
  const source=inventory?.sourceRevision;
  if(typeof source!=='string'||!/^[0-9a-f]{40}$/.test(source))throw new CandidateRefused('candidate_source_revision_invalid',String(source));
  for(const [name,value] of [['expected-build.json',expected?.sourceRevision],['report.json',report?.sourceRevision]] as const)
    if(value!==source)throw new CandidateRefused('candidate_source_revision_mismatch',`${name} names ${value}, inventory names ${source}`);
  let tar:Buffer;
  try{tar=readFileSync(join(out,'inspection-only.tar'));}
  catch(error){throw new CandidateRefused('candidate_evidence_unreadable',`inspection-only.tar: ${(error as Error).message}`);}
  const sha256=createHash('sha256').update(tar).digest('hex');
  // A stale directory keeps an inventory from one build beside the bytes of another.
  if(inventory?.candidate?.sha256!==sha256||inventory?.candidate?.bytes!==tar.length)
    throw new CandidateRefused('candidate_bytes_mismatch',`inventory names ${inventory?.candidate?.sha256}/${inventory?.candidate?.bytes}, tar is ${sha256}/${tar.length}`);
  if(report?.artifactSha256!==sha256)throw new CandidateRefused('candidate_bytes_mismatch',`report.json names ${report?.artifactSha256}, tar is ${sha256}`);
  // The rules are the candidate's own: the checkout is at the candidate revision, unmodified.
  const head=git(checkout,['rev-parse','HEAD']);
  if(head!==source)throw new CandidateRefused('assessment_rules_not_candidate_revision',`checkout is at ${head}, candidate is ${source}`);
  const dirty=git(checkout,['status','--porcelain','--untracked-files=all','--',...RULE_PATHS]);
  if(dirty)throw new CandidateRefused('assessment_rules_modified',dirty.split('\n').join('; '));
  for(const path of RULE_PATHS)
    if(!git(checkout,['ls-files','--',path]))throw new CandidateRefused('assessment_rules_missing',path);
  return {sourceRevision:source,candidateSha256:sha256,candidateBytes:tar.length,ruleSource:head};
}
