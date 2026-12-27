// #1553: the downloaded document package names its recipient and says when a newer revision is recorded.
// Owner responses are mocked from the synthetic #833 fixture; the export answers follow the shape the
// export route returns on main. Nothing is sent to a recipient. Run against a started web app:
//   WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/document-export-browser-check.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/gfm77-memo-revision-readback.json", import.meta.url), "utf8"));
const record = fixture.after;
const access = { organizationId: fixture.tenant, userId: "e1890000-0000-4000-8000-000000000002", roles: ["reviewer"], projectIds: [fixture.project] };
const successor = "6c0aa8de-18d7-45fb-99dc-6d4f73a1be90";
const packageFor = (recipientSubject, successors) => ({
  id: record.id, digest: record.digest, status: record.status, watermark: record.status === "approved" ? "REVIEWED" : "DRAFT",
  exportScope: { tenantId: fixture.tenant, projectId: fixture.project, modelId: record.context.modelId, recipientSubject },
  revision: { parentDraftId: record.parentDraftId, supersededByDraftIds: successors, state: successors.length ? "superseded" : "no_recorded_successor" },
  draft: record.draft, specific: record.specific, period: record.context.period, distribution: "not_performed",
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    const errors = [], exports = [], downloads = [];
    /** What the mocked owner answers to the next export request. */
    let answer = (sent) => packageFor(sent.recipientSubject, []);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("download", (download) => downloads.push(download));
    await page.route("**/api/workspace/access", (route) => route.fulfill({ json: access }));
    await page.route("**/api/control/v1/generative/**", (route) => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === "POST" && path.endsWith(`/drafts/${record.id}/exports`)) {
        const sent = request.postDataJSON();
        exports.push(sent);
        return route.fulfill({ json: answer(sent) });
      }
      if (request.method() !== "GET") return route.fulfill({ status: 500, json: { error: "unexpected_request" } });
      if (path.endsWith("/attempts")) return route.fulfill({ json: fixture.history });
      if (path.endsWith("/drafts/" + record.id)) return route.fulfill({ json: record });
      return route.fulfill({ status: 404, json: { error: "grounded_record_not_found" } });
    });
    await page.goto(`${base}/reports/documents?project=${fixture.project}&draft=${record.id}`);
    const section = page.getByRole("region", { name: "Download an authorized package" });
    const recipient = section.getByLabel("Enrolled recipient subject");
    const button = section.getByRole("button", { name: "Check authorization and download JSON" });
    const feedback = page.locator("#document-form-feedback");
    await button.waitFor();

    // Limits are stated before anything is requested, and tied to the recipient field.
    const limits = (await section.locator("#document-export-limits").innerText()).replace(/\s+/g, " ");
    assert.match(limits, /holds every figure in this revision\. This service has no version for one recipient that leaves figures out\./);
    assert.match(limits, /recipient must already have read access to this project\./);
    assert.match(limits, /cannot recall a file that was already downloaded, and the service does not record this download\./);
    assert.match(await recipient.getAttribute("aria-describedby"), /^document-export-limits /);
    assert.equal(exports.length, 0);

    /** Type the recipient and press the button with the keyboard; returns the notice or the alert. */
    async function download(subject) {
      const before = exports.length;
      await recipient.fill(subject);
      await button.focus();
      await page.keyboard.press("Enter");
      // An earlier notice may still be on the page, so wait for this request itself, then for its own outcome.
      const files = downloads.length;
      for (let tries = 0; exports.length === before && tries < 100; tries += 1) await page.waitForTimeout(50);
      assert.equal(exports.length, before + 1, "exactly one export request");
      for (let tries = 0; tries < 200; tries += 1) {
        if (downloads.length > files || await page.locator('section[role="alert"]').count()) break;
        await page.waitForTimeout(50);
      }
      await page.waitForFunction(() => {
        const status = document.getElementById("document-form-feedback")?.textContent ?? "";
        return status.startsWith("Downloaded") || !!document.querySelector('section[role="alert"]');
      });
      await page.waitForTimeout(150);
      assert.equal(exports.length, before + 1, "exactly one export request");
    }

    // 1. No newer revision: the notice names the recipient the request was sent for, and focus moves to it.
    await download("github|1403");
    let notice = await feedback.innerText();
    assert.match(notice, new RegExp(`^Downloaded the authorized package of ${record.id} for github\\|1403\\. No newer revision was recorded at the time of this download\\.`));
    assert.match(notice, /Distribution to the recipient was not performed\.$/);
    assert.ok(await feedback.evaluate((element) => element === document.activeElement), "focus moves to the download notice");
    assert.deepEqual(exports.at(-1), { recipientSubject: "github|1403", approvedOnly: true });
    assert.equal(downloads.length, 1);

    // 2. A newer revision is recorded: the notice says so, names it and does not call it approved.
    answer = (sent) => packageFor(sent.recipientSubject, [successor]);
    await download("github|1403");
    notice = await feedback.innerText();
    assert.ok(notice.includes(`A newer revision is recorded: ${successor}. The downloaded file says so too. A newer revision may not be reviewed yet; open it before you use this package.`), notice);
    assert.equal(downloads.length, 2);
    const saved = JSON.parse(readFileSync(await downloads[1].path(), "utf8"));
    assert.deepEqual(saved.revision, { parentDraftId: record.parentDraftId, supersededByDraftIds: [successor], state: "superseded" });
    assert.equal(saved.exportScope.recipientSubject, "github|1403");

    // 3. A package bound to another recipient, or with a contradictory revision state, is not saved.
    for (const wrong of [
      () => packageFor("github|1402", []),
      (sent) => ({ ...packageFor(sent.recipientSubject, []), revision: { parentDraftId: record.parentDraftId, supersededByDraftIds: [], state: "superseded" } }),
      (sent) => ({ ...packageFor(sent.recipientSubject, []), exportScope: undefined }),
    ]) {
      answer = wrong;
      await download("github|1403");
      const alert = page.locator('section[role="alert"]');
      await alert.getByRole("heading", { name: "The package could not be matched to this request" }).waitFor();
      assert.match(await alert.innerText(), /No file was saved\./);
      assert.doesNotMatch(await alert.innerText(), /received|disclosed/i, "a failed binding is not a claim about another person");
      assert.equal(downloads.length, 2, "no file for a package that fails its binding");
      assert.equal(await section.count(), 0, "the document is cleared until it is opened again");
      const again = page.getByRole("button", { name: "Check access and sources again" });
      await again.press("Enter");
      await button.waitFor();
      assert.ok(await again.evaluate((node) => node === document.activeElement), "focus stays on the pressed button while and after the page checks again");
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `${width}px viewport overflowed by ${overflow}px`);
    assert.deepEqual(errors, []);
    results.push({ width, exports: exports.length, downloads: downloads.length, overflow });
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(results));
