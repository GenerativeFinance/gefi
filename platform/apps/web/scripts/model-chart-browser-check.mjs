// The charts of a model page: the table holds the committed rows, a mark stands where its value belongs on the printed
// axis, the arrow keys and buttons read out the recorded values, the downloaded file holds the rows that are shown, and
// nothing is sent anywhere. Then every view of every model is opened at 1440 and 320 px.
// Needs a built site: WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/model-chart-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { answers } from "./page-ready.mjs";
import "./ts-extension-hook.mjs";

const { INVENTORY } = await import("../src/lib/site/inventory.ts");
const { loadModelPage } = await import("../src/lib/site/model-page-view.ts");
const { plainText } = await import("../src/lib/site/model-record.ts");

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const plain = (text) => text.replace(/\s+/g, " ").trim();
const words = (text) => plainText({ text });
const SLUGS = new Map(await Promise.all(INVENTORY.map(async (entry) => [(await loadModelPage(entry.sourceSlug, "public")).record.id, entry])));
const pathOf = (key, where) => where === "public" ? `/explore/models/${SLUGS.get(key).slug}` : `/models/${SLUGS.get(key).sourceSlug}`;
/** The committed file itself, read without the code of the page. */
const committed = (key) => JSON.parse(readFileSync(new URL(`../src/lib/site/model-charts/${key.toLowerCase()}.json`, import.meta.url), "utf8")).views;
const number = (text) => { const [top, bottom = 1] = text.replaceAll(",", "").split("/").map(Number); return top / bottom; };

/** The kinds of view that this check follows through every control. */
const CASES = [
  { kind: "line, failed test", key: "GF-M49", id: "collections-by-week", where: "public" },
  { kind: "line below zero", key: "GF-M64", id: "result-price-jump", where: "workspace" },
  { kind: "line with missing values", key: "GF-M66", id: "prices-in-first-block", where: "public" },
  { kind: "line with a range", key: "GF-M92", id: "claims-by-year", where: "workspace" },
  { kind: "line with a limit", key: "GF-M38", id: "cash-runs-out", where: "workspace" },
  { kind: "bars by band", key: "GF-M06", id: committed("GF-M06").find(({ form }) => form === "bars").id, where: "public" },
  { kind: "lying bars below zero, fractions", key: "GF-M22", id: "change-by-scenario", where: "workspace" },
  { kind: "lying bars with missing values", key: "GF-M70", id: "money-by-case", where: "public" },
  { kind: "upright bars below zero", key: "GF-M51", id: "difference-by-market", where: "public" },
  { kind: "the longest view, with periods", key: "GF-M54", id: "input-prices", where: "workspace" },
  { kind: "table only", key: "GF-M80", id: "review-that-failed", where: "public" },
];
assert.equal(Math.max(...[...SLUGS.keys()].filter((key) => key !== "GF-M76").flatMap(committed).map(({ rows }) => rows.length)), committed("GF-M54").find(({ id }) => id === "input-prices").rows.length, "the longest view");

