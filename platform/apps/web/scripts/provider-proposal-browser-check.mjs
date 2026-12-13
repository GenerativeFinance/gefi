// WEB_TEST_URL=http://127.0.0.1:3217 node scripts/provider-proposal-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const press = async locator => { await locator.focus(); await locator.press("Enter"); };
const expected = [
  ["1", "Pending policy check", "3b5573ce640e36c0fd5e9e5ac42e3f745af5bdbf2a89d55003f557cb6f5baa87", ["2026-03-02T12:00:00Z"]],
  ["2", "Refused", "f78109d0ae7949774018f423f12ca9fbdd978ce5589977569d398613246835fc", ["2026-08-05T12:00:00Z", "2026-08-05T12:15:00Z"]],
  ["3", "Eligible for review", "bc4800a723c3d1017975e5ac59030ec6012d81cd5f6c9889fe3f1f211ea97943", ["2026-11-19T12:00:00Z", "2026-11-19T12:15:00Z"]],
];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const writes = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (request.url().includes("/api/control/") && !["GET", "HEAD"].includes(request.method())) writes.push(request.url());
    });
    await page.goto(origin + "/data");
    await press(page.getByRole("link", { name: "Inspect provider proposal fixture" }));
    const revisions = page.getByRole("navigation", { name: "Proposal revisions" });

    async function verifyRevision([revision, status, digest, dates]) {
      const state = page.getByRole("region", { name: `Revision ${revision} · ${status}`, exact: true });
      await state.waitFor();
      assert.equal(await revisions.getByRole("link", { name: `Revision ${revision}` }).getAttribute("aria-current"), "page");
      const source = state.getByRole("link", { name: `DS-0102 v${revision}`, exact: true });
      assert.equal(await source.getAttribute("href"), `/data?dataset=DS-0102%40${revision}`);
      await state.getByText(`DS-0102-v${revision}`, { exact: true }).waitFor();
      const evidence = state.getByText(`Evidence identities for revision ${revision}`, { exact: true });
      await evidence.focus();
      if (!await evidence.evaluate(node => node.parentElement.open)) await evidence.press("Enter");
      await state.getByText(digest, { exact: true }).waitFor();
      assert.ok(await evidence.evaluate(node => node === document.activeElement));
      const history = state.getByRole("region", { name: `History · Revision ${revision}` });
      assert.deepEqual(await history.locator("time").evaluateAll(nodes => nodes.map(node => node.dateTime)), dates);
      for (const [other, , otherDigest] of expected.filter(item => item[0] !== revision)) {
        assert.equal(await state.getByText(otherDigest, { exact: true }).count(), 0);
        assert.equal(await state.getByText(`DS-0102-v${other}`, { exact: true }).count(), 0);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      return state;
    }

    await verifyRevision(expected[0]);
    await press(revisions.getByRole("link", { name: "Revision 2" }));
    const refused = await verifyRevision(expected[1]);
    await refused.getByText(/The request asks to export raw records/).waitFor();
    await press(revisions.getByRole("link", { name: "Revision 3" }));
    const eligible = await verifyRevision(expected[2]);
    await eligible.getByText(/The recorded terms cover evaluation with aggregate metrics/).waitFor();
    await press(eligible.getByRole("link", { name: "DS-0102 v3", exact: true }));
    await page.waitForURL(url => url.pathname === "/data" && url.searchParams.get("dataset") === "DS-0102@3");
    await page.goBack();
    await page.waitForURL(url => url.pathname === "/data/provider-proposals" && url.searchParams.get("revision") === "3");
    await eligible.getByRole("heading", { name: "History · Revision 3" }).waitFor();
    await page.reload();
    await verifyRevision(expected[2]);

    await page.goto(origin + "/data/provider-proposals?revision=2&revision=3");
    await page.getByRole("alert").getByRole("heading", { name: "Proposal revision unavailable" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: /History · Revision/ }).count(), 0);
    await press(revisions.getByRole("link", { name: "Revision 2" }));
    await verifyRevision(expected[1]);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log(`Provider proposal revision evidence and history verified at ${width}px`);
    await page.close();
  }
} finally {
  await browser.close();
}
