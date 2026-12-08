// Package existing public #898 records byte-for-byte. No producer/study execution.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../../../../',import.meta.url));
const web=join(root,'platform/apps/web');
const source='platform/docs/financial/evidence/project-schedule-provenance-2026-12-08/readbacks/';
const names={retained:'base-shared-readback.json',moved:'moved-operation-candidate.json',missing:'missing-covenant-candidate.json'};
const records={},pins={};
for(const [id,file] of Object.entries(names)){
 const bytes=readFileSync(join(root,source,file));records[id]=bytes.toString('utf8');
 pins[id]={source:source+file,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
}
const archive=JSON.stringify({schema:'gefi.public.project-scenario-reference.v1',records},null,2)+'\n';
const href='/evidence/project-finance/scenario-reference-v1.json';
mkdirSync(join(web,'public/evidence/project-finance'),{recursive:true});
writeFileSync(join(web,'public',href),archive);
writeFileSync(join(web,'src/lib/m8/project-scenario-archive.json'),archive);
writeFileSync(join(web,'src/lib/m8/project-scenario-pins.json'),JSON.stringify({href,sha256:createHash('sha256').update(archive).digest('hex'),bytes:Buffer.byteLength(archive),records:pins},null,2)+'\n');
console.log('Packaged three existing public records; no new run or scoring.');
