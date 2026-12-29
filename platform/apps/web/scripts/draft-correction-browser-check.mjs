// #108: a person corrects a saved document on /reports/documents. The document service is the real one over a memory
// repository, with invented sources and people; it starts here. No sign-in, no language provider. Run on a started web app:
//   WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/draft-correction-browser-check.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const service = spawn("pnpm", ["exec", "tsx", "../web/scripts/draft-correction-fixture-server.mts"], { cwd: fileURLToPath(new URL("../../api", import.meta.url)), stdio: ["ignore", "pipe", "inherit"], detached: true });
const evidence = [];
let browser;
try {
  const fixture = await new Promise((done, fail) => {
    service.once("exit", (code) => fail(new Error(`the document service stopped: ${code}`)));
    createInterface({ input: service.stdout }).on("line", (line) => { if (line.startsWith("{")) done(JSON.parse(line)); });
  });
  const api = `http://127.0.0.1:${fixture.port}`, set = (step) => fetch(`${api}/__fixture/${step}`, { method: "POST" }).then((r) => assert.equal(r.status, 204));
  const drafts = async () => (await (await fetch(`${api}/__fixture/records`)).json()).filter((row) => row.kind === "draft");
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  for (const [width, zoom] of [[1440, 1], [1024, 1], [390, 1], [320, 1], [1280, 2]]) {
    // 200% zoom gives the page half the CSS width.
    const context = await browser.newContext({ viewport: { width: width / zoom, height: 900 }, deviceScaleFactor: zoom });
    const page = await context.newPage(), errors = [], sent = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let person = "author", lose = false;
    await page.route("**/api/workspace/access", (route) => route.fulfill({ json: { organizationId: fixture.tenant, userId: fixture.people[person], roles: ["analyst"], projectIds: [fixture.project] } }));
    await page.route("**/api/control/v1/generative/**", async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === "POST") sent.push(url.pathname);
      const answer = await fetch(api + url.pathname.replace("/api/control", "") + url.search, { method: request.method(), headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json" }, body: request.postData() ?? undefined });
      const body = Buffer.from(await answer.arrayBuffer());
      if (lose && request.method() === "POST") return route.abort();
      return route.fulfill({ status: answer.status, contentType: "application/json", body });
    });
    const fits = async (step) => { const [content, view] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); assert.ok(content <= view, `${step} at ${width}/${zoom}: ${content} > ${view}`); };
    const press = async (name) => { await page.getByRole("button", { name, exact: true }).focus(); await page.keyboard.press("Enter"); };
    const card = page.getByRole("region", { name: "Correct this draft" }), box = (name) => card.getByRole("checkbox", { name });
    const open = async (id) => { await page.goto(`${base}/reports/documents?project=${fixture.project}&draft=${id}`); await card.waitFor(); };
    const before = (await drafts()).length;

    // Nothing to save yet, so nothing is sent.
    await open(fixture.draftId);
    await press("Save as a new revision");
    await card.getByText("Nothing has changed yet. Add or remove a figure or a quote first.", { exact: true }).waitFor();
    assert.deepEqual(sent, []);

    // Choose with the keyboard. The critical finding cannot be left out.
    await card.getByText("Choose figures and quotes", { exact: true }).focus();
    await page.keyboard.press("Enter");
    assert.equal(await box(/^covenant: 1 breach/).isChecked(), true);
    assert.equal(await box(/^covenant: 1 breach/).isDisabled(), true);
    await box(/^total debt: 300 USD/).focus();
    await page.keyboard.press("Space");
    await box(/^Quote: /).focus();
    await page.keyboard.press("Space");
    await card.getByText("Added: 1 figure. Removed: 1 quote.", { exact: true }).waitFor();
    await fits("chosen");

    // Another browser tab clears the figures. The choice is there again on return.
    const tab = (value) => page.evaluate((state) => { Object.defineProperty(document, "visibilityState", { value: state, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, value);
    await tab("hidden");
    await card.waitFor({ state: "detached" });
    await tab("visible");
    await card.getByText("Added: 1 figure. Removed: 1 quote.", { exact: true }).waitFor();

    // The answer is lost after the service saved. The page says so and does not send a second request by itself.
    lose = true;
    await press("Save as a new revision");
    await page.getByRole("alert").getByText("The document service is unavailable", { exact: true }).waitFor();
    lose = false;
    assert.equal((await drafts()).length, before + 1);
    await press("Check access and sources again");
    await card.getByText("The last save was not confirmed", { exact: false }).waitFor();
    assert.equal(await box(/^total debt/).isChecked(), true, "the choice outlives a lost answer");
    assert.equal(sent.length, 1);
    await fits("not confirmed");

    // Saved: the new revision opens, names the earlier one and has no review.
    await press("Save as a new revision");
    await page.getByRole("status").getByText("Saved as a new revision, shown below.", { exact: false }).waitFor();
    const next = new URL(page.url()).searchParams.get("draft"), rows = await drafts();
    assert.equal(rows.length, before + 2);
    assert.equal(rows.find((row) => row.id === next).parent, fixture.draftId);
    await page.waitForFunction(() => document.activeElement?.id === "document-heading");
    const figures = page.getByRole("region", { name: /^Cited financial facts/ });
    await figures.getByRole("row", { name: /^total debt 300 USD/ }).waitFor();
    await figures.getByRole("row", { name: /^covenant/ }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Quoted source commentary" }).count(), 0);
    await page.getByText("Unreviewed revision", { exact: true }).waitFor();
    assert.equal(await card.getByText("not confirmed", { exact: false }).count(), 0);
    await fits("saved");

    // Back opens the earlier version, which did not change.
    await page.goBack();
    await page.getByRole("heading", { name: "Quoted source commentary" }).waitFor();
    assert.equal(await figures.getByRole("row", { name: /^total debt/ }).count(), 0);
    await card.getByText("No change yet.", { exact: true }).waitFor();

    // A changed source refuses the correction and stores nothing.
    const choose = async () => { await card.getByText("Choose figures and quotes", { exact: true }).click(); await box(/^total debt/).check(); };
    await choose();
    await set("change-source");
    await press("Save as a new revision");
    await page.getByRole("alert").getByText("This document needs a fresh check", { exact: true }).waitFor();
    await set("restore-source");

    // Without write access the service refuses, and the page clears the document.
    person = "reviewer";
    await open(fixture.draftId);
    await choose();
    await press("Save as a new revision");
    await page.getByRole("alert").getByText("Access was refused", { exact: true }).waitFor();
    assert.equal(await card.count(), 0);
    assert.equal((await drafts()).length, before + 2);
    await fits("refused");
    if (process.env.WEB_TEST_EVIDENCE && [1440, 390].includes(width)) { person = "author"; await open(fixture.draftId); await choose(); await card.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE}-${width}.png` }); }
    assert.deepEqual(errors, []);
    evidence.push({ width, zoom, revision: next, requests: sent.length });
    await context.close();
  }
} finally {
  await browser?.close();
  try { process.kill(-service.pid); } catch { /* it has stopped already */ }
}
console.log(JSON.stringify({ status: "passed", evidence }));
