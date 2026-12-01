import { createHash, createPublicKey, verify } from "node:crypto";
import { z } from "zod";
import type { MemoryStore, MemoryClientUpdate } from "@gefi/db";
import { AccessError } from "./authorization";
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const uuid=z.string().uuid().transform(s=>s.toLowerCase());
export const RoundCreateSchema=z.object({modelId:uuid,modelVersionHash:hash,
 minCohortSize:z.number().int().min(3).max(100).optional(),epsilonPerRound:z.number().positive().finite().optional(),
 approvedParticipantIds:z.array(uuid).min(3).max(100),}).strict();
export const ContributionSchema=z.object({
 organizationId:uuid,modelId:uuid,roundId:uuid,participantId:uuid,
 modelVersionHash:hash,policyHash:hash,updateCommitment:hash,datasetSnapshotCommitment:hash,contributionDigest:hash,
 maskedUpdateUri:z.string().max(2048).regex(/^r2:\/\/[A-Za-z0-9][A-Za-z0-9._/-]+$/),
 dpApplied:z.literal(true),signedAt:z.string().datetime(),expiresAt:z.string().datetime(),
 signature:z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
}).strict();
export type Contribution=z.infer<typeof ContributionSchema>;
/** Local signed-request encoding, distinct from the unchanged native v1 wire bytes. */
export function canonical(value:unknown):string {
 if(Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
 if(value && typeof value==='object') return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical((value as Record<string,unknown>)[k])}`).join(',')}}`;
 return JSON.stringify(value);
}
export function signingBytes(input:Omit<Contribution,'signature'>):Buffer {
 return Buffer.from(`gefi/contribution/v1\0${canonical(input)}`);
}
export function signedContextDigest(input:Contribution):string {
 const {signature,...payload}=input;
 return createHash('sha256').update(signingBytes(payload)).digest('hex');
}
export function freezePolicy(state:MemoryStore,organizationId:string,modelId:string,roundId:string,modelVersionHash:string,approved:string[],epsilon:number) {
 const roster=[...approved].map(id=>id.toLowerCase()).sort();
 if(roster.length<3 || roster.length>100 || new Set(roster).size!==roster.length) throw new AccessError(403,'invalid_approved_roster');
 const members=roster.map(id=>state.participants.find(p=>p.id===id && p.organizationId===organizationId && ['active','enrolled'].includes(p.status)));
 if(members.some(p=>!p)) throw new AccessError(403,'invalid_approved_roster');
 const fingerprints=new Set<string>();
 const keys=members.map(p=>{
  try {const key=createPublicKey(p!.publicKey); if(key.asymmetricKeyType!=='ed25519') throw new Error('unsupported');
    const fingerprint=createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex');
    if(fingerprints.has(fingerprint)) throw new Error('duplicate signing identity'); fingerprints.add(fingerprint);}
  catch {throw new AccessError(403,'invalid_enrollment_key');}
  return {participantId:p!.id,publicKey:p!.publicKey};
 });
 const policy={schemaVersion:'gefi.round-policy.v1',organizationId,modelId,roundId,modelVersionHash,
   roster:keys,quorum:roster.length,denominator:roster.length,epsilonPerRound:epsilon};
 return {policy,policyHash:createHash('sha256').update(`gefi/round-policy/v1\0${canonical(policy)}`).digest('hex'),members:keys};
}
export function checkContribution(state:MemoryStore,organizationId:string,roundId:string,authorization:string|undefined,raw:unknown):{input:Contribution;existing?:MemoryClientUpdate} {
 const parsed=ContributionSchema.safeParse(raw);
 if(!parsed.success) throw new AccessError(403,'invalid_contribution');
 const input=parsed.data;
 if(authorization!==`Participant ${input.participantId}`) throw new AccessError(401,'participant_credentials_required');
 const participant=state.participants.find(p=>p.id===input.participantId && p.organizationId===organizationId && ['active','enrolled'].includes(p.status));
 const roster=state.roundRoster.find(r=>r.roundId===roundId && r.participantId===input.participantId);
 const round=state.trainingRounds.find(r=>r.id===roundId);
 if(!participant||!roster||!round||roster.publicKey!==participant.publicKey || input.organizationId!==organizationId || input.roundId!==roundId || input.modelId!==round.modelId || input.modelVersionHash!==round.modelVersionHash || input.policyHash!==roster.policyHash) throw new AccessError(403,'invalid_contribution');
 const now=Date.now(),start=Date.parse(input.signedAt),end=Date.parse(input.expiresAt);
 if(start>now || end<=now || end<=start || end-start>300000) throw new AccessError(401,'expired_contribution');
 const {signature,...payload}=input;const bytes=Buffer.from(signature,'base64');
 let valid=false;
 try{valid=bytes.length===64 && bytes.toString('base64')===signature && verify(null,signingBytes(payload),createPublicKey(roster.publicKey),bytes);}catch{}
 if(!valid) throw new AccessError(403,'invalid_contribution');
 return {input,existing:state.clientUpdates.find(u=>u.roundId===roundId&&u.participantId===input.participantId)};
}
