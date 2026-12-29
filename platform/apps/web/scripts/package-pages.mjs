import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { websiteHeaders } from "../pages-headers.mjs";
import { staticAddresses } from "../pages-routes.mjs";
import { packRecords } from "./pack-records.mjs";

const assets = ".open-next/assets";
const runtime = ".open-next/pages-runtime";
const output = ".pages";
const worker = join(output, "_worker.js");

await rm(output, { recursive: true, force: true });
await cp(assets, output, { recursive: true });
await mkdir(worker);
for (const file of await readdir(runtime)) {
  // Wrangler's dry-run directory contains a human-readable build report.
  if (file !== "README.md" && !file.endsWith(".map")) {
    await cp(join(runtime, file), join(worker, file), { recursive: true });
  }
}
// After this build Cloudflare bundles index.js once more without shortening it, which adds about a sixth to
// a large file. It uploads every other module in this folder as it is, so index.js only hands over to it.
const packed = packRecords(await readFile(join(worker, "pages-entry.js"), "utf8"));
await writeFile(join(worker, "server.js"), packed.code);
await rm(join(worker, "pages-entry.js"));
await writeFile(join(worker, "index.js"), 'export { default } from "./server.js";\n');

// Cloudflare Pages refuses server code over 25 MiB, and on GitHub it only says "Build failed".
const limit = 25 * 1024 ** 2;
const warning = 23.5 * 1024 ** 2;
let size = 64 * 1024; // index.js is about 25 kB once Cloudflare has added its Node.js parts
for (const file of await readdir(worker, { recursive: true })) {
  const entry = await stat(join(worker, file));
  if (entry.isFile()) size += entry.size;
}
const mib = (bytes) => `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
if (size > limit) {
  throw new Error(`The server code is ${mib(size)}, and Cloudflare Pages refuses more than ${mib(limit)}. ` +
    "See \"Size of the server code\" in platform/infra/pages/README.md.");
}
console.log(`Server code: ${mib(size)} of the ${mib(limit)} that Cloudflare Pages accepts. ${packed.records} records are compressed.`);
if (size > warning) {
  console.warn(`Warning: only ${mib(limit - size)} are left. See "Size of the server code" in platform/infra/pages/README.md.`);
}

// Pages serves versioned chunks and public files directly. All other URLs
// (including App Router navigation, server actions and the control API) reach
// the Next server, so deep links and response status codes survive deployment.
const tree = async (directory) => Promise.all((await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : 1).map(async (file) =>
  file.isDirectory() ? { name: file.name, children: await tree(join(directory, file.name)) } : { name: file.name }));
const pages = Object.values(JSON.parse(await readFile(".next/app-path-routes-manifest.json", "utf8")));
const exclude = ["/_next/static/*", ...staticAddresses(await tree("public"), pages)];
await writeFile(join(output, "_routes.json"),
  JSON.stringify({ version: 1, include: ["/*"], exclude }, null, 2) + "\n");

// Static files bypass the Pages function, so their headers belong in _headers.
const staticHeaders = Object.entries(websiteHeaders).map(([name, value]) => `  ${name}: ${value}`);
await writeFile(join(output, "_headers"), ["/*", ...staticHeaders, ""].join("\n"));
