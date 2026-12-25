import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.WEB_TEST_URL || 'http://127.0.0.1:3000';
const path = '/governance/vendor-cases';
const boreal = 'Boreal · unscored assessment';
const aurora = 'Aurora · material incident';
const resolved = 'Aurora · resolution example';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function openFromQueue(page, title) {
    await page.getByRole('link', { name: title, exact: true }).press('Enter');
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'vendor-case-heading');
    return page.getByRole('region', { name: title, exact: true });
}

async function verifyScore(detail, label, value) {
    const term = detail.locator('dt').filter({ hasText: new RegExp(`^${label}$`) });
    assert.equal(await term.locator('xpath=following-sibling::dd[1]').textContent(), value);
}

try {
    for (const width of [1440, 1024, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [];
        const writes = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => {
            if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
        });
        await page.goto(base + '/governance');
        await page.getByRole('link', { name: 'Inspect vendor case triage' }).press('Enter');
        await page.getByRole('heading', { name: 'Triage queue', exact: true }).waitFor();
        const unscored = await openFromQueue(page, boreal);
        await verifyScore(unscored, 'Proposed score', 'Unavailable');
        await verifyScore(unscored, 'Published score in the assessment', '3/10 · held');
        await unscored.getByText('Open · reviewer disposition unrecorded', { exact: true }).waitFor();
        const absent = unscored.getByRole('listitem').filter({ hasText: 'Current cyber assessment' });
        assert.match(await absent.textContent(), /Unavailable at assessment cutoff/);
        assert.equal(await absent.getByRole('link').count(), 0);
        await unscored.getByRole('link', { name: 'Back to triage queue' }).press('Enter');
        const stale = await openFromQueue(page, aurora);
        await verifyScore(stale, 'Proposed score', '9/20');
        await verifyScore(stale, 'Published score in the assessment', '3/20 · held');
        const old = stale.getByRole('listitem').filter({ hasText: 'cyber-expired' });
        assert.match(await old.textContent(), /Expired · excluded.*2026-08-01-r1/s);
        const incident = stale.getByRole('listitem').filter({ hasText: 'main-material' });
        assert.match(await incident.textContent(), /2026-11-06-r1.*Observed 2026-11-04 · available 2026-11-06/s);
        await stale.getByText('Retained score contributions', { exact: true }).press('Enter');
        await stale.getByText('1/15', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.getBoundingClientRect().width), 0);
        await stale.getByRole('link', { name: 'Back to triage queue' }).press('Enter');
        const closed = await openFromQueue(page, resolved);
        await closed.getByText('Resolved · simulated reviewer disposition', { exact: true }).waitFor();
        await closed.getByText(/retained assessment case remains open/).waitFor();
        await verifyScore(closed, 'Published score in the assessment', '3/20 · held');
        assert.equal(await closed.getByRole('button').count(), 0);
        const exactUrl = page.url();
        await page.reload();
        await closed.getByText('Resolved · simulated reviewer disposition', { exact: true }).waitFor();
        assert.equal(page.url(), exactUrl);
        await page.goBack();
        await page.getByRole('heading', { name: 'Triage queue', exact: true }).waitFor();
        await page.goForward();
        await closed.getByText('Resolved · simulated reviewer disposition', { exact: true }).waitFor();
        await page.goto(base + path + '?case=practice-aurora-resolution&case=VR-c20feb2d2d52eeec');
        await page.getByRole('alert').filter({ hasText: 'case selection is unavailable' }).waitFor();
        assert.equal(await page.getByRole('heading', { name: resolved }).count(), 0);
        assert.deepEqual(errors, []);
        assert.deepEqual(writes, []);
        console.log(JSON.stringify({ width, unscored: true, stale: true, simulatedResolution: true, history: true, writes: writes.length }));
        await page.close();
    }
} finally {
    await browser.close();
}
