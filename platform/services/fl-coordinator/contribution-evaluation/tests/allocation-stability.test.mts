import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

// #90: re-run the registered public synthetic allocation-stability study and count each of its retained checks.
// The runner verifies its registered protocol and kernel bytes against git history, so a shallow or altered
// checkout fails here; it is never skipped. Synthetic cohorts only: no payout, approval or policy is involved.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const runner = here('../allocation-stability.mts');
const retained = JSON.parse(readFileSync(here('../evidence/allocation-stability-observed.json'), 'utf8'));
// tsx is resolved from the API package, as in the documented reproduction command.
const apiPackage = here('../../../../apps/api/');

type Report = typeof retained;
function run(directory: string, name: string): {bytes: Buffer, report: Report} {
    const output = join(directory, name);
    execFileSync(process.execPath, ['--import', 'tsx', runner, retained.protocol.registration, output],
        {cwd: apiPackage, stdio: ['ignore', 'ignore', 'pipe']});
    const bytes = readFileSync(output);
    return {bytes, report: JSON.parse(bytes.toString('utf8'))};
}

let first: {bytes: Buffer, report: Report} | undefined;
let second: {bytes: Buffer, report: Report} | undefined;
let unavailable: unknown;
const directory = mkdtempSync(join(tmpdir(), 'gefi-allocation-stability-'));
try {
    first = run(directory, 'first.json');
    second = run(directory, 'second.json');
} catch (error) {
    unavailable = error instanceof Error && 'stderr' in error ? new Error(String((error as {stderr: unknown}).stderr)) : error;
} finally {
    rmSync(directory, {recursive: true, force: true});
}
function fresh() {
    if (unavailable || !first || !second) throw unavailable ?? new Error('allocation-stability runner produced no report');
    return {first: first.report, second: second.report, bytes: [first.bytes, second.bytes]};
}

test('retained report records 57 passed checks', () => {
    assert.equal(retained.status, 'passed');
    assert.equal(retained.checkedMetrics, 57);
    assert.equal(retained.failedChecks, 0);
    assert.equal(retained.checks.length, 57);
});

test('two fresh processes return identical report bytes', () => {
    const {bytes} = fresh();
    assert.ok(bytes[0]!.equals(bytes[1]!));
});

test('fresh report reproduces the retained protocol, kernels, scope and observations', () => {
    const {first: report} = fresh();
    assert.equal(report.status, 'passed');
    assert.equal(report.checkedMetrics, retained.checkedMetrics);
    assert.equal(report.failedChecks, 0);
    assert.deepEqual(report.protocol, retained.protocol);
    assert.deepEqual(report.implementation.sourceDigests, retained.implementation.sourceDigests);
    assert.equal(report.implementation.runnerSha256, retained.implementation.runnerSha256);
    for (const field of ['scope', 'methods', 'observedModelValue', 'privateEpsilon', 'defaultCalls',
        'explicitScheduleCalls', 'permutationsSampled', 'cohorts'] as const) {
        assert.deepEqual(report[field], retained[field], field);
    }
    // The study measures no deployed or financial value and discloses nothing private.
    assert.equal(report.privateEpsilon, null);
    assert.equal(report.observedModelValue.financialOrDeployedModelValue, 'not_measured');
});

// One counted test per retained check, matched by position and metric name.
retained.checks.forEach((expected: {metric: string}, index: number) => {
    test(`check ${index + 1}: ${expected.metric}`, () => {
        const observed = fresh().first.checks[index];
        assert.deepEqual(observed, expected);
        assert.equal(observed.passed, true);
    });
});
