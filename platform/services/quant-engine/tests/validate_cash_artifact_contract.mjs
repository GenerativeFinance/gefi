// Executes the owner's pinned source, rather than a copied/reimplemented schema.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';

const [root, fixturePath] = process.argv.slice(2);
const owner = pathToFileURL(path.resolve(root) + path.sep).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (context.parentURL?.startsWith(owner) && specifier.startsWith('.') && !path.extname(specifier) && error.code === 'ERR_MODULE_NOT_FOUND') return nextResolve(specifier + '.ts', context);
      throw error;
    }
  },
  load(url, context, nextLoad) {
    if (url.startsWith(owner) && url.endsWith('.json')) {
      // Match the owner's bundler JSON-import semantics, retaining exact bytes
      // in provenance. This loader performs no financial calculation.
      return {format:'module',source:`export default JSON.parse(${JSON.stringify(fs.readFileSync(new URL(url),'utf8'))});`,shortCircuit:true};
    }
    return nextLoad(url, context);
  },
});
const {CashFlowArtifactV1,admitCashFlowArtifactV1} = await import(pathToFileURL(path.join(root,'platform/packages/schemas/src/financial-cash-v1.ts')));
const {digest} = await import(pathToFileURL(path.join(root,'platform/packages/schemas/src/domain/common.ts')));
const require = createRequire(pathToFileURL(path.join(root,'platform/packages/schemas/package.json')));
const zodVersion = require('zod/package.json').version;
const fixtures = JSON.parse(fs.readFileSync(fixturePath,'utf8'));
const observations=[];
for (const row of fixtures.cases) {
  const a=row.artifact;
  const context={subjectId:'synthetic-producer-validator',tenantId:a.scope.tenantId,projectIds:[a.scope.projectId],permissions:['runs:write']};
  const trusted={manifestId:a.manifestId,engineDigest:a.engineDigest,sourceRevision:a.sourceRevision,environmentDigest:a.environmentDigest,inputDigest:await digest('cash-input-v1',a.input)};
  assert.deepEqual(CashFlowArtifactV1.parse(a),a);
  assert.deepEqual(await admitCashFlowArtifactV1(a,context,trusted),a);
  assert.equal(a.result.reconciliationResidualMinor,'0');
  if (row.expected.periodClosingMinor) assert.deepEqual(a.result.periods.map(p=>p.closingMinor),row.expected.periodClosingMinor);
  if (row.expected.staticStatus) assert.equal(a.result.staticRunway.status,row.expected.staticStatus);
  if (row.expected.thresholdDate !== undefined) assert.equal(a.result.thresholdCrossing.date,row.expected.thresholdDate);
  if (row.expected.zeroDate !== undefined) assert.equal(a.result.zeroCashCrossing.date,row.expected.zeroDate);
  if (row.expected.pendingReceiptsMinor !== undefined) assert.equal(a.result.pendingReceiptsMinor,row.expected.pendingReceiptsMinor);
  let rejected=0;
  const mutate=structuredClone;
  for (const key of ['manifestId','engineDigest','environmentDigest','sourceRevision']) {
    const changed=mutate(a);changed[key]='0'.repeat(key==='sourceRevision'?40:64);
    await assert.rejects(()=>admitCashFlowArtifactV1(changed,context,trusted));rejected++;
  }
  await assert.rejects(()=>admitCashFlowArtifactV1(a,context,{...trusted,inputDigest:'f'.repeat(64)}));rejected++;
  const wrongScope=mutate(a);wrongScope.scope.tenantId='other-fixture-tenant';
  await assert.rejects(()=>admitCashFlowArtifactV1(wrongScope,context,trusted));rejected++;
  const missing=mutate(a);delete missing.input.growthPpm;
  await assert.rejects(()=>admitCashFlowArtifactV1(missing,context,trusted));rejected++;
  const badMoney=mutate(a);badMoney.input.openingCashMinor='NaN';
  await assert.rejects(()=>admitCashFlowArtifactV1(badMoney,context,trusted));rejected++;
  const substituted=mutate(a);substituted.input.monthlyPaymentsMinor=(BigInt(a.input.monthlyPaymentsMinor)+1n).toString();
  await assert.rejects(()=>admitCashFlowArtifactV1(substituted,context,trusted));rejected++;
  const proof=mutate(a);proof.proof={status:'passed'};
  await assert.rejects(()=>admitCashFlowArtifactV1(proof,context,trusted));rejected++;
  observations.push({id:row.id,ownerSchemaAccepted:true,syntheticStatelessAdmissionAccepted:true,negativeBindingsRejected:rejected,inputDigest:trusted.inputDigest,staticRunway:a.result.staticRunway,thresholdCrossing:a.result.thresholdCrossing,zeroCashCrossing:a.result.zeroCashCrossing});
}
assert.equal(observations.length,15);
console.log(JSON.stringify({scope:'synthetic_cash_artifact_contract_validation',status:'passed',realRunAdmitted:false,realReceiptCreated:false,catalogueAvailabilityChanged:false,zodVersion,cases:observations}));
