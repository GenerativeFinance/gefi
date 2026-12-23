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
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ browser:browser.version(), widths:[1440,1024,390], matchedDefinitions:92,
    deepestLink:longest.slug, scenarios:["keyboard search","reload","version unavailable","source isolation","filter recovery","unknown 404"], errors }));
} finally {
  await browser.close();
}
