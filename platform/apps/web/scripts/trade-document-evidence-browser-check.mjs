import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.WEB_TEST_URL || 'http://127.0.0.1:3000';
const path = '/reports/trade-document-evidence';
const transport = 'Invoice and bill of lading quantity mismatch';
const inspection = 'Inspection certificate and bill of lading quantity mismatch';
const billVersion = 'c988a0228f759ce5ff3a802f761f003e7a9eba9a1ae2df3e6d38bca21aca72fb';
const inspectionVersion = '95e819834c90a2ed858e6f8317fd137b4a579810867377bc9484561f13fc9e69';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function verifyHeading(page, name, id) {
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.waitForFunction(target => document.activeElement?.id === target, id);
}

try {
    for (const width of [1440, 1024, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(base + '/reports');
        await page.getByRole('link', { name: /Inspect trade document discrepancies/ }).press('Enter');
        for (const rule of [transport, inspection]) {
            await page.getByRole('link', { name: rule }).press('Enter');
            await verifyHeading(page, rule, 'trade-discrepancy');
            await page.getByRole('link', { name: 'Bill of lading · page 2' }).press('Enter');
            await verifyHeading(page, 'Bill of lading · page 2', 'trade-annotation');
            await page.getByText(billVersion, { exact: true }).waitFor();
            await page.getByText('0.39000000, 0.67000000, 0.78000000, 0.73000000', { exact: true }).waitFor();
            assert.match(await page.locator('figure').textContent(), /Annotation position/);
            await page.reload();
            await verifyHeading(page, 'Bill of lading · page 2', 'trade-annotation');
            await page.getByRole('link', { name: 'Return to discrepancy' }).press('Enter');
            await verifyHeading(page, rule, 'trade-discrepancy');
            await page.getByRole('link', { name: 'All recorded discrepancies' }).press('Enter');
        }

        await page.getByRole('link', { name: inspection }).press('Enter');
        await page.getByRole('link', { name: 'Inspection certificate · page 1' }).press('Enter');
        await verifyHeading(page, 'Inspection certificate · page 1', 'trade-annotation');
        await page.getByText(inspectionVersion, { exact: true }).waitFor();
        await page.getByRole('status').filter({ hasText: 'Page unavailable in this fixture' }).waitFor();
        assert.equal(await page.locator('figure').count(), 0);
        assert.equal(await page.getByText('0.27000000, 0.18000000, 0.64000000, 0.23000000', { exact: true }).count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);

        await page.reload();
        await verifyHeading(page, 'Inspection certificate · page 1', 'trade-annotation');
        await page.getByRole('link', { name: 'Return to discrepancy' }).press('Enter');
        await verifyHeading(page, inspection, 'trade-discrepancy');
        await page.goBack();
        await verifyHeading(page, 'Inspection certificate · page 1', 'trade-annotation');
        await page.goForward();
        await verifyHeading(page, inspection, 'trade-discrepancy');

        await page.goto(base + path + '?rule=MATCH-TRANSPORT-MASS&source=lantern-inspection.quantity');
        await page.getByRole('alert').filter({ hasText: 'does not belong to the selected discrepancy' }).waitFor();
        await verifyHeading(page, transport, 'trade-discrepancy');
        assert.equal(await page.getByText(inspectionVersion, { exact: true }).count(), 0);
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ width, sharedPageRoundTrips: 2, unavailablePageRoundTrip: true, history: true, wrongSourceRejected: true }));
        await page.close();
    }
} finally {
    await browser.close();
}
