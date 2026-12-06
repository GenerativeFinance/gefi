// Build-only reader; no model, evaluation study or experiment executes here.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeScenarioRecord } from '../src/lib/m8/scenario-reference.ts';
const sourcePath='platform/evaluation/results/eng28/example-output.json';
const bytes=readFileSync(new URL('../../../evaluation/results/eng28/example-output.json',import.meta.url));
const source={path:sourcePath,revision:'3959dda6f8b9edf19fba3bb661a040c3ea861d0b',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
const record=decodeScenarioRecord(bytes.toString('utf8'));
const asset=JSON.stringify({schema:'gefi.web.recorded-scenario.v1',source,record},null,2)+'\n';
writeFileSync(new URL('../public/scenario-reference.json',import.meta.url),asset);
writeFileSync(new URL('../src/lib/m8/scenario-reference-manifest.json',import.meta.url),JSON.stringify({source,assetSha256:createHash('sha256').update(asset).digest('hex')},null,2)+'\n');
console.log('Extracted recorded ENG-28 reference; exact seed '+record.input.seed+'; no model execution.');
