import { readFileSync, writeFileSync } from "node:fs";

const library = new URL("../../../../tasks/prompt-library.json", import.meta.url);
const target = new URL("../src/lib/m8/catalogue-definitions.json", import.meta.url);
const { models } = JSON.parse(readFileSync(library, "utf8"));
const rows = models.map(({ id, num, slug, name, category, wing }) => ({
  id,
  experimentId: `GF-M${num}`,
  slug,
  name,
  category,
  wing,
}));
writeFileSync(target, JSON.stringify(rows, null, 2) + "\n");
