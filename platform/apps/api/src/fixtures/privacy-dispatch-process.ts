import { createHash } from 'node:crypto';
import { postgresRepository } from '@gefi/db';
import type { Principal } from '../authorization.js';
import { privacyExposureLedger, pythonReferenceAccountant } from '../privacy-ledger.js';

type Fixture = { principal: Principal; releaseId: string; receiverUrl: string };

async function run() {
    const databaseUrl = process.env.TEST_PRIVACY_LEDGER_DATABASE_URL;
    const python = process.env.TEST_ACCOUNTANT_PYTHON;
    const accountantRoot = process.env.TEST_ACCOUNTANT_ROOT;
    const expectedSourceRevision = process.env.TEST_ACCOUNTANT_SOURCE_REVISION;
    if (!databaseUrl || !python || !accountantRoot || !expectedSourceRevision) {
        throw new Error('The isolated PostgreSQL and pinned accountant fixtures are required');
    }
    const { principal, releaseId, receiverUrl } = JSON.parse(process.argv[2]) as Fixture;
    const database = new URL(databaseUrl);
    const receiver = new URL(receiverUrl);
    if (database.hostname !== '127.0.0.1' || database.pathname !== '/gefi_privacy_test' ||
        receiver.origin !== `http://127.0.0.1:${receiver.port}`) {
        throw new Error('This fixture requires a dedicated local database and receiver');
    }
    const repository = postgresRepository(databaseUrl);
    const ledger = privacyExposureLedger(repository, principal.organizationId, {
        account: pythonReferenceAccountant({ python, accountantRoot, expectedSourceRevision }),
    });
    try {
        const { release, newlyMarked } = await ledger.markPossible(principal, releaseId);
        if (!newlyMarked) {
            console.log('reconcile_existing_dispatch');
            return;
        }
        const content = await repository.transaction(principal.organizationId, async state => {
            const artifact = state.artifacts.find(item =>
                item.modelId === release.modelId && item.sha256 === release.artifactDigest);
            if (!artifact || createHash('sha256').update(artifact.content).digest('hex') !== release.artifactDigest) {
                throw new Error('Staged fixture digest mismatch');
            }
            return artifact.content;
        });
        const response = await fetch(receiver, {
            method: 'POST',
            body: content,
            headers: { 'content-type': 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
        });
        await response.body?.cancel();
        if (!response.ok) {
            throw new Error(`Dispatch response failed: ${response.status}`);
        }
        await ledger.markDisclosed(principal, releaseId);
        console.log('dispatch_confirmed');
    } finally {
        await repository.close();
    }
}

run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
