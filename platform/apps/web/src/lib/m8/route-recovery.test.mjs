import assert from "node:assert/strict";
import test from "node:test";
import { ACCESS_HREF, classifyFailure, errorReference, recoveryCopy, retryAnnouncement } from "./route-recovery.ts";
import { ACCESS_HREF as MISSING_ACCESS_HREF } from "./missing-object.ts";

test("offline wins over any error the browser reports", () => {
  assert.equal(classifyFailure({ name: "ChunkLoadError" }, false), "offline");
  assert.equal(classifyFailure(new Error("x"), false), "offline");
});

test("a missing deployment chunk asks for a reload; anything else is a render failure", () => {
  assert.equal(classifyFailure({ name: "ChunkLoadError", message: "" }, true), "stale_bundle");
  assert.equal(classifyFailure(new Error("Loading chunk 812 failed."), true), "stale_bundle");
  assert.equal(classifyFailure(new Error("Loading CSS chunk app-x failed"), true), "stale_bundle");
  // A production server error arrives with a generic message; it must not be read as access or absence.
  assert.equal(classifyFailure(new Error("An error occurred in the Server Components render."), true), "render_failure");
  assert.equal(classifyFailure(null, true), "render_failure");
});

test("only a digest-shaped reference is shown, never a raw message", () => {
  assert.equal(errorReference("2735112983"), "2735112983");
  assert.equal(errorReference("NEXT_abc-1"), "NEXT_abc-1");
  assert.equal(errorReference("TypeError: cannot read x"), null);
  assert.equal(errorReference(undefined), null);
  assert.equal(errorReference("a".repeat(65)), null);
});

test("each state has its own heading, a retry label and the same safe return links", () => {
  const kinds = ["offline", "stale_bundle", "render_failure"];
  const headings = kinds.map(kind => recoveryCopy(kind).heading);
  assert.equal(new Set(headings).size, kinds.length);
  for (const kind of kinds) {
    const copy = recoveryCopy(kind);
    assert.ok(copy.retryLabel.length > 0);
    assert.deepEqual(copy.links.map(link => link.href), ["/home", ACCESS_HREF]);
    // Distinct from the #999 not-found wording, and never an access verdict.
    assert.ok(!/not found|denied|refused|forbidden/i.test(`${copy.heading} ${copy.detail}`), kind);
  }
  assert.equal(ACCESS_HREF, MISSING_ACCESS_HREF, "both recovery pages point to the same access reader");
});

test("retry announcements count attempts and stay quiet before the first", () => {
  assert.equal(retryAnnouncement("render_failure", 0), "");
  assert.equal(retryAnnouncement("render_failure", 1), "Retry did not load the page.");
  assert.equal(retryAnnouncement("render_failure", 3), "Retry did not load the page (3 attempts).");
  assert.match(retryAnnouncement("offline", 1), /Still offline/);
});
