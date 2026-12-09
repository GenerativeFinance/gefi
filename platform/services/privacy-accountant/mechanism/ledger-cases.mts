/** The six public-fixture cases that compose the discrete Gaussian component with S01's existing durable ledger (#64).
 * `ledger.mts` (driven by `run.py --owner`) and `packages/db/tests/privacy-mechanism-ledger.test.ts` (counted in the
 * PostgreSQL tier) both run these exact steps, in order, against a disposable database. Every dependency is injected so
 * either caller can supply the owner modules it trusts. No policy is activated beyond this fixture's own scope row,
 * and no participant or live data is read. */
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const CASES = [
  'actual_randomized_artifact_staged_and_digest_checked',
  'two_concurrent_identical_reservations_share_one_identity',
  'new_randomized_bytes_cannot_reuse_release_identity',
  'two_possible_disclosure_racers_charge_once',
  'failure_after_disclosure_does_not_refund',
  'new_repository_retry_preserves_receipt_and_expenditure',
] as const;

/* eslint-disable @typescript-eslint/no-explicit-any */
export type CompositionDependencies = {
  url: string; migrationsFolder: string; mechanismPython: string; accountantPython: string; accountantRoot: string; sourceRevision: string;
  postgres: (url: string) => any; drizzle: (db: any) => any; migrate: (db: any, options: {migrationsFolder: string}) => Promise<void>;
  postgresRepository: (url: string) => any; privacyExposureLedger: (repository: any, tenantId: string, options: any) => any;
  pythonReferenceAccountant: (options: {python: string; accountantRoot: string; expectedSourceRevision: string}) => (...args: any[]) => Promise<any>;
  accountantVersion: string; canonical: (value: unknown) => string;
};

export const POLICY = {clip_norm: 1, noise_multiplier: 2, dimensions: 2, roster_size: 3, query: 'mean', profile: 'gefi.central-gaussian.zero-out.v1',
  adjacency: 'zero_out_one_participant_slot', sampling_rate: 1};
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

