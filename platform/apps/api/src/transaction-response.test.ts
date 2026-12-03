import {describe,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {createMemoryStore,memoryRepository,type Repository,type MemoryStore} from '@gefi/db';
import {createApp} from './index';
// Hono has already finalized a handler's 201 when the database commit can fail.
// An outer middleware return alone must never leak that stale success response.
describe('transaction commit failure HTTP response',()=>{
 for(const code of ['23505','23503','23514']) it(`returns conflict and rolls back after ${code}`,async()=>{
  const state=createMemoryStore(),organizationId=randomUUID();state.organizations.push({id:organizationId,name:'Fixture',slug:'fixture',createdAt:new Date()});
  const base=memoryRepository(state);
  const repository:Repository={kind:'memory',close:()=>base.close(),async transaction<T>(tenant:string|null,work:(s:MemoryStore)=>Promise<T>){
    return base.transaction(tenant,async draft=>{await work(draft);throw Object.assign(new Error('injected database commit failure'),{code});});
  }};
  const response=await createApp(repository).request('/v1/models',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationId,name:'Must not return 201'})});
  expect(response.status).toBe(409);expect(state.models).toEqual([]);expect(state.privacyBudgets).toEqual([]);
 });
});
