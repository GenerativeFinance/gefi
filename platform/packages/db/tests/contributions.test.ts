import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {createHash,randomUUID,generateKeyPairSync,sign,type KeyObject} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {createApp} from '../../../apps/api/src/index';
import {signedContextDigest,signingBytes,type Contribution} from '../../../apps/api/src/contributions';
const url=process.env.TEST_CONTRIBUTION_DATABASE_URL;
const organizationId=randomUUID(),otherOrganization=randomUUID(),userId=randomUUID(),developerId=randomUUID();
let admin:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>;
const participants:Array<{id:string;privateKey:KeyObject;publicKey:string}>=[];
const security={mode:'authenticated' as const,identityEnvironment:'dev',audience:'canonical:test',verifyIdentity:async(req:Request)=>({active:true,credential_type:'user',claims:{iss:'https://github.com',sub:req.headers.get('authorization')==='Bearer gho_developer'?'github|2':'github|1',aud:'canonical:test',iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60}})};
const request=(path:string,body:unknown,authorization='Bearer gho_owner')=>createApp(repo,organizationId,security).request('/v1'+path,{method:'POST',headers:{'content-type':'application/json',authorization,'Idempotency-Key':path==='/models'?`fixture-model-${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0,32)}`:`fixture-${path.split('/').at(-2)}`},body:JSON.stringify(body)});
let modelId:string,roundId:string,policyHash:string;
function payload(participant=participants[0],binding={modelId,roundId,policyHash}):Contribution {
 const body={organizationId,...binding,participantId:participant.id,modelVersionHash:'a'.repeat(64),updateCommitment:'b'.repeat(64),datasetSnapshotCommitment:'c'.repeat(64),contributionDigest:'d'.repeat(64),maskedUpdateUri:`r2://fixture/${participant.id}`,dpApplied:true as const,signedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+120000).toISOString()};
 return {...body,signature:sign(null,signingBytes(body),participant.privateKey).toString('base64')};
}
const submit=(body:Contribution,header=`Participant ${body.participantId}`)=>request(`/federation/rounds/${roundId}/updates`,body,header);
describe.skipIf(!url)('signed enrolled contribution admission',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test')) throw new Error('dedicated *_test database required');
  admin=postgres(url!);repo=postgresRepository(url!);
  await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
  await migrate(drizzle(admin),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
  await admin`insert into organizations(id,name,slug) values(${organizationId},'A','a'),(${otherOrganization},'B','b')`;
  await admin`insert into users(id,email,display_name,identity_subject) values(${userId},'owner@example.test','Owner','github|1')`;
  await admin`insert into memberships(organization_id,user_id,role) values(${organizationId},${userId},'owner')`;
  for(let i=0;i<4;i++){
   const key=generateKeyPairSync('ed25519'),id=randomUUID(),publicKey=key.publicKey.export({format:'pem',type:'spki'}).toString();
   participants.push({id,privateKey:key.privateKey,publicKey});
   await admin`insert into participants(id,organization_id,display_name,public_key) values(${id},${organizationId},'Fixture',${publicKey})`;
  }
  const created=await request('/models',{organizationId,name:'Signed model'});expect(created.status).toBe(201);modelId=(await created.json()).id;
 });
 afterAll(async()=>{await repo?.close();await admin?.end();});
 it('rejects zero quorum, duplicate identities, missing/foreign enrollment, and nonexistent models',async()=>{
  const approved=participants.slice(0,3).map(p=>p.id),base={modelId,modelVersionHash:'a'.repeat(64),approvedParticipantIds:approved};
  for(const body of [{...base,minCohortSize:0},{...base,epsilonPerRound:null},{...base,minCohortSize:1.5},{...base,unknownPolicyOverride:true},{...base,approvedParticipantIds:[approved[0],approved[0],approved[1]]},{...base,approvedParticipantIds:[...approved.slice(0,2),randomUUID()]},{...base,modelId:randomUUID()}]) expect((await request('/federation/rounds',body)).status).toBeGreaterThanOrEqual(400);
  const duplicate=randomUUID();
  await admin`insert into participants(id,organization_id,display_name,public_key) values(${duplicate},${organizationId},'Duplicate key',${participants[0].publicKey})`;
  expect((await request('/federation/rounds',{...base,approvedParticipantIds:[participants[0].id,participants[1].id,duplicate]})).status).toBe(403);
  const response=await request('/federation/rounds',base);expect(response.status).toBe(201);const round=await response.json();roundId=round.id;policyHash=round.policyHash;
  expect(round.minCohortSize).toBe(3);
 });
 it('binds signature to identity, tenant, model version, round, policy, dataset and digest',async()=>{
  const valid=payload();
  const altered=[{...valid,signature:''},{...valid,participantId:participants[1].id},{...valid,organizationId:otherOrganization},{...valid,modelVersionHash:'e'.repeat(64)},{...valid,roundId:randomUUID()},{...valid,policyHash:'f'.repeat(64)},{...valid,datasetSnapshotCommitment:'e'.repeat(64)},{...valid,contributionDigest:'e'.repeat(64)}];
  for(const body of altered) expect((await submit(body)).status).toBeGreaterThanOrEqual(400);
  expect((await submit(valid,'Bearer gho_owner')).status).toBe(403);
  const unknownRound=randomUUID();
  expect((await request(`/federation/rounds/${unknownRound}/updates`,valid,`Participant ${valid.participantId}`)).status).toBe(403);
  expect((await request(`/federation/rounds/${unknownRound}/updates`,{},`Participant ${valid.participantId}`)).status).toBe((await request(`/federation/rounds/${roundId}/updates`,{},`Participant ${valid.participantId}`)).status);
  expect((await request(`/federation/rounds/${unknownRound}/updates`,{payload:'x'.repeat(16384)},`Participant ${valid.participantId}`)).status).toBe(413);
  const expired={...valid,signedAt:new Date(Date.now()-600000).toISOString(),expiresAt:new Date(Date.now()-300000).toISOString()};
  expect((await submit(expired)).status).toBe(403); // Invalid signature must not reach the expiry oracle.
  const {signature,...expiredBody}=expired;expired.signature=sign(null,signingBytes(expiredBody),participants[0].privateKey).toString('base64');
  expect((await submit(expired)).status).toBe(401);
 });
 it('rejects a quorum larger than the approved roster',async()=>{
  const approved=participants.slice(0,3).map(p=>p.id);
  const before=(await admin`select count(*)::int as n from training_rounds`)[0].n;
  for(const minCohortSize of [4,100]) expect((await request('/federation/rounds',{modelId,modelVersionHash:'a'.repeat(64),approvedParticipantIds:approved,minCohortSize})).status,`quorum ${minCohortSize} of 3`).toBeGreaterThanOrEqual(400);
  expect((await admin`select count(*)::int as n from training_rounds`)[0].n).toBe(before);
 });
 it('rejects validly signed substitutions and empty commitments without storing them',async()=>{
  // Each body is re-signed by the enrolled participant's own key, so only the server's binding checks can reject it.
  const signed=(change:Partial<Contribution>,participant=participants[0])=>{
   const {signature,...valid}=payload(participant);const body={...valid,...change} as Omit<Contribution,'signature'>;
   return {...body,signature:sign(null,signingBytes(body),participant.privateKey).toString('base64')} as Contribution;
  };
  const substitutions:Array<[string,Partial<Contribution>]>=[
   ['another tenant',{organizationId:otherOrganization}],['another model version',{modelVersionHash:'e'.repeat(64)}],
   ['another round',{roundId:randomUUID()}],['another policy',{policyHash:'f'.repeat(64)}],['another model',{modelId:randomUUID()}],
   ['empty update commitment',{updateCommitment:''}],['empty dataset commitment',{datasetSnapshotCommitment:''}],
   ['empty contribution digest',{contributionDigest:''}],['malformed commitment',{updateCommitment:'z'.repeat(64)}],
   ['DP not applied',{dpApplied:false as unknown as true}],
  ];
  for(const [label,change] of substitutions) expect((await submit(signed(change))).status,label).toBeGreaterThanOrEqual(400);
  // Another participant's identity, signed with the submitter's key and presented under either identity.
  const impersonation=signed({participantId:participants[1].id});
  expect((await submit(impersonation,`Participant ${participants[0].id}`)).status).toBeGreaterThanOrEqual(400);
  expect((await submit(impersonation,`Participant ${participants[1].id}`)).status).toBeGreaterThanOrEqual(400);
  expect((await admin`select id from client_updates where round_id=${roundId}`).length).toBe(0);
 });
 it('uses the frozen Ed25519 key as the credential and denies a changed live enrollment key',async()=>{
  const participant=participants[0];
  const original=payload(participant);
  const {signature: originalSignature,...signedFields}=original;
  const replacement=generateKeyPairSync('ed25519');
  const replacementKey=replacement.publicKey.export({format:'pem',type:'spki'}).toString();
  const substituted={...signedFields,signature:sign(null,signingBytes(signedFields),replacement.privateKey).toString('base64')};
  expect(substituted.signature).not.toBe(originalSignature);
  expect((await submit(substituted)).status).toBe(403);

  await admin`update participants set public_key=${replacementKey} where id=${participant.id}`;
  try {
   expect((await submit(original)).status).toBe(403);
   expect((await submit(substituted)).status).toBe(403);
   const roster=await admin`select public_key, policy_hash from round_roster where round_id=${roundId} and participant_id=${participant.id}`;
   expect([...roster]).toEqual([{public_key:participant.publicKey,policy_hash:policyHash}]);
   expect(await admin`select id from client_updates where round_id=${roundId}`).toHaveLength(0);
  } finally {
   await admin`update participants set public_key=${participant.publicKey} where id=${participant.id}`;
  }
 });
 let accepted:Contribution;
 it('accepts concurrent duplicates once, returns the same immutable receipt, and rejects conflicting content',async()=>{
  accepted=payload();const [a,b]=await Promise.all([submit(accepted),submit(accepted)]);
  expect([a.status,b.status].sort()).toEqual([200,201]);const ra=await a.json(),rb=await b.json();expect(ra.id).toBe(rb.id);
  const rows=await admin`select u.id, u.participant_id, u.signature, u.signed_context_digest, u.contribution_digest, r.public_key, r.policy_hash
    from client_updates u join round_roster r on r.round_id=u.round_id and r.participant_id=u.participant_id where u.round_id=${roundId}`;
  expect([...rows]).toEqual([{id:ra.id,participant_id:accepted.participantId,signature:accepted.signature,
   signed_context_digest:signedContextDigest(accepted),contribution_digest:accepted.contributionDigest,
   public_key:participants[0].publicKey,policy_hash:accepted.policyHash}]);
  const changed=payload();changed.contributionDigest='e'.repeat(64);const {signature,...body}=changed;changed.signature=sign(null,signingBytes(body),participants[0].privateKey).toString('base64');
  expect((await submit(changed)).status).toBe(409);
 });
 it('rejects revoked enrollment and cannot shrink or mutate the frozen roster/denominator',async()=>{
  await admin`update participants set status='suspended' where id=${participants[1].id}`;
  expect((await submit(payload(participants[1]))).status).toBe(403);
  expect((await request(`/federation/rounds/${roundId}/aggregate`,{})).status).toBe(409);
  await expect(admin`update training_rounds set min_cohort_size=1 where id=${roundId}`).rejects.toMatchObject({code:'23514'});
  await expect(admin`delete from round_roster where round_id=${roundId}`).rejects.toMatchObject({code:'23514'});
  await admin`update participants set status='enrolled' where id=${participants[1].id}`;
 });
 it('keeps rounds, their rosters and proofs inside the model project of a project-scoped developer',async()=>{
  // An organization role alone must not reach a round on a model in a project the caller holds no grant for.
  await admin`insert into users(id,email,display_name,identity_subject) values(${developerId},'dev@example.test','Developer','github|2')`;
  await admin`insert into memberships(organization_id,user_id,role) values(${organizationId},${developerId},'developer')`;
  await admin`insert into domain_projects(organization_id,id,archived_at) values(${organizationId},'project-alpha',null),(${organizationId},'project-beta',null)`;
  await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at) values
    (${organizationId},'project-alpha',${userId},ARRAY['models:read','models:write'],null),(${organizationId},'project-beta',${userId},ARRAY['models:read','models:write'],null),
    (${organizationId},'project-alpha',${developerId},ARRAY['models:read','models:write'],null)`;
  const model=async(projectId:string)=>{const r=await request('/models',{organizationId,name:projectId,projectId});expect(r.status).toBe(201);return (await r.json()).id as string;};
  const alpha=await model('project-alpha'),beta=await model('project-beta');
  const developer='Bearer gho_developer',roster=participants.slice(0,3).map(p=>p.id);
  const round=(modelId:string,authorization='Bearer gho_owner')=>request('/federation/rounds',{modelId,modelVersionHash:'a'.repeat(64),approvedParticipantIds:roster},authorization);
  const rounds=async()=>(await admin`select count(*)::int as n from training_rounds`)[0].n;
  const before=await rounds();
  expect((await round(beta,developer)).status).toBe(404);
  expect(await rounds()).toBe(before);
  expect((await round(alpha,developer)).status).toBe(201);
  const ownerRound=await round(beta);expect(ownerRound.status).toBe(201);const betaRound=(await ownerRound.json()).id;
  const get=(id:string,authorization:string)=>createApp(repo,organizationId,security).request(`/v1/federation/rounds/${id}`,{headers:{authorization}});
  expect((await get(betaRound,developer)).status).toBe(404);
  expect((await get(betaRound,'Bearer gho_owner')).status).toBe(200);
  const proof={kind:'aggregation',publicInputsHash:'a'.repeat(64),proofUri:'r2://fixture/proof'};
  expect((await request(`/federation/rounds/${betaRound}/proofs/verify`,proof,developer)).status).toBe(404);
  expect((await request(`/federation/rounds/${betaRound}/proofs/verify`,proof)).status).toBe(409);
  expect((await request(`/federation/rounds/${betaRound}/aggregate`,{},developer)).status).toBe(404);
  expect((await request(`/federation/rounds/${betaRound}/aggregate`,{})).status).toBe(409);
  expect((await admin`select count(*)::int as n from round_operations where round_id=${betaRound}`)[0].n).toBe(0);
 });
 it('separates suspended enrollment from project-authorized historical receipt readback', async () => {
  const projectId = 'project-receipt-lifecycle';
  const [participant] = participants;
  const approved = participants.slice(0, 3).map(row => row.id).sort();
  await admin`insert into domain_projects(organization_id,id) values(${organizationId},${projectId})`;
  await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
    values(${organizationId},${projectId},${userId},ARRAY['models:read','models:write'])`;

  // The seeded participant enrollment is organization-wide. The API decision here is round roster approval.
  const modelResponse = await request('/models', { organizationId, projectId, name: 'Receipt lifecycle fixture' });
  expect(modelResponse.status).toBe(201);
  const model = await modelResponse.json();
  const roundResponse = await request('/federation/rounds', {
    modelId: model.id, modelVersionHash: 'a'.repeat(64), approvedParticipantIds: approved,
  });
  expect(roundResponse.status).toBe(201);
  const round = await roundResponse.json();
  expect(round).toMatchObject({ approvedParticipantIds: approved, minCohortSize: 3 });

  const frozenState = async () => ({
    roster: [...await admin`select id, participant_id, public_key, policy_hash from round_roster
      where round_id=${round.id} order by participant_id`],
    manifest: (await admin`select manifest from round_manifests where round_id=${round.id}`)[0].manifest,
  });
  const frozen = await frozenState();
  expect(frozen.roster.map(row => row.participant_id)).toEqual(approved);
  expect(frozen.manifest).toMatchObject({
    policyHash: round.policyHash, minCohortSize: 3,
    policy: { quorum: 3, denominator: 3, roster: frozen.roster.map(row => ({
      participantId: row.participant_id, publicKey: row.public_key,
    })) },
  });

  const contribution = payload(participant, { modelId: model.id, roundId: round.id, policyHash: round.policyHash });
  const submitContribution = () => request(`/federation/rounds/${round.id}/updates`, contribution, `Participant ${participant.id}`);
  const acceptedResponse = await submitContribution();
  expect(acceptedResponse.status).toBe(201);
  const receipt = await acceptedResponse.json();
  expect(receipt).toMatchObject({
    roundId: round.id, participantId: participant.id, signature: contribution.signature,
    signedContextDigest: signedContextDigest(contribution), contributionDigest: contribution.contributionDigest,
  });

  const history = postgresRepository(url!);
  try {
    // The admin update is a fixture control for the current organization-enrollment status.
    await admin`update participants set status='suspended' where id=${participant.id}`;
    expect((await submitContribution()).status).toBe(403);
    const read = () => createApp(history, organizationId, security).request(`/v1/federation/rounds/${round.id}`, {
      headers: { authorization: 'Bearer gho_owner' },
    });
    const historical = await read();
    expect(historical.status).toBe(200);
    const recorded = await historical.json();
    expect(recorded.round).toMatchObject({ id: round.id, modelId: model.id, minCohortSize: 3 });
    expect(recorded.updates).toEqual([receipt]);

    await admin`update domain_project_grants set revoked_at=now()
      where organization_id=${organizationId} and project_id=${projectId} and user_id=${userId}`;
    const denied = await read();
    expect(denied.status).toBe(404);
    expect(await denied.json()).toEqual({ error: 'not_found' });

    await admin`update domain_project_grants set revoked_at=null
      where organization_id=${organizationId} and project_id=${projectId} and user_id=${userId}`;
    const restored = await read();
    expect(restored.status).toBe(200);
    expect((await restored.json()).updates).toEqual([receipt]);
    expect((await submitContribution()).status).toBe(403);
    expect(await frozenState()).toEqual(frozen);
    expect(await admin`select id from client_updates where round_id=${round.id}`).toHaveLength(1);
    expect(await admin`select id from audit_events where organization_id=${organizationId}
      and kind='federation.contribution.accepted' and subject_id=${receipt.id}`).toHaveLength(1);
  } finally {
    await admin`update participants set status='enrolled' where id=${participant.id}`;
    await history.close();
  }
 });
 it('returns an existing receipt on a completed simulated round and rejects late conflicting content',async()=>{
  expect((await submit(payload(participants[3]))).status).toBe(403);
  for(const participant of participants.slice(1,3)) expect((await submit(payload(participant))).status).toBe(201);
  // Explicit simulation is a test fixture, never an ordinary verified completion.
  const simulated=await createApp(repo,organizationId,{mode:'demo'}).request(`/v1/federation/rounds/${roundId}/aggregate`,{method:'POST'});
  expect(simulated.status).toBe(200);
  expect((await simulated.json()).round.status).toBe('completed');
  expect((await submit(accepted)).status).toBe(200);
  expect((await submit(payload(participants[1]))).status).toBe(409);
  expect((await admin`select id from client_updates where round_id=${roundId}`).length).toBe(3);
 });
});
