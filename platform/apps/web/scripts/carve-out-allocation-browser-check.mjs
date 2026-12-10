import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync,writeFileSync } from 'node:fs';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3250';
const out=process.env.WEB_TEST_EVIDENCE??'/private/tmp/gefi-139-browser';mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});
const cases=[];
try {
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/evaluation');await page.getByRole('link',{name:'Open recorded financial validation'}).click();await page.getByRole('link',{name:'Carve-out',exact:true}).click();
  const section=page.getByRole('region',{name:'Same-source allocation policy comparison',exact:true});
  await section.getByRole('heading',{name:'Compare allocation policies on one source'}).waitFor();
  const select=section.getByLabel('Allocation comparison source'),button=section.getByRole('button',{name:'Compare recorded policies'});
  const state=async id=>{await page.waitForFunction(id=>document.querySelector('[aria-label="Same-source allocation policy comparison"] caption')?.textContent?.startsWith(id),id);};
  await state('frozen-ledger');
  const allocation=section.getByRole('region',{name:'Allocation outcomes by fixture policy revision'});
  assert.ok((await allocation.innerText()).includes('gf-m26-fixture-revenue-v1'));assert.ok((await allocation.innerText()).includes('gf-m26-fixture-usage-v1'));
  assert.ok((await allocation.innerText()).includes('USD 1.60'));assert.ok((await allocation.innerText()).includes('USD 1.25'));
  await select.selectOption('independent-ledger');await select.focus();await page.keyboard.press('Tab');assert.ok(await button.evaluate(x=>x===document.activeElement));await page.keyboard.press('Enter');await state('independent-ledger');
  assert.ok((await allocation.innerText()).includes('USD 1.80'));assert.ok((await allocation.innerText()).includes('USD 1.40'));
  assert.ok((await section.innerText()).includes('USD −0.40'));
  const forecast=section.getByRole('region',{name:'Stranded cost and standalone cash comparison'});
  const contents=await forecast.innerText();assert.equal((contents.match(/USD 0.12/g)||[]).length,2);assert.ok(contents.includes('USD 0.00'));assert.equal((contents.match(/USD 1.40/g)||[]).length,2);
  const summary=section.getByText('Comparison source and policy revision identities',{exact:true});await summary.focus();await page.keyboard.press('Enter');assert.ok((await section.innerText()).includes('37134ea16bab20ddd101bb3bf9f6fd948400f198a4f448626374a5086d4414a9'));
  const size=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(size.scrollWidth<=width,JSON.stringify(size));
  await forecast.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);assert.ok(await forecast.evaluate(x=>x.scrollLeft>0));}
  await page.screenshot({path:`${out}/independent-${width}.png`,fullPage:true});
  await select.selectOption('unmapped-ledger');await button.click();await state('unmapped-ledger');
  assert.ok((await section.innerText()).includes('blocked_unmapped_ledger / blocked_unmapped_ledger'));
  assert.ok((await section.innerText()).includes('Unavailable · no financial observation'));
  const unresolved=section.getByRole('region',{name:'Unresolved source items for both policies'});
  for(const text of ['unknown','erp','tsa','USD 0.05'])assert.ok((await unresolved.innerText()).includes(text));
  assert.ok(!(await forecast.innerText()).includes('USD 0.00'));
  if(width===390)await page.screenshot({path:`${out}/unmapped-${width}.png`,fullPage:true});
  await page.goBack();await state('independent-ledger');await page.goForward();await state('unmapped-ledger');
  await page.goto(base+'/evaluation/owner-reference?profile=carve-out-reference&comparison=missing');
  await section.getByText('Allocation comparison unavailable',{exact:true}).waitFor();assert.equal(await section.locator('table').count(),0);
  await section.getByLabel('Allocation comparison source').selectOption('frozen-ledger');await section.getByRole('button',{name:'Compare recorded policies'}).click();await state('frozen-ledger');
  await page.goto(base+'/evaluation/owner-reference?profile=carve-out-reference&comparison=frozen-ledger&comparison=independent-ledger');await section.getByText('Allocation comparison unavailable',{exact:true}).waitFor();assert.equal(await section.locator('table').count(),0);
  assert.deepEqual(errors,[]);cases.push({width,...size,policyRevisions:true,exactIndependentValues:true,strandedDelta:'0',unmappedWithheld:true,unresolvedLines:true,keyboardSubmitDisclosureTable:true,backForwardIdentity:true,unknownAndAmbiguousUnavailable:true,recovery:true,pageErrors:errors});await page.close();
 }
 writeFileSync(out+'/browser.json',JSON.stringify({base,cases,nativeSelectPopup:'not_verified_by_headless_automation; option selection plus keyboard form submit executed'},null,2)+'\n');console.log(JSON.stringify(cases,null,2));
}finally{await browser.close();}
