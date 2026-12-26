import assert from "node:assert/strict";
import test from "node:test";
import { COPIED, COPY_BLOCKED, createCopier } from "./copy-result.ts";

const later = () => new Promise((done) => setTimeout(done, 0));

test("a repeated result clears first and stays clear through the pause, so it is announced again", async () => {
  for (const [write, message] of [
    [async () => {}, COPIED],
    [async () => { throw new Error("denied"); }, COPY_BLOCKED],
    // No clipboard on an insecure page: the call throws before it returns a promise.
    [() => { throw new TypeError("no clipboard"); }, COPY_BLOCKED],
  ]) {
    let shown = "";
    const seenDuringPause = [];
    const copy = createCopier(async () => { await later(); seenDuringPause.push(shown); });
    await copy(write, (next) => { shown = next; });
    assert.equal(shown, message);
    await copy(write, (next) => { shown = next; });
    assert.equal(shown, message);
    assert.deepEqual(seenDuringPause, ["", ""]);
  }
});

test("copying a second claim clears the first claim's Copied", async () => {
  const shown = { first: "", second: "" };
  const copy = createCopier(later);
  await copy(async () => {}, (next) => { shown.first = next; });
  assert.equal(shown.first, COPIED);
  await copy(async () => {}, (next) => { shown.second = next; });
  assert.deepEqual(shown, { first: "", second: COPIED });
});

test("an earlier copy that ends late does not report over the newer one", async () => {
  const shown = { first: "", second: "" };
  const copy = createCopier(later);
  let finish;
  const slow = copy(() => new Promise((done) => { finish = done; }), (next) => { shown.first = next; });
  await copy(async () => {}, (next) => { shown.second = next; });
  finish();
  await slow;
  assert.deepEqual(shown, { first: "", second: COPIED });
});

test("the write starts before anything is awaited, while the click still permits it", () => {
  let started = false;
  void createCopier(later)(async () => { started = true; }, () => {});
  assert.equal(started, true);
});
