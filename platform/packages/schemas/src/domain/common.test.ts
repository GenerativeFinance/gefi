import { expect, it } from "vitest";
import vectors from "./vectors.v1.json";
import { canonical, digest } from "./common";
for (const vector of vectors) it(`published domain digest vector ${vector.domain}`, async () => {
  expect(canonical(vector.value)).toBe(vector.canonical);
  expect(await digest(vector.domain, vector.value)).toBe(vector.sha256);
});
