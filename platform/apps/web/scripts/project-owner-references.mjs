import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const input = process.argv[2];
if (!input)
  throw new Error(
    "Provide the JSON output from platform/evaluation/owner_references.py.",
  );
const bytes = readFileSync(input);
const source = JSON.parse(bytes);
const profiles = source.profiles.map(({ observations, ...profile }) => ({
  ...profile,
  observations: observations.map(({ id, information_cutoff, criteria }) => ({
    id,
    information_cutoff,
    criteria: Object.fromEntries(
      Object.entries(criteria).map(([criterion, finding]) => [
        criterion,
        criterion === "complete-owner-artifact"
          ? { matches: finding.matches }
          : finding,
      ]),
    ),
  })),
}));
const projected = {
  source_revision: source.source_revision,
  source_tree_sha256: source.source_tree_sha256,
  receipt_sha256: createHash("sha256").update(bytes).digest("hex"),
  python_version: source.python_version,
  profiles,
};
writeFileSync(
  new URL("../src/lib/m8/owner-evaluation.json", import.meta.url),
  JSON.stringify(projected, null, 2) + "\n",
);
