// A fake owner API for /workspace/access/settings (#1276, #82): a project's name, its earlier names and its archive, and
// the two reads of the access check. It is not the owner API and proves nothing about it. Identity is simulated: a bearer
// word names a person. Every person, project and name is synthetic and held in memory.
//
// src/lib/m8/project-settings-owner.test.mjs sends the same requests to this fake and to the real routes of
// platform/apps/api, and demands the same status and the same body from both, so the fake cannot drift from the rules of
// the service without a failing test. Plain Node: no TypeScript import here.
import { once } from "node:events";
import { createServer } from "node:http";

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ORGANIZATION = uuid(900);
/** One person per role, and one who is signed in but no member. The token is the whole identity; nobody signs in. */
export const PEOPLE = Object.fromEntries(["owner", "admin", "developer", "analyst", "viewer", "regulator", "reviewer", "support", "guest"]
  .map((role, i) => [role, { id: uuid(101 + i), token: `gho_Simulated${101 + i}`, role: role === "guest" ? null : role }]));
const everyone = Object.keys(PEOPLE).filter((who) => who !== "guest");
/** Names from the oldest to the newest: [name, who gave it, when]. */
export const PROJECTS = [
  { id: "prj_7c1d0f5e2ab94c6f8d3e1a0b5c9f7e21", createdAt: "2026-11-02T08:00:00.000Z", grants: everyone, names: [
    ["Runway draft", "owner", "2026-11-02T08:00:00.000Z"], ["Runway plan", "admin", "2026-11-19T14:32:10.000Z"], ["Cash runway plan", "owner", "2026-12-04T09:15:44.000Z"]] },
  { id: "prj_b20e64d18f7a4b3c9e5d0c2f6a1b8d47", createdAt: "2026-11-10T10:00:00.000Z", grants: everyone, names: [["Budget review", "admin", "2026-11-10T10:00:00.000Z"]] },
  { id: "treasury-forecast", createdAt: "2026-10-01T07:30:00.000Z", grants: everyone, names: [] },
  { id: "prj_e93a5c7b1d204f8ea6b8c0d2f4e61a35", createdAt: "2026-11-21T12:00:00.000Z", grants: ["admin"], names: [["Supplier terms", "admin", "2026-11-21T12:00:00.000Z"]] },
];

const refuse = (status, error, more) => [status, { error, ...more }];
const isId = (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value);
/** The trimmed name, or null when the service would refuse it. An emoji counts as one character. */
function nameOf(value) {
  const name = typeof value === "string" ? value.trim() : "";
  return name && [...name].length <= 120 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}
/** The object in the request with exactly these fields, or null. */
function bodyOf(text, fields) {
  let body;
  try { body = JSON.parse(text); } catch { return null; }
  return typeof body === "object" && body !== null && !Array.isArray(body) && Object.keys(body).sort().join() === fields ? body : null;
}
const isRevision = (value) => Number.isSafeInteger(value) && value >= 0;
function renameRequest(text) {
  const body = bodyOf(text, "expectedRevision,name"), name = nameOf(body?.name);
  return name !== null && isRevision(body.expectedRevision) ? { name, revision: body.expectedRevision } : null;
}
/** The version of the name the caller saw. `any`: the request names none. */
function archiveRequest(text) {
  if (text === "" || bodyOf(text, "")) return { any: true };
  const body = bodyOf(text, "expectedRevision");
  return body && isRevision(body.expectedRevision) ? { revision: body.expectedRevision } : null;
}

export function projectSettingsOwner({ people = PEOPLE, projects = PROJECTS } = {}) {
  const state = {
    people: structuredClone(people),
    projects: projects.map((project) => ({ ...project, grants: [...project.grants], archivedAt: null,
      names: project.names.map(([name, who, createdAt], i) => ({ revision: i + 1, name, actorId: people[who].id, createdAt })) })),
  };
  const view = (project) => ({ projectId: project.id, name: project.names.at(-1)?.name ?? null, revision: project.names.length, history: project.names.map((row) => ({ ...row })) });
  const give = (project, name, who) => { project.names.push({ revision: project.names.length + 1, name, actorId: state.people[who].id, createdAt: new Date().toISOString() }); };

  function handle(method, path, authorization, text = "") {
    const [who, person] = Object.entries(state.people).find(([, row]) => authorization === `Bearer ${row.token}`) ?? [];
    if (!person) return refuse(401, "unauthorized");
    if (!person.role) return refuse(403, "membership_required");
    const [, id, resource] = /^\/v1\/projects\/([^/]+)\/(name|archive)$/.exec(path) ?? [];
    const administers = person.role === "owner" || person.role === "admin";
    // The service turns reviewers and support away before it looks at the name, although it means every member to read it.
    if (resource === "archive" ? !administers : person.role === "reviewer" || person.role === "support" || (method === "PUT" && !administers))
      return refuse(403, "permission_denied");
    const open = state.projects.filter((project) => project.archivedAt === null && project.grants.includes(who));
    if (method === "GET" && path === "/v1/auth/me") return [200, { userId: person.id, email: `${who}@example.test`, organizationId: ORGANIZATION, roles: [person.role] }];
    if (method === "GET" && path === "/v1/projects") return [200, { organizationId: ORGANIZATION, projectIds: open.map((project) => project.id).sort() }];
    // Archived, ungranted, unknown and malformed: one answer for all four.
    const project = resource && isId(id) ? open.find((row) => row.id === id) : undefined;
    if (!project) return refuse(404, "not_found");
    if (resource === "archive") {
      const request = archiveRequest(text), { revision } = view(project);
      if (!request) return refuse(400, "validation_failed");
      if (!request.any && request.revision !== revision) return refuse(409, "name_revision_conflict", { revision });
      project.archivedAt = new Date().toISOString();
      return [200, { projectId: project.id, name: view(project).name, createdAt: project.createdAt, archivedAt: project.archivedAt }];
    }
    if (method === "GET") return [200, view(project)];
    const request = renameRequest(text), { name, revision } = view(project);
    if (!request) return refuse(400, "validation_failed");
    if (request.revision !== revision) return refuse(409, "name_revision_conflict", { revision });
    if (request.name === name) return refuse(409, "name_unchanged", { revision });
    give(project, request.name, who);
    return [200, view(project)];
  }
  const project = (id) => state.projects.find((row) => row.id === id);
  return { state, handle, project, rename: (id, name, who) => give(project(id), name, who) };
}

/**
 * The fake as an HTTP server on a free local port. `owner` can be replaced to start again, and `arrived` lists every
 * request. `trouble` is asked before each request and may answer: "cut" (the request is dropped), "cut_after" (it is
 * carried out and its answer is dropped), "garble" (it is carried out and answered with something else) or a promise (it
 * is carried out and its answer waits).
 */
export async function startProjectSettingsOwner() {
  const fake = { owner: projectSettingsOwner(), arrived: [], trouble: () => undefined };
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { method, headers: { authorization } } = request, path = decodeURIComponent(new URL(request.url, "http://fake").pathname);
    const text = Buffer.concat(chunks).toString("utf8");
    fake.arrived.push({ method, path, authorization, text });
    const trouble = fake.trouble(method, path);
    if (trouble === "cut") return void request.socket.destroy();
    const [status, body] = fake.owner.handle(method, path, authorization, text);
    if (trouble === "cut_after") return void request.socket.destroy();
    if (trouble instanceof Promise) await trouble;
    response.writeHead(status, { "content-type": "application/json", "cache-control": "private, no-store" });
    response.end(JSON.stringify(trouble === "garble" ? { ok: true } : body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return Object.assign(fake, { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }) });
}
