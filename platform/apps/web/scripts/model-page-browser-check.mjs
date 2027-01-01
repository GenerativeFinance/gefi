// The page of a catalogue model on both addresses, /explore/models/<slug> and /models/<slug>: the first screen gives five
// answers and one main link, every part stands once and in order, nothing is asked of an API while the page loads, and
// the page can be read with scripts off. Then all 92 models are opened on both addresses.
// Needs a built site: WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/model-page-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import "./ts-extension-hook.mjs";
import { answers } from "./page-ready.mjs";

const { INVENTORY } = await import("../src/lib/site/inventory.ts");
const { outcomeLabel } = await import("../src/lib/site/model-measure.ts");
const { MODEL_PARTS, SAMPLE_ANCHOR, partAnchor } = await import("../src/lib/site/model-page-parts.ts");
const { loadModelPage } = await import("../src/lib/site/model-page-view.ts");
const { MADE_UP_EXAMPLE } = await import("../src/lib/site/model-record.ts");

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const address = { public: (page) => `/explore/models/${page.entry.slug}`, workspace: (page) => `/models/${page.record.slug}` };
/** These two public pages are written by hand. They have the shared parts below their own content and no shared first screen. */
const HAND_BUILT = new Set(["GF-M38", "GF-M50"]);
const plain = (text) => text.replace(/\s+/g, " ").trim();
/** One finding is older than this page frame: the panel "Recover from an expired quote" goes from its h2 to an h4. */
const KNOWN = 'the level before "Current selection · Expired quote · not usable" is skipped';
/** The header of the public site asks whether the visitor is signed in. A model page itself asks nothing. */
const HEADER_CALL = "/api/workspace/access";

/* ---------- questions that are answered inside the page ---------- */

/** What a screen reader is given: ids and references, names of controls and landmarks, one h1, no skipped level, one main. */
const structure = () => {
  const wrong = [];
  const hidden = (el) => !el.checkVisibility({ visibilityProperty: true }) || el.closest("[aria-hidden=true],[inert]") !== null;
  const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const named = (el) => (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).some((id) => id && text(document.getElementById(id)))
    || el.getAttribute("aria-label")?.trim() || [...(el.labels ?? [])].some(text) || text(el) || el.getAttribute("title") || el.getAttribute("placeholder");
  const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
  wrong.push(...new Set(ids.filter((id, at) => ids.indexOf(id) !== at).map((id) => `the id ${id} is used twice`)));
  for (const attribute of ["aria-labelledby", "aria-describedby", "aria-controls"])
    for (const el of document.querySelectorAll(`[${attribute}]`))
      for (const id of el.getAttribute(attribute).split(/\s+/)) if (!hidden(el) && !document.getElementById(id)) wrong.push(`${attribute} names ${id}, which does not exist`);
  for (const el of document.querySelectorAll("a[href], button, summary, input:not([type=hidden]), select, textarea")) if (!hidden(el) && !named(el)) wrong.push(`no name: ${el.outerHTML.slice(0, 90)}`);
  for (const kind of ["nav", "aside", "[role=region]"]) {
    const found = [...document.querySelectorAll(kind)].filter((el) => !hidden(el));
    if (found.length > 1) wrong.push(...found.filter((el) => !el.hasAttribute("aria-label") && !el.hasAttribute("aria-labelledby")).map(() => `one of ${found.length} ${kind} has no name`));
  }
  const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((el) => !hidden(el));
  headings.forEach((el, at) => { if (at > 0 && Number(el.tagName[1]) > Number(headings[at - 1].tagName[1]) + 1) wrong.push(`the level before "${text(el)}" is skipped`); });
  if (headings.filter((el) => el.tagName === "H1").length !== 1) wrong.push("there is not exactly one h1");
  if (document.querySelectorAll("main").length !== 1) wrong.push("there is not exactly one main");
  return wrong;
};

