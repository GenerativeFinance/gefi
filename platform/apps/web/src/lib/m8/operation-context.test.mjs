import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deploymentContextHref, deploymentState, readOperationContext, jobContextHref, jobExampleHref, originDeploymentState } from './operation-context.ts';
const query = href => Object.fromEntries(new URL(href, 'http://example.test').searchParams);
test('every selected deployment state round-trips to review and evidence without invented run or artifact', async () => {
  for (const state of ['degraded', 'deployed', 'stale', 'rollback_failed', 'retired']) for (const destination of ['reviews', 'evidence']) {
    const href = deploymentContextHref(destination, state);
    assert.ok(href.startsWith('/' + destination + '/operation?'));
    const context = await readOperationContext(query(href));
    assert.equal(context.kind, 'deployment'); assert.equal(context.state, state);
    assert.equal(context.returnHref, `/deployments?state=${state}#release-heading`);
    assert.equal(query(href).run, 'unavailable'); assert.equal(query(href).artifact, 'unavailable');
  }
});
test('cancel-pending, recovered and failed jobs preserve their own run and exact example independently of deployment origin', async () => {
  for (const example of ['cancel-requested', 'retry-running', 'resource-limit']) {
    const context = await readOperationContext(query(jobContextHref('reviews', example, 'stale')));
    assert.equal(context.kind, 'job'); assert.equal(context.runId, 'sample-run-' + example);
    assert.equal(query(context.evidenceHref).artifact, 'unavailable'); assert.equal(context.origin, 'stale');
    assert.equal(context.returnHref, jobExampleHref(example, 'stale') + '#job-summary-heading');
    const evidence = await readOperationContext(query(context.evidenceHref));
    assert.equal(evidence.jobId, context.jobId);
    assert.equal(evidence.runId, context.runId);
  }
});
test('tampered identity, unknown state, repeated query and fabricated artifact cannot silently open a different result', async () => {
  const good = query(deploymentContextHref('reviews', 'stale'));
  assert.equal(await readOperationContext({...good,state:undefined}), null);
  for (const field of ['deployment','project','model','version','run','artifact','state']) {
    assert.equal(await readOperationContext({...good,[field]:'other'}), null);
  }
  assert.equal(await readOperationContext({...good, state:['stale','deployed']}),null);
  const job = query(jobContextHref('evidence','cancel-requested','stale'));
  for (const field of ['job','run','artifact','example','originDeployment','originState']) assert.equal(await readOperationContext({...job,[field]:'other'}),null);
  assert.equal(deploymentState(['stale']),null); assert.equal(deploymentState('other'),null);
  assert.equal(originDeploymentState({originDeployment:'DEP-009'}),null);
});
