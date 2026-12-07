import { initialRuns, summarizeRun } from '../../../../src/lib/m8/model-workspace.ts';
import { reviewFindings } from '../../../../src/lib/m8/review-packet.ts';
const runs = initialRuns();
const corrupted = { ...runs[0], id: 'MUTATION-INTERMEDIATE-CASH', periods: runs[0].periods.map((p, i) => i === 0 ? { ...p, cash: p.cash + 100 } : p) };
console.log(JSON.stringify([...runs, corrupted].map(run => ({run, summary: summarizeRun(run), findings:reviewFindings(run)})),null,2));
