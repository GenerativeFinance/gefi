import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3254',out=process.env.WEB_TEST_EVIDENCE??'/private/tmp/gefi-156-assumptions';mkdirSync(out,{recursive:true});
const manifest=JSON.parse(readFileSync(new URL('../src/lib/m8/renewable-result-manifest.json',import.meta.url)));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}),cases=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/models/renewable-project-modeler/results?case=construction-paid&version=renewable-1.1.0');
  await page.locator('[data-testid="renewable-result"][data-case="construction-paid"]').waitFor();
  const panel=page.getByRole('region',{name:'Retained renewable operational assumptions',exact:true});
  assert.ok((await panel.innerText()).includes('1 MW (1000 milli-MW)'));assert.ok((await panel.innerText()).includes('10% per completed anniversary'));
  const grid=panel.getByRole('region',{name:'Retained period operational inputs'});assert.ok((await grid.innerText()).includes('2026-01-31–2026-03-02'));assert.ok((await grid.innerText()).includes('30 days'));
  const energy=await page.getByTestId('renewable-energy').innerText(),financial=await page.getByRole('heading',{name:'Reported financing and coverage'}).locator('..').innerText();
  const select=panel.getByLabel('Operational assumption review draft');await select.selectOption('capacity-x2');
  const draft=panel.getByTestId('renewable-assumption-draft');assert.ok((await draft.innerText()).includes('retained 1 MW → review candidate 2 MW'));assert.ok((await draft.innerText()).includes('do not apply to this review candidate'));
  assert.equal(await page.getByTestId('renewable-energy').innerText(),energy);assert.equal(await page.getByRole('heading',{name:'Reported financing and coverage'}).locator('..').innerText(),financial);
  await panel.getByText('Operational source paths and retained identity',{exact:true}).focus();await page.keyboard.press('Enter');assert.ok((await panel.innerText()).includes(manifest.cases[0].sha256));
  const size=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(size.scrollWidth<=width,JSON.stringify(size));
  await grid.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);assert.ok(await grid.evaluate(x=>x.scrollLeft>0));}
  await page.screenshot({path:`${out}/capacity-review-${width}.png`,fullPage:true});
  await select.selectOption('missing-outage');assert.ok((await draft.innerText()).includes('Review candidate blocked'));assert.ok((await draft.innerText()).includes('/input/intervals/1/outageHours'));assert.ok((await draft.innerText()).includes('Unavailable · not supplied'));assert.equal(await page.getByTestId('renewable-energy').innerText(),energy);
  if(width===390)await page.screenshot({path:`${out}/missing-outage-${width}.png`,fullPage:true});
  await page.getByLabel('Recorded case and model version').selectOption('negative-price-250000');await page.locator('[data-testid="renewable-result"][data-case="negative-price-250000"]').waitFor();
  assert.equal(await panel.getByLabel('Operational assumption review draft').inputValue(),'recorded');assert.ok((await panel.innerText()).includes('25% (250000 ppm)'));assert.ok((await page.getByTestId('renewable-energy').innerText()).includes('18 MWh'));
  await page.getByLabel('Recorded case and model version').selectOption('ppa-full-hedge');await page.locator('[data-testid="renewable-result"][data-case="ppa-full-hedge"]').waitFor();
  assert.ok((await panel.innerText()).includes('physical capacity, outage, degradation and curtailment inputs are not reported'));assert.equal(await panel.locator('select').count(),0);assert.equal(await panel.locator('table').count(),0);
  await page.getByLabel('Recorded case and model version').selectOption('construction-paid');await page.locator('[data-testid="renewable-result"][data-case="construction-paid"]').waitFor();assert.equal(await panel.getByLabel('Operational assumption review draft').inputValue(),'recorded');
  assert.deepEqual(errors,[]);cases.push({width,...size,retainedFieldsAndPointers:true,capacityCandidateIsSeparate:true,originalEnergyAndFinanceUnchanged:true,missingOutageUnavailable:true,resetOnNewRecord:true,ppaPhysicalInputsUnavailable:true,keyboardDisclosureTableScroll:true,nativeSelectPopup:'not_verified_headless; browser option selection executed',pageErrors:errors});await page.close();
 }
 writeFileSync(out+'/browser.json',JSON.stringify({base,cases},null,2)+'\n');console.log(JSON.stringify(cases,null,2));
}finally{await browser.close();}
