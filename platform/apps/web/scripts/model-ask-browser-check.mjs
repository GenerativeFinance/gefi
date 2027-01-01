// "Ask for a chart", "Questions about this model" and "Reading this as" on both addresses of a model page. A request is
// proposed in the words of the chart controls and drawn only after the button; a refusal leaves the chart as it is; what
// is typed goes nowhere. The answers are the recorded ones and open without scripts. A role moves whole parts, so every
// text, every figure and an open chart stay. The example question stands first, open, with its author and its state in words, and the keyboard goes in the order that the eye sees.
// Needs a built site: WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/model-ask-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import "./ts-extension-hook.mjs";
import { answers } from "./page-ready.mjs";

const { ASSISTANT_STATE } = await import("../src/lib/m8/assistant-permissions.ts");
const { INVENTORY } = await import("../src/lib/site/inventory.ts");
const { EXAMPLE_LABEL, EXAMPLE_NOTE, EXAMPLE_STATES, exampleLinks, modelAnswers } = await import("../src/lib/site/model-answers.ts");
const { EXAMPLE_MODELS, exampleQuestionFor } = await import("../src/lib/site/model-example-questions.ts");
const { MAINTAINER, registerOwnerSentence } = await import("../src/lib/site/model-measure.ts");
const { MODEL_EVIDENCE_REGISTER } = await import("../src/lib/site/model-evidence.ts");
const { askForChart, exampleRequests } = await import("../src/lib/site/model-chart-request.ts");
const { MODEL_PARTS, partAnchor, withoutReferences } = await import("../src/lib/site/model-page-parts.ts");
const { loadModelPage } = await import("../src/lib/site/model-page-view.ts");
const { ROLES, inOrder } = await import("../src/lib/site/model-roles.ts");

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const plain = (text) => text.replace(/\s+/g, " ").trim();
const pathOf = (view) => view.address === "public" ? `/explore/models/${view.entry.slug}` : `/models/${view.record.slug}`;
const orderOf = (role, own) => [...inOrder(MODEL_PARTS.filter(({ fixed }) => !fixed), role.key.map(([id]) => id)), ...MODEL_PARTS.filter(({ id, fixed }) => fixed && (own || id !== "own"))].map(({ id }) => id);

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
const errors = [], observations = [];
const watch = (page) => {
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(`${page.url()}: ${message.text()}`); });
  return page;
};
const partsOf = (page) => page.locator("[data-model-parts] [data-part]").evaluateAll((parts) => parts.map((part) => part.dataset.part));
/** The text of each part. The questions are read one by one, because a role changes which come first. */
const textsOf = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-model-parts] [data-part]")].map((part) => {
  if (part.dataset.part !== "questions") return [part.dataset.part, part.textContent];
  const copy = part.cloneNode(true), asked = [...copy.querySelectorAll("[data-question]")];
  asked.forEach((item) => item.remove());
  return ["questions", [copy.textContent, ...asked.map((item) => item.textContent).sort()].join("|")];
})));
const small = (selector) => [...document.querySelectorAll(selector)].flatMap((root) => [...root.querySelectorAll("*")].filter((el) => el.checkVisibility({ visibilityProperty: true })).flatMap((el) => {
  const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
  const height = el.getBoundingClientRect().height;
  return [...(own && parseFloat(getComputedStyle(el).fontSize) < 12 ? [`text: ${el.textContent}`] : []), ...(el.matches("button, input, select, summary") && height < 43.5 ? [`${height}px: ${el.textContent}`] : [])];
}));
/** The example question as a reader sees it: the whole box, whether it is the first item of its part, and links that are lower than a finger. */
const exampleOf = (page) => page.locator("[data-example-question]").evaluate((box) => ({
  text: box.innerText, first: box.closest("[data-part=questions]").querySelector("h2").nextElementSibling === box, state: box.dataset.exampleQuestion, closed: box.closest("details") !== null || !box.checkVisibility(),
  icon: box.querySelectorAll("[data-answer-found] svg").length, links: [...box.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href")]),
  low: [...box.querySelectorAll("a")].filter((link) => link.getBoundingClientRect().height < 43.5).length, others: document.querySelectorAll("[data-example-question]").length,
}));
function checkExample(shown, view, at) {
  const { question, state, says } = view.asked;
  assert.equal(plain(shown.text), plain([EXAMPLE_LABEL, question, EXAMPLE_STATES[state], says, ...exampleLinks(view).map(({ label }) => label), EXAMPLE_NOTE].join(" ")), at);
  assert.deepEqual([shown.first, shown.closed, shown.state, shown.icon, shown.low, shown.others], [true, false, state, 1, 0, 1], at);
  assert.deepEqual(shown.links, exampleLinks(view).map(({ label, href }) => [label, href]), at);
}
/** What the open figure shows and which controls are pressed. */
const chartOf = (page) => page.locator("[data-view]:visible").evaluate((figure) => ({
  view: figure.dataset.view, show: figure.dataset.show, pressed: [...figure.querySelectorAll('button[aria-pressed="true"]')].map((button) => button.textContent),
  series: [...figure.querySelectorAll("fieldset input:checked")].map((input) => input.closest("label").textContent), period: figure.querySelector("select")?.value ?? "all", text: figure.innerText,
}));

try {
  for (const width of [1440, 390, 320]) for (const [id, address, refused] of [
    ["GF-M01", "public", "average growth"], ["GF-M05", "workspace", "cargo in euros"], ["GF-M38", "workspace", "cash next year"], ["GF-M49", "public", "money collected by month"],
    ["GF-M54", "public", "real market prices"], ["GF-M62", "workspace", "what if the fee doubles"], ["GF-M80", "public", "pizza"],
  ]) {
    const view = await loadModelPage(id, address), path = pathOf(view), at = `${path} at ${width}`, { views } = view;
    const context = await browser.newContext({ viewport: { width, height: 900 } }), page = watch(await context.newPage());
    // A public page reads the sign-in state once its code runs. That request is over before anything is typed.
    await Promise.all([address === "public" && page.waitForResponse(`${base}/api/workspace/access`), page.goto(base + path, { waitUntil: "networkidle" })]);
    const asked = [];
    page.on("request", (request) => asked.push(`${request.method()} ${request.url()} ${request.postData() ?? ""}`));
    const box = page.locator("[data-ask-chart]"), opener = box.getByRole("button", { name: "Ask for a chart in your own words" });
    assert.equal(await opener.isVisible(), width < 701, at);
    if (width < 701) { assert.equal(await box.getByRole("textbox").isVisible(), false, `${at}: closed on a phone`); await opener.click(); assert.equal(await opener.getAttribute("aria-expanded"), "true"); }
    await box.getByText("This is a word matcher, not an AI.").waitFor();
    const field = box.getByLabel("What do you want to see?"), state = box.locator("[data-answer-state]"), draw = box.getByRole("button", { name: /^(?:Draw this chart|Show this table)$/ });

    // A refusal says why and what the rows hold. The chart and the address stay.
    const before = await chartOf(page), address_ = page.url();
    await field.fill(refused);
    await field.press("Enter");
    const no = askForChart(refused, views);
    assert.equal(no.ok, false, at);
    assert.equal(await state.getAttribute("data-answer-state"), "refused", at);
    assert.equal(plain(await state.innerText()), plain(`Nothing was drawn. ${no.reason} ${no.holds}`), at);
    assert.equal(await draw.count(), 0, at);
    assert.deepEqual([await chartOf(page), page.url()], [before, address_], `${at}: the chart stays`);
    if (out) await page.locator("[data-part=charts]").screenshot({ path: `${out}/model-ask-refused-${id.toLowerCase()}-${width}.png` });

    // Each example is proposed first and drawn after the button, with the settings that the proposal names.
    const examples = exampleRequests(views);
    assert.equal(examples.length, 3);
    for (const [index, example] of examples.entries()) {
      const { view: wanted, choice, show } = askForChart(example, views), held = await chartOf(page);
      if (index === 1) { await field.fill(example); await box.getByRole("button", { name: "Ask", exact: true }).click(); } else await box.getByRole("button", { name: example, exact: true }).click();
      assert.equal(await field.inputValue(), example);
      assert.equal(await state.getAttribute("data-answer-state"), "proposed", at);
      const proposal = plain(await state.innerText());
      for (const words of ["Proposal. Nothing is drawn yet.", wanted.title, wanted.data.label, ...wanted.series.filter((item) => choice.series.includes(item.id)).map(({ label }) => label), show === "table" ? "Table" : "Chart"]) assert.ok(proposal.includes(plain(words)), `${at} ${example}: ${words}`);
      if (wanted.test.outcome === "failed") assert.ok(proposal.includes("Failed"), `${at}: the outcome of the test`);
      assert.deepEqual(await chartOf(page), held, `${at}: nothing is drawn before the button`);
      if (out && index === 0) await page.locator("[data-part=charts]").screenshot({ path: `${out}/model-ask-proposed-${id.toLowerCase()}-${width}.png` });
      assert.equal(await draw.innerText(), show === "table" ? "Show this table" : "Draw this chart");
      await draw.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((name) => document.activeElement?.id === `view-${name}`, wanted.id);
      const drawn = await chartOf(page), figure = page.locator(`[data-view="${wanted.id}"]`);
      assert.equal(drawn.view, wanted.id, at);
      assert.equal(await figure.locator(show === "table" ? "[data-rows]" : "[data-chart]").isVisible(), true, `${at} ${example}: the ${show}`);
      assert.equal(await figure.locator(show === "table" ? "[data-chart]" : "[data-rows]").filter({ visible: true }).count(), 0, at);
      assert.equal(drawn.period, choice.period, at);
      if (wanted.series.length > 1) assert.deepEqual(drawn.series.map(plain), wanted.series.filter((item) => choice.series.includes(item.id)).map(({ label }) => plain(label)), `${at} ${example}`);
      if (show === "chart" && wanted.form === "line") assert.ok(drawn.pressed.includes(choice.scale === "fit" ? "Fitted axis" : "From zero"), at);
      assert.equal(await state.getAttribute("data-answer-state"), "none", `${at}: the proposal is gone`);
      assert.ok(!page.url().includes("fitted") && new URL(page.url()).search === "", `${at}: the request is not in the address`);
    }
    // A request that fits several views offers them.
    if (id === "GF-M38") {
      await field.fill("cash in the bank");
      await field.press("Enter");
      await box.getByRole("list", { name: "Views that match" }).getByRole("button").nth(1).click();
      assert.ok((await state.innerText()).includes("when no new money arrives"));
    }
    assert.deepEqual(asked.filter((request) => /\/api\/|pizza|average|refus|POST/i.test(request.replace(base, "")) || examples.some((example) => request.includes(encodeURIComponent(example)))), [], `${at}: nothing typed is sent`);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, Object.values(localStorage).concat(Object.values(sessionStorage)).join().includes("cash in the bank")]), await page.evaluate(() => [localStorage.length, sessionStorage.length, false]));
    assert.deepEqual(await page.evaluate(small, "[data-ask-chart], [data-reading-as], [data-part=questions]"), [], at);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), at);

    // A role: the parts move, their texts, their open details and the open chart stay.
    const open = page.locator('[data-question="tested"]');
    await open.locator("summary").click();
    const texts = await textsOf(page), kept = await chartOf(page), own = (await partsOf(page)).includes("own");
    for (const role of [...ROLES.slice(1), ROLES[0]]) {
      const choices = page.locator("[data-reading-as]");
      if (width < 701) await choices.getByRole("combobox", { name: "Reading this as" }).selectOption(role.id);
      else await choices.getByRole("button", { name: role.label, exact: true }).click();
      await page.waitForFunction((name) => document.querySelector("[data-reading-as]").dataset.readingAs === name, role.id);
      const order = orderOf(role, own);
      assert.deepEqual(await partsOf(page), order, `${at} ${role.id}`);
      assert.deepEqual(await textsOf(page), texts, `${at} ${role.id}: every word stays`);
      assert.deepEqual(await chartOf(page), kept, `${at} ${role.id}: the open chart keeps its settings`);
      assert.equal(await open.evaluate((item) => item.open), true, at);
      checkExample(await exampleOf(page), view, `${at} ${role.id}`);
      assert.equal(new URL(page.url()).searchParams.get("as"), role.key.length > 0 ? role.id : null, at);
      assert.ok(plain(await choices.getByRole("status").innerText()).startsWith(`Reading as ${role.label}: `), at);
      // The key parts, each with a word and its reason. The order in the page is the order on the screen and in the list of links.
      assert.deepEqual((await page.locator("[data-key-part]").allInnerTexts()).map(plain), role.key.map(([, reason]) => `Key part. ${reason}`), at);
      const tops = await page.locator("[data-model-parts] [data-part]").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
      assert.deepEqual(tops, [...tops].sort((a, b) => a - b), at);
      assert.deepEqual(await page.locator('[data-model-parts] nav[aria-label="On this page"] div a').evaluateAll((links) => links.map((link) => link.getAttribute("href"))), order.map((part) => `#${partAnchor(part)}`), at);
      assert.deepEqual((await page.locator("[data-question]").evaluateAll((items) => items.map((item) => item.dataset.question))).slice(0, role.questions.length), [...role.questions], at);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), at);
      if (role.id === "investor") {
        // Tab goes from part to part in the order that is seen.
        await page.locator(`#${partAnchor(order[0])}`).evaluate((heading) => heading.focus());
        const visited = [];
        for (let press = 0; press < 400 && visited.length < 5; press++) {
          await page.keyboard.press("Tab");
          const part = await page.evaluate(() => document.activeElement?.closest("[data-part]")?.dataset.part ?? null);
          if (part && visited.at(-1) !== part) visited.push(part);
        }
        assert.deepEqual(visited, order.filter((part) => visited.includes(part)), `${at}: the keyboard order`);
        if (out) { await page.evaluate(() => scrollTo(0, document.querySelector("[data-reading-as]").getBoundingClientRect().top + scrollY - 20)); await page.screenshot({ path: `${out}/model-ask-role-${id.toLowerCase()}-${width}.png` }); }
      }
    }
    await open.locator("summary").click();
    if (out) await page.locator("[data-part=questions]").screenshot({ path: `${out}/model-ask-questions-${id.toLowerCase()}-${address}-${width}.png` });

    // Each link of the example question leads to its heading, from the keyboard. A link to a view opens that view.
    for (const { href } of exampleLinks(view)) {
      await page.locator(`[data-example-question] a[href="${href}"]`).focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((hash) => location.hash === hash && document.activeElement?.id === hash.slice(1), href);
      if (href.startsWith("#view-")) assert.equal((await chartOf(page)).view, href.slice("#view-".length), `${at} ${href}`);
    }

    // The address keeps the choice through a reload, also with a part, and an unknown value is Everyone.
    const lawyer = ROLES.find(({ id: name }) => name === "lawyer");
    await page.goto(`${base}${path}?as=lawyer#${partAnchor("limits")}`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.querySelector("[data-reading-as]").dataset.readingAs === "lawyer");
    assert.deepEqual(await partsOf(page), orderOf(lawyer, own), at);
    await page.waitForFunction((name) => { const { top } = document.getElementById(name).getBoundingClientRect(); return top > -2 && top < innerHeight; }, partAnchor("limits"));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForFunction(() => document.querySelector("[data-reading-as]").dataset.readingAs === "lawyer");
    await page.goto(`${base}${path}?as=banker`, { waitUntil: "networkidle" });
    assert.equal(await page.locator("[data-reading-as]").getAttribute("data-reading-as"), "everyone", at);
    assert.deepEqual(await partsOf(page), orderOf(ROLES[0], own), at);
    await context.close();
    observations.push({ id, address, width, passed: true });
  }

  // Every model on both addresses: the seven orders hold the same words, and the answers are the recorded ones.
  const page = watch(await browser.newPage({ viewport: { width: 1440, height: 900 } }));
  const still = await browser.newPage({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  let opened = 0;
  for (const { sourceSlug } of INVENTORY) for (const address of ["public", "workspace"]) {
    const view = await loadModelPage(sourceSlug, address), path = pathOf(view), part = page.locator("[data-part=questions]");
    const html = await (await page.goto(base + path)).text();
    await answers(page, "[data-reading-as] button");
    const words = plain(await part.evaluate((item) => item.textContent));
    for (const { question, open, texts, lines } of modelAnswers(view)) for (const text of [question, open, ...texts, ...lines.map((line) => line.text)]) assert.ok(text === null || words.includes(plain(withoutReferences(text))), `${path}: ${text}`);
    assert.ok(words.includes("From this model’s record. Not an AI answer.") && words.includes(ASSISTANT_STATE), path);
    // The page carries the example question of its own model and of no other, and GeFi stands as its maintainer.
    checkExample(await exampleOf(page), view, path);
    assert.deepEqual(EXAMPLE_MODELS.filter((id) => html.includes(exampleQuestionFor(id).question)), [view.record.id], path);
    for (const place of ["[data-part=people]", '[data-glance="Contributors and ratings"]', '[data-question="people"]']) {
      const said = plain(await page.locator(place).evaluate((item) => item.textContent));
      assert.ok(said.includes(MAINTAINER) && said.includes("this is no approval") && said.includes(registerOwnerSentence(MODEL_EVIDENCE_REGISTER.models.find(({ experimentId }) => experimentId === view.record.id))), `${path} ${place}`);
    }
    assert.equal(await part.locator("#assistant-heading").count(), address === "workspace" ? 1 : 0, path);
    assert.equal(await page.locator("[data-state='model-assistant.off']").count(), address === "workspace" ? 1 : 0, path);
    if (address === "public") assert.equal(await part.locator(`a[href="/models/${view.record.slug}#assistant-heading"]`).count(), 1, path);
    assert.equal(await page.locator("[data-ask-chart]").count(), view.views.length > 0 ? 1 : 0, path);
    const texts = await textsOf(page), own = "own" in texts;
    for (const role of ROLES) {
      await page.locator("[data-reading-as] button", { hasText: role.label }).evaluate((button) => button.click());
      await page.waitForFunction((name) => document.querySelector("[data-reading-as]").dataset.readingAs === name, role.id);
      assert.deepEqual([await partsOf(page), await textsOf(page)], [orderOf(role, own), texts], `${path} ${role.id}`);
    }
    opened += 1;
  }
  assert.equal(opened, 184);

  // Without scripts: the standard order, every answer opens, and no control that would do nothing.
  for (const [id, address] of [["GF-M01", "public"], ["GF-M38", "workspace"]]) {
    const view = await loadModelPage(id, address);
    await still.goto(`${base}${pathOf(view)}?as=lawyer`);
    assert.deepEqual(await partsOf(still), orderOf(ROLES[0], (await partsOf(still)).includes("own")));
    assert.equal(await still.locator("[data-reading-as]:visible, [data-ask-chart]:visible").count(), 0);
    checkExample(await exampleOf(still), view, `${pathOf(view)} without scripts`);
    const accuracy = still.locator('[data-question="accuracy"]');
    await accuracy.locator("summary").click();
    assert.ok(plain(await accuracy.innerText()).includes(plain(modelAnswers(view).find(({ id: name }) => name === "accuracy").texts[0])));
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, observations, opened }, null, 2));
} finally {
  await browser.close();
}
