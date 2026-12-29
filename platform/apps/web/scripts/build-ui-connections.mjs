/**
 * Writes docs/ui-connections.md: which page calls which service, and which pages show examples only.
 *
 *   node scripts/build-ui-connections.mjs           writes the document
 *   node scripts/build-ui-connections.mjs --check   fails when the document, the data or the code disagree
 *
 * The actions, permissions and page messages are written by hand in src/lib/m8/ui-connections.json. This script checks what
 * code can prove: each page, API route, test and quoted message exists, each page that reaches the owner API has an action,
 * and no page is missing. It does not prove that an action works: the named test does.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url)), src = join(web, "src"), api = join(web, "../api/src");
export const DOCUMENT = join(web, "../../docs/ui-connections.md");
export const DATA = JSON.parse(readFileSync(join(src, "lib/m8/ui-connections.json"), "utf8"));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);

/** Every route the API registers, as "METHOD /path". A `${name}` in a path is replaced by the constant of that name in the file. */
export function apiRoutes() {
  const routes = new Set();
  for (const file of walk(api).filter((name) => name.endsWith(".ts") && !name.includes(".test."))) {
    const text = readFileSync(file, "utf8");
    // A path can be built from constants that are built from other constants, so names are replaced until none is left.
    const constant = (name) => new RegExp(`\\b${name}\\s*=\\s*["'\`]([^"'\`]+)`).exec(text)?.[1] ?? "?";
    const whole = (path) => { let out = path; for (let depth = 0; depth < 5 && out.includes("${"); depth++) out = out.replace(/\$\{(\w+)\}/g, (_, name) => constant(name)); return out; };
    for (const [, method, path] of text.matchAll(/\bapp\.(get|post|put|delete|patch)\(\s*["'`]([^"'`]+)["'`]/g)) routes.add(`${method.toUpperCase()} ${whole(path)}`);
    for (const [, method, name] of text.matchAll(/\bapp\.(get|post|put|delete|patch)\(\s*([a-z]\w*)\s*,/g)) routes.add(`${method.toUpperCase()} ${whole(constant(name))}`);
  }
  return routes;
}

const texts = new Map(), text = (file) => texts.get(file) ?? texts.set(file, readFileSync(file, "utf8")).get(file);
function target(from, spec) {
  const base = spec.startsWith("@/") ? join(src, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  return base && [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((file) => /\.tsx?$/.test(file) && existsSync(file));
}
/** The page file and everything it imports from this app, without type-only imports. */
export function filesOf(page) {
  const seen = new Set([page]);
  for (const file of seen) {
    for (const [, spec] of text(file).matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/g)) { const found = target(file, spec); if (found) seen.add(found); }
    for (const [, spec] of text(file).matchAll(/\bimport\(\s*["']([^"']+)["']/g)) { const found = target(file, spec); if (found) seen.add(found); }
  }
  return [...seen];
}
/** Every page: its address, its area, and whether it holds a control of its own. */
export function pages() {
  const app = join(src, "app");
  return walk(app).filter((file) => file.endsWith("/page.tsx")).map((file) => {
    const parts = relative(app, dirname(file)).split("/"), files = filesOf(file);
    return { route: "/" + parts.filter((part) => part && !/^\(.*\)$/.test(part)).join("/"), area: /^\((\w+)\)$/.exec(parts[0])?.[1] ?? "public", files,
      sends: files.some((name) => /["'`]\/api\/(control|recovery-check)|^\s*["']use server["']/m.test(text(name))), control: files.some((name) => /<(button|form|select|textarea|input)\b/.test(text(name))) };
  }).sort((a, b) => (a.route < b.route ? -1 : 1));
}

/** What the data claims and the code does not show. Empty when they agree. */
export function problems(data = DATA, all = pages(), routes = apiRoutes()) {
  const found = [], byRoute = new Map(all.map((page) => [page.route, page])), listed = new Set(data.pages.map((page) => page.route));
  for (const page of data.pages) {
    const real = byRoute.get(page.route);
    if (!real) { found.push(`${page.route}: no such page`); continue; }
    for (const key of ["loading", "empty", "error"]) if (page[key] && !real.files.some((file) => text(file).includes(page[key]))) found.push(`${page.route}: the ${key} message is not in the code: ${page[key]}`);
    if (!data.actions.some((action) => action.route === page.route)) found.push(`${page.route}: no action is listed`);
  }
  for (const action of data.actions) {
    if (!listed.has(action.route)) found.push(`${action.route}: an action without a page row`);
    const own = /^WEB (GET|POST) (\/api\/.+)$/.exec(action.call);
    const form = /^FORM (.+)$/.exec(action.call);
    if (form ? !existsSync(join(src, form[1])) : own ? !existsSync(join(src, "app", own[2], "route.ts")) : !routes.has(action.call)) found.push(`${action.route}: the service has no route ${action.call}`);
    if (action.test && ![join(web, "scripts", action.test), join(src, "lib", action.test)].some(existsSync)) found.push(`${action.route}: no test ${action.test}`);
  }
  for (const gap of data.gaps) if (gap.api && !routes.has(gap.api)) found.push(`gap "${gap.need}": the service has no route ${gap.api}`);
  for (const design of data.designs) for (const route of design.pages) if (!byRoute.has(route)) found.push(`#${design.issue}: no such page ${route}`);
  for (const page of all) if (page.sends && !listed.has(page.route) && !data.noCall[page.route]) found.push(`${page.route}: sends requests and has no row in ui-connections.json`);
  for (const route of Object.keys(data.noCall)) if (!byRoute.get(route)?.sends || listed.has(route)) found.push(`${route}: the exception in noCall is no longer needed`);
  return found;
}

/** Said from the data, so that it cannot disagree with it: a page can be off by default, and an action can lack a test. */
export function statusOf(action, data = DATA) {
  const off = data.pages.find((page) => page.route === action.route)?.signIn.includes("off by default");
  return `${off ? "connected, off by default" : "connected"}${action.test ? "" : ", no test"}`;
}

const cell = (value) => String(value ?? "not shown").replaceAll("|", "\\|");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${" --- |".repeat(head.length)}`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n");
export function render(data = DATA, all = pages()) {
  const connected = new Set(data.pages.map((page) => page.route)), rest = all.filter((page) => !connected.has(page.route));
  const list = (rows) => rows.map((page) => `\`${page.route}\``).join(", ");
  const workspace = rest.filter((page) => page.area !== "public"), open = rest.filter((page) => page.area === "public");
  return `<!-- Written by apps/web/scripts/build-ui-connections.mjs. Change src/lib/m8/ui-connections.json and run it again. -->
# Which page calls which service

${connected.size} of ${all.length} pages read or change records through a service. Every other page shows recorded results, invented examples or text, or
calculates in the browser tab. A button on such a page saves nothing in a service. The public pages also ask whether someone is
signed in, so that the header can say so.

**Connected** means that the page calls the route named here and the named test drives it. The tests use invented people and
figures. No row says that a deployment offers the action, and nobody has tested a real sign-in.

## Actions that call a service

In "Service route", \`WEB\` is a route of the web app itself and \`FORM\` is a form that the web server handles. "Permission" is what the service checks on each request. A role sets the most a person can do. A project grant is needed as well
wherever a permission such as \`runs:read\` is named.

${table(["Page", "Action", "Service route", "Permission", "Records", "Test", "Status"], data.actions.map((a) => [`\`${a.route}\``, a.action, `\`${a.call}\``, a.permission, a.source, a.test ? `\`${a.test}\`` : "none", statusOf(a, data)]))}

