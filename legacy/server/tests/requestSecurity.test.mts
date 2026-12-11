import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import express from "express";
import session from "express-session";
import request from "supertest";
import { sessionLimit, authLimit, checkCsrf, issueCsrfToken, validReportId, validRepository } from "../requestSecurity.ts";

test("cookies require same-origin evidence or the session's CSRF token", async () => {
  const app = express();
  app.use(sessionLimit, session({ secret: randomBytes(32).toString("hex"), resave: false, saveUninitialized: false,
    cookie: { secure: true, httpOnly: true } }), checkCsrf);
  app.set("trust proxy", "loopback");
  app.get("/token", issueCsrfToken);
  app.get("/corrupt", (req, res) => {
    req.session.csrfToken = "truncated";
    res.sendStatus(204);
  });
  app.post("/write", (_req, res) => { res.sendStatus(204); });
  const first = await request(app).get("/token").set("X-Forwarded-Proto", "https").expect(200);
  const cookie = first.headers["set-cookie"][0].split(";")[0];
  const send = () => request(app).post("/write").set("Cookie", cookie);
  await send().expect(403);
  await send().set("Origin", "https://other.invalid").set("Host", "other.invalid").expect(403);
  await send().set("Sec-Fetch-Site", "cross-site").expect(403);
  await send().set("Sec-Fetch-Site", "same-origin").expect(204);
  await send().set("X-CSRF-Token", "a".repeat(64)).expect(403);
  await send().set("X-CSRF-Token", first.body.csrfToken).expect(204);
  await request(app).get("/corrupt").set("Cookie", cookie).expect(204);
  await send().set("X-CSRF-Token", first.body.csrfToken).expect(403);
});

test("alternating auth endpoints still consumes a shared limit", async () => {
  const app = express();
  for (const path of ["/a", "/b"]) {
    app.post(path, authLimit, (_req, res) => { res.sendStatus(204); });
  }
  for (let i = 0; i < 10; i++) await request(app).post(i % 2 ? "/a" : "/b").expect(204);
  await request(app).post("/b").expect(429);
});

test("reject traversal, delimiters and non-string IDs before I/O", () => {
  assert.ok(validReportId("f_123-ABC"));
  assert.ok(validRepository("GenerativeFinance", "gefi.io"));
  for (const value of [null, {}, ["x"], "", ".", "..", "a/b", "a\\b", "a%2fb", "x?y", "a#b", "a\n"]) {
    assert.equal(validReportId(value), false);
    assert.equal(validRepository("valid", value), false);
    assert.equal(validRepository(value, "valid"), false);
  }
});
