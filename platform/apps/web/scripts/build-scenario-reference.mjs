// Build-only reader; no model, evaluation study or experiment executes here.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {fileURLToPath} from 'node:url';
import { decodeScenarioRecord, decodeStudyComparison } from '../src/lib/m8/scenario-reference.ts';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pins=JSON.parse(readFileSync(new URL('../src/lib/m8/scenario-reference-sources.json',import.meta.url)));
const readPinned=path=>{const bytes=readFileSync(new URL('../../../'+path.replace(/^platform\//,''),import.meta.url));if(sha(bytes)!==pins.files[path])throw new Error('Frozen reference source changed: '+path+'. Review its revision and digest explicitly.');return bytes;};
export function buildScenarioReference(){
 const sourcePath='platform/evaluation/results/eng28/example-output.json';
 const bytes=readPinned(sourcePath);
 const source={path:sourcePath,revision:pins.revision,sha256:sha(bytes),bytes:bytes.length};
 const record=decodeScenarioRecord(bytes.toString('utf8'));
 const finalBytes=readPinned('platform/evaluation/results/eng28/final-attempt-1.json');
 const protocolBytes=readPinned('platform/evaluation/protocols/eng28-cashflow-generator-v1.json');
 const final=JSON.parse(finalBytes),protocol=JSON.parse(protocolBytes);
 if(!/^USD, 2 minor digits;/.test(protocol.currency))throw new Error("Incompatible registered study currency/minor unit contract.");
 const unit=final.units.find(row=>row.id==='e089@2025-07');
 const money=value=>{if(!Number.isSafeInteger(value))throw new Error('Unsafe study monetary JSON number; preserve its source lexeme before parsing.');return String(value);};
 const quantiles=(value,method)=>({method,q05Minor:money(value.q05),q50Minor:money(value.q50),q95Minor:money(value.q95)});
 if(unit.actualMinor!==record.realised.cumulativeNetMinor||unit.origin!==record.input.origin||Object.values(unit.status).some(s=>s!=='computed'))throw new Error('Study and display reference do not share a computed synthetic unit.');
 const comparison=decodeStudyComparison({unit:unit.id,origin:unit.origin,horizonMonths:protocol.horizonMonths,paths:protocol.paths,currency:record.output.currency,modelVersion:final.generatorVersion,registeredSeed:protocol.seeds.registered,actualMinor:money(unit.actualMinor),model:quantiles(unit.model,'seasonal_ar_bootstrap'),baseline:quantiles(unit.baseline,protocol.baseline.id),sourceFinal:{path:'platform/evaluation/results/eng28/final-attempt-1.json',sha256:sha(finalBytes)},sourceProtocol:{path:'platform/evaluation/protocols/eng28-cashflow-generator-v1.json',sha256:sha(protocolBytes)}});
 const asset=JSON.stringify({schema:'gefi.web.recorded-scenario.v1',source,record,comparison},null,2)+'\n';
 return {asset,manifest:{source,assetSha256:sha(asset)}};
}
if(import.meta.url===`file://${process.argv[1]}`){
 const built=buildScenarioReference();
 writeFileSync(new URL('../public/scenario-reference.json',import.meta.url),built.asset);
 writeFileSync(new URL('../src/lib/m8/scenario-reference-manifest.json',import.meta.url),JSON.stringify(built.manifest,null,2)+'\n');
 console.log('Extracted recorded ENG-28 reference and registered comparison; no model execution.');
}
