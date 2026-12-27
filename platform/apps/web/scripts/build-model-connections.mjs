/**
 * Writes docs/model-page-connections.md: for each catalogue model, what its page connects to and what is missing.
 *
 *   node --import ./scripts/ts-extension-hook.mjs scripts/build-model-connections.mjs [--check]
 *
 * Nothing is typed by hand here. Every column comes from the module that the page itself reads.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import definitions from "../src/lib/m8/catalogue-definitions.json" with { type: "json" };
import { runPaths } from "../src/lib/m8/model-register-record.ts";
import { loadModelPage } from "../src/lib/site/model-page-view.ts";

const DOCUMENT = fileURLToPath(new URL("../../../docs/model-page-connections.md", import.meta.url));
const INPUTS = { declared: "declared", names_only: "names only", absent: "none" };

export async function render() {
  const rows = [];
  for (const { slug, experimentId, name } of definitions) {
    const page = await loadModelPage(slug, "workspace"), [path] = runPaths(page.register);
    rows.push({
      cells: [experimentId, `${name} (\`/models/${slug}\`)`, path ? `\`${path.versionId}\`` : "none", path?.page ? `\`${path.page.href}\`` : path ? "no page" : "none",
        path?.guide ? "yes" : "none", INPUTS[page.record.inputs.state], page.views.length || "none"],
      path, inputs: page.record.inputs.state, views: page.views.length,
    });
  }
  const count = (test) => rows.filter(test).length;
  return `# What each model page connects to

Written by \`apps/web/scripts/build-model-connections.mjs\`. Do not edit it by hand.

Of ${rows.length} catalogue models:

- ${count(({ path }) => path)} have a version that the API can run for an approved project. The other ${count(({ path }) => !path)} have none, so their pages say that nothing can be started.
- ${count(({ path }) => path?.page)} of those versions have a page that starts and saves a run. For the other ${count(({ path }) => path && !path.page)} the route \`POST /v1/projects/:projectId/model-registry/:versionId/runs\` exists, and no page starts a first run.
- ${count(({ path }) => path?.page?.href === "/workspace/datasets")} versions run on an exact stored dataset, chosen on \`/workspace/datasets\`. For every other version the person types the inputs, or no page exists.
- ${count(({ path }) => path?.guide)} have a guide that matches the declared version.
- ${count(({ inputs }) => inputs === "declared")} declare their inputs with types or units, and ${count(({ inputs }) => inputs === "names_only")} give names only.
- ${count(({ views }) => views)} show recorded results as charts.

No API is hosted, so nothing here can be used by a visitor today. The public calculator at \`/explore/models/cash-flow-runway\` is another calculation, and it runs in the browser.

"Run and save" is the page where a project member starts a run. "Charts" counts the recorded views on the page.

| Id | Model and page | API version | Run and save | Guide | Input contract | Charts |
|---|---|---|---|---|---|---|
${rows.map(({ cells }) => `| ${cells.join(" | ")} |`).join("\n")}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await render();
  if (!process.argv.includes("--check")) writeFileSync(DOCUMENT, text);
  else if (readFileSync(DOCUMENT, "utf8") !== text) { console.error("docs/model-page-connections.md is out of date: run scripts/build-model-connections.mjs"); process.exitCode = 1; }
}
