import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

// Exercise the optional native dependency resolved by Next itself, including
// the libvips/librsvg path implicated in the image advisories on Linux.
const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const sharp = nextRequire("sharp");

test("Next's sharp decodes SVG and resizes a PNG", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="blue"/></svg>');
  const png = await sharp(svg).resize(16, 16).png().toBuffer();
  const metadata = await sharp(png).metadata();
  assert.equal(metadata.format, "png");
  assert.equal(metadata.width, 16);
  assert.equal(metadata.height, 16);
});

test("malformed image fails and the next image still processes", async () => {
  await assert.rejects(sharp(Buffer.from("not an image")).png().toBuffer());
  const valid = await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } }).png().toBuffer();
  assert.equal((await sharp(valid).metadata()).width, 4);
});