## What each connected page says while it waits, when it is empty and when it fails

These are the words on the page, or the start of them.

${table(["Page", "Sign-in", "Loading", "Empty", "Error"], data.pages.map((p) => [`\`${p.route}\``, p.signIn, p.loading, p.empty, p.error]))}

## Not connected yet

${table(["Need", "Service route today", "State"], data.gaps.map((g) => [g.need, g.api ? `\`${g.api}\`` : "none", g.state]))}

## Designs that are not complete

One row for each design issue that was open on 27 December 2026. "Waits for" says what has to happen first. The script checks that each page
exists. It does not check the rest of a row, so read the issue before you start.

${table(["Issue", "Pages", "Still missing", "Waits for"], data.designs.map((d) => [`#${d.issue}`, d.pages.map((page) => `\`${page}\``).join(", ") || "none", d.missing, d.detail ? `${d.waitsFor}: ${d.detail}` : d.waitsFor]))}

## Pages that call no service for their records

**Workspace pages with controls** (${workspace.filter((p) => p.control).length}): ${list(workspace.filter((p) => p.control))}

**Workspace pages to read** (${workspace.filter((p) => !p.control).length}): ${list(workspace.filter((p) => !p.control)) || "none"}

**Public pages** (${open.length}): ${list(open)}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = pages(), found = problems(DATA, all), wanted = render(DATA, all);
  if (process.argv.includes("--check")) { if (!existsSync(DOCUMENT) || readFileSync(DOCUMENT, "utf8") !== wanted) found.push("docs/ui-connections.md is out of date: run node scripts/build-ui-connections.mjs"); }
  if (found.length) { console.error(found.join("\n")); process.exit(1); }
  if (!process.argv.includes("--check")) writeFileSync(DOCUMENT, wanted);
  console.log(`${DATA.pages.length} of ${all.length} pages call a service, ${DATA.actions.length} actions, ${DATA.gaps.length} needs not connected`);
}
