import {readFileSync,writeFileSync} from 'node:fs';
import {canonical,bytesDigest,digest} from '@gefi/schemas/domain/common';
const root=new URL('../../../',import.meta.url);
const source=new URL('evaluation/results/property-refinance-2026-12-08/controls.json',root);
const archive=JSON.parse(readFileSync(source));
const cases=await Promise.all(archive.cases.map(async row=>({...row,binding:{
 payloadSha256:await bytesDigest(new TextEncoder().encode(canonical(row))),
 contextDigest:await digest('configuration',{modelVersion:archive.modelVersion,input:row.input,plan:row.plan})
}})));
writeFileSync(new URL('src/lib/m8/property-refinance.json',new URL('../',import.meta.url)),JSON.stringify({scope:archive.scope,modelVersion:archive.modelVersion,
 archive:{path:'evaluation/results/property-refinance-2026-12-08/controls.json',sha256:await bytesDigest(readFileSync(source))},cases},null,2)+'\n');
