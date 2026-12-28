import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

// Forms that open another address of their own page. On every page below: a field shows what the page shows, also after Back and
// Forward, and a choice made after the form was sent, while its page is still loading, is not put back.
const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) await mkdir(out, { recursive: true });
const PAGES = ["/data", "/evidence", "/evidence/proof-profile", "/evaluation/allowance-bridge", "/evaluation/debt-maturities", "/evaluation/evidence",
  "/evaluation/growth-equity-reference", "/evaluation/liquidity-stress", "/evaluation/owner-reference", "/evaluation/owner-reference?profile=carve-out-reference",
  "/evaluation/owner-reference?profile=purchase-price-allocation", "/evaluation/project-finance-reference", "/evaluation/recapitalization-reference",
  "/evaluation/runway-reference", "/evaluation/startup-funding", "/explore/models", "/marketplace/compare", "/models", "/models?source=demo", "/models/board-lp-report-generator",
  "/models/builder", "/models/fund-performance-engine", "/portfolio", "/reports/disclosure-lineage", "/scenarios/observed", "/workspace/datasets"];
const pages = process.env.WEB_TEST_PAGES ? process.env.WEB_TEST_PAGES.split(",") : PAGES;
const TYPED = ["cash", "loan"];
const FORM = "form:has([data-fields-follow-page]):visible";

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
let fields = 0, whileLoading = 0;
try {
  for (const path of pages) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", error => errors.push(`${path}: ${error.message}`));
    const open = async () => { await page.goto(base + path); await page.locator(FORM).first().waitFor(); };
    await open();
    /** Every visible field that the form sends, with the values a person can give it. */
    const all = await page.locator(FORM).evaluateAll((forms, typed) => forms.flatMap((form, index) => [...form.elements]
      .filter(field => field.name && field.checkVisibility() && (field.localName === "select" || field.type === "search"))
      .map(field => ({ index, name: field.name, options: field.localName === "select" ? [...field.options].filter(option => !option.disabled).map(option => option.value) : typed, typed: field.localName !== "select" })))
      .filter(field => field.options.length > 1), TYPED);
    assert.ok(all.length > 0, `${path}: a form with a field to change`);
    for (const { index, name, options, typed } of all) {
      const where = `${path} · ${name}`, form = page.locator(FORM).nth(index), field = form.locator(`[name="${name}"]:not([type="hidden"])`);
      /** Waits until the field on screen answers, and has this value when one is given. A page that loads again brings a new field. */
      const live = (value, timeout = 30_000) => page.waitForFunction(([at, wanted, expected]) => {
        const shown = [...document.querySelectorAll("form")].filter(item => item.querySelector("[data-fields-follow-page]") && item.checkVisibility())[at];
        const element = [...shown?.elements ?? []].find(item => item.name === wanted && item.type !== "hidden");
        return element && Object.keys(element).some(key => key.startsWith("__react")) && (expected === null || element.value === expected);
      }, [index, name, value ?? null], { timeout });
      const shows = async (value, when) => {
        await live(value, 5_000).catch(() => {});
        assert.equal(await field.inputValue(), value, `${where}: ${when}`);
      };
      const choose = value => typed ? field.fill(value) : field.selectOption(value);
      const send = () => form.locator('button:not([type="button"])').first().click();
      const asked = value => page.waitForURL(url => url.searchParams.get(name) === value);
      await open(); await live();
      const first = await field.inputValue(), [second, third] = options.filter(option => option !== first), start = page.url();
      await page.evaluate(() => { window.sameDocument = true; });
      await choose(second); await send(); await asked(second);
      await page.waitForLoadState("networkidle"); await live();
      const soft = await page.evaluate(() => window.sameDocument === true);
      await shows(second, "after the choice was sent");
      await page.goBack(); await page.waitForURL(start); await live(); await shows(first, "after Back");
      await page.goForward(); await asked(second); await live(); await shows(second, "after Forward");
      fields++;
      if (!soft || third === undefined) continue;
      await open(); await live();
      let release;
      const held = new Promise(done => { release = done; }), wait = async route => { if (!route.request().headers()["next-router-prefetch"]) await held; await route.continue().catch(() => {}); };
      await page.route(url => url.searchParams.has("_rsc"), wait);
      await choose(second); await send(); await page.waitForTimeout(100); await choose(third);
      release(); await asked(second); await page.waitForLoadState("networkidle"); await page.waitForTimeout(150);
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await shows(third, "a choice made while the page was loading");
      await send(); await asked(third); await shows(third, "after the newer choice was sent");
      await page.goBack(); await asked(second); await shows(second, "after Back from the newer choice");
      whileLoading++;
    }
    await page.close();
    console.log(`${path}: ${all.map(field => field.name).join(", ")}`);
  }
  assert.deepEqual(errors, []);
  console.log(`PASS ${fields} fields on ${pages.length} pages follow the page; ${whileLoading} keep a choice made while the page is loading`);
} finally { await browser.close(); }