export function mechanismLedgerComposition(deps: CompositionDependencies) {
  const parsed = new URL(deps.url);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.pathname.endsWith('_test'), 'dedicated loopback *_test database required');
  const produce = () => {
    const child = spawnSync(deps.mechanismPython, [join(here, 'mechanism.py')], {
      input: JSON.stringify({policy: POLICY, vectors: [[3, 4], [-3, 4], [0, -1]], allowContrib: true}), encoding: 'utf8', timeout: 30000, maxBuffer: 65536});
    assert.equal(child.status, 0, 'mechanism sampler backend unavailable: ' + (child.stdout || child.stderr || child.error?.message || ''));
    assert.equal(child.stderr, '');
    const result = JSON.parse(child.stdout); assert.equal(result.mechanism.samplerExecuted, true); assert.equal(result.mechanism.rhoUpperBound <= .125, true);
    return {content: child.stdout as string, digest: sha(child.stdout), result};
  };
  const org = randomUUID(), user = randomUUID(), scope = randomUUID(), model = randomUUID(), round = randomUUID();
  const principal = {organizationId: org, userId: user, subject: 'github|mechanism-fixture', email: 'mechanism@example.test', role: 'admin'};
  const db = deps.postgres(deps.url), repo = deps.postgresRepository(deps.url);
  const pureAccount = deps.pythonReferenceAccountant({python: deps.accountantPython, accountantRoot: deps.accountantRoot, expectedSourceRevision: deps.sourceRevision});
  const accountantObservations: Array<{wallMs: number; status: string}> = [];
  const account = async (...args: any[]) => {
    const start = performance.now();
    try { const result = await pureAccount(...args); accountantObservations.push({wallMs: performance.now() - start, status: 'passed'}); return result; }
    catch (error) { accountantObservations.push({wallMs: performance.now() - start, status: 'unavailable'}); throw error; }
  };
  const parallelism = 2;
  const ledger = (repository = repo) => deps.privacyExposureLedger(repository, org, {account,
    verifyStagedArtifact: (state: any, modelId: string, digest: string) => state.artifacts.some((a: any) => a.modelId === modelId && a.sha256 === digest && sha(a.content) === digest)});
  const stage = (item: ReturnType<typeof produce>) => db`insert into artifacts(organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values(${org},${model},'version_snapshot',1,${item.content},${item.digest},'application/json',${user})`;
  const state: {first?: ReturnType<typeof produce>; input?: {roundId: string; operationKey: string; artifactDigest: string}; release?: any; charged?: any; reopened?: any} = {};
  const need = <K extends keyof typeof state>(key: K): NonNullable<(typeof state)[K]> => { assert(state[key], `earlier case did not produce ${key}`); return state[key]!; };

  /** Fresh schema from the candidate's migrations, then only this fixture's public scope, model, round and policy rows. */
  async function setup() {
    await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
    await deps.migrate(deps.drizzle(db), {migrationsFolder: deps.migrationsFolder});
    await db`insert into organizations(id,name,slug) values(${org},'Public mechanism fixture','mechanism-fixture')`;
    await db`insert into users(id,email,display_name,identity_subject) values(${user},${principal.email},'Fixture',${principal.subject})`;
    await db`insert into memberships(organization_id,user_id,role) values(${org},${user},'admin')`;
    await db`insert into protected_privacy_scopes(id,organization_id,unit_identity_hash,delta,max_epsilon,accountant_version,revision) values(${scope},${org},${sha('public-fixture-only')},1e-5,100,${deps.accountantVersion},1)`;
    await db`insert into models(id,organization_id,name,version) values(${model},${org},'Public Gaussian component',1)`;
    await db`insert into model_versions(model_id,version,content_hash) values(${model},1,${'a'.repeat(64)})`;
    await db`insert into training_rounds(id,model_id,model_version_hash,protocol_version,status,privacy) values(${round},${model},${'a'.repeat(64)},'public-conformance','enrolling','{}')`;
    await db`insert into model_privacy_policies(organization_id,scope_id,model_id,version,policy,policy_hash) values(${org},${scope},${model},1,${JSON.stringify(POLICY)}::jsonb,${sha(deps.canonical(POLICY))})`;
  }

  const steps: Record<(typeof CASES)[number], () => Promise<void>> = {
    async actual_randomized_artifact_staged_and_digest_checked() {
      const first = produce(); await stage(first);
      const [row] = await db`select sha256,content from artifacts where model_id=${model} and sha256=${first.digest}`;
      assert.equal(sha(row.content), first.digest);
      state.first = first; state.input = {roundId: round, operationKey: 'mechanism-public-release', artifactDigest: first.digest};
    },
    async two_concurrent_identical_reservations_share_one_identity() {
      const reservations = await Promise.all(Array.from({length: parallelism}, () => ledger().reserve(principal, need('input'))));
      assert.equal(new Set(reservations.map((x: any) => x.id)).size, 1);
      assert.equal((await ledger().readCompleteProtectedScope(principal, scope)).reservations.length, 1);
      state.release = reservations[0];
    },
    async new_randomized_bytes_cannot_reuse_release_identity() {
      const resampled = produce(); assert.notEqual(need('first').digest, resampled.digest); await stage(resampled);
      await assert.rejects(ledger().reserve(principal, {...need('input'), artifactDigest: resampled.digest}), /release_idempotency_conflict/);
    },
    async two_possible_disclosure_racers_charge_once() {
      const possible = await Promise.all(Array.from({length: parallelism}, () => ledger().markPossible(principal, need('release').id)));
      assert.equal(possible.filter((x: any) => x.newlyMarked).length, 1);
    },
    async failure_after_disclosure_does_not_refund() {
      await ledger().markDisclosed(principal, need('release').id);
      await assert.rejects(ledger().cancelBeforeDispatch(principal, need('release').id), /possible_exposure_cannot_be_refunded/);
      const charged = await ledger().accountCurrent(principal, scope);
      assert.equal(charged.actual.exposure_count, 1); assert(charged.actual.epsilon > 0); assert.equal(charged.productionRelease, 'blocked_sampler_unavailable');
      state.charged = charged;
    },
    async new_repository_retry_preserves_receipt_and_expenditure() {
      state.reopened = deps.postgresRepository(deps.url);
      const retried = await ledger(state.reopened).reserve(principal, need('input')); assert.equal(retried.id, need('release').id);
      assert.deepEqual((await ledger(state.reopened).accountCurrent(principal, scope)).actual, need('charged').actual);
    },
  };

  async function report() {
    const release = need('release');
    const events = await db`select kind from privacy_release_events where release_id=${release.id} order by created_at,id`;
    const rows = await db`select state,artifact_digest from privacy_releases where id=${release.id}`;
    return {accountant: need('charged').actual, releaseId: release.id, scopeId: scope, modelId: model, roundId: round, operationKey: need('input').operationKey,
      releaseState: rows[0].state, artifactSha256: need('first').digest, events: events.map((x: any) => x.kind), parallelReservations: parallelism,
      parallelPossibleTransitions: parallelism, accountantObservations, mechanism: need('first').result.mechanism, productionRelease: need('charged').productionRelease};
  }
  const close = async () => { await state.reopened?.close(); await repo.close(); await db.end(); };
  return {setup, steps, report, close, artifact: () => need('first').content};
}
