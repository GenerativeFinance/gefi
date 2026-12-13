// #61 lifecycle extension for the staging handoff browser fixture.
// This test-only issuer exercises the accepted opaque HttpOnly session transport.
// It cannot issue credentials for the application or contact a real provider.
import assert from "node:assert/strict";

export function createSessionLifecycle({ cookieName, userSession, project, organizationId, userId }) {
  const issuer = "/__fixture/session";
  const entry = issuer + "/entry";
  const workspace = "/workspace/access";
  let session;
  let now;
  let generation = 0;
  let active = false;

  const current = (cookies) => session && now < session.expiresAt &&
    cookies.includes(`${cookieName}=${session.reference}`);
  const cookie = (reference, age) => `${cookieName}=${reference}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}`;

  function handle(incoming, outgoing) {
    if (!active) return false;
    const path = incoming.url;
    if (incoming.method === "GET" && (path === issuer || path === entry)) {
      const html = path === issuer
        ? `<h1>Fixture session controls</h1><form method="post" action="${issuer}/renew"><button>Renew fixture session</button></form>
           <form method="post" action="${issuer}/logout"><button>Log out of fixture session</button></form>`
        : `<h1>Fixture sign-in entry</h1><a href="${workspace}">Check workspace access</a>`;
      outgoing.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
        .end(`<!doctype html><html lang="en"><title>Fixture session issuer</title><main>${html}</main></html>`);
      return true;
    }
    if (incoming.method !== "POST" || ![`${issuer}/renew`, `${issuer}/logout`].includes(path)) return false;
    const cookies = (incoming.headers.cookie ?? "").split(";").map((value) => value.trim());
    const renewed = path.endsWith("/renew") && current(cookies);
    session = renewed ? { reference: `renewed-fixture-${++generation}`, expiresAt: now + 60 } : null;
    outgoing.writeHead(303, {
      location: renewed ? workspace : entry,
      "cache-control": "no-store",
      "set-cookie": renewed ? cookie(session.reference, 60) : cookie("", 0),
    }).end();
    return true;
  }

  async function check(browser, origin, width) {
    active = true;
    now = 0;
    session = { reference: userSession, expiresAt: 60 };
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    try {
      const page = await context.newPage();
      const endpoint = origin + "/api/workspace/access";
      const browserRequests = [];
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        if (request.url() === endpoint) browserRequests.push(request.headers());
      });
      const access = () => page.waitForResponse((response) => response.url() === endpoint);
      const select = page.getByRole("combobox", { name: "Project" });
      const protectedLink = page.getByRole("link", { name: "Inspect authorized cash runs" });
      const sessionCookie = async () => (await context.cookies(origin)).find(({ name }) => name === cookieName);
      const checkAccess = page.getByRole("button", { name: "Check access again" });
      const outcomes = [];
      async function expectAccess(action, status) {
        const pending = access();
        await action();
        const response = await pending;
        assert.equal(response.status(), status);
        assert.equal(response.headers()["cache-control"], "private, no-store");
        assert.equal(response.headers()["set-cookie"], undefined);
        if (status === 200) {
          assert.deepEqual(await response.json(), { organizationId, userId, roles: ["developer"], projectIds: [project] });
          await select.locator(`option[value="${project}"]`).waitFor({ state: "attached" });
        } else {
          await page.getByRole("status").filter({ hasText: "Sign in through your organization" }).waitFor();
          assert.equal(await page.getByText(userId, { exact: true }).count(), 0);
          assert.equal(await page.getByText(organizationId, { exact: true }).count(), 0);
          assert.deepEqual(await select.locator("option").allTextContents(), ["Select a project"]);
          assert.equal(await protectedLink.count(), 0);
        }
        outcomes.push(status);
      }
      const putCookie = (value) => context.addCookies([{ name: cookieName, value, url: origin, httpOnly: true, sameSite: "Strict" }]);
      await putCookie(userSession);
      await expectAccess(() => page.goto(origin + workspace), 200);
      await expectAccess(() => select.selectOption(project), 200);
      await protectedLink.waitFor();

      // Renew immediately before expiry at the trusted issuer. Its response rotates only the opaque cookie.
      now = 59;
      const renewal = await page.request.post(origin + issuer + "/renew", { maxRedirects: 0 });
      assert.equal(renewal.status(), 303);
      assert.equal(renewal.headers().location, workspace);
      const fresh = await sessionCookie();
      assert.ok(fresh?.httpOnly && fresh.value !== userSession);
      assert.equal(await page.evaluate(() => document.cookie), "");
      await expectAccess(() => checkAccess.press("Enter"), 200);
      await protectedLink.waitFor();

      // Exactly at the new expiration time, the protected page must shed the previous result.
      now = session.expiresAt;
      await expectAccess(() => checkAccess.press("Enter"), 401);
      assert.equal(new URL(page.url()).pathname, workspace, "the owner app provides sign-in guidance here");
      await page.goto(origin + issuer);
      await page.getByRole("button", { name: "Renew fixture session" }).press("Enter");
      await page.waitForURL(origin + entry);
      await page.getByRole("heading", { name: "Fixture sign-in entry" }).waitFor();
      assert.equal(await sessionCookie(), undefined);
      await expectAccess(() => page.getByRole("link", { name: "Check workspace access" }).press("Enter"), 401);

      session = { reference: userSession, expiresAt: now + 60 };
      await putCookie(userSession);
      await expectAccess(() => checkAccess.press("Enter"), 200);
      assert.equal(await select.inputValue(), "");
      await expectAccess(() => select.selectOption(project), 200);
      await protectedLink.waitFor();
      await page.goto(origin + issuer);
      await page.getByRole("button", { name: "Log out of fixture session" }).press("Enter");
      await page.waitForURL(origin + entry);
      assert.equal(await sessionCookie(), undefined);
      await expectAccess(() => page.getByRole("link", { name: "Check workspace access" }).press("Enter"), 401);
      await expectAccess(() => page.reload(), 401);
      // Returning a previously valid reference after logout must still fail.
      await putCookie(userSession);
      await expectAccess(() => checkAccess.press("Enter"), 401);

      assert.equal(browserRequests.length, outcomes.length);
      assert.ok(browserRequests.every((headers) => !headers.authorization));
      assert.deepEqual(errors, []);
      return { width, workspaceStatuses: outcomes, renewal: "rotated opaque cookie; selection retained",
        expiry: "exact boundary; protected state cleared", logout: "fixture entry; reload and old reference denied",
        entryRoute: entry, protectedRoute: workspace, browserBearerRequests: 0 };
    } finally {
      active = false;
      await context.close();
    }
  }

  return { check, handle, accepts: (cookies) => active ? Boolean(current(cookies)) : cookies.includes(`${cookieName}=${userSession}`) };
}
