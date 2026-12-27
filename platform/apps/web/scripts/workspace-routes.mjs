// Top-level workspace addresses for the whole-app browser checks, read from the route tree. A route group such as
// "(evidence-missing)" is not an address; a directory without a page of its own (community) is represented by its
// child pages, so no check measures a not-found page in place of a real one.
import { existsSync, readdirSync } from "node:fs";

const workspace = new URL("../src/app/(workspace)/", import.meta.url);
const directories = (at) => readdirSync(at, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[([]/.test(d.name)).map((d) => d.name);
const hasPage = (path) => existsSync(new URL(`${path}/page.tsx`, workspace));

export const workspaceRoutes = () => directories(workspace).flatMap((d) => hasPage(d) ? [`/${d}`]
  : directories(new URL(`${d}/`, workspace)).filter((c) => hasPage(`${d}/${c}`)).map((c) => `/${d}/${c}`));
