import {describe,it,expect} from 'vitest';
import {createMemoryStore} from '@gefi/db';
import {createApp} from './index';
describe('tool HTTP boundary in explicit demo fixtures',()=>{
 it('returns validation failure for missing numeric arguments',async()=>{
  const res=await createApp(createMemoryStore()).request('/v1/ai/tools/calculate_valuation',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  expect(res.status).toBe(400);expect(await res.json()).toMatchObject({ok:false,error:'invalid_arguments'});
 });
 it('bounds request bytes before evaluating a tool',async()=>{
  const res=await createApp(createMemoryStore()).request('/v1/ai/tools/create_model',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'x'.repeat(256*1024)})});
  expect(res.status).toBe(413);
 });
});
