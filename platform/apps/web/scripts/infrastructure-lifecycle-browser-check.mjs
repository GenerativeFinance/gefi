import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
const base=process.env.WEB_TEST_URL ?? 'http://127.0.0.1:3248';
const out=process.env.WEB_TEST_EVIDENCE ?? '/private/tmp/gefi-155-browser';
mkdirSync(out,{recursive:true});
const identity=JSON.parse(readFileSync(new URL('../src/lib/m8/infrastructure-lifecycle-manifest.json',import.meta.url)));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});
const results=[];
try {
 for(const width of [1440,1024,390]) {
  const page=await browser.newPage({viewport:{width,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(base+'/evaluation');
  await page.getByRole('link',{name:'Inspect infrastructure maintenance and handback'}).click();
  await page.getByRole('heading',{name:'Original capped concession',exact:true}).waitFor();
  const select=page.getByLabel('Recorded lifecycle case');
  for(const id of ['reference','major-maintenance','early-termination','default-before-handback','zero-final-use','reference']) {
   await select.selectOption(id);
   await page.waitForFunction(id=>document.querySelector('table caption')?.textContent?.startsWith(id),id);
   const table=await page.getByRole('region',{name:'Maintenance and terminal obligation recognition'}).innerText();
   if(id==='major-maintenance')assert.ok(table.includes('0.30 USD (30 minor)'));
   if(id==='early-termination'){assert.ok(table.includes('Outside effective horizon'));assert.ok(table.includes('0.07 USD (7 minor)'));}
   if(id==='default-before-handback'){assert.ok(table.includes('0.17 USD (17 minor)'));assert.ok(table.includes('Scheduled only'));assert.ok(table.includes('Unavailable · not an observed zero'));}
   if(id==='reference')assert.ok(table.includes('0.10 USD (10 minor)'));
   if(width===390 && ['early-termination','default-before-handback'].includes(id))await page.screenshot({path:`${out}/${id}-${width}.png`,fullPage:true});
  }
  await select.selectOption('major-maintenance');await select.focus();await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('region',{name:'Maintenance and terminal obligation recognition'}).evaluate(x=>x===document.activeElement),true);
  await page.getByLabel('Period-start date to inspect').fill('2029-01-01');
  assert.ok((await page.getByTestId('date-scope').innerText()).includes('outside effective horizon'));
  const disclosure=page.getByText('Selected source paths and receipt identity',{exact:true});await disclosure.focus();await page.keyboard.press('Enter');
  assert.ok((await page.locator('details').filter({hasText:'Selected source paths and receipt identity'}).innerText()).includes(identity.assetSha256));
  const measure=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,tableScroll:document.querySelector('.tw').scrollWidth,tableWidth:document.querySelector('.tw').clientWidth}));
  assert.ok(measure.scrollWidth<=width,JSON.stringify(measure));
  const region=page.getByRole('region',{name:'Maintenance and terminal obligation recognition'});
  await region.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);assert.ok(await region.evaluate(x=>x.scrollLeft>0));}
  await page.screenshot({path:`${out}/maintenance-${width}.png`,fullPage:true});
  results.push({width,...measure,caseSwitches:6,keyboardTabTableDisclosure:true,nativePopupArrowSelection:"unverified_headless_platform",receiptIdentity:true,pageErrors:errors});assert.deepEqual(errors,[]);
  await page.getByRole('link',{name:'Back to evaluation',exact:true}).click();await page.waitForURL(base+'/evaluation');
  await page.close();
 }
 const page=await browser.newPage();
 let mode='failed';
 await page.route('**/infrastructure-lifecycle-reference.json',async route=>{
  if(mode==='failed')return route.fulfill({status:503,body:'Unavailable'});
  if(mode==='tampered')return route.fulfill({status:200,contentType:'application/json',body:'{}'});
  await route.continue();
 });
 await page.goto(base+'/evaluation/infrastructure-reference');
 await page.getByRole('alert').filter({hasText:'Values are withheld'}).waitFor();assert.equal(await page.locator('table').count(),0);
 mode='tampered';await page.getByRole('button',{name:'Retry lifecycle reference'}).click();
 await page.getByText('Reference bytes do not match this revision. Values are withheld.',{exact:true}).waitFor();assert.equal(await page.locator('table').count(),0);
 mode='ready';await page.getByRole('button',{name:'Retry lifecycle reference'}).click();await page.getByRole('heading',{name:'Original capped concession',exact:true}).waitFor();
 await page.getByLabel('Recorded lifecycle case').selectOption('early-termination');
 await page.getByLabel('Recorded lifecycle case').selectOption('default-before-handback');
 assert.ok((await page.locator('table').innerText()).includes('Scheduled only'));
 results.push({failed503Withheld:true,corruptBytesWithheld:true,retryRecovered:true,rapidSelectionIdentity:true});
 await page.close();
 writeFileSync(out+'/browser.json',JSON.stringify({base,results},null,2)+'\n');
 console.log(JSON.stringify(results,null,2));
} finally {await browser.close();}
