// #95: the first ten minutes. /home leads with the next task (resume this tab's analysis, or start the local sample)
// and a separate entry to permitted projects; fixture counts sit in a closed disclosure. Projects in the sidebar opens
// the real grant reader, distinct from Collaboration, and the access page's catalogue link reaches the public catalogue.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/workspace-start-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { baselineDraft, calculateSessionRun } from "../src/lib/m8/model-workspace.ts";
import { resumeResultText } from "../src/lib/m8/home-start.ts";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-start";
mkdirSync(output, { recursive: true });
// G01-S09 result line: the figures the existing calculator gives for the inputs this check types (A-03 = 3%).
const sample = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
assert.ok(sample.ok);
const expectedResult = resumeResultText(sample.run);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observations = [];

async function open(width, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
  return page;
}

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await open(width);
    await page.goto(base + "/home", { waitUntil: "networkidle" });
    const start = page.getByTestId("overview-start");
    // First use: no fabricated "resume", a local sample entry and a separate permitted-project entry.
    await start.getByRole("heading", { name: "Start with the local sample" }).waitFor();
    assert.equal(await start.getByRole("heading", { name: "Resume analysis" }).count(), 0);
    assert.equal(
      await start.getByRole("link", { name: "Open the local sample" }).getAttribute("href"),
      "/models/builder?source=demo&model=MDL-0007",
    );
    assert.equal(await start.getByRole("link", { name: "Check project access" }).getAttribute("href"), "/workspace/access");
    // The workspace has no role selector; the demo perspective is a per-page label (hidden on narrow screens).
    const permitted = page.getByRole("region", { name: "Open a permitted project" });
    assert.match(await permitted.innerText(), /A demo perspective, such as “Model builder”, only changes page emphasis; it does not sign you in or grant access\./);
    assert.doesNotMatch(await permitted.innerText(), /selector/i, `${width}: no reference to a role selector`);
    // The header persona and scope strip carry names assistive tech can announce, not just "AR".
    assert.equal(await page.getByRole("img", { name: "Demo persona: Ana Ribeiro" }).count(), 1, `${width}: named demo persona`);
    // Wide and mobile scope strips both expose the name; the mobile one sits in a collapsed disclosure.
    assert.equal(await page.getByRole("group", { name: "Session scope", includeHidden: true }).count(), 2, `${width}: named session scope groups`);
    const counts = page.getByTestId("overview-counts");
    assert.equal(await counts.evaluate((el) => el.open), false, "fixture counts start closed");
    const startBox = await start.boundingBox();
    assert.ok(startBox.y < (await counts.boundingBox()).y, "the next task precedes the counts");
    // Where the primary task lands on a phone: recorded, since the shell's status stack comes first.
    observations.push({ width, primaryTaskTop: Math.round(startBox.y), viewportHeight: 900 });
    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    await page.screenshot({ path: `${output}/home-first-use-${width}.png`, fullPage: width <= 390 });

    // Success path: run the sample, return through the sidebar, and resume the exact run.
    await start.getByRole("link", { name: "Open the local sample" }).click();
    // Unchanged inputs reselect the baseline fixture run; a changed assumption makes a new tab-only run.
    await page.getByLabel(/Revenue growth · A-03/).fill("3");
    await page.getByRole("button", { name: "Calculate local snapshot" }).first().click();
    await page.waitForURL(/run=LOCAL-RUN-/);
    const runId = new URL(page.url()).searchParams.get("run");
    // Return through the sidebar (behind the "Workspace navigation" toggle on narrow screens): in-app navigation keeps the tab's runs.
    const toggle = page.getByRole("button", { name: "Workspace navigation" });
    if (await toggle.isVisible()) await toggle.click();
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Home", exact: true }).click();
    await page.waitForURL(/\/home$/);
    await start.getByRole("heading", { name: "Resume analysis" }).waitFor();
    assert.match(await start.innerText(), new RegExp(`${runId}[\\s\\S]*MDL-0007 v1\\.3`));
    assert.match(await start.innerText(), /Kept in this browser tab only/);
    assert.equal((await start.getByTestId("resume-result").innerText()).trim(), expectedResult, `${width}: result line`);
    // The person's own run comes first in the list, by its name, and each of its links opens exactly that run.
    const own = page.getByRole("region", { name: "Runs you can open" }).getByRole("list").first().locator("> li").first();
    assert.match(await own.innerText(), /^Custom 3% growth\s+In this tab · unsaved/, `${width}: the run made here is listed first`);
    for (const [name, path] of [["Open Custom 3% growth", "/models/builder"], ["Build a report from Custom 3% growth", "/reports"], ["Review Custom 3% growth", "/reviews"]])
      assert.equal(await own.getByRole("link", { name, exact: true }).getAttribute("href"), `${path}?model=MDL-0007&source=demo&run=${runId}`, `${width}: ${name}`);
    // My workspace is not on every site, and the card says so.
    const mine = page.getByRole("navigation", { name: "Go to" }).getByRole("link", { name: /^My workspace/ });
    assert.equal(await mine.getAttribute("href"), "/workspace/personal");
    assert.match(await mine.innerText(), /where this site offers it/);
    await page.screenshot({ path: `${output}/home-resume-${width}.png`, fullPage: width <= 390 });
    // The run ID is shown above; the action label stays short enough to fit inside the button at 320 px.
    const resumeLink = start.getByRole("link", { name: "Resume this run" });
    assert.equal(await resumeLink.getAttribute("href"), `/models/builder?model=MDL-0007&source=demo&run=${runId}`);
    assert.ok(await resumeLink.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${width}: resume label fits its button`);
    await resumeLink.click();
    await page.waitForURL(new RegExp(`/models/builder\\?model=MDL-0007&source=demo&run=${runId}$`));

    // Failure and recovery: a reload loses the tab-only run; Home offers the sample again instead of a stale resume.
    await page.goto(base + "/home", { waitUntil: "networkidle" });
    await start.getByRole("heading", { name: "Start with the local sample" }).waitFor();
    assert.equal(await page.getByText(runId).count(), 0, "no resume of a run that no longer exists");
    await page.close();
    console.log(`start flow verified at ${width}px (run ${runId})`);
  }

  // Projects and Collaboration are different destinations; Projects opens the grant reader.
  const page = await open(1440);
  await page.goto(base + "/home", { waitUntil: "networkidle" });
  const projects = page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Projects", exact: true });
  assert.equal(await projects.getAttribute("href"), "/workspace/access");
  assert.equal(
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Collaboration", exact: true }).getAttribute("href"),
    "/collaboration",
  );
  await projects.click();
  await page.waitForURL(/\/workspace\/access$/);
  assert.equal(
    await page.getByRole("link", { name: "Browse the public model catalogue" }).getAttribute("href"),
    "/explore/models",
  );
  // Signed out (no credential): the honest state, not a fabricated project.
  await page.getByText(/A current browser session is required/).waitFor();

  // Keyboard: from the page heading, Tab reaches the primary task before the counts disclosure, with a focus ring.
  await page.goto(base + "/home", { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: "Home" }).click();
  let reached = null;
  for (let i = 0; i < 30 && !reached; i += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => ({
      text: document.activeElement?.textContent?.trim(),
      outline: getComputedStyle(document.activeElement).outlineStyle,
    }));
    if (focused.text === "Sample record counts") assert.fail("counts reached before the primary task");
    if (focused.text === "Open the local sample") reached = focused;
  }
  assert.ok(reached, "Tab reaches Open the local sample");
  assert.notEqual(reached.outline, "none");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/models\/builder\?source=demo&model=MDL-0007$/);
  console.log("projects destination, catalogue link, signed-out state and keyboard path verified");

  // G01-S09 after reload: the reload clears the tab-only run; Home names the lost run once and offers the sample.
  page.on("dialog", (dialog) => dialog.accept());
  const home = page.getByTestId("overview-start");
  await page.getByLabel(/Revenue growth · A-03/).fill("3");
  await page.getByRole("button", { name: "Calculate local snapshot" }).first().click();
  await page.waitForURL(/run=LOCAL-RUN-/);
  const lostRun = new URL(page.url()).searchParams.get("run");
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Home", exact: true }).click();
  await page.waitForURL(/\/home$/);
  await home.getByRole("heading", { name: "Resume analysis" }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await home.getByRole("heading", { name: "Your local run was cleared by the reload" }).waitFor();
  // #94: the page that stores a result is named where one was lost, and the link opens it.
  assert.equal(await home.getByTestId("where-to-store").getByRole("link", { name: "Venture round pack" }).getAttribute("href"), "/venture-round-pack");
  assert.match(await home.innerText(), new RegExp(`${lostRun} existed only in the previous page load and cannot be resumed`));
  assert.equal(await home.getByRole("link", { name: "Open the local sample" }).getAttribute("href"), "/models/builder?source=demo&model=MDL-0007");
  await page.screenshot({ path: `${output}/home-after-reload-1440.png` });
  await page.reload({ waitUntil: "networkidle" });
  await home.getByRole("heading", { name: "Start with the local sample" }).waitFor();
  console.log(`after-reload state verified (run ${lostRun})`);
  console.log(JSON.stringify({ primaryTaskPosition: observations }, null, 2));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