/** Text below 12 px and targets below 44 px in the first screen and in every part. A link inside a sentence has the height of its line. */
const tooSmall = () => {
  const wrong = [], seen = (el) => el.checkVisibility({ visibilityProperty: true });
  const lineOf = (el) => { let block = el.parentElement; while (getComputedStyle(block).display === "inline") block = block.parentElement; return block.textContent.trim(); };
  for (const root of document.querySelectorAll("[data-first-screen], [data-model-parts]")) {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const el = texts.currentNode.parentElement;
      if (texts.currentNode.data.trim() && seen(el) && parseFloat(getComputedStyle(el).fontSize) < 12) wrong.push(`text: ${texts.currentNode.data.trim().slice(0, 60)}`);
    }
    for (const el of root.querySelectorAll("a[href], button, summary, input, select")) {
      if (!seen(el)) continue;
      const inSentence = getComputedStyle(el).display === "inline" && lineOf(el).length > el.textContent.trim().length;
      const height = Math.max(...[el, ...(el.labels ?? [])].map((target) => target.getBoundingClientRect().height));
      if (!inSentence && height < 43.5) wrong.push(`target of ${height}px: ${el.textContent.trim().slice(0, 60) || el.outerHTML.slice(0, 60)}`);
    }
  }
  return wrong;
};

/**
 * What the parts that everybody reads must not hold: names of files, numbers of issues and routes of the API, which stand
 * in the technical record, a bare code in place of words, two signs at the end of one sentence, and one sentence twice in a row.
 */
const strangeWords = () => [...document.querySelectorAll("[data-first-screen], [data-part]:not([data-part=own], [data-part=technical])")]
  .flatMap((part) => [...part.querySelectorAll("p, li, dt, dd, th, td, summary, h1, h2, h3, h4")]).filter((el) => !el.querySelector("p, li, dt, dd, th, td"))
  .flatMap((el) => /^(P|LI)$/.test(el.tagName) && el.textContent.length > 12 && el.nextElementSibling?.textContent === el.textContent ? [`twice: ${el.textContent}`] : el.textContent.match(/[\w./-]+\.(?:py|json|mjs|tsx?|md|ya?ml|csv|sql)\b|(?<!\w)#\d+|\/v\d\/\w+|^[\w.:/-]*[a-z\d]{3}_[a-z\d]{3}[\w.:/-]*$|(?:[?!:;,]|(?<!\.)\.)\.(?=\s|$)/gi) ?? []);

/**
 * What reaches over the right edge of the page and stands in no box that scrolls or hides it. The public site cuts its
 * pages at that edge, so the width of the document alone does not show it there.
 */
const overEdge = () => {
  const edge = document.body.getBoundingClientRect().right + 1;
  const free = (el) => { for (let box = el.parentElement; box; box = box.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(box).overflowX)) return false; return true; };
  return [...document.querySelectorAll("main *")].filter((el) => el.getBoundingClientRect().right > edge && free(el)).map((el) => `${el.tagName}: ${el.textContent.trim().slice(0, 60)}`);
};

/** Words in the rows of a table that go over two lines, because their column is narrower than the word. */
const brokenWords = () => {
  const wrong = [], range = document.createRange();
  for (const cell of document.querySelectorAll("[data-model-parts] tbody :is(th, td)")) {
    const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) for (const { 0: word, index } of texts.currentNode.data.matchAll(/(?<![\w./-])[a-z]{3,24}(?![\w/-])/gi)) {
      range.setStart(texts.currentNode, index);
      range.setEnd(texts.currentNode, index + word.length);
      if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) wrong.push(word);
    }
  }
  return wrong;
};

