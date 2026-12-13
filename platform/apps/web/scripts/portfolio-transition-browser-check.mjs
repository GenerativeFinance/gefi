// Reproducible UI acceptance for the retained GF-M02 transition, never a live order.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3237';
const output=process.env.WEB_TEST_EVIDENCE??'/tmp/gefi-115-transition-browser';
mkdirSync(output,{recursive:false});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});
const page=await browser.newPage({acceptDownloads:true});
const errors=[],checks=[];page.on('pageerror',e=>errors.push(String(e)));
const ok=name=>checks.push(name);
try{
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:1000});await page.goto(base+'/portfolio?allocation=turnover');
  const reader=page.getByTestId('allocation-reader'),picker=reader.getByLabel('Retained allocation case');
  await reader.getByTestId('allocation-turnover').filter({hasText:'10.00%'}).waitFor();
  assert.equal(await reader.getByTestId('allocation-notional').innerText(),'1.30 USD');
  assert.match(await reader.getByRole('row',{name:/^a /}).innerText(),/50.00%\s+60.00%\s+\+10.00 pp/);
  assert.match(await reader.getByRole('row',{name:/^b /}).innerText(),/50.00%\s+40.00%\s+−10.00 pp/);
  await picker.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  await reader.getByTestId('allocation-turnover').filter({hasText:'0.00%'}).waitFor();
  assert.match(await reader.innerText(),/Unavailable · unsupported estimate/);ok(`${width}: keyboard selected zero turnover, costs still unsupported`);
  await picker.selectOption('synthetic-zero-weight-exit');
  await reader.getByText('Full proposed exit',{exact:true}).waitFor();
  assert.match(await reader.getByRole('row',{name:/^a /}).innerText(),/50.00%\s+0.00%\s+−50.00 pp\s+Full proposed exit/);
  assert.equal(await reader.getByTestId('allocation-turnover').innerText(),'50.00%');
  assert.equal(await reader.getByTestId('allocation-notional').innerText(),'6.50 USD');
  const pending=page.waitForEvent('download');await reader.getByRole('button',{name:'Download selected transition JSON'}).click();const download=await pending;
  const path=join(output,`${width}-exit.json`);await download.saveAs(path);const json=JSON.parse(readFileSync(path));
  assert.equal(json.selectedCase,'synthetic-zero-weight-exit');assert.equal(json.transition.rows[0].action,'Full proposed exit');
  assert.equal(json.output.configurationSha256,json.transition.record.output.configurationSha256);ok(`${width}: zero target kept as full exit; download bound to selected config and source`);
  await reader.screenshot({path:join(output,`${width}-exit.png`)});
  const table=reader.getByRole('region',{name:'Current and target weights'});await table.focus();assert.equal(await table.evaluate(el=>el===document.activeElement),true);
  if(width===390){await table.evaluate(el=>{el.scrollLeft=el.scrollWidth;});assert.ok(await table.evaluate(el=>el.scrollLeft>0));await reader.screenshot({path:join(output,`${width}-exit-scrolled.png`)});}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}: no document overflow`);
  await picker.selectOption('two_asset');assert.match(await reader.getByTestId('allocation-turnover').innerText(),/Unavailable · starting allocation missing/);
  assert.equal(await reader.getByTestId('allocation-notional').innerText(),'Unavailable');assert.equal(await reader.getByText('Starting allocation unavailable',{exact:true}).count(),2);
  await reader.screenshot({path:join(output,`${width}-missing.png`)});
  await page.goBack();await reader.getByText('Full proposed exit',{exact:true}).waitFor();ok(`${width}: missing allocation withholds delta/notional; Back restores exit and table focus works`);
  await page.goto(base+'/portfolio?allocation=unknown');await reader.getByRole('alert').waitFor();assert.equal(await reader.getByRole('table').count(),0);
  await reader.getByRole('button',{name:'Return to retained 50/50 case'}).click();await reader.getByTestId('allocation-turnover').filter({hasText:'10.00%'}).waitFor();
  ok(`${width}: unknown selection fails closed and recovers`);
  // Existing independent PF-01 proposal must remain operable.
  await page.getByRole('button',{name:'Preview whole-share rebalance'}).click();await page.getByRole('heading',{name:/^Proposal PF01-/}).waitFor();ok(`${width}: existing PF-01 flow preserved`);
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'passed',checks,errors},null,2));
 writeFileSync(join(output,'browser.json'),JSON.stringify({status:'passed',testedRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),browser:await browser.version(),base,checks,errors},null,2)+'\n');
}catch(error){writeFileSync(join(output,'failure.json'),JSON.stringify({error:String(error),checks,errors},null,2));await page.screenshot({path:join(output,'failure.png')});throw error;}
finally{await browser.close();}
