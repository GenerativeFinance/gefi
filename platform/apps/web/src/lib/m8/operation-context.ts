import { DEPLOYMENT_STATES, RELEASE, type DeploymentState } from './deployment-preview';
import { jobHistoryExamples } from './job-history-examples';
export type ContextQuery = Record<string, string | string[] | undefined>;
export type Destination = 'reviews' | 'evidence';
export function deploymentState(value: string | string[] | undefined): DeploymentState | null {
  return value === undefined ? 'degraded' : typeof value === 'string' && Object.hasOwn(DEPLOYMENT_STATES, value) ? value as DeploymentState : null;
}
export function deploymentContextHref(destination: Destination, state: DeploymentState) {
  return `/${destination}/operation?${new URLSearchParams({ kind: 'deployment', deployment: RELEASE.deployment, project: RELEASE.project, model: RELEASE.model, version: RELEASE.version, state, run: 'unavailable', artifact: 'unavailable' })}`;
}
export function deploymentReturnHref(state: DeploymentState) { return `/deployments?state=${state}#release-heading`; }
export function jobContextHref(destination: Destination, example: string, originState?: DeploymentState) {
  const query = new URLSearchParams({ kind: 'job', example, job: 'sample-' + example, run: 'sample-run-' + example, artifact: 'unavailable' });
  if (originState) { query.set('originDeployment', RELEASE.deployment); query.set('originState', originState); }
  return `/${destination}/operation?${query}`;
}
export function jobExampleHref(example: string, originState?: DeploymentState) {
  const query = new URLSearchParams({ example });
  if (originState) { query.set('originDeployment', RELEASE.deployment); query.set('originState', originState); }
  return `/deployments/jobs?${query}`;
}
/** Origin is a navigation reference, never evidence that an unrelated job belongs to a deployment. */
export function originDeploymentState(query: ContextQuery): DeploymentState | null {
  return query.originDeployment === RELEASE.deployment && query.originState !== undefined ? deploymentState(query.originState) : null;
}
export async function readOperationContext(query: ContextQuery) {
  if (Object.values(query).some(value => Array.isArray(value))) return null;
  if (query.kind === 'deployment') {
    const state = deploymentState(query.state);
    if (typeof query.state !== 'string' || !state || query.deployment !== RELEASE.deployment || query.project !== RELEASE.project || query.model !== RELEASE.model || query.version !== RELEASE.version || query.run !== 'unavailable' || query.artifact !== 'unavailable') return null;
    return { kind: 'deployment' as const, state, returnHref: deploymentReturnHref(state), reviewHref: deploymentContextHref('reviews', state), evidenceHref: deploymentContextHref('evidence', state) };
  }
  if (query.kind === 'job' && typeof query.example === 'string' && Object.hasOwn(jobHistoryExamples, query.example)) {
    const jobId = "sample-" + query.example, runId = "sample-run-" + query.example;
    const origin = originDeploymentState(query);
    if (query.job !== jobId || query.run !== runId || query.artifact !== 'unavailable' || ((query.originDeployment !== undefined || query.originState !== undefined) && !origin)) return null;
    return { kind: 'job' as const, jobId, runId, example: query.example, origin, returnHref: jobExampleHref(query.example, origin ?? undefined) + '#job-summary-heading', reviewHref: jobContextHref('reviews', query.example, origin ?? undefined), evidenceHref: jobContextHref('evidence', query.example, origin ?? undefined) };
  }
  return null;
}
