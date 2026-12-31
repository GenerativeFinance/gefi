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
  // A passed experiment and declared versions, but nothing to run: the page must say so. Taken from the register, because models get routes.
  const unrouted = register.models.find(model => model.evidenceState === "experiment_passed" && model.declaredVersions.length > 0 && model.routedApiVersions.length === 0);
  const undeclared = register.models.find(model => model.declaredVersions.length === 0);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  // On a phone the register record is behind one button that names it.
  const openRecord = async (width) => {
    if (width > 700) return;
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Show the version, the files and the register record/ }).press("Enter");
  };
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
    await page.waitForURL(url => /^\/models\/.+/.test(url.pathname));
    await openRecord(width);
    await page.getByRole("heading", { name: "Evidence register record" }).waitFor();
    assert.ok(await page.locator("[data-register-disagreement]").count() > 0);
    await page.getByRole("link", { name: "Back to the catalogue" }).press("Enter");
    await page.getByRole("status").filter({ hasText: `${failed.length} of 92 specifications` }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("evidence"), new URL(listAddress).searchParams.get("evidence"));
    await page.goto(base + "/models?evidence=not-a-state");
    await page.getByRole("heading", { name: "No matching specifications" }).waitFor();
    assert.equal(await page.getByLabel("Recorded evidence").locator("option:checked").innerText(), "Unknown evidence filter");

    await page.goto(base + "/models/" + unrouted.slug);
    await openRecord(width);
    const record = page.getByRole("region", { name: "Evidence register record" });
    assert.match(await record.innerText(), /Synthetic experiment passed/);
    assert.match(await page.locator("[data-run-reason]").innerText(), /No API version is routed for this model/);
    const versions = record.getByRole("region", { name: "Declared versions table" });
    assert.equal(await versions.getByRole("rowheader").count(), unrouted.declaredVersions.length);
    await versions.focus();
    assert.ok(await versions.evaluate(element => element === document.activeElement), "the versions table takes keyboard focus");
    assert.ok(await fits(), `${unrouted.experimentId} fits at ${width}`);
    // A routed version names the page that starts its runs. Three have a guide.
    for (const [id, version, runs, guide] of [["GF-M32", "vc-valuation-1_0_0", "Venture round pack", 1], ["GF-M39", "fund-cash-model-1_0_0", "Authorized models", 0],
      ["GF-M19", "liquidation-1_0_0", "Run with a dataset snapshot", 0], ["GF-M82", "irrbb-1_0_0", "Authorized models", 0]]) {
      await page.goto(base + "/models/" + registerRow(id).slug);
      await openRecord(width);
      const path = page.locator(`[data-run-path="${version}"]`);
      await path.getByRole("link", { name: runs, exact: true }).waitFor();
      assert.equal(await path.getByRole("link", { name: `Read the guide to ${version}` }).count(), guide, id);
      assert.ok(await fits(), `${id} fits at ${width}`);
      if (guide) {
        await path.getByRole("link", { name: /^Read the guide/ }).press("Enter");
        await page.waitForURL(/\/resources\/model-guides\//);
        await page.getByRole("heading", { level: 1 }).waitFor();
      }
    }
    await page.goto(base + "/models/" + undeclared.slug);
    await openRecord(width);
    assert.match(await page.locator("[data-run-reason]").innerText(), /No version of this model is declared/);
    assert.equal(await page.getByRole("region", { name: "Declared versions table" }).count(), 0);
    assert.ok(await fits(), `${undeclared.experimentId} fits at ${width}`);

    // Public list: the evidence filter is plain links, and no card says "Not evaluated".
    await page.goto(base + "/explore/models");
    assert.equal(await page.getByText("Not evaluated").count(), 0);
    assert.ok(await fits(), `public list fits at ${width}`);
    // The one model that runs has a direct entry on the first screen, before the filters.
    const direct = page.getByRole("link", { name: "Run now: Cash-flow & runway", exact: true });
    assert.equal(await direct.getAttribute("href"), "/explore/models/cash-flow-runway#try");
    const entry = await direct.boundingBox();
    assert.ok(entry.height >= 44 && entry.y + entry.height <= 900, `the direct entry is on the first screen at ${width}`);
    const search = page.getByRole("searchbox", { name: "Search models" });
    assert.ok(entry.y < (await search.boundingBox()).y);
    assert.ok(await search.evaluate(field => field.getBoundingClientRect().right <= field.closest(".card").getBoundingClientRect().right), `the search field stays in its card at ${width}`);
    await page.getByRole("navigation", { name: "Recorded evidence" }).getByRole("link", { name: /^Experiment failed/ }).press("Enter");
    await page.waitForURL("**/explore/models?evidence=experiment_failed");
    await page.getByRole("status").filter({ hasText: `${failed.length} of 92 models match` }).waitFor();
    assert.equal(await page.getByRole("region", { name: "Results" }).getByRole("article").count(), failed.length);
    assert.ok(await fits(), `filtered public list fits at ${width}`);
  }

  // The page leads with the one model a visitor can calculate, by its public name, and every row says what it is.
  for (const width of [1440, 720, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/models");
    const open = page.getByRole("region", { name: "What you can open" });
    await open.getByRole("heading", { name: "Cash-flow & runway", exact: true }).waitFor();
    const calculator = open.getByRole("link", { name: "Open the calculator" });
    assert.equal(await calculator.getAttribute("href"), "/models/builder?source=demo&model=MDL-0007");
    assert.ok((await calculator.boundingBox()).height >= 44);
    assert.equal(await page.locator("main .btn.p").count(), 1, "one primary action");
    assert.deepEqual(await open.locator("dd a").evaluateAll(links => links.map(link => getComputedStyle(link).textDecorationLine)), ["underline", "underline"], "links beside text are not marked by colour alone");
    // The selected source is marked for assistive technology and drawn differently from the other two.
    const tabs = await page.getByRole("navigation", { name: "Registry source" }).getByRole("link").evaluateAll(links => links.map(link => {
      const { fontWeight, borderBottomColor } = getComputedStyle(link);
      return { current: link.getAttribute("aria-current"), look: `${fontWeight} ${borderBottomColor}`, height: link.getBoundingClientRect().height };
    }));
    assert.deepEqual(tabs.map(tab => tab.current), ["page", null, null]);
    assert.ok(tabs[0].look !== tabs[1].look && tabs[1].look === tabs[2].look, "only the selected tab looks selected");
    assert.ok(tabs.every(tab => tab.height >= 44));

    const listed = page.getByRole("table", { name: /Repository definitions/ });
    const words = await listed.locator("tbody tr").evaluateAll(rows => rows.map(row => row.cells[4].firstChild.textContent));
    const options = (await page.getByLabel("Availability").locator("option").allInnerTexts()).slice(1).map(option => option.match(/^(.+) \((\d+)\)$/).slice(1));
    assert.deepEqual(options.map(([label]) => label), ["Can be calculated now", "Recorded results only", "Specification only"]);
    for (const [label, count] of options) assert.equal(words.filter(word => word === label).length, Number(count), label);
    assert.equal(options.reduce((sum, [, count]) => sum + Number(count), 0), 92);
    assert.equal(await listed.getByRole("link", { name: "Open the calculator" }).count(), 1);

    // The name stays with its row: a card on a phone, a fixed first column where the table scrolls.
    const region = page.getByRole("region", { name: "Model specifications table" });
    const name = listed.getByRole("rowheader").first();
    await region.evaluate(element => { element.scrollLeft = element.scrollWidth; });
    const [box, frame] = [await name.boundingBox(), await region.boundingBox()];
    assert.ok(box.x >= frame.x - 1 && box.x < frame.x + frame.width, `the model name stays in view at ${width}`);
    if (width <= 640) {
      assert.ok(await region.evaluate(element => element.scrollWidth <= element.clientWidth), `rows are cards at ${width}`);
      // Both links of a card can be tapped over their whole 44 px, although the lines beside them are closer.
      const targets = await listed.locator("tbody tr").evaluateAll(rows => rows.flatMap(row => [row.cells[0].querySelector("a"), row.cells[5].querySelector("a")]).map(link => {
        link.scrollIntoView({ block: "center" });
        const { left, top, width, height } = link.getBoundingClientRect();
        return height >= 44 && [1, height / 2, height - 1].every(y => document.elementFromPoint(left + width / 2, top + y) === link);
      }));
      assert.deepEqual(targets, Array(184).fill(true), `name and results links at ${width}`);
    }
    if (width === 1440) assert.ok(await region.evaluate(element => element.scrollWidth <= element.clientWidth), "all columns are in view");
    assert.ok(await fits(), `the list fits at ${width}`);

    // The public name finds the model, and the availability filter is kept on the way back.
    await page.getByRole("searchbox", { name: "Search specifications" }).fill("Cash-flow & runway");
    await page.getByRole("searchbox", { name: "Search specifications" }).press("Enter");
    await page.getByRole("status").filter({ hasText: "1 of 92 specifications" }).waitFor();
    assert.match(await listed.innerText(), /Startup Runway Tracker\s+GF-M38\s+Public name: Cash-flow & runway · demo calculator MDL-0007 v1\.3\s+Answers: How many months will our cash last/);
    await page.goto(base + "/models");
    await page.getByLabel("Availability").selectOption("calculate");
    await page.getByRole("button", { name: "Apply catalogue filters" }).press("Enter");
    await page.getByRole("status").filter({ hasText: "1 of 92 specifications" }).waitFor();
    await listed.getByRole("rowheader").getByRole("link").press("Enter");
    await page.getByRole("link", { name: "Back to the catalogue" }).press("Enter");
    await page.getByRole("status").filter({ hasText: "1 of 92 specifications" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("availability"), "calculate");
    await page.goto(base + "/models?availability=not-a-value");
    await page.getByRole("heading", { name: "No matching specifications" }).waitFor();
    assert.equal(await page.getByLabel("Availability").locator("option:checked").innerText(), "Unknown availability filter");
  }
  // The public address of the model is not a workspace address; its page offers that model first.
  assert.equal((await page.goto(base + "/models/cash-flow-runway/results")).status(), 404);
  assert.equal(await page.getByRole("navigation", { name: "Recovery" }).getByRole("link").first().innerText(), "Open Startup Runway Tracker (GF-M38)");
  assert.match(await page.locator("[data-missing=unknown_model]").innerText(), /“cash-flow-runway” is the public site’s address for Startup Runway Tracker \(GF-M38\)\./);

  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ browser:browser.version(), widths:[1440,1024,390], matchedDefinitions:92,
    deepestLink:longest.slug, scenarios:["keyboard search","reload","version unavailable","source isolation","filter recovery","unknown 404","register evidence and filters at 1440, 720, 390 and 320","back link keeps filters","calculator first, availability words and filter, public name, name in view"], errors }));
} finally {
  await browser.close();
}
