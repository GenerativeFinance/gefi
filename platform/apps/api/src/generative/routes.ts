import type {Hono,Context} from 'hono';
import {createHash} from 'node:crypto';
import {bodyLimit} from 'hono/body-limit';
import {z} from 'zod';
import type {Repository} from '@gefi/db';
import type {AppEnv} from '../index.js';
import {AccessError,type Principal} from '../authorization.js';
import {groundedDraftService,type GroundedOptions} from './service.js';
export type {GroundedOptions} from './service.js';
export function registerGroundedRoutes(app:Hono<AppEnv>,repository:Repository,tenantId:string|null,options?:GroundedOptions){
 const service=tenantId&&options?groundedDraftService(repository,tenantId,options):undefined;
 app.use('/v1/generative/*',bodyLimit({maxSize:16384,onError:c=>c.json({error:'request_too_large'},413)}));
 const run=async(c:Context<AppEnv>,fn:(s:NonNullable<typeof service>,p:Principal)=>Promise<unknown>)=>{
  const p=c.get('principal');if(!p)return c.json({error:'verified_identity_required'},403);if(!service)return c.json({error:'grounding_backend_unavailable'},503);
  try{const result=await fn(service,p);return result instanceof Response?result:c.json(result as Record<string,unknown>);}catch(error){if(error instanceof AccessError)return c.json({error:error.message},error.status);if(error instanceof z.ZodError||error instanceof SyntaxError)return c.json({error:'invalid_grounded_input'},400);const reason=error instanceof Error?error.message:'';if(['stale_source_citation','stale_grounding_policy','uncited_draft_claim','approved_revision_required','attempt_lineage_mismatch','unresolved_evidence_gaps','contradictory_evidence'].includes(reason))return c.json({error:reason},409);return c.json({error:'grounding_or_policy_unavailable'},503);}
 };
 app.post('/v1/generative/attempts',c=>run(c,async(s,p)=>s.generate(p,await c.req.json())));
 app.get('/v1/generative/attempts',c=>run(c,(s,p)=>s.history(p,z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).parse(c.req.query('projectId')))));
 app.get('/v1/generative/drafts/:id',c=>run(c,(s,p)=>s.read(p,c.req.param('id'))));
 app.post('/v1/generative/drafts/:id/revisions',c=>run(c,async(s,p)=>s.revise(p,c.req.param('id'),await c.req.json())));
 app.post('/v1/generative/drafts/:id/reviews',c=>run(c,async(s,p)=>s.review(p,c.req.param('id'),await c.req.json())));
 app.post('/v1/generative/drafts/:id/exports',c=>{
  c.header('Cache-Control','private, no-store');
  return run(c,async(s,p)=>{
   const input=z.object({recipientSubject:z.string().regex(/^github\|[1-9][0-9]*$/),approvedOnly:z.boolean()}).strict().parse(await c.req.json());
   const artifact=await s.export(p,c.req.param('id'),input.recipientSubject,input.approvedOnly);
   const bytes=JSON.stringify(artifact),digest=createHash('sha256').update(bytes,'utf8').digest('hex');
   return c.body(bytes,200,{
    'Content-Type':'application/json; charset=UTF-8',
    'Content-Disposition':`attachment; filename="gefi-document-${artifact.id}-${artifact.digest}.json"`,
    'X-Content-SHA256':digest,'ETag':`"sha256-${digest}"`,'X-Content-Type-Options':'nosniff',
   });
  });
 });
}
