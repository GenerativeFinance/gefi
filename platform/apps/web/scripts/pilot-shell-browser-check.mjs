// #1293: the staging mode of the built web app, against the real owner API in staging mode and PostgreSQL. It starts a second
// web server from the same build with GEFI_MODE=staging and compares it with the demo server at WEB_TEST_URL. Run it as
// run-record-browser-check.mjs describes, with GEFI_PACK_MODE=staging.
// Identity path: a fixture browser session opened through the API. The check adds the two headers the web proxy adds for a
// signed-in cookie; the cookie itself is covered by google-session.test.mjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { roundForm } from "../src/lib/m8/round-pack-inputs.ts";
import { PILOT_NOTICE } from "../src/lib/pilot-notice.ts";
import { base as demo, checkLayout, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { ids, northwind, startFromEnvironment } from "./round-pack-fixture.mjs";

assert.equal(process.env.GEFI_PACK_MODE, "staging", "set GEFI_PACK_MODE=staging");
const web = fileURLToPath(new URL("..", import.meta.url)), port = Number(process.env.PILOT_WEB_PORT ?? 3103), staging = `http://127.0.0.1:${port}`;
mkdirSync(output, { recursive: true });
const api = await startFromEnvironment();
// Staging refuses a loopback API address, so the server gets a name that resolves nowhere; the check answers for it.
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { cwd: web, stdio: "ignore",
  env: { PATH: process.env.PATH, GEFI_MODE: "staging", API_INTERNAL_URL: "https://api.staging.invalid", NEXT_TELEMETRY_DISABLED: "1" } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const notice = (page, state) => page.locator(`section[aria-label="Pilot notice"][data-notice="${state}"]`);
/** The label a person sees; while a page streams in, React also holds a hidden copy of it. */
const prototype = (page) => page.locator("[data-prototype]").filter({ visible: true });
const attempts = async () => (await api.sql`select count(*)::int as n from domain_run_attempts where project_id=${ids.project}`)[0].n;

async function visitor(width, session = null) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  context.setDefaultTimeout(12_000);
  const page = await context.newPage(), state = { page, context, session, lose: false };
  page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
  await page.route((url) => url.origin === staging && url.pathname.startsWith("/api/control/"), async (route) => {
    const request = route.request(), url = new URL(request.url());
    const answer = await api.app.request(url.pathname.replace("/api/control", "") + url.search, { method: request.method(), body: request.postDataBuffer() ?? undefined,
      headers: { ...request.headers(), ...(state.session ?? {}) } });
    if (state.lose && request.method() === "POST") return route.abort();
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
  });
  return state;
}

/** Every page of both groups that needs no identifier in its address. */
const routes = ["(workspace)", "(services)"].flatMap((group) => readdirSync(`${web}src/app/${group}`, { recursive: true }).filter((file) => /(^|\/)page\.tsx$/.test(file) && !file.includes("["))
  .map((file) => "/" + file.replace(/\/?page\.tsx$/, "")));

try {
  for (let wait = 0; wait < 60 && !(await fetch(`${staging}/venture-round-pack`).catch(() => null))?.ok; wait++) await new Promise((done) => setTimeout(done, 250));

  // The notice is in the HTML of every page, so it does not depend on a script. The demo prints it nowhere.
  assert.ok(routes.length > 60, String(routes.length));
  const PILOT = ["/workspace/access", "/venture-round-pack", "/workspace/runs", "/reviews/bundle"], missing = [];
  // `/programme` is rendered at build time to name its build, so it learns the mode from the server; see below.
  // `/workspace/access/sign-in` forwards to the public sign-in page, which is no workspace page.
  const served = routes.filter((route) => route !== "/programme" && route !== "/workspace/access/sign-in");
  for (let at = 0; at < served.length; at += 6) await Promise.all(served.slice(at, at + 6).map(async (route) => {
    const [pilot, plain] = await Promise.all([staging, demo].map(async (origin) => (await fetch(origin + route)).text()));
    if (!pilot.includes(PILOT_NOTICE.text)) missing.push(`${route}: no notice`);
    if (pilot.includes("data-prototype") === PILOT.includes(route)) missing.push(`${route}: prototype label`);
    // My workspace (#1256) prints the same sentence itself, in every mode. There the notice is known by its own mark.
    if (plain.includes(route === "/workspace/personal" ? "data-notice" : PILOT_NOTICE.text) || plain.includes("data-prototype")) missing.push(`${route}: changed in demo`);
  }));
  assert.deepEqual(missing, []);

  for (const width of WIDTHS) {
    const { page, context } = await visitor(width);
    await page.goto(`${staging}/venture-round-pack?project=${ids.project}`);
    await notice(page, "signed-out").waitFor();
    if (width < 1100) await page.getByRole("button", { name: "Workspace navigation" }).click();
    assert.deepEqual(await page.locator('nav[aria-label="Workspace navigation"] a').allInnerTexts(), ["Projects", "Venture round pack", "Run record", "Evidence review"]);
    assert.equal(await page.locator('nav[aria-label="Workspace navigation"] [aria-current="page"]').innerText(), "Venture round pack");
    if (width < 1100) await page.getByRole("button", { name: "Close navigation" }).click();
    const search = page.getByRole("searchbox");
    await search.fill("marketplace");
    await page.getByText("No matching pilot page.").waitFor();
    await search.fill("");
    assert.equal(await page.getByText(/Northwind Analytics|Demo perspective|demo workspace/i).filter({ visible: true }).count(), 0);
    await checkLayout(page, `pack ${width}`);

    // A saved link to another module: labelled above its title, with the way back.
    await page.goto(`${staging}/marketplace`);
    await prototype(page).waitFor();
    // While the page streams in, its title is first in a hidden block.
    const title = page.locator("h1").filter({ visible: true });
    await title.waitFor();
    assert.ok((await prototype(page).boundingBox()).y < (await title.boundingBox()).y);
    assert.equal(await page.locator('nav[aria-label="Workspace navigation"] [aria-current="page"]').count(), 0);
    await page.screenshot({ path: `${output}/pilot-prototype-${width}.png` });
    await page.getByRole("link", { name: "Back to your projects" }).click();
    await page.waitForURL(`${staging}/workspace/access`);
    await context.close();
  }

  // My workspace opens no organization session, so the notice there sends nobody to sign in: each save asks again.
  const personal = await visitor(390);
  await personal.page.goto(`${staging}/workspace/personal`);
  await notice(personal.page, "per-save").waitFor();
  assert.equal(await notice(personal.page, "per-save").locator("a, button").count(), 0);
  await personal.context.close();

  const programme = await visitor(1440);
  await programme.page.goto(`${staging}/programme`);
  await notice(programme.page, "signed-out").waitFor();
  await prototype(programme.page).waitFor();
  await programme.page.goto(`${demo}/programme`);
  await programme.page.waitForLoadState("networkidle");
  assert.equal(await programme.page.locator("[data-prototype], section[aria-label='Pilot notice']").count(), 0);

  // Signed in, notice not accepted: the run is refused, nothing is written, and the inputs stay.
  const analyst = await visitor(1440, await api.signIn("analyst")), { page } = analyst;
  await page.goto(`${staging}/venture-round-pack?project=${ids.project}`);
  await notice(page, "needed").waitFor();
  await page.screenshot({ path: `${output}/pilot-notice-1440.png` });
  const round = roundForm(northwind.results.valuation.base.input);
  await page.locator("#investment").waitFor();
  for (const id of ["investment", "exitMetric", "exitMultiple", "exitNetDebt", "valuationDate", "exitDate", "target"]) await page.locator(`#${id}`).fill(round[id]);
  const calculate = page.getByRole("button", { name: /^Calculate the valuation/ });
  // The set-up admitted each model version with a run of its own, so attempts are counted from here.
  const before = await attempts();
  assert.equal(before, 3);
  await calculate.click();
  await page.getByText("Accept the synthetic-data notice at the top of the page first, then try again. No run was made.").waitFor();
  assert.equal(await attempts(), before);
  assert.equal(await page.locator("#investment").inputValue(), round.investment);

  // The answer to the acknowledgement is lost: the page does not claim it, then reads the API's own record.
  analyst.lose = true;
  const accept = page.getByRole("button", { name: "I will enter synthetic data only" });
  await pressKey(page, accept);
  await notice(page, "unavailable").waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "status");
  analyst.lose = false;
  await page.getByRole("button", { name: "Check again" }).click();
  await notice(page, "accepted").waitFor();
  assert.equal((await api.sql`select notice_version from browser_sessions where id=${analyst.session["x-gefi-session"]}`)[0].notice_version, PILOT_NOTICE.version);
  await calculate.click();
  await page.getByTestId("valuation-results").locator('[data-figure="Implied pre-money"]').waitFor();
  assert.equal(await attempts(), before + 1);

  // Another session of the same person has to accept it again, here with the keyboard and an answer that arrives.
  const again = await visitor(390, await api.signIn("analyst"));
  await again.page.goto(`${staging}/venture-round-pack?project=${ids.project}`);
  await pressKey(again.page, again.page.getByRole("button", { name: "I will enter synthetic data only" }));
  await notice(again.page, "accepted").waitFor();
  await again.page.waitForFunction(() => document.activeElement?.textContent === "You accepted this notice for this session.");
  await checkLayout(again.page, "accepted 390");
  assert.deepEqual(errors, [], "page errors");
  console.log(JSON.stringify({ check: "pilot-shell", result: "passed", widths: WIDTHS, pages: routes.length, identity: "fixture browser session" }));
} finally {
  server.kill();
  await browser.close();
  await api.close();
}
