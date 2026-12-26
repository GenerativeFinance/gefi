import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:45691',out=process.env.WEB_TEST_EVIDENCE??'/private/tmp/gefi-193-browser';mkdirSync(out,{recursive:true});
const manifest=JSON.parse(readFileSync(new URL('../src/lib/m8/allowance-bridge-manifest.json',import.meta.url))),browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}),cases=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/evaluation');await page.getByRole('link',{name:'Inspect versioned allowance bridges'}).click();
  const s=page.getByRole('region',{name:'Versioned allowance bridge'}),bridge=s.getByRole('region',{name:'Allowance change bridge'}),horizons=s.getByRole('region',{name:'Exposure stages and framework horizons'});
  await s.getByRole('heading',{name:'IFRS 9 · ecl-1.0.0 · 2026-12-31',exact:true}).waitFor();assert.equal(await s.getByTestId('closing-allowance').innerText(),'EUR 4,748.43');assert.equal(await s.getByTestId('modeled-opening').innerText(),'EUR 300.00');
  const b=await bridge.innerText();for(const t of ['New to supplied prior-allowance set','EUR 4,400.00','Stage 1 → 2 · combined allowance change','EUR 83.88','EUR −50.00'])assert.ok(b.includes(t),t);
  assert.ok((await horizons.innerText()).includes('loan-b'));assert.ok((await horizons.innerText()).includes('1 → 2'));assert.ok((await horizons.innerText()).includes('Special credit-impaired branch · encoded 0 periods'));
  await s.getByRole('heading',{name:'Comparable-period report total unavailable',exact:true}).waitFor();
  const details=s.getByText('Selected version and retained source identity',{exact:true});await details.focus();await page.keyboard.press('Enter');assert.ok((await s.innerText()).includes(manifest.artifactSha256));
  const [download]=await Promise.all([page.waitForEvent('download'),s.getByRole('link',{name:'Download retained allowance reference archive'}).click()]);const bytes=readFileSync(await download.path());assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.artifactSha256);assert.equal(JSON.parse(bytes).cases.length,8);
  await bridge.focus();if(width===390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(100);assert.ok(await bridge.evaluate(e=>e.scrollLeft>0));}
  const layout=async()=>{const d=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(d.scrollWidth<=width,JSON.stringify(d));return d;};const dims=await layout();await page.screenshot({path:`${out}/ifrs-reference-${width}.png`,fullPage:true});
  const selected=s.getByLabel('Retained allowance result'),other=s.getByLabel('Other record to check for compatibility'),submit=s.getByRole('button',{name:'Read allowance bridge'});
  await selected.selectOption('ifrs9-monthly-horizons');await other.focus();await page.keyboard.press('Tab');assert.ok(await submit.evaluate(e=>e===document.activeElement));await page.keyboard.press('Enter');await s.getByTestId('closing-allowance').filter({hasText:/^EUR 0\.52$/}).waitFor();
  assert.equal(await s.getByTestId('modeled-opening').innerText(),'EUR 0.00');assert.ok((await s.innerText()).includes('not an observed zero prior allowance'));for(const t of ['12 periods · 12 modeled months','24 periods · 24 modeled months','EUR 0.50'])assert.ok((await horizons.innerText()).includes(t),t);await layout();
  if(width===390)await page.screenshot({path:`${out}/missing-comparable-${width}.png`,fullPage:true});
  await selected.selectOption('cecl-straight-line-reversion');await other.selectOption('cecl-immediate-reversion');await submit.click();await s.getByTestId('compatible-difference').filter({hasText:/^USD −66\.67$/}).waitFor();
  assert.equal(await s.getByTestId('closing-allowance').innerText(),'USD 416.67');assert.ok((await horizons.innerText()).includes('Not applicable · CECL has no stages'));assert.ok((await horizons.innerText()).includes('4 periods · 48 modeled months'));await layout();
  if(width===390)await page.screenshot({path:`${out}/cecl-policy-${width}.png`,fullPage:true});
  await selected.selectOption('reference-ifrs9-stages-bridge');await other.selectOption('cecl-straight-line-reversion');await submit.click();const comparison=s.getByRole('region',{name:'Allowance record compatibility'});await comparison.getByRole('heading',{name:'Not a like-for-like allowance comparison',exact:true}).waitFor();assert.ok((await comparison.innerText()).includes('Different accounting frameworks'));assert.equal(await s.getByTestId('compatible-difference').count(),0);await layout();
  await page.goBack();await s.getByTestId('compatible-difference').filter({hasText:/^USD −66\.67$/}).waitFor();await page.goForward();await comparison.getByRole('heading',{name:'Not a like-for-like allowance comparison',exact:true}).waitFor();
  await selected.selectOption('cecl-wide-minor');await other.selectOption('ifrs9-wide-minor');await submit.click();await s.getByTestId('closing-allowance').filter({hasText:/^USD 90,071,992,547,409\.93$/}).waitFor();await comparison.getByRole('heading',{name:'Not a like-for-like allowance comparison',exact:true}).waitFor();assert.equal(await s.getByTestId('compatible-difference').count(),0);await layout();
  for(const query of ['case=missing','compare=missing','case=cecl-wide-minor&case=ifrs9-wide-minor','compare=cecl-wide-minor&compare=ifrs9-wide-minor']){await page.goto(base+'/evaluation/allowance-bridge?'+query);await s.getByRole('heading',{name:'Allowance bridge unavailable',exact:true}).waitFor();assert.equal(await s.locator('table').count(),0);assert.equal(await s.getByRole('link',{name:'Download retained allowance reference archive'}).count(),0);await s.getByRole('link',{name:'Reset to retained IFRS 9 reference'}).click();await s.getByTestId('closing-allowance').filter({hasText:/^EUR 4,748\.43$/}).waitFor();}
  assert.deepEqual(errors,[]);cases.push({width,...dims,versionedNewExposureTransfer:true,missingComparableNotZero:true,ifrsDefaultWindowNotCashflowCutoff:true,stage3ZeroNotZeroLoss:true,ceclLifetimeAndNoStages:true,policyOnlyDelta:true,incompatibleFrameworkNoDelta:true,wideExactAmount:true,downloadDigest:true,keyboardSubmitDisclosureScroll:true,backForward:true,unknownAmbiguousRecovery:true,pageErrors:errors});await page.close();
 }
 // #1561: the credit outcome checks and the concentration study sit below the allowance region and never change it.
 const credit=[];
 for(const width of [1440,1024,390,320]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=page.getByRole('region',{name:'Versioned allowance bridge'}),c=page.getByTestId('credit-outcome-checks'),study=page.getByTestId('credit-concentration-study');
  const fits=async()=>{const d=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert.ok(d.scrollWidth<=width,JSON.stringify(d));};
  await page.goto(base+'/evaluation/allowance-bridge?case=cecl-straight-line-reversion');await c.getByRole('heading',{name:'Credit outcome checks on invented loans',exact:true}).waitFor();
  assert.equal(await s.getByTestId('credit-outcome-checks').count(),0);assert.equal(await s.getByTestId('credit-concentration-study').count(),0);
  const shares=await c.getByTestId('credit-two-shares').innerText();for(const t of ['20 defaulted','20%','40%'])assert.ok(shares.includes(t),t);
  assert.ok((await c.getByTestId('credit-exit-late-follow-up').innerText()).includes('Not shown: 1 of 100 outcomes are not known yet'));assert.ok(!(await c.getByTestId('credit-exit-late-follow-up').innerText()).includes('%'));
  assert.ok((await c.getByTestId('credit-exit-probability-field').innerText()).includes('Refused:'));assert.equal(await c.locator('button').count(),1);await fits();
  const choice=c.getByLabel('Recorded credit check'),box=await choice.boundingBox();assert.ok(box.height>=44,JSON.stringify(box));
  await choice.selectOption('recoveries');await choice.focus();await page.keyboard.press('Tab');assert.ok(await c.getByRole('button',{name:'Show this check'}).evaluate(e=>e===document.activeElement));await page.keyboard.press('Enter');
  await c.getByRole('heading',{name:'When the recovery arrives',exact:true}).waitFor();await page.waitForFunction(()=>document.activeElement?.id==='credit-outcome-result');
  const url=new URL(page.url());assert.equal(url.searchParams.get('case'),'cecl-straight-line-reversion');assert.equal(url.searchParams.get('outcome'),'recoveries');assert.equal(await s.getByTestId('closing-allowance').innerText(),'USD 416.67');
  const recovery=await c.innerText();for(const t of ['USD 44.00','USD 50.00','Not known yet: the workout is still open','Not known yet: a recovery had not been published by the data date','Not counted: published after the data date 2024-12-31'])assert.ok(recovery.includes(t),t);
  assert.ok(!(await c.getByTestId('credit-workout-workout-open').innerText()).includes('USD'));await fits();
  await choice.selectOption('rows');await c.getByRole('button',{name:'Show this check'}).click();await c.getByRole('heading',{name:'Which rows may be counted',exact:true}).waitFor();
  const summary=await c.getByTestId('credit-rows-summary').innerText();assert.ok(summary.includes('9 rows were received'));assert.ok(summary.includes('7 are withheld'));
  const rowsTable=c.getByRole('region',{name:'Decision for each received row'});assert.equal(await rowsTable.locator('tbody tr').count(),9);await rowsTable.focus();await fits();
  if(width<=390)await page.screenshot({path:`${out}/credit-rows-${width}.png`,fullPage:true});
  for(const t of ['not been merged','inconclusive','failed'])assert.ok((await c.getByTestId('credit-outcome-limits').innerText()).includes(t),t);
  for(const [name,href] of [['Read how the GF-M06 study was judged','/resources/methods/credit-oracle'],['The evidence page','/evaluation/evidence'],['Open the Credit Oracle register record','/models/credit-oracle']])assert.equal(await c.getByRole('link',{name,exact:true}).getAttribute('href'),href);
  await study.getByRole('heading',{name:'Same expected loss, different loss in bad cases',exact:true}).waitFor();const table=study.getByRole('region',{name:'Expected loss and loss in bad cases, six portfolios'});assert.equal(await table.locator('tbody tr').count(),6);
  assert.equal(await table.locator('tbody tr th[scope=row]').count(),6);for(const row of await table.locator('tbody tr').all())assert.ok((await row.innerText()).includes('1.2% exact'));
  const tails=await table.innerText();for(const t of ['12.54%','36.4%','34.08%','47.31%','60%','Within limits'])assert.ok(tails.includes(t),t);
  assert.ok((await study.getByTestId('credit-concentration-verdict').innerText()).includes('does not show that any credit model is valid'));assert.ok((await study.getByTestId('credit-concentration-cash').innerText()).includes('Cash needed and its timing were not measured'));
  await table.focus();if(width<=390){await page.keyboard.press('ArrowRight');await page.waitForTimeout(100);assert.ok(await table.evaluate(e=>e.scrollLeft>0||e.scrollWidth<=e.clientWidth));}
  await study.getByText('Concentration study source and digests',{exact:true}).click();assert.ok((await study.innerText()).includes('9401d67e09eebff284323bbd5aed7d7b920ee1e29b32d3c9c8377b69cbd9bd76'));await fits();
  if(width<=390)await page.screenshot({path:`${out}/credit-concentration-${width}.png`,fullPage:true});
  for(const query of ['outcome=missing','outcome=exits&outcome=rows']){await page.goto(base+'/evaluation/allowance-bridge?'+query);await c.getByRole('heading',{name:'Credit check unavailable',exact:true}).waitFor();assert.equal(await c.locator('table').count(),0);assert.equal(await s.getByTestId('closing-allowance').innerText(),'EUR 4,748.43');assert.equal(await study.locator('tbody tr').count(),6);await fits();}
  await page.goto(base+'/evaluation/allowance-bridge?case=missing&outcome=recoveries');await s.getByRole('heading',{name:'Allowance bridge unavailable',exact:true}).waitFor();assert.equal(await s.locator('table').count(),0);await c.getByRole('heading',{name:'When the recovery arrives',exact:true}).waitFor();
  assert.deepEqual(errors,[]);credit.push({width,twoSharesLabelled:true,openWorkoutNoLoss:true,nineRowsKept:true,sixTailsOneExpectedLoss:true,keyboardSubmitFocus:true,allowanceUnchanged:true,unknownRepeatedRecovery:true,noOverflow:true});await page.close();
 }
 writeFileSync(out+'/browser.json',JSON.stringify({base,cases,credit,nativeSelectPopup:'selectOption plus actual keyboard form/disclosure/table tested; native popup and screen-reader behavior unverified'},null,2)+'\n');console.log(JSON.stringify(cases,null,2));
}finally{await browser.close();}
