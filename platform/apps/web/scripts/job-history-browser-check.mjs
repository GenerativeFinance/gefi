import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const route = "/deployments/jobs";
mkdirSync("/tmp/gefi-s05-jobs-shots", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 1024, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/deployments");
    await page.getByRole("link", { name: "Inspect recovered job sample" }).click();
    const snapshot = page.getByRole("region", { name: "Job snapshot" });
    const history = page.getByRole("region", { name: "Job attempt history" });
    const measurements = page.getByRole("region", {
      name: "Retained job measurements",
    });
    await snapshot.getByRole("heading", { name: "Evaluating" }).waitFor();
    await history
      .getByText("Expired lease recovered. Another attempt was queued.")
      .waitFor();
    assert.match(
      await history.getByRole("row", { name: /12:01:22/ }).innerText(),
      /2\s+Evaluating/,
    );
    // #105: the three operator questions are answered before any table, and the snapshot is labelled as a sample.
    const summary = page.getByTestId("job-summary");
    assert.match(await page.getByTestId("job-sample-label").innerText(), /Sample snapshot — not a live job/);
    assert.match(await summary.innerText(), /Affected model run\s+sample-run-retry-running/);
    assert.match(await summary.innerText(), /No result: this job has not recorded an output receipt/);
    assert.match(await summary.innerText(), /Attempt 2 of 2 is running; no attempts remain/);
    const summaryTop = (await summary.boundingBox()).y;
    assert.ok(summaryTop < (await measurements.boundingBox()).y, "summary precedes the tables");
    assert.match(
      await measurements.getByRole("row", { name: /CPU time/ }).innerText(),
      /6 s\s+1 min 30 s\s+Within ceiling/,
    );
    assert.match(
      await measurements.getByRole("row", { name: /Cost/ }).innerText(),
      /Not measured\s+0\.5 units · currency not recorded\s+Not measured/,
    );
    assert.match(
      await measurements.getByRole("row", { name: /Wall time/ }).innerText(),
      /Not measured\s+5 min/,
    );
    // Raw contract values stay available, but only inside the closed technical disclosure.
    const technical = page.getByTestId("job-technical-details");
    assert.equal(await technical.evaluate((el) => el.open), false);
    assert.equal(await page.getByRole("region", { name: "Raw measurements" }).isVisible(), false);
    await technical.locator("summary").focus();
    await page.keyboard.press("Enter");
    const rawTable = page.getByRole("region", { name: "Raw measurements" });
    assert.match(await rawTable.getByRole("row", { name: /cpuSeconds/ }).innerText(), /6\s+90/);
    assert.match(await rawTable.getByRole("row", { name: /costMicros/ }).innerText(), /null\s+500000/);
    assert.match(await technical.innerText(), /Manifest digest\s+a{64}/);
    await page.keyboard.press("Enter");
    assert.match(await page.getByTestId("job-review-boundary").innerText(), /no output receipt and no linkage to a financial run/);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const examples = page.getByRole("navigation", {
      name: "Job history examples",
    });
    const limit = examples.getByRole("link", {
      name: "Resource limit exceeded",
    });
    await limit.focus();
    await page.keyboard.press("Tab");
    assert.ok(
      await measurements.evaluate(
        (element) => element === document.activeElement,
      ),
    );
    await page.keyboard.press("Tab");
    assert.ok(
      await history.evaluate((element) => element === document.activeElement),
    );
    await limit.focus();
    await page.keyboard.press("Enter");
    await snapshot.getByRole("heading", { name: "Failed" }).waitFor();
    await snapshot
      .getByRole("heading", { name: "Resource limit exceeded" })
      .waitFor();
    await snapshot.getByText(/Recovery requires the supervisor/).waitFor();
    // A one-byte overrun rounds to the same GiB figure, so the status column states it exactly.
    assert.match(
      await measurements.getByRole("row", { name: /Peak memory/ }).innerText(),
      /1\.00 GiB\s+1 GiB\s+Over by 1 byte/,
    );
    assert.match(
      await measurements.getByRole("row", { name: /Cost/ }).innerText(),
      /^Cost\s+0 units · currency not recorded\s+0\.5 units · currency not recorded\s+Within ceiling/,
    );
    assert.match(await summary.innerText(), /Who acts\s+The supervisor/);
    await examples
      .getByRole("link", { name: "Cancellation requested" })
      .click();
    await snapshot
      .getByRole("heading", { name: "Worker acknowledgement pending" })
      .waitFor();
    assert.match(await summary.innerText(), /Who acts\s+The job's worker acknowledges/);
    assert.equal(
      await history.getByText("Canceled", { exact: true }).count(),
      0,
    );
    await examples
      .getByRole("link", { name: "Cancellation acknowledged" })
      .click();
    await snapshot.getByRole("heading", { name: "Canceled" }).waitFor();
    await history
      .getByText("Cancellation requested", { exact: true })
      .waitFor();
    await history.getByText("Canceled", { exact: true }).waitFor();
    assert.match(await summary.innerText(), /Next step\s+None\. The worker acknowledged the cancellation\.\s+Who acts\s+No one/);
    assert.match(await technical.textContent(), /No active lease in snapshot/);
    assert.equal(
      await snapshot
        .getByRole("heading", { name: "Worker acknowledgement pending" })
        .count(),
      0,
    );
    assert.equal(await snapshot.getByRole("button").count(), 0);
    // The other ways a job ends or restarts under the coordinator: each sample has its own heading and sentence.
    const clickSample = async (name) => {
      const link = examples.getByRole("link", { name, exact: true });
      const expected = new URL(await link.getAttribute("href"), base).href;
      await link.click();
      await page.waitForURL(expected, { timeout: 6000 });
    };
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await clickSample("Stop confirmed by recovery");
    await history.getByText("Expired lease recovered. The supervisor confirmed the requested stop.").waitFor();
    await snapshot.getByRole("heading", { name: "Canceled" }).waitFor();
    assert.match(await summary.innerText(), /The worker did not acknowledge the stop request\. The supervisor confirmed that execution stopped/);
    assert.doesNotMatch(await summary.innerText(), /worker acknowledged/);
    assert.ok(await fits(), "stop confirmed by recovery fits the page");
    await clickSample("Canceled before any attempt");
    await summary.getByText(/canceled before any attempt started, so no worker was involved/).waitFor();
    await snapshot.getByRole("heading", { name: "Canceled" }).waitFor();
    assert.doesNotMatch(await summary.innerText(), /worker acknowledged/);
    assert.equal(await history.getByRole("row").count(), 3);
    assert.equal(await history.getByText("Cancellation requested", { exact: true }).count(), 0);
    assert.ok(await fits(), "canceled before any attempt fits the page");
    await clickSample("Completed (a later stop changes nothing)");
    await snapshot.getByRole("heading", { name: "Completed" }).waitFor();
    assert.match(await summary.innerText(), /The job completed, which the coordinator accepts only with a committed output receipt, but this snapshot does not name that receipt/);
    assert.doesNotMatch(await summary.innerText(), /No result: this job has not recorded an output receipt/);
    assert.match(await summary.innerText(), /A stop request made after completion changes nothing and is not recorded in the job's events\./);
    assert.equal(await history.getByText(/Cancel/).count(), 0);
    assert.match(await page.getByTestId("job-review-boundary").innerText(), /completed, but this snapshot names no output receipt and no linkage to a financial run/);
    // The two context links of a completed sample must open its context, not a mismatch warning.
    await page.getByRole("link", { name: "Review this job’s result prerequisites" }).click();
    await page.getByText("No result review is available for this job.").waitFor();
    assert.equal(await page.getByText("Job result binding unavailable").count(), 0);
    await page.goBack();
    await snapshot.getByRole("heading", { name: "Completed" }).waitFor();
    assert.ok(await fits(), "completed sample fits the page");
    await clickSample("Sent again after a missed dispatch");
    await snapshot.getByRole("heading", { name: "Preparing" }).waitFor();
    await history.getByText("Sent again by an authorised person after the dispatch deadline passed").waitFor();
    await history.getByText("Lease renewed by the worker's heartbeat").waitFor();
    assert.equal(await history.getByText(/dispatch_redriven|lease_renewed/).count(), 0);
    assert.match(await summary.innerText(), /Attempt 1 of 2 is running; 1 more attempt remains/);
    assert.ok(await fits(), "redriven sample fits the page");
    assert.match(await page.getByTestId("job-sample-label").innerText(), /Sample snapshot — not a live job/);
    assert.equal(await snapshot.getByRole("button").count(), 0);
    // Every sample link is followed on every click. These links change only the query string of the current
    // page, the case a dropped Suspense ping in Next's bundled React used to leave on the previous sample
    // about one click in three (fixed by patches/next@15.5.29.patch).
    const sampleLinks = await examples.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    assert.ok(sampleLinks.length >= 4, "every sample is linked");
    for (let round = 0; round < 3; round++) {
      for (const href of sampleLinks) {
        const expected = new URL(href, base);
        if (new URL(page.url()).search === expected.search) continue;
        const link = examples.locator(`a[href="${href}"]`);
        await link.click();
        await page
          .waitForURL((url) => url.pathname === expected.pathname && url.search === expected.search, { timeout: 6000 })
          .catch(() => assert.fail(`click on ${href} was not followed (round ${round + 1}, ${width}px); still on ${page.url()}`));
        await examples.locator(`a[href="${href}"][aria-current="page"]`).waitFor({ timeout: 6000 });
        await snapshot.waitFor();
      }
    }
    if (width === 390) {
      await page.goto(base + route + "?example=missing");
      await page
        .getByRole("heading", { name: "Example unavailable" })
        .waitFor();
      assert.equal(await snapshot.count(), 0);
      await page
        .getByRole("link", { name: "Open the default example" })
        .click();
      await snapshot.getByRole("heading", { name: "Evaluating" }).waitFor();
    }
    await page.goto(base + route + "?example=resource-limit");
    await page.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-jobs-shots/jobs"}-resource-limit-${width}.png`, fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Job snapshot history verified at " + width + "px");
  }
} finally {
  await browser.close();
}
