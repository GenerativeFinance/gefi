import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.WEB_TEST_URL||'http://127.0.0.1:45694',out=process.env.WEB_TEST_EVIDENCE||'/tmp/liquidity-decision-browser';mkdirSync(out,{recursive:true});
const raw=readFileSync(new URL('../public/evidence/liquidity/decision-v1.json',import.meta.url),'utf8'),digest=createHash('sha256').update(raw).digest('hex');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}),results=[],errors=[];
try{
 for(const width of [1440,1024,390]){
  const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/evaluation/liquidity-stress');
  const result=page.getByRole('region',{name:'Liquidity decision result'}),select=page.getByLabel('Decision reference');await result.waitFor();
  assert.match(await page.getByTestId('liquidity-first-obligation').textContent(),/nmd \/ nmd-snapshot.*2024-02-29 · free.*USD 1.00.*USD 0.40.*USD 0.60/s);
  assert.match(await page.getByTestId('liquidity-material-gap').textContent(),/USD 0.60 · severe · 2024-02-29/);assert.match(await result.textContent(),/severe · 2024-02-28/);
  await result.getByText('Inspect scenario, cash-only coverage and evidence identities',{exact:true}).focus();await page.keyboard.press('Enter');assert.match(await result.textContent(),/outflow 1.5/);
  const [download]=await Promise.all([page.waitForEvent('download'),result.getByRole('button',{name:'Download public fixture archive (JSON)'}).click()]);const path=`${out}/fixture-${width}.json`;await download.saveAs(path);assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),digest);
  await result.getByText('Inspect scenario, cash-only coverage and evidence identities',{exact:true}).press('Enter');await page.screenshot({path:`${out}/severe-${width}.png`,fullPage:true});
  await select.selectOption('runoff-baseline');await select.focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Inspect decision reference');await page.keyboard.press('Enter');await page.waitForURL(/case=runoff-baseline/);await result.waitFor();assert.equal((await page.getByTestId('liquidity-decision-status').textContent()).trim(),'No breach observed within supplied horizon');assert.equal(await page.getByTestId('liquidity-first-obligation').count(),0);assert.match(await result.textContent(),/USD 0.41/);
  for(const id of ['runoff-adverse','clustered','no-breach','incomplete-clustered','incomplete-no-breach']){
   await page.goto(base+'/evaluation/liquidity-stress?case='+id);await result.waitFor();
   if(id.startsWith('incomplete')){assert.match(await page.getByTestId('liquidity-decision-status').textContent(),/incomplete source coverage/);assert.match(await page.getByTestId('liquidity-material-gap').textContent(),/Unavailable/);}
   if(id==='incomplete-clustered'||id==='clustered')assert.match(await page.getByTestId('liquidity-first-obligation').textContent(),/USD 0.20/);
   if(id==='no-breach'){assert.equal(await page.getByTestId('liquidity-first-obligation').count(),0);assert.match(await page.getByTestId('liquidity-material-gap').textContent(),/None recorded within this supplied fixture horizon/);}
  }
  await page.screenshot({path:`${out}/incomplete-${width}.png`,fullPage:true});
  assert.match(await page.getByRole('region',{name:'Separate regulatory and forecast evidence'}).textContent(),/LCRUnavailable.*NSFRUnavailable.*Final inconclusive/s);
  await page.goto(base+'/evaluation/liquidity-stress?case=foreign');await page.getByRole('alert').filter({hasText:'Unknown or repeated decision'}).waitFor();assert.equal(await result.count(),0);
  await page.goto(base+'/evaluation/liquidity-stress?case=runoff-severe&case=no-breach');await page.getByRole('alert').filter({hasText:'Unknown or repeated decision'}).waitFor();assert.equal(await result.count(),0);await page.getByRole('link',{name:'Reset selection'}).click();await result.waitFor();await page.goBack();await page.getByRole('alert').filter({hasText:'Unknown or repeated decision'}).waitFor();await page.goForward();await result.waitFor();
  await page.route('**/evidence/liquidity/decision-v1.json',r=>r.fulfill({status:503,body:'unavailable'}));await page.reload();await page.getByRole('alert').filter({hasText:'Fixture archive unavailable'}).waitFor();assert.equal(await result.count(),0);await page.unroute('**/evidence/liquidity/decision-v1.json');await page.getByRole('button',{name:'Retry reference'}).click();await result.waitFor();
  await page.route('**/evidence/liquidity/decision-v1.json',r=>r.fulfill({status:200,body:raw.replace('100','101')}));await page.reload();await page.getByRole('alert').filter({hasText:'Public fixture bytes changed'}).waitFor();assert.equal(await result.count(),0);await page.unroute('**/evidence/liquidity/decision-v1.json');await page.getByRole('button',{name:'Retry reference'}).click();await result.waitFor();
  const table=page.getByRole('region',{name:'Stress profile table'});await table.focus();await page.keyboard.press('ArrowRight');await page.waitForTimeout(100);const scroll=await table.evaluate(el=>el.scrollLeft);if(width===390)assert.ok(scroll>0);
  let overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));assert.equal(overflow,0);
  await page.goto(base+'/evaluation');await page.getByRole('link',{name:'Inspect exact liquidity decisions'}).click();await page.waitForURL(/evaluation\/liquidity-stress/);await result.waitFor();overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));assert.equal(overflow,0);
  results.push({width,success:true,overflow,downloadSha256:digest,keyboardFormDisclosureTable:true,mobileTableScroll:scroll,historyAndRecovery:true});console.log(JSON.stringify(results.at(-1)));await page.close();
 }
 assert.deepEqual(errors,[]);writeFileSync(out+'/browser.json',JSON.stringify({environment:'Local Chrome against production Next; public exact synthetic fixtures',results,errors,limitations:['No authorized tenant/runtime/coverage attestation','Native select popup and screen reader unexecuted']},null,2)+'\n');
}finally{await browser.close();}
