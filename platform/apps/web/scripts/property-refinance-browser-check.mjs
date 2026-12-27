import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const base=process.env.WEB_TEST_URL??'http://127.0.0.1:3358',out=process.env.WEB_TEST_EVIDENCE??'/tmp/property-refinance-browser';
mkdirSync(out,{recursive:true});const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}),page=await browser.newPage({acceptDownloads:true});
const checks=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));const route='/models/re-acquisition-underwriter/refinance';
try{
 for(const width of [1440,1024,390]){
  await page.setViewportSize({width,height:1000});await page.goto(base+'/models/re-acquisition-underwriter');
  await page.getByRole('link',{name:'Inspect retained refinance context'}).click();
  const reader=page.getByTestId('refinance-reader'),picker=reader.getByLabel('Retained refinance scenario');
  await reader.getByTestId('refinance-status').filter({hasText:'modeled annual window'}).waitFor();
  assert.equal(await reader.getByTestId('refinance-noi').innerText(),'USD 1.00');assert.equal(await reader.getByTestId('refinance-draw').innerText(),'USD 6.00');assert.equal(await reader.getByTestId('refinance-equity').innerText(),'USD 4.00');
  assert.match(await reader.getByTestId('refinance-cash-on-cash').innerText(),/−?\-7\/5 exact ratio/);
  assert.match(await reader.innerText(),/2027-01-01/);assert.match(await reader.innerText(),/2028-01-01/);assert.match(await reader.innerText(),/not atomic same-day/);
  await reader.screenshot({path:join(out,`${width}-retained.png`)});checks.push(`${width}: model navigation, original principal/dates/terms/NOI/financing/exit separated`);
  await picker.focus();await page.keyboard.press('s'); // Native select type-ahead: first Synthetic option.
 await reader.getByTestId('refinance-status').filter({hasText:'unavailable'}).waitFor();
  assert.equal(await reader.getByTestId('refinance-noi').count(),0);assert.equal(await reader.getByTestId('refinance-equity').count(),0);assert.match(await reader.innerText(),/Unavailable · ratePath missing/);
  await reader.screenshot({path:join(out,`${width}-missing.png`)});checks.push(`${width}: keyboard missing-rate selection withholds all old scenario outputs`);
  await picker.selectOption('after-horizon-refinance');await reader.getByTestId('refinance-status').filter({hasText:'outside horizon'}).waitFor();
  assert.match(await reader.getByTestId('refinance-effective').innerText(),/2028-02-01 · outside modeled horizon; not drawn/);
  assert.equal(await reader.getByTestId('refinance-noi').innerText(),'USD 1.00');assert.equal(await reader.getByTestId('refinance-draw').innerText(),'USD 0.00');assert.equal(await reader.getByTestId('refinance-gap').innerText(),'USD 5.60');assert.equal(await reader.getByTestId('refinance-equity').innerText(),'USD 4.40');
  assert.match(await reader.innerText(),/unavailable\. A missed mandatory payment/);
  const wait=page.waitForEvent('download');await reader.getByRole('button',{name:'Download selected refinance record'}).click();const download=await wait;const path=join(out,`${width}-late.json`);await download.saveAs(path);const record=JSON.parse(readFileSync(path));
  assert.equal(record.selectedCase,'after-horizon-refinance');assert.equal(record.context.effectiveDate,'2028-02-01');assert.equal(record.context.payloadSha256,record.record.binding.payloadSha256);assert.equal(record.record.outcome.output.periods[1].debt.drawsMinor,'0');
  await reader.screenshot({path:join(out,`${width}-late.png`)});checks.push(`${width}: after-horizon no draw/funding gap/unavailable return; downloaded selected identity`);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.goBack();await reader.getByTestId('refinance-status').filter({hasText:'unavailable'}).waitFor();assert.equal(await reader.getByTestId('refinance-equity').count(),0);
  await picker.selectOption('retained-refinance');await picker.selectOption('after-horizon-refinance');await picker.selectOption('missing-refinance-rate');await reader.getByTestId('refinance-status').filter({hasText:'unavailable'}).waitFor();assert.equal(await reader.getByTestId('refinance-noi').count(),0);
  checks.push(`${width}: Back and rapid switching never retain earlier successful financial values`);
  await page.goto(base+route+'?refinance=unknown');await reader.getByText('Unknown retained scenario. No earlier result is shown.').waitFor();assert.equal(await reader.getByRole('button',{name:'Download selected refinance record'}).isDisabled(),true);
  await reader.getByRole('button',{name:'Return to retained refinance'}).click();await reader.getByTestId('refinance-noi').waitFor();
  await reader.getByRole('button',{name:'Download selected refinance record'}).focus();assert.equal(await reader.getByRole('button',{name:'Download selected refinance record'}).evaluate(el=>el===document.activeElement),true);
  await page.getByRole('link',{name:'Back to the model definition'}).click();await page.getByText('Executable version unavailable',{exact:true}).waitFor();checks.push(`${width}: unknown recovery, keyboard download and truthful parent availability`);
 }
 assert.deepEqual(errors,[]);const result={status:'passed',testedRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),browser:await browser.version(),base,checks,errors};writeFileSync(join(out,'browser.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({error:String(error),checks,errors},null,2));await page.screenshot({path:join(out,'failure.png')});throw error;}
finally{await browser.close();}
