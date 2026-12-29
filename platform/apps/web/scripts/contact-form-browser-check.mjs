// #2327: the public contact form with a local stand-in for the contact service. It starts the built site itself, once
// for each setting of the service. Only fictional details are typed, and nothing leaves this machine.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { chromium } from "playwright";
import { contactReceiver } from "./contact-receiver-double.mjs";

const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-contact-form";
mkdirSync(output, { recursive: true });
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const freePort = () => new Promise((done) => { const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)); }); });

async function site(settings) {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "-p", String(port)],
    { env: { ...process.env, GEFI_MODE: "demo", CONTACT_WEBHOOK_URL: "", CONTACT_WEBHOOK_DEDUPLICATES: "", ...settings }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (data) => { log += data; });
  child.stderr.on("data", (data) => { log += data; });
  for (let tries = 0; ; tries += 1) {
    if (await fetch(`${base}/contact`).then((answer) => answer.ok, () => false)) break;
    assert.ok(tries < 120 && child.exitCode === null, `the site did not start: ${log}`);
    await new Promise((done) => setTimeout(done, 250));
  }
  return { base, log: () => log, stop: () => new Promise((done) => { child.once("exit", done); child.kill(); }) };
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const passed = [], errors = [];
const SECRET = "Fictional message 7f3a";
async function open(base, { topic = "access", width = 390 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } }), page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${base}/contact?topic=${topic}`, { waitUntil: "networkidle" });
  const status = page.locator("[data-delivery]"), send = page.locator('button[type="submit"]').filter({ hasText: /Send|Try/ });
  return { context, page, status, send, focus: () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("role")),
    fill: async () => { await page.locator("#c-name").fill("Test Visitor"); await page.locator("#c-email").fill("visitor@example.com"); await page.locator("#c-msg").fill(SECRET); } };
}
const requestNumber = async (status) => (await status.innerText()).match(/cr_[0-9a-f]{32}/)?.[0];
const step = async (name, run) => { await run(); passed.push(name); };

const safe = await contactReceiver(), unsafe = await contactReceiver({ deduplicates: false });
const sites = await Promise.all([
  site({ CONTACT_WEBHOOK_URL: safe.endpoint, CONTACT_WEBHOOK_DEDUPLICATES: "true" }), site({ CONTACT_WEBHOOK_URL: unsafe.endpoint }), site({}),
]);
try {
  const [kept, uncertain, unconnected] = sites;

  await step("over the limit: nothing is sent, the first wrong field has focus and names its problem", async () => {
    const { context, page, send, focus, fill } = await open(kept.base);
    await fill();
    await page.locator("#c-org").fill("o".repeat(201));
    await page.locator("#c-msg").fill("m".repeat(5001));
    assert.match(await page.locator("#c-msg-h").innerText(), /5,001 of 5,000 characters/);
    await send.press("Enter");
    await page.getByText("2 fields need attention.").waitFor();
    assert.equal(await focus(), "c-org");
    const described = await page.locator("#c-org").evaluate((field) => field.getAttribute("aria-describedby").split(" ").map((id) => document.getElementById(id).textContent).join(" "));
    assert.match(described, /Use at most 200 characters\. This has 201\./);
    assert.deepEqual([await page.locator("#c-org").getAttribute("aria-invalid"), (await page.locator("#c-msg").inputValue()).length, safe.calls.length], ["true", 5001, 0]);
    await page.screenshot({ path: `${output}/invalid-390.png`, fullPage: true });
    await context.close();
  });

  await step("the text is locked while it is on its way, and a second submit sends nothing", async () => {
    const { context, page, status, fill } = await open(kept.base);
    await fill();
    safe.state.behave = "slow";
    await page.evaluate(() => { const form = document.querySelector("form.card"); form.requestSubmit(); form.requestSubmit(); });
    await page.getByRole("button", { name: "Sending…" }).waitFor();
    await page.locator("#c-msg").focus();
    await page.keyboard.type("late edit");
    await page.locator('input[value="demo"]').click({ force: true });
    await page.locator('button[type="submit"]').click({ force: true });
    assert.deepEqual([await page.locator("#c-msg").inputValue(), await page.locator('input[name="topic"]:checked').inputValue()], [SECRET, "access"]);
    while (!safe.state.release) await page.waitForTimeout(20);
    safe.state.behave = "accept"; safe.state.release();
    await status.getByText("Request accepted by the contact service.").waitFor();
    assert.match(await status.innerText(), /Reference T-1\./);
    assert.deepEqual([safe.calls.length, safe.accepted.length, safe.accepted[0].body.message], [1, 1, SECRET]);
    await context.close();
  });

  await step("an answer lost after acceptance is unknown, and sending again leaves one record", async () => {
    const { context, page, status, send, focus, fill } = await open(kept.base, { width: 320 });
    await fill();
    safe.state.behave = "lose";
    await send.press("Enter");
    await status.getByText("We don’t know whether your request arrived.").waitFor({ timeout: 20_000 });
    assert.equal(await focus(), "status");
    assert.match(await status.innerText(), /keeps one copy under this number/);
    const number = await requestNumber(status);
    await page.screenshot({ path: `${output}/unknown-320.png`, fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    safe.state.behave = "accept";
    await page.getByRole("button", { name: "Send again" }).press("Enter");
    await status.getByText("Request accepted by the contact service.").waitFor();
    assert.deepEqual(safe.calls.slice(-2).map(({ key }) => key), [number, number]);
    assert.equal(safe.accepted.filter(({ id }) => id === number).length, 1);
    await context.close();
  });

  await step("without deduplication the page says that a repeat may arrive twice, and changed text is a new request", async () => {
    const { context, page, status, send, fill } = await open(uncertain.base);
    await fill();
    unsafe.state.behave = "error";
    await send.press("Enter");
    await status.getByText("it may arrive twice under this number").waitFor();
    assert.equal(await status.locator('[data-pending="direct-contact"]').count(), 1);
    const number = await requestNumber(status);
    await page.locator("#c-msg").fill(`${SECRET} changed`);
    await status.getByText("Sending it now makes a second request").waitFor();
    unsafe.state.behave = "silent";
    await page.getByRole("button", { name: "Send request" }).press("Enter");
    await status.getByText("It gave no reference.").waitFor();
    assert.notEqual(await requestNumber(status), number);
    await context.close();
  });

  await step("a refusal is not an unknown outcome, and the text stays", async () => {
    const { context, page, status, send, fill } = await open(uncertain.base);
    await fill();
    unsafe.state.behave = "refuse";
    await send.press("Enter");
    await status.getByText("The contact service did not take your request.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Try again" }).count(), 1);
    assert.equal(await page.locator("#c-msg").inputValue(), SECRET);
    await context.close();
  });

  await step("offline sends nothing and claims nothing", async () => {
    const { context, page, status, send, fill } = await open(kept.base), before = safe.calls.length;
    await fill();
    await context.setOffline(true);
    await status.getByText("You are offline.").waitFor();
    await send.press("Enter");
    assert.deepEqual([safe.calls.length, await status.getAttribute("data-delivery"), await page.locator("#c-msg").inputValue()], [before, "idle", SECRET]);
    await context.close();
  });

  await step("a privacy question keeps its topic, and no service means nothing was forwarded", async () => {
    const connected = await open(kept.base, { topic: "privacy" });
    await connected.fill();
    await connected.send.press("Enter");
    await connected.status.getByText("Request accepted by the contact service.").waitFor();
    assert.equal(safe.calls.at(-1).body.topic, "privacy");
    await connected.context.close();
    const { context, page, status, send, fill } = await open(unconnected.base, { topic: "privacy" });
    await fill();
    await send.press("Enter");
    await status.getByText("The contact form isn’t connected yet, so your request wasn’t forwarded.").waitFor();
    assert.deepEqual([await page.locator('input[name="topic"]:checked').inputValue(), await page.locator("#c-msg").inputValue()], ["privacy", SECRET]);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    // #2328: with no contact service, the privacy page still says what a person can do and promises nothing.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${unconnected.base}/privacy#your-request`, { waitUntil: "networkidle" });
    const section = page.locator("#your-request");
    await section.getByRole("heading", { name: "What you can do yourself" }).waitFor();
    await section.getByText("your request was not forwarded, so keep a copy of your text").waitFor();
    await section.getByText("An email address alone does not prove who you are.").waitFor();
    assert.deepEqual(await section.locator("[data-pending]").evaluateAll((all) => all.map((one) => one.dataset.pending)), ["direct-contact", "privacy-policy"]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing is cut off on a phone");
    await section.screenshot({ path: `${output}/privacy-request-390.png` });
    await section.getByRole("link", { name: "contact form" }).click();
    await page.waitForURL("**/contact?topic=privacy");
    await page.locator('input[name="topic"][value="privacy"]:checked').waitFor();
    await context.close();
  });

  for (const server of sites) assert.ok(!server.log().includes(SECRET) && !server.log().includes("visitor@example.com"), "the server log holds no part of a request");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed }));
} finally {
  await browser.close();
  await Promise.all([...sites.map((server) => server.stop()), safe.close(), unsafe.close()]);
}
