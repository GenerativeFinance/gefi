import assert from 'node:assert/strict';
import { mkdirSync,writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const base=process.env.WEB_TEST_URL||'http://127.0.0.1:45693',out=process.env.WEB_TEST_EVIDENCE||'/tmp/lease-context-browser';mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});
const results=[],errors=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:900}});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/models/lease-vs-buy-analyzer?comparison=receipt-base');
  const panel=page.getByRole('region',{name:'Lease vs. Buy results'}),context=page.getByRole('region',{name:'Comparison receipt context'}),select=panel.getByLabel('Reference case');
  await context.getByTestId('lease-bound-context').waitFor();
  await context.getByText('Inspect bound assumption revisions and receipt',{exact:true}).focus();await page.keyboard.press('Enter');
  const read=async()=>Object.fromEntries(await Promise.all(['horizon','discount','residual','context-receipt'].map(async k=>[k,await context.getByTestId(k==='context-receipt'?'lease-context-receipt':`lease-${k}-revision`).textContent()])));
  const original=await read();assert.match(await context.textContent(),/10% \(100000 ppm\)/);assert.match(await context.textContent(),/2027-01-01/);
  await select.selectOption('receipt-rate');await page.waitForURL(/comparison=receipt-rate/);const rate=await read();assert.equal(rate.horizon,original.horizon);assert.equal(rate.residual,original.residual);assert.notEqual(rate.discount,original.discount);assert.notEqual(rate['context-receipt'],original['context-receipt']);assert.match(await context.textContent(),/0% \(0 ppm\)/);
  await page.goBack();await page.waitForURL(/comparison=receipt-base/);assert.equal(await select.inputValue(),'receipt-base');assert.deepEqual(await read(),original);
  await context.getByRole('link',{name:'Reopen this reference comparison'}).focus();await page.keyboard.press('Enter');await context.getByTestId('lease-bound-context').waitFor();
  if(!await context.locator('details').getAttribute('open'))await context.getByText('Inspect bound assumption revisions and receipt',{exact:true}).click();
  assert.deepEqual(await read(),original);await page.reload();await context.getByTestId('lease-bound-context').waitFor();await context.getByText('Inspect bound assumption revisions and receipt',{exact:true}).click();assert.deepEqual(await read(),original);
  await select.selectOption('receipt-residual');const residual=await read();assert.equal(residual.discount,original.discount);assert.equal(residual.horizon,original.horizon);assert.notEqual(residual.residual,original.residual);assert.match(await context.textContent(),/USD 0.00 on 2027-01-01/);
  await select.selectOption('receipt-grid');assert.match(await context.textContent(),/2026-06-30 · 1 explicit period\(s\) of 180 days/);await page.screenshot({path:`${out}/grid-${width}.png`,fullPage:true});
  await select.selectOption('legacy-artifact');await page.waitForURL(/comparison=legacy-artifact/);assert.equal(await context.getByTestId('lease-bound-context').count(),0);assert.match(await context.textContent(),/original manifest input, policy revisions and residual context are not supplied/);assert.doesNotMatch(await context.textContent(),/100000 ppm|USD 0.22/);await page.reload();assert.equal(await select.inputValue(),'legacy-artifact');await page.screenshot({path:`${out}/legacy-${width}.png`,fullPage:true});
  for(const id of ['worked','equivalent','termination','positive-residual','reversed','missing']){await select.selectOption(id);if(id==='missing')await panel.getByRole('heading',{name:'Comparison unavailable'}).waitFor();else assert.equal(await panel.getByRole('heading',{name:'Comparison unavailable'}).count(),0);}
  await select.selectOption('receipt-rate');await select.selectOption('receipt-residual');await select.selectOption('receipt-base');await page.waitForURL(/comparison=receipt-base/);await context.getByText('Inspect bound assumption revisions and receipt',{exact:true}).click();assert.deepEqual(await read(),original);
  assert.equal(await context.getByRole('link',{name:'workspace model versions'}).getAttribute('href'),'/workspace/models');
  const overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));assert.equal(overflow,0);
  await page.goto(base+'/models/lease-vs-buy-analyzer?comparison=foreign');await panel.getByRole('alert').waitFor();assert.equal(await page.getByTestId('lease-bound-context').count(),0);assert.equal(await panel.locator('[aria-live]').count(),0);
  await page.goto(base+'/models/lease-vs-buy-analyzer?comparison=receipt-base&comparison=receipt-rate');await panel.getByRole('alert').waitFor();assert.equal(await page.getByTestId('lease-bound-context').count(),0);await panel.getByRole('link',{name:'Reset selection'}).click();await panel.getByText('Buy has the lower present cost.',{exact:true}).waitFor();assert.equal(await select.inputValue(),'worked');
  results.push({width,success:true,original,rate,residual,historyReopenAndReload:true,legacyUnavailable:true,originalCasesRetained:true,keyboardDisclosureAndReopen:true,overflow});console.log(JSON.stringify({width,success:true,overflow}));await page.close();
 }
 assert.deepEqual(errors,[]);writeFileSync(out+'/browser.json',JSON.stringify({environment:'Local Chrome / Next production, public reference fixtures only',results,errors,limitations:['Native select popup not tested; selectOption chooses cases; actual keyboard disclosure/link actions executed','No authorized project history/deployed identity/runtime acceptance']},null,2)+'\n');
}finally{await browser.close();}
