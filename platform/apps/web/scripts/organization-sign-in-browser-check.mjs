// Signing in from a workspace page (/workspace/access/sign-in, #95). A signed-out workspace page links there, and it forwards
// to the one sign-in page, /sign-in, with the page to come back to. At 1440, 390 and 320 px this checks: the link in the
// service header by keyboard, the forwarded address, an address of another site or an unlisted page falling back to
// /workspace/access, no form that sends or signs in nothing, and no horizontal page scroll. This server has no identity
// provider, so the page says so. The sign-in itself is covered by src/lib/site/personal-session.test.mjs.
//   GEFI_MODE=demo npx next start -H 127.0.0.1 -p 3401
//   WEB_TEST_URL=http://127.0.0.1:3401 CHROMIUM_EXECUTABLE_PATH=... node scripts/organization-sign-in-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3401";
const path = "/workspace/access/sign-in";
const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {});
const passed = [];
try {
  for (const width of [1440, 390, 320]) {
    const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
    const landed = async (next) => {
      await page.getByRole("heading", { level: 1, name: "Sign in to GeFi" }).waitFor();
      const url = new URL(page.url());
      assert.equal(url.origin, new URL(base).origin);
      assert.deepEqual([url.pathname, url.searchParams.get("next")], ["/sign-in", next], `${width}: ${page.url()}`);
    };
    for (const kept of ["/workspace/access?project=PRJ-014", "/workspace/runs?project=PRJ-014&run=RUN-1", "/venture-round-pack?project=PRJ-014"]) {
      await page.goto(`${base}${path}?${new URLSearchParams({ return: kept })}`);
      await landed(kept);
    }
    for (const refused of ["https://evil.example/workspace", "//evil.example", "/admin", "/workspace/access/sign-in?return=/home", ""]) {
      await page.goto(`${base}${path}?${new URLSearchParams({ return: refused })}`);
      await landed("/workspace/access");
    }
    // Nothing here asks for an address that is then used for nothing, and the page says why nobody can sign in.
    assert.equal(await page.getByRole("textbox").count(), 0, `${width}: no field`);
    await page.getByText("Sign-in is not available on this site today.").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: no sideways scroll`);

    // The way a person gets here: the link that a signed-out workspace page shows.
    await page.goto(`${base}/workspace/models?project=PRJ-014`, { waitUntil: "networkidle" });
    const link = page.locator(`header.top a[href^="${path}"]:visible, main a[href^="${path}"]:visible`).first();
    await link.waitFor();
    await link.focus();
    await page.keyboard.press("Enter");
    await landed("/workspace/models?project=PRJ-014");
    passed.push(width);
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify({ passed: passed.length === 3, widths: passed }));
