import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-report-evidence";
mkdirSync(output, {recursive:true});
// Use Chrome for Testing with a fresh profile. The test extension sets native tab zoom.
const extension = mkdtempSync(path.join(tmpdir(), "gefi-test-zoom-"));
writeFileSync(path.join(extension, "manifest.json"), JSON.stringify({
  manifest_version:3, name:"Local tab zoom check", version:"1.0", background:{service_worker:"worker.js"},
}));
writeFileSync(path.join(extension, "worker.js"), "chrome.runtime.onInstalled.addListener(() => {});");
const context = await chromium.launchPersistentContext("", {
  executablePath: process.env.ZOOM_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(),
  headless:true, viewport:null,
  args:["--window-size=1440,1000", "--disable-extensions-except=" + extension, "--load-extension=" + extension],
});
const page = context.pages()[0];
const cdp = await context.newCDPSession(page);
async function screenshot(name) {
  const {data} = await cdp.send("Page.captureScreenshot", {format:"png", captureBeyondViewport:false});
  writeFileSync(path.join(output, name), Buffer.from(data, "base64"));
}
const errors = [];
page.on("dialog", dialog => dialog.accept());
page.on("pageerror", error => errors.push(String(error)));
const base = process.env.WEB_TEST_URL || "http://localhost:3000";
try {
  await page.goto(base + "/reports");
  const before = await page.evaluate(() => ({width:innerWidth, dpr:devicePixelRatio}));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", {timeout:10000});
  const zoom = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
    await chrome.tabs.setZoom(tab.id,2);
    return chrome.tabs.getZoom(tab.id);
  });
  assert.equal(zoom,2);
  await page.waitForFunction(dpr => devicePixelRatio === dpr * 2, before.dpr);
  const after = await page.evaluate(() => ({width:innerWidth, dpr:devicePixelRatio}));
  assert.ok(Math.abs(before.width / 2 - after.width) <= 1);
  const trigger = page.getByRole("button", {name:"Preview JSON export"});
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog",{name:"Export selected snapshot"});
  const close = dialog.getByRole("button",{name:"Close preview"});
  assert.ok(await close.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Download selected demo report (JSON)");
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate(el => el === document.activeElement));
  await trigger.click();
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (...args) => { URL.createObjectURL=create; throw new Error("injected export failure"); };
  });
  await dialog.getByRole("button",{name:/Download selected/}).click();
  await dialog.getByRole("alert").filter({hasText:"Could not prepare"}).waitFor();
  await screenshot("export-failure-200.png");
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("button",{name:/Download selected/}).click();
  assert.equal((await downloading).suggestedFilename(),"RUN-2291-demo-report.json");
  await page.goto(base + "/reviews?run=RUN-2291");
  await page.getByLabel("Reason and remaining conditions").fill("Do not apply to a different snapshot");
  await page.getByLabel("Selected immutable demo run").selectOption("RUN-2292");
  await page.waitForURL("**/reviews?*run=RUN-2292");
  assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(),"");
  await page.goto(base + "/scenarios");
  const region = page.getByRole("region",{name:"Connected financial demo"});
  await region.getByLabel("Compare with").selectOption("DEMO-UPSIDE-08");
  await region.getByRole("columnheader",{name:"Cash · DEMO-UPSIDE-08"}).waitFor();
  const rows = region.getByRole("region",{name:"24-month cash-flow comparison"}).locator("tbody tr");
  assert.equal(await rows.count(),24);
  const months = await rows.last().innerText();
  await screenshot("comparison-200.png");
  await page.goto(base + "/evidence");
  const scalar = page.getByLabel("Public statement JSON");
  const input = JSON.parse(await scalar.inputValue());
  const compare = page.getByRole("button",{name:"Compare statement digest"});
  await compare.click();
  await page.getByRole("status").filter({hasText:"Statement matches the canonical fixture digest"}).waitFor();
  await screenshot("scalar-statement-200.png");
  await scalar.fill(JSON.stringify({...input,output:"10"}));
  await compare.click();
  await page.getByRole("status").filter({hasText:"Statement differs"}).waitFor();
  await scalar.fill(JSON.stringify({...input, relation:"arbitrary-model"}));
  await compare.click();
  await page.getByRole("status").filter({hasText:"Unsupported statement"}).waitFor();
  await scalar.fill("{");
  await compare.click();
  await page.getByRole("status").filter({hasText:"Invalid JSON"}).waitFor();
  await page.getByRole("button",{name:"Restore scalar fixture"}).click();
  await compare.click();
  await page.getByRole("status").filter({hasText:"Statement matches"}).waitFor();
  const ax = await cdp.send("Accessibility.getFullAXTree");
  assert.ok(ax.nodes.some(n => n.role?.value === "textbox" && n.name?.value === "Public statement JSON"));
  for (const route of ["/home","/reports","/scenarios","/data","/evidence","/marketplace","/portfolio","/admin"]) {
    await page.goto(base + route);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),route);
  }
  assert.deepEqual(errors,[]);
  writeFileSync(output+"/results.json", JSON.stringify({zoom,before,after,comparisonLastRow:months,
    nativeDialog:["keyboard open","initial focus","tab","escape","focus restoration","download failure and retry"],
    scalar:["canonical match","changed digest","unsupported relation","malformed JSON","recovery","Chrome accessibility tree name"],
    widthChecks:8,errors}, null,2));
} finally {
  await context.close();
}
