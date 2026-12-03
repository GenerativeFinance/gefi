import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const route = "/deployments/jobs";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 768, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/deployments");
    await page.getByRole("link", { name: "Open job history preview" }).click();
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
    assert.match(
      await measurements.getByRole("row", { name: /CPU seconds/ }).innerText(),
      /6\s+90/,
    );
    assert.match(
      await measurements
        .getByRole("row", { name: /Cost \(micros\)/ })
        .innerText(),
      /Unavailable\s+500000/,
    );
    assert.match(
      await measurements
        .getByRole("row", { name: /Wall duration/ })
        .innerText(),
      /Unavailable\s+300/,
    );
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
    assert.match(
      await measurements.getByRole("row", { name: /Peak memory/ }).innerText(),
      /1073741825\s+1073741824/,
    );
    assert.match(
      await measurements
        .getByRole("row", { name: /Cost \(micros\)/ })
        .innerText(),
      /\s0\s+500000/,
    );
    await examples
      .getByRole("link", { name: "Cancellation requested" })
      .click();
    await snapshot
      .getByRole("heading", { name: "Worker acknowledgement pending" })
      .waitFor();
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
    await snapshot
      .getByText("No active lease in snapshot", { exact: true })
      .waitFor();
    assert.equal(
      await snapshot
        .getByRole("heading", { name: "Worker acknowledgement pending" })
        .count(),
      0,
    );
    assert.equal(await snapshot.getByRole("button").count(), 0);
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
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Job snapshot history verified at " + width + "px");
  }
} finally {
  await browser.close();
}
