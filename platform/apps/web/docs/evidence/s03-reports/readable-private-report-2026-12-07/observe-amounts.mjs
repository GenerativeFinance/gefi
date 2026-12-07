import { readFileSync } from 'node:fs';
import { formatMinor } from '../../../../src/lib/m8/authorized-cash.ts';
const result = JSON.parse(readFileSync(new URL('../../../../scripts/fixtures/cash-receipt/baseline-artifact.json', import.meta.url), 'utf8')).result;
const rows = result.periods.flatMap((period, index) => ['openingMinor', 'inflowsMinor', 'outflowsMinor', 'closingMinor'].map(key => ({ period: index + 1, field: key, minor: period[key], currency: result.currency, minorDigits: result.minorDigits })));
for (let minorDigits = 0; minorDigits <= 6; minorDigits++)
  for (const minor of ['0', '1', '-1', '-9007199254740993'])
    rows.push({ minor, currency: minorDigits === 0 ? 'JPY' : minorDigits === 3 ? 'KWD' : 'USD', minorDigits });
console.log(JSON.stringify(rows.map(row => ({ ...row, observed: formatMinor(row.minor, row.minorDigits, row.currency) })), null, 2));
