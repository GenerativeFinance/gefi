import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3235";
const library = JSON.parse(readFileSync(new URL("../../../../tasks/prompt-library.json", import.meta.url)));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", error => errors.push(String(error)));
const longest = library.models.reduce((a, b) => a.name.length > b.name.length ? a : b);
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/models");
    const table = page.getByRole("table", { name: /Repository definitions/ });
    // Definition links sit in the row headers; each row also has its own "Open results for …" link (G02-S07).
    assert.deepEqual(await table.getByRole("link", { name: /^Open results for / }).evaluateAll(links => links.map(link => link.getAttribute("href"))),
      library.models.map(model => `/models/${model.slug}/results`));
    assert.deepEqual(await table.getByRole("rowheader").getByRole("link").evaluateAll(links => links.map(link => [
      link.textContent, link.getAttribute("href"), link.nextElementSibling.textContent, link.closest("tr").cells[1].textContent,
    ])), library.models.map(model => [model.name, "/models/" + model.slug, "GF-M" + model.num, model.category]));
    const query = page.getByRole("searchbox", {name:"Search specifications"});
    await query.fill("GF-M" + longest.num);
    await query.press("Enter");
    await page.getByRole("status").filter({hasText:"1 of 92 specifications"}).waitFor();
    await table.getByRole("link", {name:longest.name, exact:true}).click();
    await page.getByRole("heading", {name:longest.name, exact:true}).waitFor();
    await page.reload();
    await page.getByRole("heading", {name:"Executable version unavailable"}).waitFor();
    assert.equal(await page.getByText(longest.id,{exact:true}).count(),1);
    assert.equal(await page.getByText(longest.category,{exact:true}).count(),1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto(base + "/models/" + longest.slug + "/versions/pinned-version-1");
    await page.getByRole("heading",{name:"Requested version unavailable"}).waitFor();
    await page.getByRole("link",{name:"Back to the definition"}).click();
    await page.getByRole("heading", {name:longest.name,exact:true}).waitFor();
  }
  await page.goto(base + "/models?source=demo");
  await page.getByRole("status").filter({hasText:"6 of 6 demo models"}).waitFor();
  await page.getByRole("link",{name:"Tenant workspace"}).click();
  await page.getByRole("heading",{name:"Persisted registry unavailable"}).waitFor();
  assert.equal(await page.getByRole("table").count(),0);
  await page.goto(base + "/models?family=" + encodeURIComponent(longest.category));
  assert.equal(await page.getByRole("link",{name:longest.name,exact:true}).count(),1);
  await page.getByRole("searchbox",{name:"Search specifications"}).fill("no-match-session-05");
  await page.getByRole("button",{name:"Apply catalogue filters"}).click();
  await page.getByRole("heading",{name:"No matching specifications"}).waitFor();
  await page.getByRole("link",{name:"Clear catalogue filters"}).click();
  await page.getByRole("status").filter({hasText:"92 of 92 specifications"}).waitFor();
  assert.equal((await page.goto(base + "/models/unknown-model-0000")).status(),404);

  // #1541: register evidence on the list and the model page, and the search kept on the way back.
  const register = JSON.parse(readFileSync(new URL("../../../docs/financial/model-evidence-register.json", import.meta.url)));
  const registerRow = id => register.models.find(model => model.experimentId === id);
  const undeclared = register.models.find(model => model.declaredVersions.length === 0);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  // 720px wide is what a 1440px window shows at 200% zoom.
  for (const width of [1440, 720, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/models");
    await page.getByLabel("Recorded evidence").selectOption("experiment_failed");
    await page.getByRole("button", { name: "Apply catalogue filters" }).press("Enter");
    const failed = register.models.filter(model => model.evidenceState === "experiment_failed");
    await page.getByRole("status").filter({ hasText: `${failed.length} of 92 specifications` }).waitFor();
    assert.ok(await page.getByRole("button", { name: "Apply catalogue filters" }).evaluate(element => element === document.activeElement), "the apply button keeps focus");
    const listed = page.getByRole("table", { name: /Repository definitions/ });
    assert.match(await listed.innerText(), /Experiment failed/);
    assert.ok(await fits(), `filtered list fits at ${width}`);
    const listAddress = page.url();
    await listed.getByRole("rowheader").getByRole("link").first().press("Enter");
    await page.getByRole("heading", { name: "Evidence register record" }).waitFor();
    assert.ok(await page.locator("[data-register-disagreement]").count() > 0);
    await page.getByRole("link", { name: "Back to the catalogue" }).press("Enter");
    await page.getByRole("status").filter({ hasText: `${failed.length} of 92 specifications` }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("evidence"), new URL(listAddress).searchParams.get("evidence"));
    await page.goto(base + "/models?evidence=not-a-state");
    await page.getByRole("heading", { name: "No matching specifications" }).waitFor();
    assert.equal(await page.getByLabel("Recorded evidence").locator("option:checked").innerText(), "Unknown evidence filter");

    await page.goto(base + "/models/" + registerRow("GF-M42").slug);
    const record = page.getByRole("region", { name: "Evidence register record" });
    assert.match(await record.innerText(), /Synthetic experiment passed/);
    assert.match(await page.locator("[data-run-reason]").innerText(), /No API version is routed for this model/);
    const versions = record.getByRole("region", { name: "Declared versions table" });
    assert.equal(await versions.getByRole("rowheader").count(), registerRow("GF-M42").declaredVersions.length);
    await versions.focus();
    assert.ok(await versions.evaluate(element => element === document.activeElement), "the versions table takes keyboard focus");
    assert.ok(await fits(), `GF-M42 fits at ${width}`);
    await page.goto(base + "/models/" + undeclared.slug);
    assert.match(await page.locator("[data-run-reason]").innerText(), /No version of this model is declared/);
    assert.equal(await page.getByRole("region", { name: "Declared versions table" }).count(), 0);
    assert.ok(await fits(), `${undeclared.experimentId} fits at ${width}`);

    // Public list: the evidence filter is plain links, and no card says "Not evaluated".
    await page.goto(base + "/explore/models");
    assert.equal(await page.getByText("Not evaluated").count(), 0);
    assert.ok(await fits(), `public list fits at ${width}`);
    await page.getByRole("navigation", { name: "Recorded evidence" }).getByRole("link", { name: /^Experiment failed/ }).press("Enter");
    await page.waitForURL("**/explore/models?evidence=experiment_failed");
    await page.getByRole("status").filter({ hasText: `${failed.length} of 92 models match` }).waitFor();
    assert.equal(await page.getByRole("region", { name: "Results" }).getByRole("article").count(), failed.length);
    assert.ok(await fits(), `filtered public list fits at ${width}`);
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ browser:browser.version(), widths:[1440,1024,390], matchedDefinitions:92,
    deepestLink:longest.slug, scenarios:["keyboard search","reload","version unavailable","source isolation","filter recovery","unknown 404","register evidence and filters at 1440, 720, 390 and 320","back link keeps filters"], errors }));
} finally {
  await browser.close();
}
