// What was measured, the tests, the statistics, the people and where a model runs, on both addresses of a catalogue
// model: every recorded figure stands on the page with its digits, unit, test, outcome, data label and source, failed
// results can be read without opening anything, and "At a glance" says the same as the parts it links to.
// Needs a built site: WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/model-measure-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import "./ts-extension-hook.mjs";

const { NOT_A_SERVICE_TIME, MADE_UP_PRICES, measureGlance, measureSourceHref, outcomeLabel, outcomeWord } = await import("../src/lib/site/model-measure.ts");
const { shortValue } = await import("../src/lib/site/model-page-parts.ts");
const { loadModelPage } = await import("../src/lib/site/model-page-view.ts");

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const MODELS = ["GF-M01", "GF-M02", "GF-M03", "GF-M06", "GF-M10", "GF-M20", "GF-M38", "GF-M49", "GF-M64", "GF-M67", "GF-M71", "GF-M73", "GF-M76", "GF-M92"];
const PARTS = ["glance", "measured", "tests", "statistics", "people", "deployment"];
const KINDS = { accuracy: "Data accuracy", portfolio: "Portfolio possibilities", speed: "Speed" };
const plain = (text) => text.replace(/\s+/g, " ").trim();
/** A recorded number for a comparison with a drawing. */
const number = (text) => { const [top, bottom = "1"] = text.split("/"); return Number(top) / Number(bottom); };

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  const errors = [], calls = [];
  const page = await browser.newPage(), still = await (await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 900 } })).newPage();
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`));
  page.on("request", (request) => { const { pathname } = new URL(request.url()); if (pathname.startsWith("/api/") && pathname !== "/api/workspace/access") calls.push(`${page.url()} asks ${pathname}`); });

  /** Every figure of the records is on the page, beside what a reader needs to judge it. `from` is a page with or without scripts. */
  const checkMeasured = async (from, view, at) => {
    const { measured } = view, part = from.locator("[data-part=measured]"), all = plain(await part.textContent());
    assert.deepEqual(await part.locator("[data-measured] > h3").allTextContents(), Object.values(KINDS), `${at}: the order of the groups`);
    const measures = [];
    for (const kind of Object.keys(KINDS)) {
      const set = measured[kind], group = part.locator(`[data-measured]:has(> #measured-${kind})`);
      assert.equal(await group.getAttribute("data-measured"), set.state, `${at}: ${kind}`);
      assert.equal(await group.locator("[data-measure]").count(), set.measures.length, `${at}: ${kind}`);
      if (set.absence) for (const text of [set.absence.sentence, set.absence.reason]) assert.ok(plain(await group.innerText()).includes(plain(text)), `${at}: ${text}`);
      // A chart that shows such values of small cases is one link away, so that "not measured" does not deny it.
      const chart = set.absence?.chart;
      if (chart) { assert.equal(await group.locator(`a[href="#view-${chart}"]`).count(), 1, `${at}: ${chart}`); assert.equal(await from.locator(`[id="view-${chart}"]`).count(), 1, `${at}: ${chart}`); }
      measures.push(...set.measures);
      // The outcome of every test, and why it did not pass, without opening anything.
      for (const measure of set.measures) {
        const head = plain(await group.locator(`[data-measured-test="${measure.test.id}"] > div:first-child`).innerText());
        assert.ok(head.startsWith(outcomeLabel(outcomeWord(measure.test.outcome?.text))), `${at}: ${measure.id}: ${head}`);
        assert.ok(head.includes(plain(measure.test.name)) && head.includes(measure.data.label), `${at}: ${measure.id}: ${head}`);
        if (measure.test.note) assert.ok(plain(await part.innerText()).includes(plain(measure.test.note)), `${at}: ${measure.id}`);
        const open = plain(await group.locator(`[data-measure="${measure.id}"]`).innerText());
        for (const row of measure.rows) if (["failed", "inconclusive"].includes(row.outcome?.text)) assert.ok(open.includes(plain(row.label)) && new RegExp(row.outcome.text, "i").test(open), `${at}: ${measure.id}: ${row.label}`);
      }
    }
    for (const measure of measures) {
      const block = part.locator(`[data-measure="${measure.id}"]`), words = plain(await block.textContent()), name = `${at}: ${measure.id}`;
      const expected = [measure.title, measure.meaning, measure.better.because, ...measure.units.map(({ label }) => label), ...measure.notes, ...measure.rows.map(({ label }) => label),
        ...[measure.baseline, measure.sample, measure.range].map((item) => item.state === "absent" ? item.sentence : item.text ?? ""),
        measure.kind === "portfolio" ? MADE_UP_PRICES : "", measure.kind === "speed" ? NOT_A_SERVICE_TIME : "",
        measure.better.side === "lower" ? "Lower is better." : measure.better.side === "higher" ? "Higher is better." : ""];
      for (const text of expected) assert.ok(words.includes(plain(text)), `${name}: ${text}`);
      if (measure.better.side === null || measure.better.side === "nearer") assert.doesNotMatch(words, /(Lower|Higher) is better/, name);

      // Each value stands in its own row, with every digit. The short form is its beginning.
      const cells = await block.locator("table").evaluateAll((tables) => tables.flatMap((table) => [...table.tBodies].flatMap((body) => [...body.rows].filter((row) => row.cells.length === 2).map((row) => ({ label: row.cells[0].textContent, value: row.cells[1].textContent })))));
      const figures = measure.rows.flatMap((row) => row.figures.map((figure) => ({ row, figure })));
      assert.equal(cells.length, figures.length, name);
      figures.forEach(({ figure }, index) => {
        const { label, value } = cells[index], written = figure.value === null ? "missing" : `${shortValue(figure.value) ?? ""}${figure.value}`;
        assert.ok(label.includes(figure.label), `${name}: ${figure.label}: ${label}`);
        assert.ok(value.startsWith(written), `${name}: ${figure.label}: ${value}`);
        if (figure.range) for (const end of [figure.range.low, figure.range.high]) assert.ok(label.includes(end), `${name}: ${figure.label}: ${end}`);
      });

      // A drawing has the values beside it as its lengths, and stands only where the model and the comparison have one unit.
      const drawings = await block.locator("tbody tr").evaluateAll((rows) => rows.filter((row) => row.cells.length === 2).map((row) => {
        const rect = row.querySelector("svg[data-drawing=bar] rect");
        return rect && { width: Number.parseFloat(rect.getAttribute("width")), hidden: rect.ownerSVGElement.getAttribute("aria-hidden") };
      }));
      const bars = figures.flatMap(({ row, figure }, index) => drawings[index] ? [{ row, figure, ...drawings[index] }] : []);
      // Bars of two units have two scales, and the sentence above the table does not call them one.
      const units = new Set(bars.map(({ figure }) => figure.unit)).size, sentence = plain(await block.textContent());
      assert.equal(sentence.includes("Do not compare bars with different units"), units > 1, name);
      assert.equal(sentence.includes("which is zero, and share one scale."), units === 1, name);
      for (const unit of new Set(bars.map(({ figure }) => figure.unit))) {
        const same = bars.filter(({ figure }) => figure.unit === unit), largest = same.reduce((a, b) => Math.abs(number(a.figure.value)) > Math.abs(number(b.figure.value)) ? a : b);
        for (const { row, figure, width, hidden } of same) {
          assert.equal(hidden, "true", name);
          assert.ok(row.figures.some((other) => other.role === "baseline" && other.unit === unit), `${name}: ${figure.label} is drawn without a comparison`);
          assert.ok(Math.abs(width / largest.width - Math.abs(number(figure.value) / number(largest.figure.value))) < 1e-6, `${name}: the bar of ${figure.label}`);
        }
      }
      for (const href of new Set(figures.map(({ figure }) => measureSourceHref(measured.sources[figure.source])))) assert.ok(await block.locator(`a[href="${href}"]`).count() > 0, `${name}: ${href}`);
    }
    const passed = measures.some(({ test, rows }) => [test.outcome, ...rows.map(({ outcome }) => outcome)].some((outcome) => outcome?.text === "passed"));
    assert.equal(all.split(view.passed).length - 1, passed ? 1 : 0, `${at}: what "Passed" means is said once`);

    // Results that disagree stand side by side.
    const against = part.locator("[data-disagreement]");
    assert.equal(await against.count(), measured.disagreements.length > 0 ? 1 : 0, at);
    if (measured.disagreements.length > 0) {
      const text = plain(await against.innerText());
      const experiment = measured.tests.find(({ kind }) => kind === "experiment");
      for (const test of [experiment, ...measured.disagreements.map(({ studyId }) => measured.tests.find(({ id }) => id === studyId))]) for (const words of [test.name, test.label, test.note ?? ""]) assert.ok(text.includes(plain(words)), `${at}: ${words}`);
      assert.match(text, /The registered experiment (passed|failed)\. (One study|\d+ studies) (passed|failed|(was|were) inconclusive)\./, at);
    }
    for (const reason of measured.leftOut) assert.ok(all.includes(plain(reason)), at);
    return measures.length;
  };

  /** Tests, statistics, people and places. */
  const checkRecords = async (from, view, at) => {
    const { measured, run } = view;
    const text = async (id) => plain(await from.locator(`[data-part=${id}]`).textContent());
    // Every test is listed. Those that did not pass are in the open text, and so is a result that the register has not read.
    assert.equal(await from.locator("[data-part=tests] [data-test]").count(), measured.tests.length, at);
    for (const test of measured.tests) {
      const row = from.locator(`[data-part=tests] [data-test="${test.id}"]`), words = plain(await row.textContent());
      for (const part of [test.name, test.label, test.note ?? ""]) assert.ok(words.includes(plain(part)), `${at}: ${test.id}: ${part}`);
      if (test.outcome !== "passed" || measured.unread.some(({ id }) => id === test.id)) assert.ok(await row.isVisible(), `${at}: ${test.id} is in the open text`);
    }
    for (const { id } of measured.unread) assert.match(plain(await from.locator(`[data-test="${id}"]`).innerText()), /The evidence register has not read this result\./, at);

    // A record behind a chart that is no listed test is named too.
    assert.deepEqual((await from.locator("[data-part=tests] [data-chart-only]").allTextContents()).map(plain), view.chartOnly.map(({ name, label }) => `${label} ${name}`), at);

    const statistics = await text("statistics"), { versions, tests, rows, dates } = measured.statistics;
    for (const part of [versions.text, versions.note, `${tests.count === 0 ? tests.text : `${tests.count} test`}`, tests.note, rows.text, rows.note, dates.text, dates.note]) assert.ok(part === null || statistics.includes(part), `${at}: ${part}`);
    for (const { count, label } of tests.outcomes) assert.ok(statistics.includes(`${count} · ${label}`), `${at}: ${label}`);

    const people = await text("people");
    for (const sentence of measured.people.sentences) assert.ok(people.includes(sentence), `${at}: ${sentence}`);
    assert.doesNotMatch(people, /★|☆|\d\s*(?:\/|out of)\s*(?:5|10)\b/, at);

    const deployment = from.locator("[data-part=deployment]"), places = await text("deployment");
    assert.ok(places.includes(run.sentence), at);
    for (const { name, state, text: words } of run.environments) for (const part of [name, state, words]) assert.ok(places.includes(plain(part)), `${at}: ${part}`);
    for (const { text: words } of [run.demo, run.runner, run.runner.own, run.api, ...run.first, ...(run.calculator ? [run.calculator] : [])]) assert.ok(places.includes(plain(words)), `${at}: ${words}`);
    // The one button is that of a closed block on a phone. It has no other effect.
    assert.equal(await deployment.locator("[data-fold] > button[aria-controls][aria-expanded]").count(), 1, at);
    assert.equal(await deployment.locator("button:not([data-fold] > button), form, input, select, textarea, [role=button], .btn").count(), 0, `${at}: nothing here starts anything`);
    for (const href of await deployment.locator("a").evaluateAll((links) => links.map((link) => link.href))) assert.match(href.replace(base, ""), /^(https:\/\/github\.com\/GenerativeFinance\/gefi\/issues\/\d+|\/workspace\/models\?version=[a-z\d-]+-\d+_\d+_\d+)$/, at);
    assert.doesNotMatch(places, /[$€£]\s?\d/, at);
  };

  for (const id of MODELS) for (const where of ["public", "workspace"]) {
    const view = await loadModelPage(id, where), path = where === "public" ? `/explore/models/${view.entry.slug}` : `/models/${view.record.slug}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal((await page.goto(base + path, { waitUntil: "networkidle" })).status(), 200, path);
    await still.goto(base + path);
    let measures = 0;
    for (const [from, name] of [[page, path], [still, `${path} without scripts`]]) { measures = await checkMeasured(from, view, name); await checkRecords(from, view, name); }
    if (id === "GF-M06" && where === "public") assert.doesNotMatch(await page.locator("body").innerText() + await page.locator("main").textContent(), /\bAUC\b/, path);

    // "At a glance" says what the parts say, and each link moves the focus to the heading that it names.
    const glance = page.locator("[data-glance]");
    assert.deepEqual(await glance.locator("h3").allTextContents(), ["What it outputs", ...Object.values(KINDS), "Contributors and ratings"], path);
    for (const [kind, title] of Object.entries(KINDS)) assert.ok(plain(await page.locator(`[data-glance="${title}"]`).innerText()).includes(plain(measureGlance(view.measured[kind]))), `${path}: ${title}`);
    for (const link of await glance.locator("a").all()) {
      const target = await link.getAttribute("href");
      await link.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((hash) => location.hash === hash && document.activeElement === document.querySelector(hash), target);
    }

    const heights = {};
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator("[data-model-parts] details").evaluateAll((items) => items.forEach((item) => { item.open = false; }));
      heights[width] = await page.locator("[data-part=measured]").evaluate((part) => Math.round(part.getBoundingClientRect().height));
      if (out) for (const part of PARTS) await page.locator(`[data-part=${part}]`).screenshot({ path: `${out}/model-measure-${where}-${id.toLowerCase()}-${width}-${part}.png` });
      await page.locator("[data-part=measured] details, [data-part=tests] details").evaluateAll((items) => items.forEach((item) => { item.open = true; }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} at ${width}`);
      const wide = await page.locator(PARTS.map((part) => `[data-part=${part}] *`).join(", ")).evaluateAll((items) => items.filter((item) => item.getBoundingClientRect().right > document.body.getBoundingClientRect().right + 1 && !item.closest("svg") && getComputedStyle(item).clipPath === "none" && !item.closest("thead")).map((item) => item.textContent.slice(0, 60)));
      assert.deepEqual(wide, [], `${path} at ${width}`);
    }
    // One switch shows every digit of a measure, by keyboard.
    const long = page.locator("[data-part=measured] [data-measure]").filter({ has: page.locator("input[type=checkbox]") }).first();
    if (await long.count()) {
      const cell = long.locator("td", { hasText: "…" }).first(), cut = plain(await cell.innerText()).split(" ")[0];
      await long.locator("input[type=checkbox]").focus();
      await page.keyboard.press("Space");
      const whole = plain(await cell.innerText()).split(" ")[0];
      assert.ok(cut.endsWith("…") && whole.length > cut.length && whole.startsWith(cut.slice(0, -1)), `${path}: ${cut} → ${whole}`);
    }
    observations.push({ path, measures, tests: view.measured.tests.length, heights });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(calls, []);
  console.log(JSON.stringify({ passed: true, observations }, null, 2));
} finally {
  await browser.close();
}
