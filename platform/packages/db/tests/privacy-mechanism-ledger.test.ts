import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {afterAll, beforeAll, describe, it} from 'vitest';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {privacyExposureLedger, pythonReferenceAccountant, ACCOUNTANT_VERSION} from '../../../apps/api/src/privacy-ledger';
import {canonical} from '../../schemas/src/domain/common';
import {CASES, mechanismLedgerComposition} from '../../../services/privacy-accountant/mechanism/ledger-cases.mts';

// #64: the discrete Gaussian component's six-case composition with the durable ledger, one counted test per case, on a
// disposable PostgreSQL started by scripts/test-privacy-mechanism.sh. Public synthetic fixture only; no policy activation.
// With the database configured, a missing mechanism or accountant interpreter fails every case instead of skipping.
const url = process.env.TEST_MECHANISM_DATABASE_URL;
const backends = () => {
  const missing = ['TEST_MECHANISM_PYTHON', 'TEST_ACCOUNTANT_PYTHON', 'TEST_ACCOUNTANT_ROOT', 'TEST_ACCOUNTANT_SOURCE_REVISION']
    .filter((name) => !process.env[name] || (name.endsWith('PYTHON') && !existsSync(process.env[name]!)));
  if (missing.length) throw new Error(`mechanism ledger backends absent: ${missing.join(', ')}`);
  return {mechanismPython: process.env.TEST_MECHANISM_PYTHON!, accountantPython: process.env.TEST_ACCOUNTANT_PYTHON!,
    accountantRoot: process.env.TEST_ACCOUNTANT_ROOT!, sourceRevision: process.env.TEST_ACCOUNTANT_SOURCE_REVISION!};
};

describe.skipIf(!url).sequential('discrete Gaussian mechanism with the durable privacy ledger', () => {
  let composition: ReturnType<typeof mechanismLedgerComposition> | undefined, unavailable: unknown;
  // A hook failure would report the cases as skipped; keep the error and fail each counted case with it instead.
  beforeAll(async () => {
    try {
      composition = mechanismLedgerComposition({url: url!, migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)), ...backends(),
        postgres, drizzle, migrate, postgresRepository, privacyExposureLedger, pythonReferenceAccountant, accountantVersion: ACCOUNTANT_VERSION, canonical});
      await composition.setup();
    } catch (error) { unavailable = error; }
  });
  afterAll(async () => { await composition?.close(); });
  for (const name of CASES) it(name, async () => { if (unavailable || !composition) throw unavailable; await composition.steps[name](); });
});
