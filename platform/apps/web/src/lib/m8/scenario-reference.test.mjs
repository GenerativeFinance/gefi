import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {decodeScenarioRecord,scenarioMoney,referenceChartValues,referenceDistribution,scenarioDraftErrors,DEFAULT_SCENARIO_DRAFT,decodeStudyComparison} from './scenario-reference.ts';
import {buildScenarioReference} from '../../../scripts/build-scenario-reference.mjs';
const raw=readFileSync(new URL('../../../../../evaluation/results/eng28/example-output.json',import.meta.url),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const source=decodeScenarioRecord(raw);
const assetBytes=readFileSync(new URL('../../../public/scenario-reference.json',import.meta.url));
const asset=JSON.parse(assetBytes);
const manifest=JSON.parse(readFileSync(new URL('./scenario-reference-manifest.json',import.meta.url)));

test('the browser artifact preserves the exact int64 seed and every source value with checked digests',()=>{
 assert.equal(source.input.seed,'447553635756223879');
 assert.notEqual(String(JSON.parse(raw).input.seed),source.input.seed);
 assert.deepEqual(asset.record,source);
 assert.equal(asset.source.sha256,sha(raw));
 assert.equal(asset.source.bytes,Buffer.byteLength(raw));
 assert.deepEqual(manifest.source,asset.source);
 assert.equal(manifest.assetSha256,sha(assetBytes));
 assert.equal(buildScenarioReference().asset,assetBytes.toString());
 assert.deepEqual(buildScenarioReference().manifest,manifest);
 assert.equal(source.output.experimentStatus,'not_run');
 assert.equal(source.output.assurance,'unsupported_complete_workload');
});
test('18 exact monetary identities and three nearest-rank quantiles reconcile independently from flows',()=>{
 let checked=0;
 const endings=[];
 for(const path of source.output.paths){let cash=BigInt(source.input.openingCashMinor);for(let i=0;i<6;i++){cash+=BigInt(path.receiptsMinor[i])-BigInt(path.paymentsMinor[i]);assert.equal(cash,BigInt(path.closingCashMinor[i]));checked++;}endings.push(cash-BigInt(source.input.openingCashMinor));}
 assert.equal(checked,18);
 endings.sort((a,b)=>a<b?-1:a>b?1:0);
 assert.deepEqual(endings.map(String),['-12591688','-11175555','-9581785']);
 assert.deepEqual(Object.values(source.output.cumulativeNetMinorQuantiles),endings.map(String));
 assert.equal(scenarioMoney('-12591688'),'−125,916.88 USD');
 assert.equal(scenarioMoney('0'),'0.00 USD');
 assert.equal(scenarioMoney('1'),'0.01 USD');
 assert.equal(scenarioMoney('9223372036854775807'),'92,233,720,368,547,758.07 USD');
});
test('incomplete, malformed, mismatched, stale-cutoff and non-reconciling records are unavailable',()=>{
 const mutate=fn=>{const x=structuredClone(source);fn(x);return JSON.stringify(x);};
 for(const fn of [x=>x.output.paths[0].closingCashMinor.pop(),x=>x.output.paths[0].receiptsMinor[0]='-1',x=>x.output.paths[0].closingCashMinor[0]='0',x=>x.output.paths[0].paymentsMinor[0]='NaN',x=>x.output.currency='EUR',x=>x.input.openingCashMinor='-1',x=>delete x.input.openingCashMinor,x=>x.input.origin='2025-02-29',x=>x.output.horizonMonths[1]='2025-09',x=>x.input.historyLast='2025-07',x=>x.input.historyMonths=77,x=>x.output.cumulativeNetMinorQuantiles['0.5']='-10000000',x=>x.output.projectedZeroCash.pathsCrossing=1,x=>x.input.seed='9223372036854775808']) assert.throws(()=>decodeScenarioRecord(mutate(fn)));
});
test('chart geometry refuses unsafe integer conversion while exact money display remains available',()=>{
 const copy=structuredClone(source);copy.output.paths[0].closingCashMinor[0]='9007199254740992';
 assert.equal(referenceChartValues(copy),null);
 assert.equal(referenceChartValues(source).length,3);
 assert.equal(source.output.paths[0].closingCashMinor[0],'22187420');
});
test('request configuration refuses invalid counts, seeds, data/task and assurance without mutation',()=>{
 const valid=Object.freeze({...DEFAULT_SCENARIO_DRAFT});
 assert.deepEqual(scenarioDraftErrors(valid),{});
 for(const value of ['', '0','-1','1.5','5001','NaN','1e3'])assert.ok(scenarioDraftErrors({...valid,paths:value}).paths);
 for(const value of ['', '0','-1','25','1.5'])assert.ok(scenarioDraftErrors({...valid,horizon:value}).horizon);
 for(const value of ['', '-1','1.5','1e10','9223372036854775808'])assert.ok(scenarioDraftErrors({...valid,seed:value}).seed);
 for(const seed of ['0','447553635756223879','9223372036854775807'])assert.deepEqual(scenarioDraftErrors({...valid,seed}),{});
 for(const data of ['none','incompatible','no_access','stale'])assert.ok(scenarioDraftErrors({...valid,data}).data);
 assert.ok(scenarioDraftErrors({...valid,task:'synthetic_ledger'}).task);
 assert.ok(scenarioDraftErrors({...valid,assurance:'proof_required'}).assurance);
 assert.deepEqual(valid,DEFAULT_SCENARIO_DRAFT);
});

test('registered model/baseline comparison keeps unit, method, population and signed minor-unit delta',()=>{
 const c=decodeStudyComparison(asset.comparison);
 assert.equal(c.unit,'e089@2025-07');assert.equal(c.paths,500);assert.equal(c.registeredSeed,8701);
 assert.equal(c.model.method,'seasonal_ar_bootstrap');assert.equal(c.baseline.method,'seasonal_naive_bootstrap');
 assert.equal(BigInt(c.model.q50Minor)-BigInt(c.baseline.q50Minor),-5356366n);
 assert.equal(scenarioMoney(BigInt(c.model.q50Minor)-BigInt(c.baseline.q50Minor)),'−53,563.66 USD');
 assert.equal(c.actualMinor,String(source.realised.cumulativeNetMinor));
 for(const change of [x=>x.currency='EUR',x=>x.paths=3,x=>x.model.q05Minor='0',x=>x.horizonMonths=12]){const x=structuredClone(c);change(x);assert.throws(()=>decodeStudyComparison(x));}
});


test("the chart description uses the retained window and exact terminal cash range", () => {
  assert.deepEqual(referenceDistribution(source), {
    firstMonth: "2025-07", lastMonth: "2025-12", pathCount: 3,
    scope: "3 retained synthetic paths · 6 monthly periods · 2025-07 to 2025-12",
    ending: "In 2025-12, closing cash ranges from 110,015.28 USD to 140,114.31 USD across the retained paths.",
  });
});

test("a complete shorter fixture uses its own ending month and describes tied endings", () => {
  const fixture = structuredClone(source);
  fixture.input.condition = fixture.input.condition.slice(0, 1);
  fixture.output.condition = fixture.output.condition.slice(0, 1);
  fixture.output.horizonMonths = fixture.output.horizonMonths.slice(0, 1);
  const template = fixture.output.paths[0];
  fixture.output.paths = fixture.output.paths.map(() => ({
    receiptsMinor: template.receiptsMinor.slice(0, 1),
    paymentsMinor: template.paymentsMinor.slice(0, 1),
    closingCashMinor: template.closingCashMinor.slice(0, 1),
  }));
  fixture.output.cumulativeNetMinorQuantiles = { "0.05": "-1405796", "0.5": "-1405796", "0.95": "-1405796" };
  assert.deepEqual(referenceDistribution(decodeScenarioRecord(JSON.stringify(fixture))), {
    firstMonth: "2025-07", lastMonth: "2025-07", pathCount: 3,
    scope: "3 retained synthetic paths · 1 monthly period · 2025-07",
    ending: "All 3 paths end at 221,874.20 USD.",
  });
});

test("missing paths or truncated windows withhold the distribution with a coverage reason", () => {
  const withoutPaths = structuredClone(source);
  withoutPaths.output.paths = [];
  assert.throws(() => decodeScenarioRecord(JSON.stringify(withoutPaths)), /found 0 of 3 declared paths/);
  const partialWindow = structuredClone(source);
  partialWindow.output.horizonMonths.pop();
  assert.throws(() => decodeScenarioRecord(JSON.stringify(partialWindow)), /found 5 reporting months for 6 requested months/);
  const partialPath = structuredClone(source);
  partialPath.output.paths[0].closingCashMinor.pop();
  assert.throws(() => decodeScenarioRecord(JSON.stringify(partialPath)), /every path must cover all 6 reporting months/);
});


test("equal terminal cash can still conceal variation earlier in the retained window", () => {
  const fixture = structuredClone(source);
  const ending = fixture.output.paths[0].closingCashMinor.at(-1);
  for (const path of fixture.output.paths.slice(1)) {
    const difference = BigInt(ending) - BigInt(path.closingCashMinor.at(-1));
    if (difference > 0n) path.receiptsMinor[5] = String(BigInt(path.receiptsMinor[5]) + difference);
    else path.paymentsMinor[5] = String(BigInt(path.paymentsMinor[5]) - difference);
    path.closingCashMinor[5] = ending;
  }
  fixture.output.cumulativeNetMinorQuantiles = { "0.05": "-11175555", "0.5": "-11175555", "0.95": "-11175555" };
  assert.equal(referenceDistribution(decodeScenarioRecord(JSON.stringify(fixture))).ending,
    "All 3 paths end at 124,176.61 USD. Closing cash differs earlier in the window.");
});
