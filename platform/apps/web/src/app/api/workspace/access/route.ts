import { runtimeBindings } from "@/lib/runtime-bindings";
import { readGoogleSession } from "@/lib/google-session";
import { forwardControlRequest } from "@/lib/control-proxy";
import { accessReason, refusalCode } from "@/lib/m8/workspace-access-state";
import {
  workspaceIdentity,
  workspaceProjects,
} from "@/lib/m8/workspace-access";

const headers = { "cache-control": "private, no-store" };

function failure(status: number) {
  return new Response(null, { status, headers });
}

/** Keeps the refusal's status. Only the reasons the page explains are passed on; any other code stays on the server. */
async function refusal(response: Response) {
  const status = accessStatus(response);
  const code = await refusalCode(response);
  return accessReason(status, code) ? Response.json({ error: code }, { status, headers }) : failure(status);
}

export async function GET(request: Request) {
  const env = runtimeBindings();
  const authorization = request.headers.get("authorization");
  if (!authorization && !await readGoogleSession(request, env)) return failure(401);

  // Only the owner API interprets an inbound credential and checks membership.
  const upstreamRequest = new Request(
    new URL("/api/workspace/access", request.url),
    {
      headers: authorization
        ? { authorization, accept: "application/json" }
        : { cookie: request.headers.get("cookie") ?? "", accept: "application/json" },
      signal: request.signal,
    },
  );
  const identityResponse = await forwardControlRequest(upstreamRequest, [
    "v1",
    "auth",
    "me",
  ], env);
  if (!identityResponse.ok) {
    return refusal(identityResponse);
  }
  const identity = workspaceIdentity.safeParse(
    await identityResponse.json().catch(() => null),
  );
  if (!identity.success) return failure(503);

  // Demo identity alone cannot establish access. Discovery must also confirm current grants.
  const projectResponse = await forwardControlRequest(upstreamRequest, [
    "v1",
    "projects",
  ], env);
  if (!projectResponse.ok) {
    if (projectResponse.status === 404) {
      const error = await projectResponse.json().catch(() => null);
      // The discovery handler uses this envelope when its membership recheck fails.
      return failure(error?.error === "not_found" ? 403 : 503);
    }
    return refusal(projectResponse);
  }
  const projects = workspaceProjects.safeParse(
    await projectResponse.json().catch(() => null),
  );
  if (
    !projects.success ||
    projects.data.organizationId !== identity.data.organizationId
  ) {
    return failure(503);
  }

  return Response.json(
    {
      ...identity.data,
      projectIds: [...new Set(projects.data.projectIds)],
    },
    { headers },
  );
}

function accessStatus(response: Response) {
  return [401, 403, 499].includes(response.status) ? response.status : 503;
}
