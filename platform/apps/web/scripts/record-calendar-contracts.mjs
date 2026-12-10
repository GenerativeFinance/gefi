// Reader diagnostics only. Does not invoke a producer, replay, scorer or holdout.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readCalendarArchive, reviewCalendarContract } from '../src/lib/m8/calendar-contracts.ts';
const root = new URL('../../../', import.meta.url);
const raw = readFileSync(new URL('apps/web/src/lib/m8/calendar-contracts-evidence.json', root));
const read = await readCalendarArchive(JSON.parse(raw));
if (read.state !== 'available') throw new Error(read.reason);
const archive = read.archive;
const controls = archive.controls.cases.map(c => {
  const r = archive.records.find(r => r.id === c.episodeId);
  const observed = reviewCalendarContract(r, c.asOfDate, c.proposedRollDate, c);
  const actual = { freshness: observed.freshness, window: observed.windowStatus, dateChecks: observed.dateChecks };
  return { id: c.id, expected: c.expected, actual, matches: JSON.stringify(c.expected) === JSON.stringify(actual), observed };
});
if (controls.some(c => !c.matches)) throw new Error('calendar_control_mismatch');
const out = { schema: 'gefi.gfm63.contract-reader-observations.v1', scope: 'synthetic_readonly_consumer_diagnostics_not_new_model_scoring',
  sourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  recordedAt: new Date().toISOString(), environment: { node: process.version, platform: process.platform, arch: process.arch },
  extractFileSha256: createHash('sha256').update(raw).digest('hex'), extractPayloadSha256: JSON.parse(raw).payloadSha256,
  sources: archive.sources, archiveStudy: archive.study,
  nativeRecords: archive.records.map(r => reviewCalendarContract(r, r.entryDate, r.plannedRollDate ?? r.exitDate)), controls,
  limitation: 'Supplemental metadata is invented reporting input. No actual approved roll window, exchange calendar, source rights or executable product admission is established.' };
const dir = new URL('evaluation/results/gfm63-contract-reader/', root);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('reader-observations.json', dir), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ nativeRecords: out.nativeRecords.length, controls: controls.length, matched: controls.filter(c => c.matches).length, producerCalls: 0, holdoutScores: 0 }));
