/** Legacy standalone header proxy, retained for local development and tests. */

import { applyHeaders } from "@gefi/shared-headers";
import type { WebEnv } from "@gefi/shared-types";

export default {
  async fetch(request: Request, env: WebEnv, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Health check, never goes to origin.
    if (url.pathname === "/_health" || url.pathname === "/health") {
      return applyHeaders(
        Response.json({
          ok: true,
          worker: "gefi-web",
          environment: env.ENVIRONMENT,
          region: env.WORKER_REGION,
        }),
        "api",
        env,
      );
    }

    // Canonical-host redirect: www.gefi.io -> gefi.io. Apex is the marketing
    // surface; www exists only as a courtesy and 301s.
    if (url.hostname === "www.gefi.io") {
      const target = new URL(url.toString());
      target.hostname = "gefi.io";
      return applyHeaders(
        Response.redirect(target.toString(), 301),
        "web",
        env,
      );
    }

    // Fetch the underlying asset. Prefer the Pages binding when present;
    // otherwise fall through to the upstream origin (configured via a
    // Cloudflare Origin Rule to point at GitHub Pages).
    const upstream = env.ASSETS
      ? await env.ASSETS.fetch(request)
      : await fetch(request);

    return applyHeaders(upstream, "web", env);
  },
} satisfies ExportedHandler<WebEnv>;
