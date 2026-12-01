import type {Hono,Context} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import {z} from 'zod';
import type {Repository} from '@gefi/db';
import type {AppEnv} from './index.js';
import {cashRunService,type CashRunOptions} from './cash-runs.js';
import {AccessError,type Principal} from './authorization.js';
export type {CashRunOptions} from './cash-runs.js';
export function registerCashRoutes(app:Hono<AppEnv>,repo:Repository,tenant:string|null,options?:CashRunOptions){
 const service=tenant&&options?cashRunService(repo,tenant,options):undefined;
 app.use('/v1/financial/*',bodyLimit({maxSize:262144,onError:c=>c.json({error:'cash_request_too_large'},413)}));
 const run=async(c:Context<AppEnv>,fn:(s:NonNullable<typeof service>,p:Principal)=>Promise<Response>)=>{const p=c.get('principal');if(!p)return c.json({error:'verified_identity_required'},403);if(!service)return c.json({error:'cash_context_adapter_unavailable'},503);try{return await fn(service,p);}catch(e){if(e instanceof AccessError)return c.json({error:e.message},e.status);if(e instanceof z.ZodError||e instanceof SyntaxError)return c.json({error:'invalid_exact_cash_input'},400);const reason=e instanceof Error?e.message:'';if(['idempotency_key_required','unsupported_currency_exponent'].includes(reason))return c.json({error:reason},400);if(['idempotency_conflict','current_model_snapshot_required','stale_model_context'].includes(reason))return c.json({error:reason},409);return c.json({error:'cash_integrity_or_context_unavailable'},503);}};
 const execute=(c:Context<AppEnv>)=>run(c,async(s,p)=>{const result=await s.execute(p,c.req.header('Idempotency-Key')??'',await c.req.json());const status=(result.wire as {status:string}).status;return c.json(result,status==='passed'?200:status==='blocked'?503:422);});
 app.post('/v1/financial/cash-runs',execute);
 app.post('/v1/ai/tools/project_cash',execute);
 app.get('/v1/financial/cash-runs/:id',c=>run(c,async(s,p)=>c.json(await s.read(p,c.req.param('id')))));
 app.get('/v1/financial/cash-runs/:id/artifact',c=>run(c,async(s,p)=>{const a=await s.readArtifact(p,c.req.param('id'));return c.body(a.content,200,{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-SHA256':a.sha256,'ETag':`"sha256-${a.sha256}"`,'X-Content-Type-Options':'nosniff'});}));
}