/** A word of 50 letters behind every name, heading, link and label. The panels in the own part of a model have their own rules. */
const LONG_WORD = `:is([data-first-screen], [data-part]:not([data-part=own])) :is(h1, h2, h3, h4, a, summary, legend, label, th, dt)::after { content: " ${"A".repeat(50)}" }`;

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const observations = [];
try {
  const open = async (options) => {
    const page = await browser.newPage(options), errors = [], calls = [];
    page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`));
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/api/") && pathname !== HEADER_CALL) calls.push(`${page.url()} asks ${pathname}`);
    });
    const fits = async (where) => {
      const size = await page.evaluate(() => ({ inner: innerWidth, document: document.documentElement.scrollWidth }));
      assert.ok(size.document <= size.inner + 1, `${where}: ${JSON.stringify(size)}`);
      assert.deepEqual(await page.evaluate(overEdge), [], where);
    };
    return { page, errors, calls, fits };
  };
  const partsOf = (page) => page.locator("[data-model-parts] [data-part]").evaluateAll((parts) => parts.map((part) => part.dataset.part));
  const partIds = MODEL_PARTS.map(({ id }) => id);

  /** Everything that both addresses of a model must show alike. */
  const checkPage = async (key, where, width) => {
    const view = await loadModelPage(key, where), path = address[where](view), at = `${path} at ${width}`;
    const { page, errors, calls, fits } = await open({ viewport: { width, height: 900 } });
    assert.equal((await page.goto(base + path, { waitUntil: "networkidle" })).status(), 200, at);
    await answers(page, "[data-model-parts] button");
    const first = page.locator("[data-first-screen]"), main = first.locator(".btn.p");

    // The five answers, in their order, with the words of the records.
    assert.equal(await page.locator("h1").count(), 1, at);
    assert.equal(plain(await page.locator("h1").innerText()), view.record.name, at);
    const words = plain(await first.innerText());
    const order = [view.record.name, view.lead.text, "What comes out", "Can I use it now?", view.use.answer, "What the evidence says", view.answer.tests, view.main.label].map((text) => [text, words.indexOf(plain(text))]);
    assert.deepEqual(order.filter(([, place]) => place < 0), [], at);
    assert.deepEqual(order.map(([, place]) => place), order.map(([, place]) => place).sort((a, b) => a - b), `${at}: the order of the first screen`);
    assert.equal(words.includes(`What it is designed to do: ${plain(view.summary ?? "")}`), view.summaryFirst, at);
    for (const { label, unit } of view.outputs.fields) assert.ok(plain(await first.locator("[data-answer=outputs]").innerText()).includes(`${label} ${unit}`), `${at}: ${label}`);
    const evidence = plain(await first.locator("[data-answer=evidence]").innerText());
    for (const text of [view.answer.sentence, view.answer.stored, view.answer.passed]) assert.ok(text === null || evidence.includes(plain(text)), `${at}: ${text}`);
    assert.ok(plain(await first.innerText()).includes(view.answer.label), at);

    // One main link. Its target exists, and following it with the keyboard leads there.
    assert.equal(await main.count(), 1, at);
    assert.deepEqual([plain(await main.innerText()), await main.getAttribute("href")], [view.main.label, view.main.href], at);
    const other = first.getByRole("link", { name: view.other.label, exact: true });
    assert.equal(await other.getAttribute("href"), view.other.href, at);
    if (width === 1440) {
      const below = await first.locator("h1, h2, [data-answer], .btn.p").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().bottom).filter((bottom) => bottom > innerHeight));
      assert.deepEqual([await page.evaluate(() => scrollY), below], [0, []], `${at}: the answers and the main link are visible without scrolling`);
    }

    // The parts: each one once, in order, reached from the list "On this page".
    const parts = await partsOf(page);
    assert.deepEqual(parts, partIds.filter((id) => id !== "own" || parts.includes("own")), at);
    const list = page.getByRole("navigation", { name: "On this page" }), summary = list.locator("summary");
    assert.equal(await summary.isVisible(), width < 701, `${at}: the list is closed on a phone and open on a wide screen`);
    if (width < 701) { assert.equal(await list.getByRole("link").count(), 0, at); await summary.click(); }
    assert.deepEqual(await list.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href"))), parts.map((id) => `#${partAnchor(id)}`), at);

    // Failed and inconclusive tests stand first, and the first screen counts the same ones.
    const outcomes = await page.locator("[data-part=tests] [data-test] [data-tone]").evaluateAll((chips) => chips.map((chip) => chip.dataset.tone));
    assert.equal(outcomes.length, view.measured.tests.length, at);
    for (const tone of ["failed", "inconclusive"]) assert.equal(outcomes.filter((outcome) => outcome === tone).length, Number(view.answer.tests.match(new RegExp(`(\\d+) ${tone}`))?.[1] ?? 0), `${at}: ${tone}`);
    const last = outcomes.findLastIndex((tone) => tone === "failed" || tone === "inconclusive");
    assert.ok(outcomes.slice(0, last + 1).every((tone) => tone === "failed" || tone === "inconclusive"), `${at}: ${outcomes}`);

    // A model without recorded rows says so in the part about charts.
    if (view.noViews) assert.ok(plain(await page.locator("[data-part=charts]").innerText()).includes(plain(view.noViews)), at);

    // The technical record stands at the end. It is open on a wide screen. On a phone its long lists are behind one button that
    // names what they hold, and so are the places where the model runs, whose state stays in the open text.
    const technical = page.locator("[data-part=technical]"), folds = page.locator("[data-model-parts] [data-fold]");
    assert.ok(await folds.count() >= 2, at);
    for (const fold of await folds.all()) {
      const button = fold.locator(":scope > button"), closed = width < 701;
      assert.deepEqual([await button.isVisible(), await fold.locator(":scope > div").isVisible()], [closed, !closed], `${at}: ${await button.textContent()}`);
      if (closed) { await button.focus(); await page.keyboard.press("Enter"); assert.equal(await button.getAttribute("aria-expanded"), "true", at); }
    }
    assert.ok(plain(await page.locator("[data-part=deployment]").innerText()).includes(view.run.sentence), at);
    for (const name of where === "workspace" ? ["Repository definition", "Evidence register record", "Distribution"] : ["Status", "Recorded evidence"])
      await technical.getByRole("heading", { name, exact: true }).waitFor();

    await fits(at);
    await page.locator("[data-first-screen] details, [data-model-parts] details").evaluateAll((items) => items.forEach((item) => { item.open = true; }));
    await fits(`${at}, everything open`);
    assert.deepEqual(await page.evaluate(structure), [], at);
    assert.deepEqual(await page.evaluate(tooSmall), [], at);
    assert.deepEqual(errors, []);
    assert.deepEqual(calls, []);
    if (out) { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${out}/model-page-${where}-${view.record.id.toLowerCase()}-${width}.png` }); }

    if (view.main.href.startsWith("#")) {
      await main.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((hash) => location.hash === hash, view.main.href);
      const target = page.locator(view.main.href);
      assert.ok(await target.isVisible(), at);
      await page.waitForFunction((hash) => { const box = document.querySelector(hash).getBoundingClientRect(); return box.top > -1 && box.top < innerHeight; }, view.main.href);
      if (view.main.kind !== "sample") assert.equal(await target.evaluate((element) => element === document.activeElement), true, `${at}: the heading has the focus`);
    } else {
      const [target, id] = view.main.href.split("#");
      const answer = await page.request.get(base + target);
      assert.equal(answer.status(), 200, at);
      assert.ok((await answer.text()).includes(`id="${id}"`), `${at}: ${view.main.href}`);
    }
    await page.close();
    return view;
  };

  for (const width of [1440, 390, 320]) {
    for (const key of ["GF-M10", "GF-M32", "GF-M34", "GF-M49", "GF-M64", "GF-M67", "GF-M76"]) for (const where of ["public", "workspace"]) await checkPage(key, where, width);
    await checkPage("GF-M38", "workspace", width);
    await checkPage("GF-M06", "public", width);
    observations.push({ width, passed: true });
  }

  // What only one page has.
  const { page, errors, fits } = await open({ viewport: { width: 1440, height: 900 } });
  const text = async (selector) => plain(await page.locator(selector).innerText());

  // GF-M38 has no run of its own. The calculator is named as a separate one, and its results are not printed here.
  await page.goto(`${base}/models/startup-runway-tracker`);
  assert.match(await text("[data-answer=use]"), /separate calculator/i);
  assert.match(await text("[data-answer=use]"), /MDL-0007, version 1\.3\. The recorded tests ran \S+\. They did not measure the calculator\./);
  assert.match(await text("[data-action=run]"), /Separate calculator/);
  assert.doesNotMatch(await text("main"), /RUN-2291|1,196,313/);

  // GF-M06: the sample evaluation is offered once, in its table.
  await page.goto(`${base}/explore/models/credit-oracle`);
  assert.equal(await page.getByRole("link", { name: "Open the sample evaluation", exact: true }).count(), 1);
  assert.equal(await page.locator(`#${SAMPLE_ANCHOR}`).getByRole("link", { name: "Open the sample evaluation", exact: true }).count(), 1);

  // GF-M32 keeps its recorded results directly after the first screen.
  await page.goto(`${base}/models/vc-method-valuation`);
  const tops = await page.locator("[data-first-screen], [data-testid=vc-valuation-evidence], [data-model-parts]").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  assert.equal(tops.length, 3);
  assert.deepEqual(tops, [...tops].sort((a, b) => a - b));

  // Models whose recorded results point in opposite directions show both beside the charts.
  for (const [key, where] of [["GF-M49", "public"], ["GF-M49", "workspace"], ["GF-M64", "public"], ["GF-M64", "workspace"], ["GF-M80", "public"], ["GF-M92", "workspace"]]) {
    await page.goto(base + address[where](await loadModelPage(key, where)));
    assert.equal(await page.locator("[data-part=charts] [data-evidence-pairs]").count(), 1, `${key} ${where}`);
  }

  // On a phone an address that leads into a closed block opens it, from the outside and from a link on the page.
  await page.setViewportSize({ width: 390, height: 900 });
  for (const [path, id] of [[address.public(await loadModelPage("GF-M57", "public")), "evidence"], ["/models/vc-method-valuation", "register-heading"], ["/explore/models/securitization-modeler", "waterfall"]]) {
    await page.goto("about:blank");
    await page.goto(`${base}${path}#${id}`);
    await page.waitForFunction((name) => { const target = document.getElementById(name), { top } = target.getBoundingClientRect(); return target.checkVisibility() && top > -2 && top < innerHeight; }, id);
    assert.equal(await page.locator(`[data-fold][data-open] #${id}`).count(), 1, `${path}#${id}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // On paper the workspace page has dark text on white, and a heading row stands once.
  await page.goto(base + address.workspace(await loadModelPage("GF-M10", "workspace")));
  await page.emulateMedia({ media: "print" });
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[data-model-parts] :is(p, h2, h3, td, th, dt, dd)")].filter((el) => el.checkVisibility() && el.textContent.trim())
    .filter((el) => { const [r, g, b] = getComputedStyle(el).color.match(/[\d.]+/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 118; }).map((el) => el.textContent.slice(0, 60))), []);
  assert.deepEqual(await page.locator("[data-model-parts] thead").evaluateAll((heads) => [...new Set(heads.map((head) => getComputedStyle(head).display))]), ["table-row-group"]);
  await page.emulateMedia({ media: null });

  // The two pages written by hand keep their own content. The runway page has the parts below it. The older research text of
  // the other one is its own part, after the first answers. A link near the top of both leads to the shared parts.
  for (const [path, own] of [["/explore/models/cash-flow-runway", ["ex", "fc", "table", "try", "method", "checks", "next"]],
    ["/explore/models/securitization-modeler", ["overview", "capabilities", "pool", "waterfall", "outputs", "evidence", "limitations", "regulation", "governance", "next"]]]) {
    await page.goto(base + path);
    for (const id of own) assert.equal(await page.locator(`[id="${id}"]`).count(), 1, `${path}#${id}`);
    const runway = path.endsWith("cash-flow-runway");
    assert.deepEqual(await partsOf(page), partIds.filter((id) => !runway || id !== "own"), path);
    assert.deepEqual(await page.locator("[data-part=own] [id]").evaluateAll((items, ids) => ids.filter((id) => items.some((item) => item.id === id)), own), runway ? [] : own.filter((id) => id !== "next"), path);
    assert.equal(await page.evaluate(() => document.getElementById("next").getBoundingClientRect().top < document.querySelector("[data-model-parts]").getBoundingClientRect().top), runway, path);
    const jump = page.locator('main a[href="#catalogue-record"]').first();
    assert.ok(await jump.evaluate((link) => link.getBoundingClientRect().bottom < innerHeight), `${path}: the link to the shared parts`);
    await jump.click();
    await page.waitForFunction(() => document.activeElement?.id === "catalogue-record");
    assert.deepEqual(await page.evaluate(structure), [], path);
    assert.deepEqual(await page.evaluate(tooSmall), [], path);
  }
  await page.goto(`${base}/explore/models/cash-flow-runway`);
  assert.match(await text("main"), /The calculator above is MDL-0007 v1\.3, a separate build from the catalogue model GF-M38 \(Startup Runway Tracker\), and the recorded tests of GF-M38 did not measure it\./);
  await page.goto(`${base}/models/cash-flow-runway`);
  assert.equal(new URL(page.url()).pathname, "/models/startup-runway-tracker");

  // Without scripts the first screen reads the same, every part is there with its text, and every view of recorded rows
  // names its unit, its data, and its test with the outcome.
  const still = await open({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  for (const [key, where] of [["GF-M10", "public"], ["GF-M32", "workspace"], ["GF-M49", "public"], ["GF-M67", "workspace"], ["GF-M76", "public"], ["GF-M76", "workspace"], ["GF-M38", "workspace"]]) {
    const view = await loadModelPage(key, where), path = base + address[where](view);
    await page.goto(path); await still.page.goto(path);
    assert.equal(plain(await still.page.locator("[data-first-screen]").innerText()), plain(await page.locator("[data-first-screen]").innerText()), path);
    assert.deepEqual(await partsOf(still.page), await partsOf(page), path);
    for (const part of await still.page.locator("[data-model-parts] [data-part]").all()) assert.ok(plain(await part.innerText()).length > 60, `${path} ${await part.getAttribute("data-part")}`);
    const charts = plain(await still.page.locator("[data-part=charts]").textContent());
    for (const fold of await still.page.locator("[data-fold]").all()) assert.deepEqual([await fold.locator(":scope > button").isVisible(), await fold.locator(":scope > div").isVisible()], [false, true], path);
    for (const { title, unit, data, test } of view.views)
      for (const words of [title, unit ?? "", data.label, test.name, outcomeLabel(test.outcome)]) assert.ok(charts.includes(plain(words)), `${path}: ${title}: ${words}`);
  }

  // A long number is cut and never rounded. One switch shows every digit, also without scripts.
  await still.page.goto(base + address.public(await loadModelPage("GF-M05", "public")));
  const outputs = still.page.locator("[data-part=outputs]"), number = async () => (await outputs.locator("td", { hasText: "…" }).first().innerText()).split("\n")[0];
  const cut = await number();
  assert.match(cut, /^-?\d+\.\d+…$/);
  await outputs.getByLabel("Show every recorded digit").check();
  const whole = await number();
  assert.ok(whole.startsWith(cut.slice(0, -1)) && whole.length > cut.length && !whole.includes("…"), `${cut} → ${whole}`);
  await still.page.close();

  // All models on both addresses.
  let opened = 0;
  for (const { slug, sourceSlug } of INVENTORY) for (const where of ["public", "workspace"]) {
    const view = await loadModelPage(sourceSlug, where), path = where === "public" ? `/explore/models/${slug}` : `/models/${sourceSlug}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal((await page.goto(base + path)).status(), 200, path);
    if (view.summary) assert.equal((await text("main")).split(plain(view.summary)).length - 1, view.record.id === "GF-M35" && where === "public" ? 0 : 1, `${path}: the summary stands once`);
    const button = page.locator("[data-first-screen] .btn.p");
    if (await button.count()) assert.ok(await button.evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight), `${path}: the main link is visible without scrolling`);
    assert.equal(await page.locator("h1").count(), 1, path);
    if (where === "workspace" || !HAND_BUILT.has(view.record.id)) {
      assert.equal(plain(await page.locator("h1").innerText()), view.record.name, path);
      assert.equal(await page.locator("[data-first-screen] .btn.p").getAttribute("href"), view.main.href, path);
      // The target of the main link, and on the public site the older anchors, to which other pages link.
      const targets = [...(view.main.href.startsWith("#") ? [view.main.href] : []), ...(where === "public" ? ["#what", "#kind", "#run-why", "#evidence"] : [])];
      for (const target of targets) assert.equal(await page.locator(target).count(), 1, `${path}: ${target}`);
    }
    assert.equal(await page.locator(`[data-model-parts="${view.record.id}"]`).count(), 1, path);
    assert.deepEqual((await page.evaluate(structure)).filter((wrong) => wrong !== KNOWN), [], path);
    assert.deepEqual(await page.evaluate(strangeWords), [], path);
    // The numbers of a worked example are marked as made up, or the page says that the record does not state their origin.
    const { example } = view.record;
    if (example.state === "recorded") assert.ok((await text("[data-part=outputs]")).includes(example.origin.state === "recorded" && example.origin.madeUp ? MADE_UP_EXAMPLE : "The record does not state the origin of"), path);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await fits(`${path} at ${width}`);
      assert.deepEqual(await page.evaluate(brokenWords), [], `${path} at ${width}`);
    }
    await page.addStyleTag({ content: LONG_WORD });
    await fits(`${path} at 320 with a very long word`);
    opened += 1;
  }
  assert.equal(opened, 184);
  assert.deepEqual(errors, []);
  observations.push({ opened, widths: [1440, 320], passed: true });
  console.log(JSON.stringify({ passed: true, observations }, null, 2));
} finally {
  await browser.close();
}
