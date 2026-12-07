import assert from "node:assert/strict";
import test from "node:test";
import { notListedRecovery, parseReviewLink, reviewLinkFor } from "./cash-review-link.ts";

const RUN = "0f6a1c2e-1234-4abc-8def-0123456789ab";

test("a full link round-trips and partial links keep order", () => {
  const link = { project: "portfolio", version: "33333333-3333-4333-8333-333333333333-v1", run: RUN };
  const query = reviewLinkFor(link);
  assert.deepEqual(parseReviewLink(query), { ok: true, link });
  assert.equal(reviewLinkFor({ version: "v", run: RUN }), "");
  assert.equal(reviewLinkFor({ project: "p", run: RUN }), `?project=p&run=${RUN}`);
  assert.deepEqual(parseReviewLink(""), { ok: true, link: { project: undefined, version: undefined, run: undefined } });
});

test("the requested run survives empty/loading result data and supersedes the previous result", () => {
  const requested = "1f6a1c2e-1234-4abc-8def-0123456789ab";
  const selected = { project: "portfolio", version: "cash-v2" };
  for (const displayed of [RUN, undefined, requested]) {
    const query = reviewLinkFor({ ...selected, run: displayed }, requested);
    assert.deepEqual(parseReviewLink(query), { ok: true, link: { ...selected, run: requested } });
  }
  // Clearing a request uses the settled selection; clearing the project drops all scoped parts.
  assert.equal(reviewLinkFor({ ...selected, run: RUN }, ""), reviewLinkFor({ ...selected, run: RUN }));
  assert.equal(reviewLinkFor({}, requested), "");
});

test("malformed parts are refused before any request", () => {
  for (const [query, what] of [["?project=%20x", "project"], ["?project=p&version=../etc", "model version"], ["?project=p&run=not-a-uuid", "run"]]) {
    const parsed = parseReviewLink(query);
    assert.equal(parsed.ok, false, query);
    assert.match(parsed.recovery.title, new RegExp(what));
    assert.match(parsed.recovery.detail, /nothing was requested/);
  }
  const orphan = parseReviewLink(`?run=${RUN}`);
  assert.equal(orphan.ok, false);
  assert.match(orphan.recovery.title, /without its project/);
});

test("unlisted parts get a specific recovery that withholds content", () => {
  assert.match(notListedRecovery("project", "other").title, /^Project other is not available to you$/);
  const version = notListedRecovery("version", "x-v9", "portfolio");
  assert.match(version.detail, /in project portfolio/);
  assert.equal(notListedRecovery("run", RUN, "portfolio").action, "Choose a run");
  for (const what of ["project", "version", "run"]) assert.match(notListedRecovery(what, "id", "p").detail, /Nothing from it is shown/);
});
