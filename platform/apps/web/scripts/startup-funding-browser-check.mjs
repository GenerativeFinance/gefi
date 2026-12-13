import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync,writeFileSync } from 'node:fs';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3252',out=process.env.WEB_TEST_EVIDENCE??'/private/tmp/gefi-144-browser';mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});const cases=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/evaluation');await page.getByRole('link',{name:'Compare recorded startup funding scenarios'}).click();
  const section=page.getByRole('region',{name:'Startup scenario funding comparison',exact:true}),table=section.getByRole('region',{name:'Two operating scenarios under one funding assumption'});
  await section.getByText('Default projection excludes uncommitted funds',{exact:true}).waitFor();
  const text=await table.innerText();for(const v of ['USD 3.00','USD −3.00','USD 4.00','2026-03-31','Not reached within modeled horizon'])assert.ok(text.includes(v),v);
  const funds=section.getByRole('region',{name:'Funding commitment and inclusion assumptions'});assert.ok((await funds.innerText()).includes('Excluded · uncommitted'));assert.ok((await funds.innerText()).includes('2026-04-15'));assert.ok((await funds.innerText()).includes('Outside horizon · excluded'));
  const summary=section.getByText('Exact dated cash and source identities',{exact:true});await summary.focus();await page.keyboard.press('Enter');assert.ok((await section.innerText()).includes('461467c92eaa8589b34a0ebc749b74b572e4298e2a4e25fd30f73cde8aa447ae'));
  const dims=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(dims.scrollWidth<=width,JSON.stringify(dims));
  await table.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);assert.ok(await table.evaluate(x=>x.scrollLeft>0));}
  await page.screenshot({path:`${out}/committed-${width}.png`,fullPage:true});
  const select=section.getByLabel('Declared fundraising assumption'),read=section.getByRole('button',{name:'Read scenario comparison'});
  await select.selectOption('pending-closes');await select.focus();await page.keyboard.press('Tab');assert.ok(await read.evaluate(x=>x===document.activeElement));await page.keyboard.press('Enter');
  await section.getByText('Conditional projection includes uncommitted funds',{exact:true}).waitFor();assert.ok((await funds.innerText()).includes('Included conditionally · still uncommitted'));
  const conditional=await table.innerText();assert.ok(conditional.includes('USD 6.00'));assert.ok(conditional.includes('USD 2.00'));assert.ok(conditional.includes('2026-02-28'));assert.ok(!conditional.includes('USD −3.00'));assert.equal((conditional.match(/Not reached within modeled horizon/g)||[]).length,4);
  if(width===390)await page.screenshot({path:`${out}/conditional-${width}.png`,fullPage:true});
  await page.goBack();await section.getByText('Default projection excludes uncommitted funds',{exact:true}).waitFor();await page.goForward();await section.getByText('Conditional projection includes uncommitted funds',{exact:true}).waitFor();
  await page.goto(base+'/evaluation/startup-funding?fundraising=missing');await section.getByText('Startup comparison unavailable',{exact:true}).waitFor();assert.equal(await section.locator('table').count(),0);
  await section.getByLabel('Declared fundraising assumption').selectOption('committed-only');await section.getByRole('button',{name:'Read scenario comparison'}).click();await section.getByText('Default projection excludes uncommitted funds',{exact:true}).waitFor();
  await page.goto(base+'/evaluation/startup-funding?fundraising=committed-only&fundraising=pending-closes');await section.getByText('Startup comparison unavailable',{exact:true}).waitFor();assert.equal(await section.locator('table').count(),0);
  await section.getByRole('link',{name:'Reset to committed funds only'}).click();await section.getByText('Default projection excludes uncommitted funds',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);cases.push({width,...dims,minimumAndFundingDates:true,pendingExcludedByDefault:true,conditionalStillUncommitted:true,outsideHorizonExcluded:true,noDeficitBounded:true,receiptIdentity:true,keyboardSubmitDisclosureScroll:true,backForward:true,unknownAmbiguousWithheld:true,recovery:true,pageErrors:errors});await page.close();
 }
 writeFileSync(out+'/browser.json',JSON.stringify({base,cases,nativeSelectPopup:'option selection plus keyboard form submit tested; native popup arrow selection unverified'},null,2)+'\n');console.log(JSON.stringify(cases,null,2));
}finally{await browser.close();}
