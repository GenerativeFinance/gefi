import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

// Inputs only: this workbook imports no quant code, expected answers or observations.
const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(await fs.readFile(path.join(here, 'merger-forecast-fixtures.json'), 'utf8')).cases;
const cases = [fixtures[1].input, fixtures[2].input, fixtures[0].input];
const out = process.argv[2] ?? path.join(here, 'outputs/s03-transaction-oracle/transaction-oracle.xlsx');
const options = JSON.parse(process.argv[3] ?? '{}');
const wb = Workbook.create();
const forecast = wb.worksheets.add('Forecast');
const inputs = wb.worksheets.add('Inputs');
const write = (s, cell, value) => { s.getRange(cell).values = [[value]]; };
const formula = (s, cell, value) => { s.getRange(cell).formulas = [[value]]; s.getRange(cell).format.font.color = value.includes('!') ? '#008000' : '#000000'; };
for (const [sheet, title, last] of [[forecast, 'Independent transaction reference', 'H'], [inputs, 'Transaction reference inputs', 'G']]) {
  const range = sheet.getRange(`A1:${last}52`);
  range.format.font = { name: 'Helvetica Neue', size: 10, color: '#000000' };
  range.format.verticalAlignment = 'center';
  range.format.rowHeight = 14;
  sheet.showGridLines = false;
  sheet.getRange('A1:A52').format.columnWidth = 2.83203125;
  sheet.getRange('B1:B52').format.columnWidth = 48;
  sheet.getRange(`C1:${last}52`).format.columnWidth = 16;
  write(sheet, 'B2', title); write(sheet, 'B3', sheet.name);
  sheet.getRange(`B2:${last}2`).format.borders = { bottom: { style: 'thin', color: '#CCD6DE' } };
  sheet.getRange('B2').format.font.size = 14;
  sheet.getRange('B2').format.font.bold = true;
  sheet.getRange(`C7:${last}52`).format.horizontalAlignment = 'right';
  sheet.getRange(`C7:${last}52`).setNumberFormat('#,##0;(#,##0);"-"');
  sheet.freezePanes.freezeRows(7); sheet.freezePanes.freezeColumns(2);
}
inputs.getRange('D7:F7').values = [['Cash-only', 'Stock-only', 'Mixed']];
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
  inputs.getRange(`D${row}:F${row}`).values = [cases.map(f => Number(get(f)))];
  formula(inputs, `C${row}`, `=CHOOSE($C$5,D${row},E${row},F${row})`);
  formula(inputs, `G${row}`, `=COUNT(OFFSET(D${row},0,$C$5-1))=1`);
});
const base = cases[2];
const common = [
  [16, 'Buyer closing cash before deal', Number(base.transaction.buyer.cashMinor)],
  [17, 'Buyer shares before deal', Number(base.transaction.buyer.units)],
  [18, 'Buyer price (cents/share)', Number(base.transaction.buyer.unitPriceNumerator) / Number(base.transaction.buyer.unitPriceDenominator)],
  [20, 'Technology fair value', Number(base.stepup.allocation.assets[0].fairValueMinor)],
  [21, 'Technology book value', Number(base.stepup.bookAssets[0].bookValueMinor)],
  [22, 'Fair-value life (months)', base.stepup.allocation.assets[0].usefulLifeMonths],
  [23, 'Remaining book life (months)', base.stepup.bookAssets[0].remainingLifeMonths],
  [24, 'Annual interest rate (ACT/365F)', 0.12],
  [25, 'Acquired cash', 0],
];
for (const [row, label, value] of common) { write(inputs, `B${row}`, label); write(inputs, `C${row}`, value); formula(inputs, `G${row}`, `=COUNT(C${row})=1`); }
inputs.getRange('C24').setNumberFormat('0.0%');
write(inputs, 'B27', 'Period start'); write(inputs, 'B28', 'Period end (exclusive)');
inputs.getRange('C27:E27').values = [base.periods.map(p => new Date(`${p.startDate}T00:00:00Z`))];
inputs.getRange('C28:E28').values = [base.periods.map(p => new Date(`${p.endExclusive}T00:00:00Z`))];
inputs.getRange('C27:E28').setNumberFormat('yyyy-mm-dd');
const periodDrivers = [[30,'Buyer net income','buyerFullPeriodNetIncomeMinor'],[31,'Target net income after book charges','targetPostCloseNetIncomeMinor'],[32,'Buyer cash flow','buyerPostCloseOperatingCashMinor'],[33,'Target cash flow','targetPostCloseOperatingCashMinor'],[34,'After-tax synergy','fullPeriodAfterTaxSynergyMinor'],[35,'Additional realized cash tax benefit','cashTaxShieldMinor']];
for (const [row, label, key] of periodDrivers) { write(inputs, `B${row}`, label); inputs.getRange(`C${row}:E${row}`).values = [base.periods.map(p => Number(p[key]))]; }
write(inputs, 'B36', 'Requested principal repayment'); inputs.getRange('C36:E36').values = [[30,30,40]];
write(inputs, 'B38', 'Income inputs present'); write(inputs, 'B39', 'Buyer income input present'); write(inputs, 'B40', 'Cash inputs present');
for (const col of ['C','D','E']) {
  formula(inputs, `${col}38`, `=COUNT(${col}30:${col}31,${col}34)=3`);
  formula(inputs, `${col}39`, `=COUNT(${col}30)=1`);
  formula(inputs, `${col}40`, `=COUNT(${col}32:${col}35)=4`);
}
for (const address of ['D8:F13','C16:C18','C20:C25','C27:E28','C30:E36']) {
  inputs.getRange(address).format.fill = '#FFF2CC'; inputs.getRange(address).format.font.color = '#0000FF';
}
inputs.getRange('C7:G7').format.fill = '#F2F2F2'; inputs.getRange('C7:G7').format.horizontalAlignment = 'center';
inputs.getRange('C8:C13').format.fill = '#E8EEF2';
for (const r of [7,16,20,27,30,38]) write(inputs, `A${r}`, 'x');
write(forecast, 'B5', 'Case selected (1 cash, 2 stock, 3 mixed)'); write(forecast, 'C5', options.case ?? 3);
forecast.getRange('C5').dataValidation = { rule: { type: 'whole', operator: 'between', formula1: 1, formula2: 3 } };
forecast.getRange('C5').format = {fill:'#FFF2CC',font:{name:'Helvetica Neue',size:10,color:'#0000FF'},horizontalAlignment:'center',verticalAlignment:'center',borders:{preset:'outside',style:'dashed',color:'#336B87'}};
formula(forecast, 'E5', '=CHOOSE(C5,"Cash-only","Stock-only","Mixed")'); forecast.getRange('E5').format.horizontalAlignment = 'center';
forecast.getRange('C6:E6').values = [[1,2,3]]; forecast.getRange('C6:E6').format.font.italic = true;
write(forecast, 'B7', 'USD cents, monthly forecast');
const labels = {
8:'Period end (exclusive)',9:'Actual interest days',11:'Opening acquisition debt',12:'Annual interest rate',13:'Exact interest',14:'Posted interest (half even)',15:'Principal repaid',16:'Closing acquisition debt',
18:'Fair-value cumulative charge',19:'Posted cumulative fair-value charge',20:'Fair-value charge this month',21:'Book cumulative charge',22:'Posted cumulative book charge',23:'Book charge already in target income',24:'Incremental amortization',
26:'Buyer reporting income',27:'Target post-close income',28:'After-tax synergy',29:'Incremental amortization expense',30:'Acquisition interest expense',31:'Closing expenses booked once',32:'Reported combined net income',
34:'Opening post-close cash',35:'Buyer operating cash',36:'Target operating cash',37:'Synergy cash',38:'Additional cash tax benefit',39:'Interest cash paid',40:'Principal cash paid',41:'Closing cash',
43:'Buyer shares',44:'Newly issued shares',45:'Weighted shares',46:'Buyer EPS (cents/share)',47:'Pro forma EPS (cents/share)',48:'Relative EPS change',49:'Conditional break-even synergy',50:'Break-even EPS residual'};
for (const [row,label] of Object.entries(labels)) write(forecast, `B${row}`, label);
const halfEven = x => `IF(MOD(${x},1)=0.5,2*ROUND(${x}/2,0),ROUND(${x},0))`;
for (const [i,col] of ['C','D','E'].entries()) {
 const prev=['B','C','D'][i];
 const formulas = {
 7:`=Inputs!${col}27`,8:`=Inputs!${col}28`,9:`=${col}8-${col}7`,
 11:i===0?'=Inputs!C10':`=${prev}16`,12:'=Inputs!$C$24',13:`=${col}11*${col}12*${col}9/365`,14:`=${halfEven(`${col}13`)}`,15:`=MIN(${col}11,Inputs!${col}36)`,16:`=${col}11-${col}15`,
 18:`=Inputs!$C$20*MIN(${col}$6,Inputs!$C$22)/Inputs!$C$22`,19:`=${halfEven(`${col}18`)}`,20:i===0?`=${col}19`:`=${col}19-${prev}19`,
 21:`=Inputs!$C$21*MIN(${col}$6,Inputs!$C$23)/Inputs!$C$23`,22:`=${halfEven(`${col}21`)}`,23:i===0?`=${col}22`:`=${col}22-${prev}22`,24:`=${col}20-${col}23`,
 26:`=Inputs!${col}30`,27:`=Inputs!${col}31`,28:`=Inputs!${col}34`,29:`=-${col}24`,30:`=-${col}14`,31:i===0?'=-SUM(Inputs!C12:C13)':'=0',32:`=IF(Inputs!${col}38,SUM(${col}26:${col}31),"n.a.")`,
 34:i===0?'=$H$11':`=${prev}41`,35:`=Inputs!${col}32`,36:`=Inputs!${col}33`,37:`=${col}28`,38:`=Inputs!${col}35`,39:`=-${col}14`,40:`=-${col}15`,41:`=IF(AND(COUNT(${col}34)=1,Inputs!${col}40),SUM(${col}34:${col}40),"n.a.")`,
 43:'=Inputs!$C$17',44:'=Inputs!$C$9/Inputs!$C$18',45:`=SUM(${col}43:${col}44)`,46:`=IF(Inputs!${col}39,${col}26/${col}43,"n.a.")`,47:`=IF(Inputs!${col}38,${col}32/${col}45,"n.a.")`,48:`=IF(Inputs!${col}38,IF(${col}46>0,IFERROR(${col}47/${col}46-1,"n.a."),"n.a."),"n.a.")`,49:`=IF(Inputs!${col}38,${col}28+${col}46*${col}45-${col}32,"n.a.")`,50:`=IF(Inputs!${col}38,(${col}32+${col}49-${col}28)/${col}45-${col}46,"n.a.")`
 };
 for (const [row,value] of Object.entries(formulas)) formula(forecast, `${col}${row}`, value);
}
write(forecast,'G7','Closing cash bridge'); forecast.getRange('G1:G52').format.columnWidth = 39; forecast.getRange('G1:G52').format.horizontalAlignment = 'left'; forecast.getRange('H1:H52').format.columnWidth = 17;
write(forecast,'G8','Buyer cash after contribution'); formula(forecast,'H8','=Inputs!C16-Inputs!C11');
write(forecast,'G9','Excess financing retained'); formula(forecast,'H9','=SUM(Inputs!C10:C11)-SUM(Inputs!C8,Inputs!C12:C13)');
write(forecast,'G10','Acquired cash'); formula(forecast,'H10','=Inputs!C25');
write(forecast,'G11','Closing cash after all deal fees'); formula(forecast,'H11','=IF(AND(Inputs!G8:G13,Inputs!G16:G18,Inputs!G25),SUM(H8:H10),"n.a.")');
write(forecast,'G14','Closing fees are not paid again.'); write(forecast,'G15','No tax shield is inferred.');
write(forecast,'G17','Known full-month reference only.'); write(forecast,'G18','Synergy equality holds debt path fixed.');
forecast.getRange('G14:H18').format.font.italic = true;
forecast.getRange('C7:E8').setNumberFormat('mmm-yy"E"'); forecast.getRange('C7:E7').format.fill = '#F2F2F2'; forecast.getRange('C7:E7').format.horizontalAlignment = 'center';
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
  const png=await wb.render({sheetName:sheet.name,range:sheet===forecast?'B2:H50':'B2:G40',scale:1,format:'png'});
  await fs.writeFile(path.join(path.dirname(out),`${sheet.name.toLowerCase()}-preview.png`),new Uint8Array(await png.arrayBuffer()));
 }
}
console.log(JSON.stringify({output:out,case:options.case??3,forecast:forecast.getRange('C46:E50').values,cash:forecast.getRange('C41:E41').values}));
