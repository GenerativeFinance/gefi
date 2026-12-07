// Consume Session02's existing inventory and exact-artifact assessment unchanged.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const [contractsArg,outArg,python]=process.argv.slice(2);
if(!contractsArg||!outArg||!python)throw new Error('contracts checkout, evidence directory and actual Python required');
const contracts=resolve(contractsArg),out=resolve(outArg);
const source=execFileSync('git',['rev-parse','HEAD'],{cwd:contracts,encoding:'utf8'}).trim();
if(source!=='4e29ade5200b4ac1ec609635ce3b775d53eca13f')throw new Error('owner contract source mismatch');
if(execFileSync('git',['status','--porcelain','--','platform/packages/schemas/src/domain'],{cwd:contracts,encoding:'utf8'}).trim())throw new Error('owner contract source modified');
const {ComponentInventory,assessDistribution}=await import(pathToFileURL(join(contracts,'platform/packages/schemas/src/domain/components.ts')).href);
const inventory=ComponentInventory.parse(JSON.parse(readFileSync(join(out,'inventory.json'),'utf8')));
const reader={async scan(){
  // The accepted reader executes the scanner on actual tar bytes, not a caller's scan JSON.
  execFileSync(python,[join(contracts,'platform/ci/scan_release.py'),join(out,'inspection-only.tar'),'--output',join(out,'independent-scan.json')],{timeout:30000});
  return JSON.parse(readFileSync(join(out,'independent-scan.json'),'utf8'));
}};
const result=await assessDistribution(inventory,reader,{decision:()=>undefined,datasetPolicy:()=>undefined},new Date().toISOString(),
  {subjectId:'controlled-inspection',tenantId:'service-release',projectIds:['native-service'],permissions:['artifacts:publish']});
// Software terms and notices can now resolve (#92); candidate-bound rights decisions cannot exist yet, so they must still block.
if(result.status!=='blocked'||!result.failures.some((f:any)=>f.reason==='exact_component_rights_unresolved_or_prohibited'))throw new Error('unresolved real distribution unexpectedly accepted');
writeFileSync(join(out,'owner-assessment.json'),JSON.stringify({...result,sharedContractSource:source,scope:'Controlled local inspection; no production grant or publication decision.'},null,2)+'\n');
console.log(JSON.stringify({sourceRevision:inventory.sourceRevision,status:result.status,components:inventory.components.length,failures:result.failures.length,node:process.versions.node}));
