// #2152: a press on a link that changes only the query must always open the page, also when its data arrives in many
// small pieces. A local relay delivers the data in pieces, so a lost press does not depend on luck or on the build:
// before patches/next@15.5.29.patch about half of the presses on "Revision 2" did nothing. Nothing after the press
// touches the page. Run it when Next or that patch changes.
//   WEB_TEST_URL=http://127.0.0.1:3220 CHROMIUM_EXECUTABLE_PATH=... node scripts/navigation-wake-browser-check.mjs
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";

const target = new URL(process.env.WEB_TEST_URL || "http://127.0.0.1:3220");
const PRESSES = 24, PIECE = 2048, MAX_PAUSE_MS = 5;
const LINKS = [
  { path: "/data/provider-proposals", name: "Revision 2", query: ["revision", "2"], heading: /^Revision 2 · / },
  { path: "/deployments/jobs", name: "Cancellation requested", query: ["example", "cancel-requested"] },
];

let pieces = 0;
const relay = http.createServer((request, response) => {
  const headers = { ...request.headers, host: target.host };
  delete headers["accept-encoding"];
  // The server is fixed: only the path comes from the browser, so no address can lead the relay elsewhere.
  const upstream = http.request({ hostname: target.hostname, port: target.port, path: request.url, method: request.method, headers }, async answer => {
    const pageData = (answer.headers["content-type"] ?? "").includes("text/x-component");
    const answerHeaders = { ...answer.headers };
    if (pageData) delete answerHeaders["content-length"];
    response.writeHead(answer.statusCode, answerHeaders);
    if (!pageData) { answer.pipe(response); return; }
    const chunks = [];
    for await (const chunk of answer) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    for (let at = 0; at < body.length; at += PIECE) {
      response.write(body.subarray(at, at + PIECE));
      pieces += 1;
      await wait(Math.random() * MAX_PAUSE_MS);
    }
    response.end();
  });
  upstream.on("error", () => response.destroy());
  request.pipe(upstream);
});
relay.listen(0, "127.0.0.1");
await once(relay, "listening");
const base = `http://127.0.0.1:${relay.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  for (const { path, name, query: [key, value], heading } of LINKS) {
    let lost = 0;
    for (let press = 0; press < PRESSES; press += 1) {
      const context = await browser.newContext({ viewport: { width: press % 2 ? 390 : 1440, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(String(error)));
      await page.goto(base + path, { waitUntil: "networkidle" });
      const link = page.getByRole("link", { name, exact: true }).first();
      if (press % 3) await link.click(); else { await link.focus(); await page.keyboard.press("Enter"); }
      const opened = await page.waitForURL(url => url.searchParams.get(key) === value, { timeout: 3000 }).then(() => true, () => false);
      if (!opened) lost += 1;
      else if (heading) await page.getByRole("heading", { name: heading }).waitFor({ timeout: 3000 });
      assert.deepEqual(errors, [], path);
      await context.close();
    }
    assert.equal(lost, 0, `${path}: ${lost} of ${PRESSES} presses on "${name}" did nothing`);
    console.log(`${path}: ${PRESSES} of ${PRESSES} presses on "${name}" opened the page`);
  }
  assert.ok(pieces > PRESSES * 4, `the page data arrived in pieces (${pieces})`);
} finally {
  await browser.close();
  relay.close();
}