/** What the drawing in `root` shows: the printed axis and the middle of each mark or the end of each bar, in pixels. */
const drawing = (root) => {
  const seen = (el) => el.checkVisibility();
  const plot = root.querySelector("[data-plot]");
  const marks = [], ticks = [];
  if (plot) {
    for (const line of plot.querySelectorAll(":scope > div:has(> span)")) { const box = line.getBoundingClientRect(); ticks.push([line.textContent, box.top + box.height / 2]); }
    for (const mark of plot.querySelectorAll("span[data-row] > svg")) { const box = mark.getBoundingClientRect(); marks.push({ row: Number(mark.parentElement.dataset.row), slot: Number(mark.dataset.slot), at: box.top + box.height / 2, x: box.left + box.width / 2 }); }
    for (const bar of plot.querySelectorAll("i[data-slot]")) { const box = bar.getBoundingClientRect(); marks.push({ row: Number(bar.dataset.row), slot: Number(bar.dataset.slot), at: bar.dataset.state === "below" ? box.bottom : box.top }); }
  } else {
    // A text stands at its place with the same share of its own width, so that the first and the last one stay inside.
    for (const tick of [...root.querySelectorAll("[data-ticks]")].find(seen).children) { const box = tick.getBoundingClientRect(); ticks.push([tick.textContent, box.left + box.width * parseFloat(tick.style.left) / 100]); }
    for (const row of root.querySelectorAll("div[data-row]")) for (const bar of row.querySelectorAll("i[data-slot]")) { const box = bar.getBoundingClientRect(); marks.push({ row: Number(row.dataset.row), slot: Number(bar.dataset.slot), at: bar.dataset.state === "below" ? box.left : box.right }); }
  }
  return { ticks, marks, levels: [...root.querySelectorAll("[data-plot] [data-level]")].map((line) => line.getBoundingClientRect().top + 1), missing: [...root.querySelectorAll("*")].filter((el) => el.children.length === 0 && el.textContent === "missing" && !el.closest("[data-reading]")).length };
};
/** Texts of an axis that touch each other, or that reach out of the figure. */
const crowdedTexts = (figure) => {
  const wrong = [], edge = figure.getBoundingClientRect();
  for (const axis of figure.querySelectorAll("[data-ticks]")) {
    if (!axis.checkVisibility()) continue;
    const boxes = [...axis.children].map((el) => ({ text: el.textContent, box: el.getBoundingClientRect() }));
    boxes.forEach(({ text, box }, index) => {
      if (index > 0 && box.left < boxes[index - 1].box.right + 3 && box.top < boxes[index - 1].box.bottom - 1 && boxes[index - 1].box.top < box.bottom - 1) wrong.push(`${boxes[index - 1].text} touches ${text}`);
      if (box.left < edge.left - 1 || box.right > edge.right + 1) wrong.push(`${text} leaves the figure`);
      if (box.height > 36) wrong.push(`${text} stands on more than two lines`);
    });
  }
  for (const el of figure.querySelectorAll("[data-chart] *")) if (el.checkVisibility() && el.children.length === 0 && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) wrong.push(`below 12 px: ${el.textContent}`);
  return wrong;
};

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [], errors = [];
const watch = (page) => {
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`));
  // React reports a drawing that differs between the server and the browser here.
  page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(`${page.url()}: ${message.text()}`); });
  return page;
};
const tableRows = (figure) => figure.locator("[data-rows] tbody tr").evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.innerText.trim())));
const expectedTable = (view, series, rows) => rows.map((row) => [row.name ?? row.order, ...series.map((at) => row.values[at] ?? "missing"), ...row.cells.map((cell) => cell ?? "missing")].map(words));

try {
  for (const width of [1440, 390, 320]) for (const { kind, key, id, where } of CASES) {
    const view = committed(key).find((item) => item.id === id), at = `${key} ${id} at ${width}`;
    const test = (await loadModelPage(key, where)).views.find((item) => item.id === id).test;
    const page = watch(await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true }));
    const asked = [];
    page.on("request", (request) => asked.push(request));
    // A public page reads the sign-in state once its code runs. That request is over before the chart is used.
    await Promise.all([where === "public" && page.waitForResponse(`${base}/api/workspace/access`), page.goto(`${base}${pathOf(key, where)}#view-${id}`, { waitUntil: "networkidle" })]);
    asked.length = 0;
    const figure = page.locator(`[data-view="${id}"]`), chart = figure.locator("[data-chart]"), rows = figure.locator("[data-rows]");
    await page.waitForFunction((name) => document.querySelector(`[data-view="${name}"]`).checkVisibility(), id);
    assert.equal(await page.locator("[data-view]:visible").count(), 1, `${at}: one view at a time`);
    const about = plain(await figure.innerText());
    for (const text of [view.title, view.shows, view.doesNotShow, view.data.label, test.name, view.test.outcome === "failed" ? "Failed" : ""]) assert.ok(about.includes(plain(text)), `${at}: ${text}`);
    const toggle = (name) => figure.getByRole("button", { name, exact: true });
    const opening = view.series.flatMap((item, index) => item.opening ? [index] : []);

    if (view.form !== "table") {
      // On a phone a view with many marks opens as a table.
      const phoneTable = width < 500 && ["GF-M51", "GF-M54"].includes(key);
      assert.equal(await rows.isVisible(), phoneTable, `${at}: what opens first`);
      assert.equal(await toggle("Table").getAttribute("aria-pressed"), String(phoneTable), at);
      if (phoneTable) await toggle("Chart").click();
      assert.equal(await chart.isVisible(), true, at);

      // Every mark stands where its recorded value belongs between two printed values of the axis.
      const compare = async (label) => {
        const shown = await chart.evaluate(drawing);
        const [[lowText, low], [highText, high]] = [shown.ticks[0], shown.ticks.at(-1)];
        assert.notEqual(lowText, highText, `${at} ${label}: two values on the axis`);
        const place = (value) => low + (value - number(lowText)) / (number(highText) - number(lowText)) * (high - low);
        for (const { row, slot, at: found } of shown.marks) {
          const value = view.rows[row].values[slot];
          assert.notEqual(value, null, `${at} ${label}: a mark for a missing value in row ${row}`);
          assert.ok(Math.abs(found - place(number(value))) < 2.5, `${at} ${label}: ${view.series[slot].id} ${row} ${value}: ${found}, not ${place(number(value))}`);
        }
        view.levels.forEach((level, index) => { if (shown.levels[index]) assert.ok(Math.abs(shown.levels[index] - place(number(level.value))) < 2.5, `${at}: ${level.id}`); });
        const held = view.rows.flatMap((row) => opening.filter((slot) => row.values[slot] !== null));
        if (view.rows.length <= 24 || view.form === "bars") assert.equal(shown.marks.length, held.length, `${at} ${label}: one mark for each value`);
        assert.equal(shown.missing > 0, view.rows.some((row) => opening.some((slot) => row.values[slot] === null)), `${at} ${label}: the word missing`);
        const below = view.rows.some((row) => opening.some((slot) => row.values[slot] !== null && number(row.values[slot]) < 0));
        if (below && label === "zero") assert.ok(shown.ticks.some(([text]) => text === "0"), `${at}: zero is marked`);
      };
      await compare("zero");
      if (view.form === "line") {
        const present = view.rows.map((row) => row.values[opening[0]] !== null);
        const runs = present.filter((held, index) => held && !present[index - 1]).length;
        assert.equal(await chart.locator('polyline[data-slot="0"]').count(), runs, `${at}: a missing value breaks the line`);
        const ranged = view.series.some(({ label }) => label.startsWith("Upper end")) && opening.length === view.series.length;
        assert.equal(await chart.locator("[data-range]").count(), ranged ? 1 : 0, at);
        await toggle("Fitted axis").click();
        assert.match(await chart.innerText(), /The value axis is fitted to the values/);
        await compare("fitted");
        await toggle("From zero").click();
      }
      assert.deepEqual(await figure.evaluate(crowdedTexts), [], at);

      // Stepping: the exact recorded text of every value, in a part that is read aloud.
      const reading = figure.locator("[data-reading]"), stage = chart.getByRole("group", { name: `Chart: ${view.title}` });
      const reads = async (index) => {
        const row = view.rows[index];
        await figure.getByText(`Point ${index + 1} of ${view.rows.length}`).waitFor();
        assert.ok(plain(await reading.innerText()).includes(`: ${words(row.name ?? row.order)}`), `${at}: point ${index + 1}`);
        const values = await reading.locator("dd").evaluateAll((items) => items.map((item) => item.firstChild.data));
        assert.deepEqual(values, [...opening.map((slot) => row.values[slot] ?? "missing"), ...row.cells.map((cell) => words(cell ?? "missing"))], `${at}: point ${index + 1}`);
      };
      const last = view.rows.length - 1;
      await stage.focus();
      const before = await page.evaluate(() => scrollY);
      await reads(0);
      await page.keyboard.press("ArrowRight"); await reads(1);
      await page.keyboard.press("ArrowDown"); await reads(Math.min(2, last));
      await page.keyboard.press("ArrowLeft"); await reads(Math.min(2, last) - 1);
      await page.keyboard.press("End"); await reads(last);
      await page.keyboard.press("ArrowRight"); await reads(last);
      assert.equal(await reading.getAttribute("aria-live"), "polite", at);
      assert.equal(await page.evaluate(() => scrollY), before, `${at}: stepping does not move the page`);
      await figure.getByRole("button", { name: "Previous", exact: true }).click(); await reads(last - 1);
      await figure.getByRole("button", { name: "Next", exact: true }).click(); await reads(last);
      await stage.focus();
      await page.keyboard.press("Home"); await reads(0);
      if (out) await page.locator("[data-part=charts]").screenshot({ path: `${out}/model-chart-${key.toLowerCase()}-${id}-${width}.png` });

      await toggle("Table").focus();
      await page.keyboard.press("Enter");
    }
    // The table holds the rows of the committed file, digit for digit.
    assert.equal(await rows.isVisible(), true, at);
    const digits = figure.getByLabel("Show every recorded digit");
    if (await digits.count()) await digits.check();
    assert.deepEqual(await tableRows(figure), expectedTable(view, opening, view.rows), at);

    // The file: what the rows are, then the rows that are shown.
    const file = async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), figure.getByRole("button", { name: "Download these rows (CSV)" }).click()]);
      assert.equal(download.suggestedFilename(), `${key.toLowerCase()}-${id}.csv`);
      const text = readFileSync(await download.path(), "utf8");
      const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, quoted, bare]) => quoted?.replaceAll('""', '"') ?? bare);
      const [top, body] = text.split("\r\n\r\n");
      return { about: new Map(top.split("\r\n").map((line) => cells(line))), rows: body.trim().split("\r\n").map(cells) };
    };
    /** The recorded cells of a row as they stand in the file: a fraction takes two columns. */
    const fileRow = (series, row) => [...(view.rows.some(({ name }) => name) ? [row.name ?? row.order] : []), row.order,
      ...[...series.map((slot) => [row.values[slot], view.series[slot].number]), ...row.cells.map((cell, index) => [cell, view.columns[index].value])]
        .flatMap(([value, form]) => form !== "fraction" ? [value ?? "missing"] : value === null ? ["missing", "missing"] : value.split("/"))];
    const whole = await file();
    const top = (name) => whole.about.get(name);
    assert.deepEqual([top("Title"), top("Unit"), top("Test"), top("Test outcome"), top("Data")],
      [view.title, view.unit ?? "Each column names its unit.", test.name, view.test.recorded ?? "not recorded", view.data.label], at);
    assert.match(top("Source file"), /^platform\/\S+\.json sha256:[a-f0-9]{64}$/);
    assert.deepEqual(whole.rows.slice(1).map((cells) => cells.slice(0, -3)), view.rows.map((row) => fileRow(opening, row)), at);

    // Fewer series and one period: the table, the file and the drawing hold the same smaller part.
    if (view.form !== "table" && view.series.length > 1) {
      await figure.getByRole("checkbox", { name: view.series[opening[0]].label, exact: true }).uncheck();
      const left = opening.slice(1).length ? opening.slice(1) : [];
      let part = view.rows;
      const period = figure.getByLabel("Rows", { exact: true });
      assert.equal(await period.count(), view.periods === null ? 0 : 1, at);
      if (view.periods !== null) {
        await period.selectOption({ index: 1 });
        part = view.rows.slice(0, view.periods.rows);
        assert.ok(part.length < view.rows.length, at);
      }
      assert.deepEqual(await tableRows(figure), expectedTable(view, left, part), at);
      assert.deepEqual((await file()).rows.slice(1).map((cells) => cells.slice(0, -3)), part.map((row) => fileRow(left, row)), at);
      await toggle("Chart").click();
      if (left.length === 0) assert.match(await chart.innerText(), /Nothing is chosen/);
      else {
        const colours = await chart.evaluate((root) => [...new Set([...root.querySelectorAll("[data-plot] :is(svg, i)[data-slot], [data-track] i[data-slot]")].map((el) => Number(el.dataset.slot)))].sort());
        assert.deepEqual(colours, left, `${at}: the other series keep their sign`);
        assert.deepEqual(await figure.evaluate(crowdedTexts), [], at);
      }
    }
    // Links to other pages may be prepared by the site: their content and their code. Nothing else is asked for, and nothing is sent.
    assert.deepEqual(asked.filter((request) => !request.url().startsWith("blob:") && (request.method() !== "GET" || new URL(request.url()).origin !== new URL(base).origin || !/[?&]_rsc=|\/_next\/static\//.test(request.url()))).map((request) => `${request.method()} ${request.url()}`), [], at);
    observations.push({ kind, view: `${key} ${id}`, width });
    await page.close();
  }

  // The model without rows says why, and offers no control.
  const page = watch(await browser.newPage({ viewport: { width: 1440, height: 900 } }));
  for (const where of ["public", "workspace"]) {
    await page.goto(base + pathOf("GF-M76", where));
    const part = page.locator("[data-part=charts]");
    assert.ok(plain(await part.innerText()).includes(plain((await loadModelPage("GF-M76", where)).noViews)));
    assert.equal(await part.locator("button, select, input, [data-view]").count(), 0);
  }

  // The list of views, from the keyboard: one view at a time, its heading has the focus, and its address opens it again.
  await page.goto(base + pathOf("GF-M01", "public"), { waitUntil: "networkidle" });
  const views = committed("GF-M01"), list = page.getByRole("list", { name: "Views" });
  assert.equal(await list.getByRole("link").count(), views.length);
  for (const { id, title } of [views.at(-1), views[1]]) {
    await list.getByRole("link", { name: title, exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction((anchor) => document.activeElement?.id === anchor, `view-${id}`);
    assert.deepEqual(await page.locator("[data-view]:visible").evaluateAll((items) => items.map((item) => item.dataset.view)), [id]);
    assert.equal(new URL(page.url()).hash, `#view-${id}`);
    assert.equal(await list.locator("[aria-current]").innerText(), title);
  }
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(`[data-view="${views[1].id}"]`).waitFor(); // The address chooses the view once the page's code runs.
  assert.deepEqual(await page.locator("[data-view]:visible").evaluateAll((items) => items.map((item) => item.dataset.view)), [views[1].id]);
  // On a phone the list is a menu that names every outcome.
  await page.setViewportSize({ width: 320, height: 900 });
  const menu = page.getByLabel("View", { exact: true });
  assert.equal((await menu.locator("option").allTextContents()).filter((text) => text.endsWith("(failed)")).length, views.filter(({ test }) => test.outcome === "failed").length);
  await menu.selectOption(views[3].id);
  assert.deepEqual(await page.locator("[data-view]:visible").evaluateAll((items) => items.map((item) => item.dataset.view)), [views[3].id]);

  // Without scripts every view stands on the page with its drawing and its table, and no control that would do nothing.
  const still = await browser.newPage({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  for (const key of ["GF-M01", "GF-M22", "GF-M80"]) {
    await still.goto(base + pathOf(key, "public"));
    for (const { id, form, series } of committed(key)) {
      const figure = still.locator(`[data-view="${id}"]`);
      assert.deepEqual([await figure.isVisible(), await figure.locator("[data-rows]").isVisible(), await figure.locator("[data-chart]").count()], [true, true, form === "table" ? 0 : 1], `${key} ${id}`);
      if (form !== "table") assert.equal(await figure.locator("[data-chart]").isVisible(), true, `${key} ${id}`);
      assert.equal(await figure.locator("button:visible, select:visible").count(), 0);
      assert.equal(await figure.locator("fieldset label:visible").count(), series.length > 1 ? series.filter(({ opening }) => opening).length : 0, `${key} ${id}: the key names what is drawn`);
    }
  }
  await still.close();

  // Every view of every model. A page holds the rows of its own model only.
  const titles = new Map([...SLUGS.keys()].filter((key) => key !== "GF-M76").map((key) => [key, committed(key).map(({ title }) => title)]));
  const others = (key) => [...titles].filter(([other]) => other !== key).flatMap(([, list]) => list).filter((title) => title.length > 40 && !titles.get(key).includes(title));
  let opened = 0;
  for (const key of titles.keys()) for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const answer = await page.goto(base + pathOf(key, width === 1440 ? "public" : "workspace"));
    const html = await answer.text();
    assert.deepEqual(others(key).filter((title) => html.includes(title)), [], key);
    await answers(page, "[data-chart-model] button"); // While it starts, Next.js puts back the address that it read, without a view chosen in between.
    await page.waitForFunction((narrow) => document.querySelector("[data-chart-model]").hasAttribute("data-narrow") === narrow, width === 320);
    for (const { id, form } of committed(key)) {
      const figure = page.locator(`[data-view="${id}"]`), at = `${key} ${id} at ${width}`;
      await page.evaluate((name) => { location.hash = `view-${name}`; }, id);
      await figure.waitFor();
      if (form !== "table") {
        await figure.getByRole("button", { name: "Chart", exact: true }).click();
        assert.deepEqual(await figure.evaluate(crowdedTexts), [], at);
        assert.ok(await figure.locator("[data-chart]").evaluate((root) => root.querySelectorAll("[data-slot]").length > 0), at);
      }
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(size[0] <= size[1] + 1, `${at}: ${size}`);
      opened += 1;
    }
  }
  assert.equal(opened, 2 * [...titles.values()].flat().length);
  assert.deepEqual(errors, []);
  observations.push({ opened, widths: [1440, 320] });
  console.log(JSON.stringify({ passed: true, observations }, null, 2));
} finally {
  await browser.close();
}
