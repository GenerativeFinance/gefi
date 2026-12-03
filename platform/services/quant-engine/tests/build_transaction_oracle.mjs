import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

// Inputs only: this workbook imports no quant code, expected answers or observations.
const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(await fs.readFile(path.join(here, 'merger-forecast-fixtures.json'), 'utf8')).cases;
const out = process.argv[2] ?? path.join(here, 'outputs/s03-transaction-oracle/transaction-oracle.xlsx');
const options = JSON.parse(process.argv[3] ?? '{}');
const supplied = options.referenceInput ? JSON.parse(await fs.readFile(options.referenceInput, 'utf8')) : null;
const datedShares = supplied?.shareTimingPolicy === 'actual_days_prospective_split_units_no_retrospective_restatement';
if (datedShares && supplied.splitEvents.length > 1) throw Error('Dated-share oracle scope: one independently supplied split event');
const cases = supplied ? [supplied.forecast, supplied.forecast, supplied.forecast] : [fixtures[1].input, fixtures[2].input, fixtures[0].input];
const base = cases[2];
const columns = ['C','D','E'].slice(0, base.periods.length);
if (base.periods.length < 1 || base.periods.length > 3 || base.acquisitionDebt.facilities.length !== 1) throw Error('Oracle scope: 1-3 periods, one fixed-rate ACT/365F facility');
const facility = base.acquisitionDebt.facilities[0];
if (facility.dayCount !== 'ACT/365F' || facility.ratePath.length !== 1 || facility.spreadPpm !== 0 || base.acquisitionDebt.sweepPpm !== 0 || base.acquisitionDebt.reserveCashMinor !== '0') throw Error('Unsupported oracle financing terms');
const wb = Workbook.create();
const forecast = wb.worksheets.add('Forecast');
const inputs = wb.worksheets.add('Inputs');
const write = (s, cell, value) => { s.getRange(cell).values = [[value]]; };
const formula = (s, cell, value) => { s.getRange(cell).formulas = [[value]]; s.getRange(cell).format.font.color = value.includes('!') ? '#008000' : '#000000'; };
for (const [sheet, title, last] of [[forecast, 'Independent transaction reference', 'H'], [inputs, 'Transaction reference inputs', 'G']]) {
  const range = sheet.getRange(`A1:${last}60`);
  range.format.font = { name: 'Helvetica Neue', size: 10, color: '#000000' };
  range.format.verticalAlignment = 'center';
  range.format.rowHeight = 14;
  sheet.showGridLines = false;
  sheet.getRange('A1:A60').format.columnWidth = 2.83203125;
  sheet.getRange('B1:B60').format.columnWidth = 57;
  sheet.getRange(`C1:${last}60`).format.columnWidth = 19;
  write(sheet, 'B2', title); write(sheet, 'B3', sheet.name);
  sheet.getRange(`B2:${last}2`).format.borders = { bottom: { style: 'thin', color: '#CCD6DE' } };
  sheet.getRange('B2').format.font.size = 14;
  sheet.getRange('B2').format.font.bold = true;
  sheet.getRange(`C7:${last}60`).format.horizontalAlignment = 'right';
  sheet.getRange(`C7:${last}60`).setNumberFormat('#,##0;(#,##0);"-"');
  sheet.freezePanes.freezeRows(7); sheet.freezePanes.freezeColumns(2);
}
inputs.getRange('D7:F7').values = [supplied ? [null,null,'Supplied'] : ['Cash-only', 'Stock-only', 'Mixed']];
write(inputs, 'C7', 'Active');
write(inputs, 'B5', 'Case selected'); formula(inputs, 'C5', '=Forecast!C5');
inputs.getRange('C5').format.horizontalAlignment = 'center';
write(inputs, 'B6', 'Synthetic reference, USD cents. No market data.');
inputs.getRange('B6:G6').format.font.italic = true;
const caseDrivers = [
  ['Cash consideration', f => f.transaction.allocation.cashConsiderationMinor],
  ['Stock consideration', f => f.transaction.allocation.stockFairValueMinor],
  ['Acquisition debt', f => f.transaction.newDebtMinor],
  ['Existing cash used', f => f.transaction.existingCashUseMinor],
  ['Transaction expense', f => f.transaction.allocation.transactionExpenseMinor],
  ['Financing expense', f => f.transaction.financingFeesMinor],
];
caseDrivers.forEach(([label, get], i) => {
  const row = i + 8; write(inputs, `B${row}`, label);
  inputs.getRange(`D${row}:F${row}`).values = [supplied ? [null,null,Number(get(base))] : cases.map(f => Number(get(f)))];
  formula(inputs, `C${row}`, supplied ? `=F${row}` : `=CHOOSE($C$5,D${row},E${row},F${row})`);
  formula(inputs, `G${row}`, supplied ? `=COUNT(F${row})=1` : `=COUNT(OFFSET(D${row},0,$C$5-1))=1`);
});
const common = [
  [14, 'Acquisition closing date', new Date(`${base.transaction.closingDate}T00:00:00Z`)],
  [15, 'Amortization first month', new Date(`${base.stepup.allocation.amortizationStartDate}T00:00:00Z`)],
  [16, 'Buyer closing cash before deal', Number(base.transaction.buyer.cashMinor)],
  [17, 'Buyer shares before deal', Number(base.transaction.buyer.units)],
  [18, 'Buyer price (cents/share)', Number(base.transaction.buyer.unitPriceNumerator) / Number(base.transaction.buyer.unitPriceDenominator)],
  [20, 'Technology fair value', Number(base.stepup.allocation.assets[0].fairValueMinor)],
  [21, 'Technology book value', Number(base.stepup.bookAssets[0].bookValueMinor)],
  [22, 'Fair-value life (months)', base.stepup.allocation.assets[0].usefulLifeMonths],
  [23, 'Remaining book life (months)', base.stepup.bookAssets[0].remainingLifeMonths],
  [24, 'Annual interest rate (ACT/365F)', Math.max(facility.ratePath[0].referenceRatePpm,facility.referenceFloorPpm) / 1000000],
  [25, 'Acquired cash', 0],
];
for (const [row, label, value] of common) { write(inputs, `B${row}`, label); write(inputs, `C${row}`, value); formula(inputs, `G${row}`, `=COUNT(C${row})=1`); }
inputs.getRange('C24').setNumberFormat('0.0%');
inputs.getRange('C14:C15').setNumberFormat('yyyy-mm-dd');
write(inputs, 'B27', 'Period start'); write(inputs, 'B28', 'Period end (exclusive)');
inputs.getRange(`C27:${columns.at(-1)}27`).values = [base.periods.map(p => new Date(`${p.startDate}T00:00:00Z`))];
inputs.getRange(`C28:${columns.at(-1)}28`).values = [base.periods.map(p => new Date(`${p.endExclusive}T00:00:00Z`))];
inputs.getRange('C27:E28').setNumberFormat('yyyy-mm-dd');
const periodDrivers = [[30,'Buyer net income','buyerFullPeriodNetIncomeMinor'],[31,'Target net income after book charges','targetPostCloseNetIncomeMinor'],[32,'Buyer cash flow','buyerPostCloseOperatingCashMinor'],[33,'Target cash flow','targetPostCloseOperatingCashMinor'],[34,'After-tax synergy','fullPeriodAfterTaxSynergyMinor'],[35,'Additional realized cash tax benefit','cashTaxShieldMinor']];
periodDrivers.push([41,'Buyer post-close net income','buyerPostCloseNetIncomeMinor'],[42,'Income interest tax shield','incomeInterestTaxShieldPpm'],[43,'Income amortization tax shield','incomeAmortizationTaxShieldPpm'],[44,'After-tax cash yield per period','afterTaxCashYieldPpmPerPeriod']);
for (const [row, label, key] of periodDrivers) { write(inputs, `B${row}`, label); inputs.getRange(`C${row}:${columns.at(-1)}${row}`).values = [base.periods.map(p => Number(p[key]) / (row >= 42 ? 1000000 : 1))]; }
inputs.getRange('C42:E44').setNumberFormat('0.0%');
write(inputs, 'B36', 'Requested principal repayment'); inputs.getRange(`C36:${columns.at(-1)}36`).values = [base.acquisitionDebt.periods.map(p=>Number(p.actions[0].scheduledPrincipalMinor))];
write(inputs,'B47','Split numerator at reporting start'); write(inputs,'B48','Split denominator at reporting start');
for (const [i,col] of columns.entries()) {
 const event=(supplied?.splitEvents??[]).find(e=>e.date===base.periods[i].startDate);
 write(inputs,`${col}47`,event?.numerator??1); write(inputs,`${col}48`,event?.denominator??1);
}
if (datedShares) {
 inputs.getRange('B47:E48').clear({applyTo:'contents'});
 const event=supplied.splitEvents[0];
 write(inputs,'B49','Split effective date'); write(inputs,'C49',new Date(`${event?.date??base.periods[0].startDate}T00:00:00Z`));
 write(inputs,'B50','Split numerator'); write(inputs,'C50',event?.numerator??1);
 write(inputs,'B51','Split denominator'); write(inputs,'C51',event?.denominator??1);
 inputs.getRange('C49:C51').format.fill='#FFF2CC'; inputs.getRange('C49:C51').format.font.color='#0000FF';
 inputs.getRange('C49').setNumberFormat('yyyy-mm-dd');
 write(inputs,'B53','Prospective actual-day units; no restatement.'); inputs.getRange('B53:G53').format.font.italic=true;
}
write(inputs, 'B38', 'Income inputs present'); write(inputs, 'B39', 'Buyer income input present'); write(inputs, 'B40', 'Cash inputs present');
for (const col of columns) {
  formula(inputs, `${col}38`, `=COUNT(${col}30:${col}31,${col}34)=3`);
  formula(inputs, `${col}39`, `=COUNT(${col}30)=1`);
  formula(inputs, `${col}40`, `=COUNT(${col}32:${col}35)=4`);
}
for (const address of ['D8:F13','C14:C18','C20:C25','C27:E28','C30:E36','C41:E44','C47:E48']) {
  inputs.getRange(address).format.fill = '#FFF2CC'; inputs.getRange(address).format.font.color = '#0000FF';
}
inputs.getRange('C7:G7').format.fill = '#F2F2F2'; inputs.getRange('C7:G7').format.horizontalAlignment = 'center';
inputs.getRange('C8:C13').format.fill = '#E8EEF2';
for (const r of [7,16,20,27,30,38]) write(inputs, `A${r}`, 'x');
write(forecast, 'B5', 'Case selected (1 cash, 2 stock, 3 mixed)'); write(forecast, 'C5', options.case ?? 3);
if (!supplied) forecast.getRange('C5').dataValidation = { rule: { type: 'whole', operator: 'between', formula1: 1, formula2: 3 } };
forecast.getRange('C5').format = {fill:'#FFF2CC',font:{name:'Helvetica Neue',size:10,color:'#0000FF'},horizontalAlignment:'center',verticalAlignment:'center',borders:{preset:'outside',style:'dashed',color:'#336B87'}};
formula(forecast, 'E5', '=CHOOSE(C5,"Cash-only","Stock-only","Mixed")'); forecast.getRange('E5').format.horizontalAlignment = 'center';
if (supplied) { write(forecast,'B5','Transaction inputs'); write(forecast,'C5','Supplied'); forecast.getRange('E5').clear({applyTo:'contents'}); }
forecast.getRange('C6:E6').format.font.italic = true;
write(forecast, 'B7', 'USD cents, reporting start');
const labels = {
8:'Period end (exclusive)',9:'Actual interest days',11:'Opening acquisition debt',12:'Annual interest rate',13:'Exact interest',14:'Posted interest (half even)',15:'Principal repaid',16:'Closing acquisition debt',
18:'Fair-value cumulative charge',19:'Posted cumulative fair-value charge',20:'Fair-value charge this month',21:'Book cumulative charge',22:'Posted cumulative book charge',23:'Book charge already in target income',24:'Incremental amortization',
26:'Buyer reporting income',27:'Target post-close income',28:'Synergy less lost cash yield',29:'Amortization after income tax effect',30:'Interest after income tax effect',31:'Closing expenses booked once',32:'Exact reported combined net income',
34:'Opening post-close cash',35:'Buyer operating cash',36:'Target operating cash',37:'Synergy cash',38:'Additional cash tax benefit',39:'Interest cash paid',40:'Principal cash paid',41:'Closing cash',
43:'Buyer shares after splits',44:'Issued shares after splits',45:'Weighted shares',46:'Buyer EPS (cents/share)',47:'Pro forma EPS (cents/share)',48:'Relative EPS change',49:'Conditional break-even full-period synergy',50:'Break-even EPS residual',51:'Posted combined net income (half even)',52:'Reporting days',53:'Owned fraction of reporting period',54:'Post-close income excluding closing fees',55:'Exact operating cash before financing',56:'Posted operating cash before financing',57:'Funding shortfall',58:'Forecast status',60:'Period supported by prior debt service'};
for (const [row,label] of Object.entries(labels)) write(forecast, `B${row}`, label);
const halfEven = x => `IF(MOD(${x},1)=0.5,2*ROUND(${x}/2,0),ROUND(${x},0))`;
for (const [i,col] of columns.entries()) {
 const prev=['B','C','D'][i];
 const formulas = {
 6:`=MAX(0,12*(YEAR(EOMONTH(${col}8,-1))-YEAR(Inputs!$C$15))+MONTH(EOMONTH(${col}8,-1))-MONTH(Inputs!$C$15)+1)`,
 7:`=Inputs!${col}27`,8:`=Inputs!${col}28`,9:`=${col}8-MAX(${col}7,Inputs!$C$14)`,
 11:i===0?'=Inputs!C10':`=${prev}16`,12:'=Inputs!$C$24',13:`=${col}11*${col}12*${col}9/365`,14:`=${halfEven(`${col}13`)}`,15:`=MIN(${col}11,Inputs!${col}36)`,16:`=${col}11-${col}15`,
 18:`=Inputs!$C$20*MIN(${col}$6,Inputs!$C$22)/Inputs!$C$22`,19:`=${halfEven(`${col}18`)}`,20:i===0?`=${col}19`:`=${col}19-${prev}19`,
 21:`=Inputs!$C$21*MIN(${col}$6,Inputs!$C$23)/Inputs!$C$23`,22:`=${halfEven(`${col}21`)}`,23:i===0?`=${col}22`:`=${col}22-${prev}22`,24:`=${col}20-${col}23`,
 26:`=Inputs!${col}30`,27:`=Inputs!${col}31`,28:`=(Inputs!${col}34-Inputs!$C$11*Inputs!${col}44)*${col}53`,29:`=-${col}24*(1-Inputs!${col}43)`,30:`=-${col}14*(1-Inputs!${col}42)`,31:i===0?'=-SUM(Inputs!C12:C13)':'=0',32:`=IF(Inputs!${col}38,SUM(${col}26:${col}31),"n.a.")`,
 34:i===0?'=$H$11':`=${prev}41`,35:`=Inputs!${col}32`,36:`=Inputs!${col}33`,37:`=${col}28`,38:`=Inputs!${col}35`,39:`=-MIN(${col}14,MAX(0,${col}34+${col}56))`,40:`=-${col}15`,41:`=IF(AND(COUNT(${col}34)=1,Inputs!${col}40),${col}34+${col}56+SUM(${col}39:${col}40),"n.a.")`,
 43:i===0?'=Inputs!$C$17*Inputs!C47/Inputs!C48':`=${prev}43*Inputs!${col}47/Inputs!${col}48`,44:i===0?'=Inputs!$C$9/Inputs!$C$18*Inputs!C47/Inputs!C48':`=${prev}44*Inputs!${col}47/Inputs!${col}48`,45:`=${col}43+${col}44*${col}53`,46:`=IF(Inputs!${col}39,${col}26/${col}43,"n.a.")`,47:`=IF(Inputs!${col}38,${col}32/${col}45,"n.a.")`,48:`=IF(Inputs!${col}38,IF(${col}46>0,IFERROR(${col}47/${col}46-1,"n.a."),"n.a."),"n.a.")`,49:`=IF(Inputs!${col}38,Inputs!${col}34+(${col}46*${col}45-${col}32)/${col}53,"n.a.")`,50:`=IF(Inputs!${col}38,(${col}32+(${col}49-Inputs!${col}34)*${col}53)/${col}45-${col}46,"n.a.")`,
 51:`=IF(Inputs!${col}38,${halfEven(`${col}32`)},"n.a.")`,52:`=${col}8-${col}7`,53:`=IFERROR(${col}9/${col}52,"n.a.")`,54:`=IF(Inputs!${col}38,${col}32-${col}26+Inputs!${col}41-${col}31,"n.a.")`,55:`=IF(Inputs!${col}40,SUM(${col}35:${col}38),"n.a.")`,56:`=IF(Inputs!${col}40,${halfEven(`${col}55`)},"n.a.")`,57:`=${col}14+${col}39+MIN(${col}11,Inputs!${col}36)-${col}15+MAX(0,-${col}41)`,58:`=IF(${col}60,IF(${col}57=0,"computed_provisional","blocked_debt_funding"),"uncomputed")`,60:i===0?'=$H$12=0':`=AND(${prev}60,${prev}57=0)`
 };
 formulas[15]=`=MIN(${col}11,Inputs!${col}36,MAX(0,${col}34+${col}56+${col}39))`;
 if (datedShares) {
  const split='Inputs!$C$49', factor='Inputs!$C$50/Inputs!$C$51';
  formulas[43]=`=Inputs!$C$17*(MAX(0,MIN(${col}8,${split})-${col}7)+${factor}*MAX(0,${col}8-MAX(${col}7,${split})))/${col}52`;
  formulas[44]=`=Inputs!$C$9/Inputs!$C$18*IF(${split}<${col}8,${factor},1)`;
  formulas[45]=`=${col}43+Inputs!$C$9/Inputs!$C$18*(MAX(0,MIN(${col}8,${split})-MAX(${col}7,Inputs!$C$14))+${factor}*MAX(0,${col}8-MAX(${col}7,Inputs!$C$14,${split})))/${col}52`;
 }
 for (const [row,value] of Object.entries(formulas)) {
  const gated = ![6,7,8,9,18,19,20,21,22,23,24,52,53,58,60].includes(Number(row));
  formula(forecast, `${col}${row}`, gated ? `=IF(${col}60,${value.slice(1)},"n.a.")` : value);
 }
}
if (datedShares) { write(forecast,'B43','Weighted buyer shares'); write(forecast,'B44','Issued shares at reporting end'); }
write(forecast,'G7','Closing cash bridge'); forecast.getRange('G1:G52').format.columnWidth = 39; forecast.getRange('G1:G52').format.horizontalAlignment = 'left'; forecast.getRange('H1:H52').format.columnWidth = 17;
write(forecast,'G8','Buyer cash after contribution'); formula(forecast,'H8','=Inputs!C16-Inputs!C11');
write(forecast,'G9','Excess financing retained'); formula(forecast,'H9','=SUM(Inputs!C10:C11)-SUM(Inputs!C8,Inputs!C12:C13)');
write(forecast,'G10','Acquired cash'); formula(forecast,'H10','=Inputs!C25');
write(forecast,'G11','Closing cash after all deal fees'); formula(forecast,'H11','=IF(AND(Inputs!G8:G13,Inputs!G16:G18,Inputs!G25),SUM(H8:H10),"n.a.")');
write(forecast,'G12','Closing funding gap'); formula(forecast,'H12','=MAX(0,SUM(Inputs!C8,Inputs!C12:C13)-SUM(Inputs!C10:C11))');
formula(forecast,'H11','=IF(H12=0,IF(AND(Inputs!G8:G13,Inputs!G16:G18,Inputs!G25),SUM(H8:H10),"n.a."),"n.a.")');
write(forecast,'G14','Closing fees are not paid again.'); write(forecast,'G15','No tax shield is inferred.');
write(forecast,'G17','Actual dates. Month-end charges as supplied.'); write(forecast,'G18','Synergy equality holds debt path fixed.');
forecast.getRange('G14:H18').format.font.italic = true;
forecast.getRange('C7:E8').setNumberFormat('mmm-yy"E"'); forecast.getRange('C7:E7').format.fill = '#F2F2F2'; forecast.getRange('C7:E7').format.horizontalAlignment = 'center';
if (supplied) forecast.getRange('C7:E8').setNumberFormat('yyyy-mm-dd');
forecast.getRange('C32:E32').setNumberFormat('0.0000;(0.0000);0.0000');
forecast.getRange('C53:E55').setNumberFormat('0.0000;(0.0000);0.0000');
forecast.getRange('C58:E58').setNumberFormat('@');
forecast.getRange('C58:E58').format.wrapText=true; forecast.getRange('B58:E58').format.rowHeight=30;
forecast.getRange('C53:E53').setNumberFormat('0.0%');
forecast.getRange('C43:E45').setNumberFormat('0.0000;(0.0000);0.0000');
forecast.getRange('C28:E28').setNumberFormat('0.0000;(0.0000);0.0000');
forecast.getRange('C37:E37').setNumberFormat('0.0000;(0.0000);0.0000');
forecast.getRange('C12:E12').setNumberFormat('0.0%'); forecast.getRange('C13:E13').setNumberFormat('0.0000'); forecast.getRange('C18:E18').setNumberFormat('0.0000'); forecast.getRange('C49:E49').setNumberFormat('0.0;(0.0);0.0'); forecast.getRange('C46:E47').setNumberFormat('0.0000;(0.0000);0.0000'); forecast.getRange('C48:E48').setNumberFormat('0.0%;(0.0%);0.0%'); forecast.getRange('C50:E50').setNumberFormat('0.00');
for (const row of [11,18,26,34,43]) write(forecast,`A${row}`,'x');
for (const row of [16,24,32,41,45,47,49]) { forecast.getRange(`B${row}:E${row}`).format.font.bold=true; forecast.getRange(`B${row}:E${row}`).format.borders={top:{style:'thin',color:'#CCD6DE'}}; }
forecast.getRange('G7:H7').format.fill='#E8EEF2';
if (Object.hasOwn(options,'buyerIncome')) write(inputs,'C30',options.buyerIncome);
for (const [option,cell] of [['synergy','C34'],['fairValue','C20'],['bookValue','C21'],['fairLife','C22'],['bookLife','C23']]) {
  if (Object.hasOwn(options,option)) write(inputs,cell,options[option]);
}
wb.recalculate();
await fs.mkdir(path.dirname(out),{recursive:true});
const xlsx=await SpreadsheetFile.exportXlsx(wb); await xlsx.save(out);
if (!options.skipPreview) {
 for (const sheet of [forecast,inputs]) {
  const png=await wb.render({sheetName:sheet.name,range:sheet===forecast?'B2:H60':datedShares?'B2:G53':'B2:G48',scale:1,format:'png'});
  await fs.writeFile(path.join(path.dirname(out),`${sheet.name.toLowerCase()}-preview.png`),new Uint8Array(await png.arrayBuffer()));
 }
}
console.log(JSON.stringify({output:out,case:options.case??3,forecast:forecast.getRange('C46:E50').values,cash:forecast.getRange('C41:E41').values}));
