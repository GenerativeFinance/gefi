import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const base=process.env.WEB_TEST_URL||'http://127.0.0.1:45692';
const out=process.env.WEB_TEST_EVIDENCE||'/tmp/disclosure-lineage-browser';mkdirSync(out,{recursive:true});
const archive=JSON.parse(readFileSync(new URL('../public/evidence/disclosures/lineage-v1.json',import.meta.url),'utf8'));
const readinessCapture=JSON.parse(readFileSync(new URL('../src/lib/m8/disclosure-readiness-fixture.json',import.meta.url),'utf8'));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});
const errors=[],results=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/reports/disclosure-lineage');
  const region=page.getByRole('region',{name:'Disclosure lineage result'});await region.waitFor();
  await page.getByText('Recorded destination',{exact:true}).waitFor();assert.match(await region.textContent(),/Unavailable · the service returns no durable artifact/);assert.match(await region.textContent(),/USD400/);
  const selection=page.getByLabel('Retained revision or failure');await selection.selectOption('corrected-draft');await selection.focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Inspect reference');await page.keyboard.press('Enter');
  await page.waitForURL(/case=corrected-draft/);await region.waitFor();assert.match(await region.textContent(),/USD390/);
  await region.getByRole('status').getByText('Draft · ready for reviewer action',{exact:true}).waitFor();
  assert.match(await region.getByRole('status').textContent(),/Required-section completeness and legal sign-off need separate checks/);
  await page.getByText('Revision, review and source identities',{exact:true}).focus();await page.keyboard.press('Enter');await page.getByText('Saved body SHA256',{exact:true}).waitFor();assert.equal(await region.locator('details').getAttribute('open'),'');
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download captured reference package (JSON)'}).click()]);
  const path=`${out}/corrected-draft-${width}.json`;await download.saveAs(path);const bytes=readFileSync(path),expected=archive.cases.find(c=>c.id==='corrected-draft');assert.equal(createHash('sha256').update(bytes).digest('hex'),expected.responseSha256);assert.equal(bytes.toString(),expected.responseText);
  await page.getByText('Revision, review and source identities',{exact:true}).press('Enter');
  await page.screenshot({path:`${out}/corrected-draft-${width}.png`,fullPage:true});
  await page.getByLabel('Retained revision or failure').selectOption('waiting-evidence');
  await page.getByRole('button',{name:'Inspect reference'}).press('Enter');
  await page.waitForURL(/case=waiting-evidence/);
  await region.getByRole('status').getByText('Draft · waiting for evidence',{exact:true}).waitFor();
  assert.match(await region.getByRole('status').textContent(),/authorized risk evidence source for this reporting period/);
  await region.getByText(readinessCapture.draft.digest,{exact:true}).waitFor();
  assert.equal(await region.getByRole('button').count(),0);
  assert.equal(await page.getByRole('heading',{name:'Retained review history'}).count(),0);
  assert.equal(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)),0);
  await page.screenshot({path:`${out}/waiting-evidence-${width}.png`,fullPage:true});
  for(const id of ['corrected-reviewed','revision-draft','held','unavailable']){
   await page.goto(base+'/reports/disclosure-lineage?case='+id);await region.waitFor();
   if(['held','unavailable'].includes(id))assert.equal(await page.getByRole('button',{name:'Download captured reference package (JSON)'}).count(),0);
   else assert.match(await region.textContent(),id==='corrected-reviewed'?/Reviewed by an independent fixture actor/:/Draft · ready for reviewer action/);
   if(id==='held')assert.match(await region.getByRole('status').textContent(),/Draft readiness unavailable/);
  }
  await page.goto(base+'/reports/disclosure-lineage?case=unknown');await page.getByRole('alert').filter({hasText:'Unknown or repeated selection'}).waitFor();assert.equal(await region.count(),0);
  await page.goto(base+'/reports/disclosure-lineage?case=held&case=reviewed-original');await page.getByRole('alert').filter({hasText:'Unknown or repeated selection'}).waitFor();assert.equal(await region.count(),0);
  await page.getByRole('link',{name:'Reset selection'}).click();await region.waitFor();await page.goBack();await page.getByRole('alert').filter({hasText:'Unknown or repeated selection'}).waitFor();await page.goForward();await region.waitFor();
  let overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));assert.equal(overflow,0);
  await page.route('**/evidence/disclosures/lineage-v1.json',r=>r.fulfill({status:503,body:'unavailable'}));await page.reload();await page.getByRole('alert').filter({hasText:'Reference archive unavailable'}).waitFor();assert.equal(await region.count(),0);await page.unroute('**/evidence/disclosures/lineage-v1.json');await page.getByRole('button',{name:'Retry reference'}).click();await region.waitFor();
  const raw=readFileSync(new URL('../public/evidence/disclosures/lineage-v1.json',import.meta.url),'utf8');await page.route('**/evidence/disclosures/lineage-v1.json',r=>r.fulfill({status:200,body:raw.replace('400','401')}));await page.reload();await page.getByRole('alert').filter({hasText:'Reference bytes differ'}).waitFor();assert.equal(await region.count(),0);await page.unroute('**/evidence/disclosures/lineage-v1.json');await page.getByRole('button',{name:'Retry reference'}).click();await region.waitFor();
  await page.getByRole('region',{name:'Selected financial facts'}).focus();assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Selected financial facts');
  await page.goto(base+'/reports');await page.getByRole('link',{name:/Inspect disclosure revision and delivery evidence/}).click();await page.waitForURL(/reports\/disclosure-lineage/);await region.waitFor();
  overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));assert.equal(overflow,0);
  results.push({width,success:true,selectedDownloadSha256:expected.responseSha256,overflow,keyboardForm:true,history:true,unavailableAndSubstitutedRecovery:true,readyDraft:true,missingRiskDraft:true,legacyReadinessUnavailable:true});console.log(JSON.stringify(results.at(-1)));await page.close();
 }
 assert.deepEqual(errors,[]);writeFileSync(out+'/browser.json',JSON.stringify({environment:process.env.WEB_TEST_SERVER_KIND||'Local Chrome against Next dev; public retained component fixture only',results,errors,limitations:['No production tenant/identity or legal approval','Native select popup and screen reader not evaluated']},null,2)+'\n');
}finally{await browser.close();}
