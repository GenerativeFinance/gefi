/** Public fixture composition through S01's existing durable ledger, never a new ledger. The six cases live in
 * ledger-cases.mts, which the counted PostgreSQL suite also runs; this CLI loads them from an explicit owner checkout. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname, resolve, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {CASES, mechanismLedgerComposition} from './ledger-cases.mts';
const here=dirname(fileURLToPath(import.meta.url));
const [ownerArg, python, accountantPython, outputArg]=process.argv.slice(2);
assert(ownerArg && python && accountantPython && outputArg, 'owner, mechanism Python, accountant Python and output required');
const owner=resolve(ownerArg), output=resolve(outputArg), accountantRoot=resolve(here,'..');
const revision=(path:string)=>execFileSync('git',['rev-parse','HEAD'],{cwd:path,encoding:'utf8'}).trim();
const sourceRevision=revision(here), ownerRevision=revision(owner);
const url=new URL(process.env.TEST_MECHANISM_DATABASE_URL || '');
assert(url.hostname==='127.0.0.1' && url.pathname==='/gefi_mechanism_test', 'dedicated loopback database required');
const require=createRequire(join(owner,'packages/db/package.json'));
const {postgresRepository}=await import(pathToFileURL(join(owner,'packages/db/src/repository.ts')).href);
const {privacyExposureLedger,pythonReferenceAccountant,ACCOUNTANT_VERSION}=await import(pathToFileURL(join(owner,'apps/api/src/privacy-ledger.ts')).href);
const {canonical}=await import(pathToFileURL(join(owner,'packages/schemas/src/domain/common.ts')).href);
const composition=mechanismLedgerComposition({url:url.toString(),migrationsFolder:join(owner,'packages/db/drizzle'),mechanismPython:python,accountantPython,accountantRoot,sourceRevision,
 postgres:require('postgres'),drizzle:require('drizzle-orm/postgres-js').drizzle,migrate:require('drizzle-orm/postgres-js/migrator').migrate,
 postgresRepository,privacyExposureLedger,pythonReferenceAccountant,accountantVersion:ACCOUNTANT_VERSION,canonical});
const cases:string[]=[];
try {
 await composition.setup();
 for(const name of CASES){await composition.steps[name]();cases.push(name);}
 const observed=await composition.report();
 mkdirSync(output,{recursive:false});writeFileSync(join(output,'public-release.json'),composition.artifact());
 writeFileSync(join(output,'report.json'),JSON.stringify({sourceRevision,ownerRevision,status:'passed',cases,skipped:0,...observed,scope:'public synthetic trusted-curator component plus actual PostgreSQL conditional ledger; fixture-approved accounting projection only',limitations:['No enrolled protected data or production sampler approval.','No legacy-round counter replacement or application acceptance.','contrib opt-in remains explicit; a library privacy map is not deployment approval.']},null,2)+'\n');
 console.log(JSON.stringify({sourceRevision,ownerRevision,status:'passed',cases:cases.length,skipped:0,epsilon:observed.accountant.epsilon}));
} finally {await composition.close();}
