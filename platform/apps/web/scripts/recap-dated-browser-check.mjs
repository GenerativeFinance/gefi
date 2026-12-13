import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync,readFileSync,writeFileSync } from 'node:fs';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3256',out=process.env.WEB_TEST_EVIDENCE??'/private/tmp/gefi-140-browser';
mkdirSync(out,{recursive:true});
const manifest=JSON.parse(readFileSync(new URL('../src/lib/m8/recap-dated-manifest.json',import.meta.url))),browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}),cases=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/evaluation');await page.getByRole('link',{name:'Compare recorded recapitalization structures'}).click();
  const section=page.getByRole('region',{name:'Dated recapitalization comparison'}),closing=section.getByRole('region',{name:'Closing debt cash and supplied headroom'}),maturities=section.getByRole('region',{name:'Dated debt maturity ladder'});
  await section.getByRole('heading',{name:'Recorded base refinance',exact:true}).waitFor();
  const text=await closing.innerText();for(const val of ['USD 1.00','USD 2.00','USD 0.20','USD 0.05','8/5 ×','39/10 ×','12/5 ×','1/10 ×','Unassessed','old reserve terms absent','No additional draws permitted'])assert.ok(text.includes(val),val);
  const ladder=await maturities.innerText();for(const val of ['2027-01-01','2030-01-01','Beyond forecast · obligation retained','review metadata'])assert.ok(ladder.includes(val),val);
  const details=section.getByText('Retained inputs, outputs and source identity',{exact:true});await details.focus();await page.keyboard.press('Enter');assert.ok((await section.innerText()).includes(manifest.artifactSha256));
  const [download]=await Promise.all([page.waitForEvent('download'),section.getByRole('link',{name:'Download public comparison archive'}).click()]);const downloaded=readFileSync(await download.path());assert.equal(createHash('sha256').update(downloaded).digest('hex'),manifest.artifactSha256);assert.equal(JSON.parse(downloaded).cases.length,4);
  const dims=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(dims.scrollWidth<=width,JSON.stringify(dims));
  await maturities.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(100);assert.ok(await maturities.evaluate(x=>x.scrollLeft>0));}
  await page.screenshot({path:`${out}/base-${width}.png`,fullPage:true});
  const select=section.getByLabel('Retained financing scenario'),submit=section.getByRole('button',{name:'Read dated comparison'});
  await select.selectOption('maturity-at-horizon');await select.focus();await page.keyboard.press('Tab');assert.ok(await submit.evaluate(x=>x===document.activeElement));await page.keyboard.press('Enter');
  await section.getByRole('heading',{name:'Maturity at forecast boundary',exact:true}).waitFor();assert.ok((await section.getByTestId('forecast-end').innerText()).includes('USD 0.35'));assert.ok((await maturities.innerText()).includes('USD 0.00'));
  const next=section.getByRole('link',{name:'Next scenario',exact:true});await next.focus();await page.keyboard.press('Enter');await section.getByRole('heading',{name:'Maturity moved beyond forecast',exact:true}).waitFor();
  assert.ok((await section.getByTestId('forecast-end').innerText()).includes('USD 2.35'));assert.ok((await maturities.innerText()).includes('USD 2.00'));assert.ok((await closing.innerText()).includes('1/10 ×'));
  if(width===390)await page.screenshot({path:`${out}/moved-${width}.png`,fullPage:true});
  await page.goBack();await section.getByRole('heading',{name:'Maturity at forecast boundary',exact:true}).waitFor();await page.goForward();await section.getByRole('heading',{name:'Maturity moved beyond forecast',exact:true}).waitFor();
  await section.getByRole('link',{name:'Next scenario',exact:true}).click();await section.getByRole('heading',{name:'Nonpositive EBITDA · ratio unavailable',exact:true}).waitFor();assert.equal(((await closing.innerText()).match(/Unavailable · nonpositive EBITDA/g)||[]).length,4);assert.ok((await closing.innerText()).includes('Unassessed'));
  if(width===390)await page.screenshot({path:`${out}/undefined-${width}.png`,fullPage:true});
  for(const query of ['scenario=missing','scenario=recorded-base&scenario=undefined-ratio']){await page.goto(base+'/evaluation/recapitalization-reference?'+query);await section.getByRole('heading',{name:'Recapitalization comparison unavailable',exact:true}).waitFor();assert.equal(await section.locator('table').count(),0);assert.equal(await section.getByRole('link',{name:'Download public comparison archive'}).count(),0);await section.getByRole('link',{name:'Reset to recorded base'}).click();await section.getByRole('heading',{name:'Recorded base refinance',exact:true}).waitFor();}
  assert.deepEqual(errors,[]);cases.push({width,...dims,closingHeadroom:true,datedReviewTerms:true,movedMaturityRetainsDebt:true,undefinedNotZeroOrPass:true,downloadIdentity:true,keyboardSubmitDisclosureAdjacentScroll:true,backForward:true,unknownAmbiguousWithheld:true,recovery:true,pageErrors:errors});await page.close();
 }
 writeFileSync(out+'/browser.json',JSON.stringify({base,cases,nativeSelectPopup:'selectOption plus actual keyboard form/adjacent/disclosure/scroll tested; native popup and screen reader unverified'},null,2)+'\n');console.log(JSON.stringify(cases,null,2));
}finally{await browser.close();}
