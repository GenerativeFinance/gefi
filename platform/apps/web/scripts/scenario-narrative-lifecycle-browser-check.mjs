import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3278',out=process.env.WEB_TEST_EVIDENCE??'/private/tmp/gefi-191-browser';mkdirSync(out,{recursive:true});
const fixture=JSON.parse(readFileSync(new URL('../../../docs/generative/evidence/narrative-lifecycle-2026-12-08/route-fixture.json',import.meta.url))),d=fixture.old.body;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}),cases=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];let mode='ready',delay=false,posts=0;page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/workspace/access',async route=>{await route.fulfill({status:mode==='expired'?401:200,json:mode==='expired'?{error:'unauthorized'}:{organizationId:fixture.tenant,userId:crypto.randomUUID(),roles:['analyst'],projectIds:[fixture.project]}});});
  await page.route('**/api/control/v1/generative/**',async route=>{
   if(route.request().method()==='POST')posts++;
   const url=new URL(route.request().url());if(url.pathname.endsWith('/attempts'))return route.fulfill({json:fixture.history.body});
   if(mode==='outage')return route.fulfill({status:503,json:{error:'grounding_backend_unavailable'}});
   if(mode==='revoked')return route.fulfill({status:403,json:{error:'source_not_authorized'}});
   if(delay){await new Promise(r=>setTimeout(r,600));}
   if(!url.pathname.endsWith('/'+d.id))return route.fulfill({status:403,json:{error:'grounded_record_unavailable'}});
   await route.fulfill({json:mode==='substitution'?{...d,id:crypto.randomUUID()}:d});
  });
  await page.goto(base+'/reports');await page.getByRole('link',{name:'Inspect retained scenario narratives'}).click();
  const s=page.getByRole('region',{name:'Scenario narrative lifecycle'}),project=s.getByLabel('Authorized project'),draft=s.getByLabel('Saved narrative UUID'),open=s.getByRole('button',{name:'Open retained narrative',exact:true}),retry=s.getByRole('button',{name:'Recheck saved narrative'});
  await project.selectOption(fixture.project);await draft.fill(d.id);await draft.focus();await page.keyboard.press('Tab');assert.ok(await open.evaluate(e=>e===document.activeElement));await page.keyboard.press('Enter');
  await s.getByRole('heading',{name:'Retained scenario narrative',exact:true}).waitFor();assert.ok((await s.innerText()).includes(d.digest));assert.ok((await s.innerText()).includes('Historical source binding · currentness unknown'));assert.ok((await s.innerText()).includes('Provider unavailable · no narrative generated'));assert.ok((await s.innerText()).includes('Source proposal refused · no narrative generated'));assert.ok((await s.innerText()).includes('11.7 percent'));
  assert.equal(await s.getByRole('button',{name:'Regenerate narrative',exact:true}).isDisabled(),true);
  const details=s.getByText('Retained source versions and limitations',{exact:true});await details.focus();await page.keyboard.press('Enter');
  const table=s.getByRole('region',{name:'Retained narrative quantities'});await table.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(120);assert.ok(await table.evaluate(e=>e.scrollLeft>0));}
  const dims=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(dims.scrollWidth<=width,JSON.stringify(dims));await page.screenshot({path:`${out}/retained-${width}.png`,fullPage:true});
  const bad=crypto.randomUUID();await draft.fill(bad);assert.equal(await s.getByRole('heading',{name:'Retained scenario narrative',exact:true}).count(),0);await open.click();await s.getByRole('heading',{name:'Access was refused',exact:true}).waitFor();assert.equal(await s.locator('table').count(),0);
  await page.goBack();await s.getByRole('heading',{name:'Retained scenario narrative',exact:true}).waitFor();assert.ok((await s.innerText()).includes(d.digest));
  delay=true;await retry.click();await draft.fill(bad);await open.click();await page.waitForTimeout(800);assert.equal(await s.locator('table').count(),0);delay=false;
  await page.goto(base+'/reports/scenario-narratives?project='+fixture.project+'&draft='+d.id);await s.getByRole('heading',{name:'Retained scenario narrative',exact:true}).waitFor();
  for(const state of ['outage','revoked','substitution','expired']){
   mode=state;await retry.click();await page.waitForTimeout(150);assert.equal(await s.locator('table').count(),0);assert.equal(await s.getByRole('button',{name:'Regenerate narrative',exact:true}).isDisabled(),true);
   const title=state==='outage'?'The document service is unavailable':state==='revoked'?'Access was refused':state==='substitution'?'Document identity could not be confirmed':'Sign in to open this document';await s.getByRole('heading',{name:title,exact:true}).waitFor();
   mode='ready';await retry.click();await s.getByRole('heading',{name:'Retained scenario narrative',exact:true}).waitFor();assert.ok((await s.innerText()).includes(d.digest));
  }
  assert.equal(posts,0);assert.deepEqual(errors,[]);cases.push({width,...dims,retainedReviewAndSourceDigest:true,changedScenarioRefusalRetained:true,providerBlockedNoReplacement:true,regenerateDisabledNoPosts:true,keyboardSubmitDisclosureScroll:true,selectionClearsAndLateReadsDiscarded:true,historyBack:true,unavailableRevokedExpiredSubstitutionRecovery:true,transport:'Playwright intercepted responses from actual Hono memory fixture; no deployed auth/provider or PostgreSQL',pageErrors:errors});await page.close();
 }
 writeFileSync(out+'/browser.json',JSON.stringify({base,cases,nativeSelectPopup:'selectOption plus keyboard submit tested; native popup and screen reader unverified'},null,2)+'\n');console.log(JSON.stringify(cases,null,2));
}finally{await browser.close();}
